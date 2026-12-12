//! The storage engine every native shell drives (ADR-0034): opens the
//! on-device store once (SQLite document + photo files + daily snapshot)
//! and exposes the document, attachment, and backup operations as plain
//! functions over JSON values. The FFI/WASM bridges and the Linux app are
//! thin adapters over this type; the legacy Tauri shell calls the same
//! modules directly until Phase 1.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::{
    backup, clinic, db, pharmacy,
    photos::{self, PhotoStore},
};

/// An opened local store. `Db` and `PhotoStore` (re-exported below from
/// their modules) are the two handles the Tauri shell used to own.
pub struct Engine {
    database: db::Db,
    photo_store: PhotoStore,
}

impl Engine {
    /// Opens (creating/migrating if needed) the store under `data_dir`:
    /// `clinic.db` plus `photos/` beside it, and takes today's snapshot.
    pub fn open(data_dir: &Path) -> Result<Engine, String> {
        let database = db::open(&data_dir.join("clinic.db")).map_err(|e| e.to_string())?;
        let photo_store = photos::init(data_dir)?;
        if let Err(error) = backup::create_daily_snapshot(&database, &photo_store) {
            eprintln!("snapshot skipped: {error}");
        }
        Ok(Engine {
            database,
            photo_store,
        })
    }

    /// In-memory store for tests and shells that manage their own files.
    pub fn open_in_memory() -> Result<Engine, String> {
        let database = db::open_in_memory().map_err(|e| e.to_string())?;
        let dir = std::env::temp_dir().join(format!("vetcare-photos-{}", uuid::Uuid::new_v4()));
        let photo_store = photos::init(&dir)?;
        Ok(Engine {
            database,
            photo_store,
        })
    }

    pub fn data_dir(&self) -> PathBuf {
        photos::dir(&self.photo_store)
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_default()
    }

    pub fn load_clinic_document(&self) -> Result<Option<Value>, String> {
        let document = clinic::state_load(&self.database)?;
        Ok(if document.is_null() {
            None
        } else {
            Some(document)
        })
    }

    pub fn save_clinic_document(&self, document: &Value) -> Result<(), String> {
        clinic::state_save(&self.database, document)
    }

    /// Applies one clinic action (see `vetcare_domain::actions`): loads
    /// the stored document, applies the rule in the core, saves, and
    /// returns `{document, result}` — the reviewed target shape where
    /// apps send intents and the core owns the transition.
    pub fn apply_clinic_action(&self, action: &Value) -> Result<Value, String> {
        let document = self.load_clinic_document()?.ok_or_else(|| {
            "no_clinic_document: no clinic has been created on this device yet".to_string()
        })?;
        let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let applied = vetcare_domain::actions::apply_clinic_action(&document, action, &now)?;
        let new_document = applied
            .get("document")
            .cloned()
            .ok_or_else(|| "internal_error: action produced no document".to_string())?;
        clinic::state_save(&self.database, &new_document)?;
        Ok(applied)
    }

    /// Applies one pharmacy action in the core (see
    /// `vetcare_domain::actions::apply_pharmacy_action`): load → apply →
    /// save → return `{document, result}`.
    pub fn apply_pharmacy_action(&self, action: &Value) -> Result<Value, String> {
        let document = self.load_pharmacy_document()?.ok_or_else(|| {
            "no_pharmacy_document: no pharmacy has been created on this device yet".to_string()
        })?;
        let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let applied = vetcare_domain::actions::apply_pharmacy_action(&document, action, &now)?;
        let new_document = applied
            .get("document")
            .cloned()
            .ok_or_else(|| "internal_error: action produced no document".to_string())?;
        pharmacy::state_save(&self.database, &new_document)?;
        Ok(applied)
    }

    pub fn load_pharmacy_document(&self) -> Result<Option<Value>, String> {
        let document = pharmacy::state_load(&self.database)?;
        Ok(if document.is_null() {
            None
        } else {
            Some(document)
        })
    }

    pub fn save_pharmacy_document(&self, document: &Value) -> Result<(), String> {
        pharmacy::state_save(&self.database, document)
    }

    pub fn save_photo(&self, id: &str, data_url: &str) -> Result<String, String> {
        photos::save(&self.photo_store, id, data_url)
    }

    pub fn load_photo(&self, key: &str) -> Result<String, String> {
        photos::load(&self.photo_store, key)
    }

    pub fn delete_photo(&self, key: &str) -> Result<(), String> {
        photos::delete(&self.photo_store, key)
    }

    pub fn missing_photos(&self, document: &Value) -> Vec<String> {
        photos::missing_files(document, &self.photo_store)
    }

    /// Database health for Settings → Data (`quick_check` + recovery note).
    pub fn database_status(&self) -> Value {
        json!({ "ok": self.database.check_ok, "recoveredFrom": self.database.recovered })
    }

    pub fn backup_create(&self, document: &Value, path: &Path) -> Result<Value, String> {
        let manifest = backup::create(document, &self.photo_store, path)?;
        serde_json::to_value(manifest).map_err(|e| e.to_string())
    }

    pub fn backup_inspect(&self, path: &Path) -> Result<Value, String> {
        let manifest = backup::inspect(path)?;
        serde_json::to_value(manifest).map_err(|e| e.to_string())
    }

    pub fn backup_restore(&self, path: &Path) -> Result<Value, String> {
        let outcome = backup::restore(&self.database, &self.photo_store, path)?;
        serde_json::to_value(outcome).map_err(|e| e.to_string())
    }

    pub fn snapshots(&self) -> Result<Value, String> {
        let snapshots = backup::list_snapshots(&self.photo_store)?;
        serde_json::to_value(snapshots).map_err(|e| e.to_string())
    }
}
