use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::Connection;

const MIGRATIONS: &[(i64, &str)] = &[
    (1, include_str!("../migrations/0001_init.sql")),
    (2, include_str!("../migrations/0002_vetdesk_model.sql")),
    (3, include_str!("../migrations/0003_clinic_state.sql")),
    // 0004 (sync_meta) belonged to the deleted Go sidecar. 0005 removed the
    // VetDesk-era tables; 0006 removes the rest of the normalized schema —
    // the document in clinic_state is the only store (0006_p0_scope.sql).
    (5, include_str!("../migrations/0005_drop_dead_tables.sql")),
    (6, include_str!("../migrations/0006_p0_scope.sql")),
    // The pharmacy is its own document and store (ADR 0031/0032).
    (7, include_str!("../migrations/0007_pharmacy_state.sql")),
];

pub struct Db {
    pub conn: Mutex<Connection>,
    pub path: PathBuf,
    /// Set when a corrupt database file was moved aside at startup
    /// (docs/BACKEND.md B1.3) — the file is kept, never deleted.
    pub recovered: Option<String>,
    /// Startup `PRAGMA quick_check` result, surfaced in Settings → Data.
    pub check_ok: bool,
}

pub fn utc_now() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn open_connection(path: &Path) -> rusqlite::Result<Connection> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
        }
    }
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    // Durability: with WAL, FULL syncs before every commit, so a power cut
    // cannot lose a saved note. SQLite's default — pinned here and by a test
    // so a future change has to argue for it.
    conn.pragma_update(None, "synchronous", "FULL")?;
    Ok(conn)
}

/// `true` when `PRAGMA quick_check` says the file is healthy; a query error
/// counts as unhealthy, never as healthy.
fn quick_check_ok(conn: &Connection) -> bool {
    conn.query_row("PRAGMA quick_check", [], |row| row.get::<_, String>(0))
        .ok()
        .as_deref()
        == Some("ok")
}

/// Moves a broken database (and its WAL/SHM) aside, keeping the bytes for
/// recovery. The app then starts on a fresh database and tells the clinic.
fn move_aside(path: &Path) -> rusqlite::Result<String> {
    let stamp = Utc::now().format("%Y%m%d-%H%M%S");
    let mut moved = String::new();
    for suffix in ["", "-wal", "-shm"] {
        let mut source = path.as_os_str().to_os_string();
        source.push(suffix);
        let source = PathBuf::from(source);
        if !source.exists() {
            continue;
        }
        let mut target = path.as_os_str().to_os_string();
        let tail = format!(".corrupt-{stamp}{suffix}");
        target.push(&tail);
        std::fs::rename(&source, &target)
            .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
        if suffix.is_empty() {
            let name = path
                .file_name()
                .map(|name| name.to_string_lossy().to_string())
                .unwrap_or_default();
            moved = format!("{name}{tail}");
        }
    }
    Ok(moved)
}

fn finish(conn: Connection, path: &Path, recovered: Option<String>) -> Result<Db, rusqlite::Error> {
    apply_migrations(&conn)?;
    Ok(Db {
        conn: Mutex::new(conn),
        path: path.to_path_buf(),
        recovered,
        check_ok: true,
    })
}

/// Opens the clinic database, recovering instead of failing when the file is
/// corrupt: a broken file is moved aside (kept as `clinic.db.corrupt-<stamp>`)
/// and the app starts on a fresh one. The clinic is never locked out.
pub fn open(path: &Path) -> Result<Db, rusqlite::Error> {
    let mut recovered: Option<String> = None;
    let conn = match open_connection(path) {
        Ok(conn) if quick_check_ok(&conn) => conn,
        Ok(broken) => {
            drop(broken);
            recovered = Some(move_aside(path)?);
            open_connection(path)?
        }
        Err(_) => {
            recovered = Some(move_aside(path)?);
            open_connection(path)?
        }
    };
    finish(conn, path, recovered)
}

fn apply_migrations(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL
        )",
    )?;
    let applied: Vec<i64> = {
        let mut stmt = conn.prepare("SELECT version FROM schema_migrations ORDER BY version")?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.collect::<rusqlite::Result<Vec<i64>>>()?
    };
    for (version, sql) in MIGRATIONS {
        if applied.contains(version) {
            continue;
        }
        conn.execute_batch("BEGIN")?;
        let result = conn
            .execute_batch(sql)
            .and_then(|_| {
                conn.execute(
                    "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                    rusqlite::params![version, utc_now()],
                )
            })
            .map(|_| ());
        match result {
            Ok(()) => conn.execute_batch("COMMIT")?,
            Err(err) => {
                let _ = conn.execute_batch("ROLLBACK");
                return Err(err);
            }
        }
    }
    Ok(())
}

pub fn open_in_memory() -> Result<Db, rusqlite::Error> {
    let conn = Connection::open_in_memory()?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "FULL")?;
    apply_migrations(&conn)?;
    Ok(Db {
        conn: Mutex::new(conn),
        path: PathBuf::from(":memory:"),
        recovered: None,
        check_ok: true,
    })
}

pub fn applied_versions(conn: &Connection) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = conn.prepare("SELECT version FROM schema_migrations ORDER BY version")?;
    let rows = stmt.query_map([], |row| row.get(0))?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durability_is_full() {
        let dir = tempfile::tempdir().unwrap();
        let database = open(&dir.path().join("clinic.db")).unwrap();
        let conn = database.conn.lock().unwrap();
        let synchronous: i64 = conn
            .query_row("PRAGMA synchronous", [], |row| row.get(0))
            .expect("PRAGMA synchronous must be readable");
        assert_eq!(synchronous, 2, "synchronous must be FULL");
    }

    #[test]
    fn a_corrupt_database_recovers_instead_of_failing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("clinic.db");
        std::fs::write(&path, b"not a database at all, just noise").unwrap();

        let database = open(&path).unwrap();
        assert!(
            database.recovered.is_some(),
            "a corrupt file must be moved aside, not fail the app"
        );
        assert!(database.recovered.as_deref().unwrap().contains(".corrupt-"));
        let moved = dir.path().join(database.recovered.as_deref().unwrap());
        assert!(moved.exists(), "the broken file is kept");
        assert_eq!(
            std::fs::read(&moved).unwrap(),
            b"not a database at all, just noise"
        );
        assert!(database.check_ok);

        let conn = database.conn.lock().unwrap();
        assert_eq!(applied_versions(&conn).unwrap(), vec![1, 2, 3, 5, 6, 7]);
    }

    #[test]
    fn a_healthy_database_reports_no_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("clinic.db");
        let first = open(&path).unwrap();
        drop(first);
        let second = open(&path).unwrap();
        assert!(second.recovered.is_none());
        assert!(second.check_ok);
    }
}
