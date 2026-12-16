use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::sync::Mutex as AsyncMutex;
use tokio_postgres::Client;
use uuid::Uuid;

pub const DEVICE_REVOKED: &str = "device_revoked";

pub const CLINIC_AMBIGUOUS: &str = "clinic_ambiguous";

pub const REQUEST_ID_CONFLICT: &str = "request_id_conflict";

pub const DEFAULT_REVISION_KEEP: usize = 50;

pub fn revision_keep_from_env() -> usize {
    match std::env::var("SYNC_REVISION_KEEP") {
        Ok(raw) if !raw.trim().is_empty() => raw.trim().parse::<usize>().unwrap_or_else(|error| {
            panic!(
                "SYNC_REVISION_KEEP must be a non-negative integer (0 keeps all revisions): {error}"
            )
        }),
        _ => DEFAULT_REVISION_KEEP,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub device_id: String,
    pub name: String,
    pub registered_at: String,
    pub last_seen_at: String,
    pub revoked: bool,
}

#[derive(Debug, Clone)]
pub struct DeviceAuth {
    pub clinic_id: String,
    pub device_id: String,
    pub revoked: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRegistration {
    pub device_id: String,
    pub name: String,
    pub token: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum PushOutcome {
    Accepted {
        version: i64,
        duplicate: bool,
    },
    Conflict {
        version: i64,
    },
    RequestIdConflict {
        version: i64,
    },
    DeviceRevoked,
}

struct ClinicHead {
    version: i64,
    last_request_id: Option<String>,
    last_device_id: Option<String>,
    payload_sha256: Option<String>,
    updated_by: String,
    content: String,
}

#[derive(Debug)]
pub struct PullResult {
    pub clinic_id: Option<String>,
    pub version: i64,
    pub document: Option<Value>,
    pub updated_at: Option<String>,
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn new_device_token() -> String {
    format!("vt_{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut hex = String::with_capacity(64);
    for byte in digest {
        hex.push_str(&format!("{byte:02x}"));
    }
    hex
}

pub fn hash_token(token: &str) -> String {
    sha256_hex(token.as_bytes())
}

fn payload_hash(content: &str) -> String {
    sha256_hex(content.as_bytes())
}

#[derive(Clone)]
pub enum Store {
    Sqlite(Arc<SqliteStore>),
    Postgres(Arc<PostgresStore>),
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, String> {
        Self::open_with_revision_keep(path, revision_keep_from_env())
    }

    pub fn open_with_revision_keep(path: &Path, keep: usize) -> Result<Self, String> {
        Ok(Self::Sqlite(Arc::new(
            SqliteStore::open_with_revision_keep(path, keep)?,
        )))
    }

    pub fn open_in_memory() -> Result<Self, String> {
        Self::open_in_memory_with_revision_keep(revision_keep_from_env())
    }

    pub fn open_in_memory_with_revision_keep(keep: usize) -> Result<Self, String> {
        Ok(Self::Sqlite(Arc::new(
            SqliteStore::open_in_memory_with_revision_keep(keep)?,
        )))
    }

    pub async fn open_postgres(url: &str) -> Result<Self, String> {
        Self::open_postgres_with_revision_keep(url, revision_keep_from_env()).await
    }

    pub async fn open_postgres_with_revision_keep(url: &str, keep: usize) -> Result<Self, String> {
        Ok(Self::Postgres(Arc::new(
            PostgresStore::connect_with_revision_keep(url, keep).await?,
        )))
    }

    pub async fn revision_count(&self, clinic_id: &str) -> Result<i64, String> {
        match self {
            Self::Sqlite(store) => store.revision_count(clinic_id),
            Self::Postgres(store) => store.revision_count(clinic_id).await,
        }
    }

    pub async fn push(
        &self,
        clinic_id: &str,
        device_id: &str,
        device_name: &str,
        base_version: i64,
        request_id: &str,
        document: &Value,
    ) -> Result<PushOutcome, String> {
        match self {
            Self::Sqlite(store) => store.push(
                clinic_id,
                device_id,
                device_name,
                base_version,
                request_id,
                document,
            ),
            Self::Postgres(store) => {
                store
                    .push(
                        clinic_id,
                        device_id,
                        device_name,
                        base_version,
                        request_id,
                        document,
                    )
                    .await
            }
        }
    }

    pub async fn pull(&self, clinic_id: &str, since: i64) -> Result<PullResult, String> {
        match self {
            Self::Sqlite(store) => store.pull(clinic_id, since),
            Self::Postgres(store) => store.pull(clinic_id, since).await,
        }
    }

    pub async fn pull_any(&self, since: i64) -> Result<PullResult, String> {
        match self {
            Self::Sqlite(store) => store.pull_any(since),
            Self::Postgres(store) => store.pull_any(since).await,
        }
    }

    pub async fn devices(&self, clinic_id: &str) -> Result<Vec<Device>, String> {
        match self {
            Self::Sqlite(store) => store.devices(clinic_id),
            Self::Postgres(store) => store.devices(clinic_id).await,
        }
    }

    pub async fn revoke_device(&self, clinic_id: &str, device_id: &str) -> Result<bool, String> {
        match self {
            Self::Sqlite(store) => store.revoke_device(clinic_id, device_id),
            Self::Postgres(store) => store.revoke_device(clinic_id, device_id).await,
        }
    }

    pub async fn register_device(
        &self,
        clinic_id: &str,
        device_id: &str,
        name: &str,
    ) -> Result<DeviceRegistration, String> {
        match self {
            Self::Sqlite(store) => store.register_device(clinic_id, device_id, name),
            Self::Postgres(store) => store.register_device(clinic_id, device_id, name).await,
        }
    }

    pub async fn device_by_token(&self, token_hash: &str) -> Result<Option<DeviceAuth>, String> {
        match self {
            Self::Sqlite(store) => store.device_by_token(token_hash),
            Self::Postgres(store) => store.device_by_token(token_hash).await,
        }
    }
}

pub struct SqliteStore {
    conn: Mutex<Connection>,
    revision_keep: usize,
}

impl SqliteStore {
    pub fn open(path: &Path) -> Result<Self, String> {
        Self::open_with_revision_keep(path, revision_keep_from_env())
    }

    pub fn open_with_revision_keep(path: &Path, keep: usize) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|error| error.to_string())?;
        let store = Self {
            conn: Mutex::new(conn),
            revision_keep: keep,
        };
        store.migrate()?;
        Ok(store)
    }

    pub fn open_in_memory() -> Result<Self, String> {
        Self::open_in_memory_with_revision_keep(revision_keep_from_env())
    }

    pub fn open_in_memory_with_revision_keep(keep: usize) -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|error| error.to_string())?;
        let store = Self {
            conn: Mutex::new(conn),
            revision_keep: keep,
        };
        store.migrate()?;
        Ok(store)
    }

    fn lock(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.conn.lock().map_err(|error| error.to_string())
    }

    fn has_column(conn: &Connection, table: &str, column: &str) -> Result<bool, String> {
        let mut statement = conn
            .prepare(&format!("PRAGMA table_info({table})"))
            .map_err(|error| error.to_string())?;
        let columns = statement
            .query_map([], |row| row.get::<_, String>(1))
            .map_err(|error| error.to_string())?;
        Ok(columns
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|error| error.to_string())?
            .iter()
            .any(|existing| existing == column))
    }

    fn prune_revisions(conn: &Connection, clinic_id: &str, keep: usize) -> Result<(), String> {
        if keep == 0 {
            return Ok(());
        }
        conn.execute(
            "DELETE FROM revisions
             WHERE clinic_id = ?1
               AND version NOT IN (
                   SELECT version FROM revisions
                   WHERE clinic_id = ?1 ORDER BY version DESC LIMIT ?2
               )",
            params![clinic_id, keep as i64],
        )
        .map_err(|error| error.to_string())?;
        Ok(())
    }

    fn migrate(&self) -> Result<(), String> {
        let conn = self.lock()?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;
             CREATE TABLE IF NOT EXISTS clinics (
                 id              TEXT PRIMARY KEY,
                 version         INTEGER NOT NULL,
                 content         TEXT NOT NULL,
                 updated_at      TEXT NOT NULL,
                 updated_by      TEXT NOT NULL,
                 last_request_id TEXT,
                 last_device_id  TEXT,
                 payload_sha256  TEXT
             );
             CREATE TABLE IF NOT EXISTS devices (
                 clinic_id     TEXT NOT NULL,
                 device_id     TEXT NOT NULL,
                 name          TEXT NOT NULL,
                 registered_at TEXT NOT NULL,
                 last_seen_at  TEXT NOT NULL,
                 revoked       INTEGER NOT NULL DEFAULT 0,
                 token_hash    TEXT,
                 PRIMARY KEY (clinic_id, device_id)
             );
             CREATE TABLE IF NOT EXISTS revisions (
                 clinic_id  TEXT NOT NULL,
                 version    INTEGER NOT NULL,
                 content    TEXT NOT NULL,
                 device_id  TEXT NOT NULL,
                 created_at TEXT NOT NULL,
                 PRIMARY KEY (clinic_id, version)
             );",
        )
        .map_err(|error| error.to_string())?;
        if !Self::has_column(&conn, "devices", "token_hash")? {
            conn.execute_batch("ALTER TABLE devices ADD COLUMN token_hash TEXT")
                .map_err(|error| error.to_string())?;
        }
        if !Self::has_column(&conn, "clinics", "last_device_id")? {
            conn.execute_batch("ALTER TABLE clinics ADD COLUMN last_device_id TEXT")
                .map_err(|error| error.to_string())?;
        }
        if !Self::has_column(&conn, "clinics", "payload_sha256")? {
            conn.execute_batch("ALTER TABLE clinics ADD COLUMN payload_sha256 TEXT")
                .map_err(|error| error.to_string())?;
        }
        conn.execute_batch(
            "CREATE UNIQUE INDEX IF NOT EXISTS devices_token_hash
             ON devices (token_hash) WHERE token_hash IS NOT NULL",
        )
        .map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn push(
        &self,
        clinic_id: &str,
        device_id: &str,
        device_name: &str,
        base_version: i64,
        request_id: &str,
        document: &Value,
    ) -> Result<PushOutcome, String> {
        let mut conn = self.lock()?;
        let tx = conn.transaction().map_err(|error| error.to_string())?;
        let stamp = now();

        let existing_device: Option<(i64, String)> = tx
            .query_row(
                "SELECT revoked, name FROM devices WHERE clinic_id = ?1 AND device_id = ?2",
                params![clinic_id, device_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        match existing_device {
            Some((revoked, _)) if revoked != 0 => return Ok(PushOutcome::DeviceRevoked),
            Some(_) => {
                tx.execute(
                    "UPDATE devices SET last_seen_at = ?1, name = ?2
                     WHERE clinic_id = ?3 AND device_id = ?4",
                    params![stamp, device_name, clinic_id, device_id],
                )
                .map_err(|error| error.to_string())?;
            }
            None => {
                tx.execute(
                    "INSERT INTO devices (clinic_id, device_id, name, registered_at, last_seen_at, revoked)
                     VALUES (?1, ?2, ?3, ?4, ?4, 0)",
                    params![clinic_id, device_id, device_name, stamp],
                )
                .map_err(|error| error.to_string())?;
            }
        }

        let content = serde_json::to_string(document).map_err(|error| error.to_string())?;
        let incoming_hash = payload_hash(&content);
        let existing: Option<ClinicHead> = tx
            .query_row(
                "SELECT version, last_request_id, last_device_id, payload_sha256, updated_by, content
                 FROM clinics WHERE id = ?1",
                params![clinic_id],
                |row| {
                    Ok(ClinicHead {
                        version: row.get(0)?,
                        last_request_id: row.get(1)?,
                        last_device_id: row.get(2)?,
                        payload_sha256: row.get(3)?,
                        updated_by: row.get(4)?,
                        content: row.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(|error| error.to_string())?;

        let outcome = match existing {
            Some(ClinicHead {
                version,
                last_request_id,
                last_device_id,
                payload_sha256: last_payload_sha256,
                updated_by,
                content: stored_content,
            }) => {
                if last_request_id.as_deref() == Some(request_id) {
                    let last_device = last_device_id.as_deref().unwrap_or(&updated_by);
                    let computed_hash;
                    let last_hash = match &last_payload_sha256 {
                        Some(hash) => hash.as_str(),
                        None => {
                            computed_hash = payload_hash(&stored_content);
                            &computed_hash
                        }
                    };
                    if last_device == device_id && last_hash == incoming_hash {
                        PushOutcome::Accepted {
                            version,
                            duplicate: true,
                        }
                    } else {
                        PushOutcome::RequestIdConflict { version }
                    }
                } else if base_version != version {
                    PushOutcome::Conflict { version }
                } else {
                    let next = version + 1;
                    tx.execute(
                        "UPDATE clinics
                         SET version = ?1, content = ?2, updated_at = ?3, updated_by = ?4,
                             last_request_id = ?5, last_device_id = ?6, payload_sha256 = ?7
                         WHERE id = ?8",
                        params![
                            next,
                            content,
                            stamp,
                            device_id,
                            request_id,
                            device_id,
                            incoming_hash,
                            clinic_id
                        ],
                    )
                    .map_err(|error| error.to_string())?;
                    tx.execute(
                        "INSERT INTO revisions (clinic_id, version, content, device_id, created_at)
                         VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![clinic_id, next, content, device_id, stamp],
                    )
                    .map_err(|error| error.to_string())?;
                    Self::prune_revisions(&tx, clinic_id, self.revision_keep)?;
                    PushOutcome::Accepted {
                        version: next,
                        duplicate: false,
                    }
                }
            }
            None => {
                if base_version != 0 {
                    PushOutcome::Conflict { version: 0 }
                } else {
                    tx.execute(
                        "INSERT INTO clinics
                             (id, version, content, updated_at, updated_by, last_request_id, last_device_id, payload_sha256)
                         VALUES (?1, 1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![
                            clinic_id,
                            content,
                            stamp,
                            device_id,
                            request_id,
                            device_id,
                            incoming_hash
                        ],
                    )
                    .map_err(|error| error.to_string())?;
                    tx.execute(
                        "INSERT INTO revisions (clinic_id, version, content, device_id, created_at)
                         VALUES (?1, 1, ?2, ?3, ?4)",
                        params![clinic_id, content, device_id, stamp],
                    )
                    .map_err(|error| error.to_string())?;
                    Self::prune_revisions(&tx, clinic_id, self.revision_keep)?;
                    PushOutcome::Accepted {
                        version: 1,
                        duplicate: false,
                    }
                }
            }
        };
        tx.commit().map_err(|error| error.to_string())?;
        Ok(outcome)
    }

    fn read_pull(conn: &Connection, clinic_id: &str, since: i64) -> Result<PullResult, String> {
        let row: Option<(i64, String, String)> = conn
            .query_row(
                "SELECT version, content, updated_at FROM clinics WHERE id = ?1",
                params![clinic_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        match row {
            None => Ok(PullResult {
                clinic_id: Some(clinic_id.to_string()),
                version: 0,
                document: None,
                updated_at: None,
            }),
            Some((version, content, updated_at)) if version > since => {
                let document = serde_json::from_str(&content).map_err(|error| error.to_string())?;
                Ok(PullResult {
                    clinic_id: Some(clinic_id.to_string()),
                    version,
                    document: Some(document),
                    updated_at: Some(updated_at),
                })
            }
            Some((version, _, updated_at)) => Ok(PullResult {
                clinic_id: Some(clinic_id.to_string()),
                version,
                document: None,
                updated_at: Some(updated_at),
            }),
        }
    }

    pub fn pull(&self, clinic_id: &str, since: i64) -> Result<PullResult, String> {
        let conn = self.lock()?;
        Self::read_pull(&conn, clinic_id, since)
    }

    pub fn pull_any(&self, since: i64) -> Result<PullResult, String> {
        let conn = self.lock()?;
        let ids: Vec<String> = {
            let mut statement = conn
                .prepare("SELECT id FROM clinics ORDER BY id LIMIT 2")
                .map_err(|error| error.to_string())?;
            let rows = statement
                .query_map([], |row| row.get(0))
                .map_err(|error| error.to_string())?;
            rows.collect::<rusqlite::Result<Vec<_>>>()
                .map_err(|error| error.to_string())?
        };
        match ids.len() {
            0 => Ok(PullResult {
                clinic_id: None,
                version: 0,
                document: None,
                updated_at: None,
            }),
            1 => Self::read_pull(&conn, &ids[0], since),
            _ => Err(CLINIC_AMBIGUOUS.to_string()),
        }
    }

    pub fn revision_count(&self, clinic_id: &str) -> Result<i64, String> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT COUNT(*) FROM revisions WHERE clinic_id = ?1",
            params![clinic_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())
    }

    pub fn devices(&self, clinic_id: &str) -> Result<Vec<Device>, String> {
        let conn = self.lock()?;
        let mut statement = conn
            .prepare(
                "SELECT device_id, name, registered_at, last_seen_at, revoked
                 FROM devices WHERE clinic_id = ?1 ORDER BY registered_at",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params![clinic_id], |row| {
                Ok(Device {
                    device_id: row.get(0)?,
                    name: row.get(1)?,
                    registered_at: row.get(2)?,
                    last_seen_at: row.get(3)?,
                    revoked: row.get::<_, i64>(4)? != 0,
                })
            })
            .map_err(|error| error.to_string())?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|error| error.to_string())
    }

    pub fn revoke_device(&self, clinic_id: &str, device_id: &str) -> Result<bool, String> {
        let conn = self.lock()?;
        let changed = conn
            .execute(
                "UPDATE devices SET revoked = 1 WHERE clinic_id = ?1 AND device_id = ?2",
                params![clinic_id, device_id],
            )
            .map_err(|error| error.to_string())?;
        Ok(changed > 0)
    }

    pub fn register_device(
        &self,
        clinic_id: &str,
        device_id: &str,
        name: &str,
    ) -> Result<DeviceRegistration, String> {
        let token = new_device_token();
        let token_hash = hash_token(&token);
        let conn = self.lock()?;
        let stamp = now();
        let existing: Option<i64> = conn
            .query_row(
                "SELECT revoked FROM devices WHERE clinic_id = ?1 AND device_id = ?2",
                params![clinic_id, device_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        match existing {
            Some(revoked) if revoked != 0 => return Err(DEVICE_REVOKED.to_string()),
            Some(_) => {
                conn.execute(
                    "UPDATE devices SET name = ?1, token_hash = ?2
                     WHERE clinic_id = ?3 AND device_id = ?4",
                    params![name, token_hash, clinic_id, device_id],
                )
                .map_err(|error| error.to_string())?;
            }
            None => {
                conn.execute(
                    "INSERT INTO devices
                        (clinic_id, device_id, name, registered_at, last_seen_at, revoked, token_hash)
                     VALUES (?1, ?2, ?3, ?4, ?4, 0, ?5)",
                    params![clinic_id, device_id, name, stamp, token_hash],
                )
                .map_err(|error| error.to_string())?;
            }
        }
        Ok(DeviceRegistration {
            device_id: device_id.to_string(),
            name: name.to_string(),
            token,
        })
    }

    pub fn device_by_token(&self, token_hash: &str) -> Result<Option<DeviceAuth>, String> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT clinic_id, device_id, revoked FROM devices WHERE token_hash = ?1",
            params![token_hash],
            |row| {
                Ok(DeviceAuth {
                    clinic_id: row.get(0)?,
                    device_id: row.get(1)?,
                    revoked: row.get::<_, i64>(2)? != 0,
                })
            },
        )
        .optional()
        .map_err(|error| error.to_string())
    }
}

pub struct PostgresStore {
    client: AsyncMutex<Client>,
    revision_keep: usize,
}

impl PostgresStore {
    pub async fn connect(url: &str) -> Result<Self, String> {
        Self::connect_with_revision_keep(url, revision_keep_from_env()).await
    }

    pub async fn connect_with_revision_keep(url: &str, keep: usize) -> Result<Self, String> {
        let (client, connection) = tokio_postgres::connect(url, tokio_postgres::NoTls)
            .await
            .map_err(|error| error.to_string())?;
        tokio::spawn(async move {
            if let Err(error) = connection.await {
                tracing::error!("sync store connection error: {error}");
            }
        });
        let store = Self {
            client: AsyncMutex::new(client),
            revision_keep: keep,
        };
        store.migrate().await?;
        Ok(store)
    }

    async fn migrate(&self) -> Result<(), String> {
        let mut client = self.client.lock().await;
        let tx = client
            .transaction()
            .await
            .map_err(|error| error.to_string())?;
        tx.query_one("SELECT pg_advisory_xact_lock(727411::bigint)", &[])
            .await
            .map_err(|error| error.to_string())?;
        tx.batch_execute(
            "CREATE TABLE IF NOT EXISTS clinics (
                     id              TEXT PRIMARY KEY,
                     version         BIGINT NOT NULL,
                     content         TEXT NOT NULL,
                     updated_at      TEXT NOT NULL,
                     updated_by      TEXT NOT NULL,
                     last_request_id TEXT,
                     last_device_id  TEXT,
                     payload_sha256  TEXT
                 );
                 CREATE TABLE IF NOT EXISTS devices (
                     clinic_id     TEXT NOT NULL,
                     device_id     TEXT NOT NULL,
                     name          TEXT NOT NULL,
                     registered_at TEXT NOT NULL,
                     last_seen_at  TEXT NOT NULL,
                     revoked       BOOLEAN NOT NULL DEFAULT FALSE,
                     token_hash    TEXT,
                     PRIMARY KEY (clinic_id, device_id)
                 );
                 CREATE TABLE IF NOT EXISTS revisions (
                     clinic_id  TEXT NOT NULL,
                     version    BIGINT NOT NULL,
                     content    TEXT NOT NULL,
                     device_id  TEXT NOT NULL,
                     created_at TEXT NOT NULL,
                     PRIMARY KEY (clinic_id, version)
                 );
                 ALTER TABLE devices ADD COLUMN IF NOT EXISTS token_hash TEXT;
                 ALTER TABLE clinics ADD COLUMN IF NOT EXISTS last_device_id TEXT;
                 ALTER TABLE clinics ADD COLUMN IF NOT EXISTS payload_sha256 TEXT;
                 CREATE UNIQUE INDEX IF NOT EXISTS devices_token_hash
                     ON devices (token_hash) WHERE token_hash IS NOT NULL;",
        )
        .await
        .map_err(|error| error.to_string())?;
        tx.commit().await.map_err(|error| error.to_string())
    }

    async fn prune_revisions(
        tx: &tokio_postgres::Transaction<'_>,
        clinic_id: &str,
        keep: usize,
    ) -> Result<(), String> {
        if keep == 0 {
            return Ok(());
        }
        tx.execute(
            "DELETE FROM revisions
             WHERE clinic_id = $1
               AND version NOT IN (
                   SELECT version FROM revisions
                   WHERE clinic_id = $1 ORDER BY version DESC LIMIT $2
               )",
            &[&clinic_id, &(keep as i64)],
        )
        .await
        .map_err(|error| error.to_string())?;
        Ok(())
    }

    pub async fn push(
        &self,
        clinic_id: &str,
        device_id: &str,
        device_name: &str,
        base_version: i64,
        request_id: &str,
        document: &Value,
    ) -> Result<PushOutcome, String> {
        let mut guard = self.client.lock().await;
        let tx = guard
            .transaction()
            .await
            .map_err(|error| error.to_string())?;
        let stamp = now();

        let existing_device = tx
            .query_opt(
                "SELECT revoked, name FROM devices WHERE clinic_id = $1 AND device_id = $2",
                &[&clinic_id, &device_id],
            )
            .await
            .map_err(|error| error.to_string())?;
        match existing_device {
            Some(row) if row.get::<_, bool>(0) => return Ok(PushOutcome::DeviceRevoked),
            Some(_) => {
                tx.execute(
                    "UPDATE devices SET last_seen_at = $1, name = $2
                     WHERE clinic_id = $3 AND device_id = $4",
                    &[&stamp, &device_name, &clinic_id, &device_id],
                )
                .await
                .map_err(|error| error.to_string())?;
            }
            None => {
                tx.execute(
                    "INSERT INTO devices (clinic_id, device_id, name, registered_at, last_seen_at, revoked)
                     VALUES ($1, $2, $3, $4, $4, FALSE)",
                    &[&clinic_id, &device_id, &device_name, &stamp],
                )
                .await
                .map_err(|error| error.to_string())?;
            }
        }

        let content = serde_json::to_string(document).map_err(|error| error.to_string())?;
        let incoming_hash = payload_hash(&content);
        let existing = tx
            .query_opt(
                "SELECT version, last_request_id, last_device_id, payload_sha256, updated_by, content
                 FROM clinics WHERE id = $1",
                &[&clinic_id],
            )
            .await
            .map_err(|error| error.to_string())?;

        let outcome = match existing {
            Some(row) => {
                let version: i64 = row.get(0);
                let last_request_id: Option<String> = row.get(1);
                let last_device_id: Option<String> = row.get(2);
                let last_payload_sha256: Option<String> = row.get(3);
                let updated_by: String = row.get(4);
                let stored_content: String = row.get(5);
                if last_request_id.as_deref() == Some(request_id) {
                    let last_device = last_device_id.as_deref().unwrap_or(&updated_by);
                    let computed_hash;
                    let last_hash = match &last_payload_sha256 {
                        Some(hash) => hash.as_str(),
                        None => {
                            computed_hash = payload_hash(&stored_content);
                            &computed_hash
                        }
                    };
                    if last_device == device_id && last_hash == incoming_hash {
                        PushOutcome::Accepted {
                            version,
                            duplicate: true,
                        }
                    } else {
                        PushOutcome::RequestIdConflict { version }
                    }
                } else if base_version != version {
                    PushOutcome::Conflict { version }
                } else {
                    let next = version + 1;
                    tx.execute(
                        "UPDATE clinics
                         SET version = $1, content = $2, updated_at = $3, updated_by = $4,
                             last_request_id = $5, last_device_id = $6, payload_sha256 = $7
                         WHERE id = $8",
                        &[
                            &next,
                            &content,
                            &stamp,
                            &device_id,
                            &request_id,
                            &device_id,
                            &incoming_hash,
                            &clinic_id,
                        ],
                    )
                    .await
                    .map_err(|error| error.to_string())?;
                    tx.execute(
                        "INSERT INTO revisions (clinic_id, version, content, device_id, created_at)
                         VALUES ($1, $2, $3, $4, $5)",
                        &[&clinic_id, &next, &content, &device_id, &stamp],
                    )
                    .await
                    .map_err(|error| error.to_string())?;
                    Self::prune_revisions(&tx, clinic_id, self.revision_keep).await?;
                    PushOutcome::Accepted {
                        version: next,
                        duplicate: false,
                    }
                }
            }
            None => {
                if base_version != 0 {
                    PushOutcome::Conflict { version: 0 }
                } else {
                    tx.execute(
                        "INSERT INTO clinics
                             (id, version, content, updated_at, updated_by, last_request_id, last_device_id, payload_sha256)
                         VALUES ($1, 1, $2, $3, $4, $5, $6, $7)",
                        &[
                            &clinic_id,
                            &content,
                            &stamp,
                            &device_id,
                            &request_id,
                            &device_id,
                            &incoming_hash,
                        ],
                    )
                    .await
                    .map_err(|error| error.to_string())?;
                    tx.execute(
                        "INSERT INTO revisions (clinic_id, version, content, device_id, created_at)
                         VALUES ($1, 1, $2, $3, $4)",
                        &[&clinic_id, &content, &device_id, &stamp],
                    )
                    .await
                    .map_err(|error| error.to_string())?;
                    Self::prune_revisions(&tx, clinic_id, self.revision_keep).await?;
                    PushOutcome::Accepted {
                        version: 1,
                        duplicate: false,
                    }
                }
            }
        };
        tx.commit().await.map_err(|error| error.to_string())?;
        Ok(outcome)
    }

    async fn read_pull(client: &Client, clinic_id: &str, since: i64) -> Result<PullResult, String> {
        let row = client
            .query_opt(
                "SELECT version, content, updated_at FROM clinics WHERE id = $1",
                &[&clinic_id],
            )
            .await
            .map_err(|error| error.to_string())?;
        match row {
            None => Ok(PullResult {
                clinic_id: Some(clinic_id.to_string()),
                version: 0,
                document: None,
                updated_at: None,
            }),
            Some(row) => {
                let version: i64 = row.get(0);
                let content: String = row.get(1);
                let updated_at: String = row.get(2);
                if version > since {
                    let document =
                        serde_json::from_str(&content).map_err(|error| error.to_string())?;
                    Ok(PullResult {
                        clinic_id: Some(clinic_id.to_string()),
                        version,
                        document: Some(document),
                        updated_at: Some(updated_at),
                    })
                } else {
                    Ok(PullResult {
                        clinic_id: Some(clinic_id.to_string()),
                        version,
                        document: None,
                        updated_at: Some(updated_at),
                    })
                }
            }
        }
    }

    pub async fn pull(&self, clinic_id: &str, since: i64) -> Result<PullResult, String> {
        let client = self.client.lock().await;
        Self::read_pull(&client, clinic_id, since).await
    }

    pub async fn pull_any(&self, since: i64) -> Result<PullResult, String> {
        let client = self.client.lock().await;
        let rows = client
            .query("SELECT id FROM clinics ORDER BY id LIMIT 2", &[])
            .await
            .map_err(|error| error.to_string())?;
        match rows.len() {
            0 => Ok(PullResult {
                clinic_id: None,
                version: 0,
                document: None,
                updated_at: None,
            }),
            1 => {
                let clinic_id: String = rows[0].get(0);
                Self::read_pull(&client, &clinic_id, since).await
            }
            _ => Err(CLINIC_AMBIGUOUS.to_string()),
        }
    }

    pub async fn revision_count(&self, clinic_id: &str) -> Result<i64, String> {
        let client = self.client.lock().await;
        let row = client
            .query_one(
                "SELECT COUNT(*) FROM revisions WHERE clinic_id = $1",
                &[&clinic_id],
            )
            .await
            .map_err(|error| error.to_string())?;
        Ok(row.get(0))
    }

    pub async fn devices(&self, clinic_id: &str) -> Result<Vec<Device>, String> {
        let client = self.client.lock().await;
        let rows = client
            .query(
                "SELECT device_id, name, registered_at, last_seen_at, revoked
                 FROM devices WHERE clinic_id = $1 ORDER BY registered_at",
                &[&clinic_id],
            )
            .await
            .map_err(|error| error.to_string())?;
        Ok(rows
            .into_iter()
            .map(|row| Device {
                device_id: row.get(0),
                name: row.get(1),
                registered_at: row.get(2),
                last_seen_at: row.get(3),
                revoked: row.get(4),
            })
            .collect())
    }

    pub async fn revoke_device(&self, clinic_id: &str, device_id: &str) -> Result<bool, String> {
        let client = self.client.lock().await;
        let changed = client
            .execute(
                "UPDATE devices SET revoked = TRUE WHERE clinic_id = $1 AND device_id = $2",
                &[&clinic_id, &device_id],
            )
            .await
            .map_err(|error| error.to_string())?;
        Ok(changed > 0)
    }

    pub async fn register_device(
        &self,
        clinic_id: &str,
        device_id: &str,
        name: &str,
    ) -> Result<DeviceRegistration, String> {
        let token = new_device_token();
        let token_hash = hash_token(&token);
        let client = self.client.lock().await;
        let stamp = now();
        let existing = client
            .query_opt(
                "SELECT revoked FROM devices WHERE clinic_id = $1 AND device_id = $2",
                &[&clinic_id, &device_id],
            )
            .await
            .map_err(|error| error.to_string())?;
        match existing {
            Some(row) if row.get::<_, bool>(0) => return Err(DEVICE_REVOKED.to_string()),
            Some(_) => {
                client
                    .execute(
                        "UPDATE devices SET name = $1, token_hash = $2
                         WHERE clinic_id = $3 AND device_id = $4",
                        &[&name, &token_hash, &clinic_id, &device_id],
                    )
                    .await
                    .map_err(|error| error.to_string())?;
            }
            None => {
                client
                    .execute(
                        "INSERT INTO devices
                            (clinic_id, device_id, name, registered_at, last_seen_at, revoked, token_hash)
                         VALUES ($1, $2, $3, $4, $4, FALSE, $5)",
                        &[&clinic_id, &device_id, &name, &stamp, &token_hash],
                    )
                    .await
                    .map_err(|error| error.to_string())?;
            }
        }
        Ok(DeviceRegistration {
            device_id: device_id.to_string(),
            name: name.to_string(),
            token,
        })
    }

    pub async fn device_by_token(&self, token_hash: &str) -> Result<Option<DeviceAuth>, String> {
        let client = self.client.lock().await;
        let row = client
            .query_opt(
                "SELECT clinic_id, device_id, revoked FROM devices WHERE token_hash = $1",
                &[&token_hash],
            )
            .await
            .map_err(|error| error.to_string())?;
        Ok(row.map(|row| DeviceAuth {
            clinic_id: row.get(0),
            device_id: row.get(1),
            revoked: row.get(2),
        }))
    }
}
