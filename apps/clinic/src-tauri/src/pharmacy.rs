use serde_json::Value;
use std::sync::OnceLock;

use crate::db::{self, Db};

fn lock(db: &Db) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, String> {
    db.conn.lock().map_err(|e| e.to_string())
}

/// The canonical pharmacy document. The TS `isPharmacyState` and this
/// validator both derive their collection lists from its top-level arrays, so
/// a collection can never exist in one language and not the other
/// (AGENT.md rule 6; `pharmacy` is required separately on every side).
const FIXTURE_DOCUMENT: &str = include_str!("../../../../fixtures/pharmacy-document.json");

/// The fixture's collection keys (its top-level arrays), sorted.
pub fn collections() -> &'static [String] {
    static COLLECTIONS: OnceLock<Vec<String>> = OnceLock::new();
    COLLECTIONS.get_or_init(|| {
        let value: Value = serde_json::from_str(FIXTURE_DOCUMENT)
            .expect("fixtures/pharmacy-document.json must parse");
        let mut keys: Vec<String> = value
            .as_object()
            .expect("fixtures/pharmacy-document.json must be an object")
            .iter()
            .filter(|(_, collection)| collection.is_array())
            .map(|(key, _)| key.clone())
            .collect();
        keys.sort();
        keys
    })
}

/// Structural guard mirroring the frontend `isPharmacyState`: the document
/// must carry `pharmacy` and every collection the fixture carries.
pub fn validate_state(state: &Value) -> Result<(), String> {
    let obj = state
        .as_object()
        .ok_or_else(|| "state must be a JSON object".to_string())?;
    for key in collections() {
        let value = obj
            .get(key)
            .ok_or_else(|| format!("state.{key} is required"))?;
        if !value.is_array() {
            return Err(format!("state.{key} must be an array"));
        }
    }
    if !obj.contains_key("pharmacy") {
        return Err("state.pharmacy is required".to_string());
    }
    Ok(())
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
