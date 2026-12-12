use serde_json::Value;

use crate::db::{self, Db};

fn lock(db: &Db) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, String> {
    db.conn.lock().map_err(|e| e.to_string())
}

/// The fixture's collection keys, derived by the shared domain crate
/// (`vetcare_domain::pharmacy_document_collections`) from the single-source fixture — no local
/// copy of the derivation (Milestone 1 dedup).
pub fn collections() -> &'static [String] {
    vetcare_domain::pharmacy_document_collections()
}

/// Structural guard mirroring the frontend `isClinicState` /
/// `isPharmacyState`: delegates to the domain validator (wording keeps
/// the storage `state.*` prefix callers expect).
pub fn validate_state(state: &Value) -> Result<(), String> {
    vetcare_domain::validate_pharmacy_document(state)
        .map_err(|error| error.replacen("document", "state", 1))
}

pub fn state_load(db: &Db) -> Result<Value, String> {
    let conn = lock(db)?;
    match conn.query_row(
        "SELECT content FROM pharmacy_state WHERE id = 1",
        [],
        |row| row.get::<_, String>(0),
    ) {
        Ok(content) => serde_json::from_str(&content).map_err(|e| e.to_string()),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(Value::Null),
        Err(e) => Err(e.to_string()),
    }
}

pub fn state_save(db: &Db, state: &Value) -> Result<(), String> {
    validate_state(state)?;
    let content = serde_json::to_string(state).map_err(|e| e.to_string())?;
    let mut conn = lock(db)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO pharmacy_state (id, content, updated_at) VALUES (1, ?1, ?2)
         ON CONFLICT(id) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
        rusqlite::params![content, db::utc_now()],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
}
