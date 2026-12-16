//! The storage engine every native shell drives (ADR-0034): opens the
//! on-device store once (SQLite document + photo files + daily snapshot)
//! and exposes the document, attachment, and backup operations as plain
//! functions over JSON values. The FFI/WASM bridges and the Linux app are
//! thin adapters over this type; the legacy Tauri shell calls the same
//! modules directly until Phase 1.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use vetcare_domain::{DomainError, DomainResult};

use crate::{
    backup, clinic, db, pharmacy,
    photos::{self, PhotoStore},
    sync::{self, SyncConfig, SyncError},
};

/// One in-flight push awaiting the server's verdict: retries reuse its
/// `request_id`/`base_version` so a retried push is idempotent.
#[derive(Clone, Debug)]
struct PendingPush {
    request_id: String,
    base_version: i64,
    document_hash: String,
}

/// Sync state machine (Milestone 1): config, base version, last synced
/// document hash, pending push, and conflict — owned by the engine and
/// persisted in `sync-state.json` beside the database, replacing the
/// per-shell ad-hoc sync bookkeeping.
#[derive(Clone, Debug, Default)]
struct SyncState {
    config: Option<SyncConfig>,
    base_version: i64,
    last_synced_hash: Option<String>,
    pending: Option<PendingPush>,
    conflict: Option<Value>,
}

/// An opened local store. `Db` and `PhotoStore` (re-exported below from
/// their modules) are the two handles the Tauri shell used to own.
pub struct Engine {
    database: db::Db,
    photo_store: PhotoStore,
    sync_file: PathBuf,
    /// Serializes whole load→apply→save cycles (clinic + pharmacy
    /// actions, backup restore, sync pull-save). Without it, concurrent
    /// callers on a shared `Arc<Engine>` each load the same document and
    /// the last save silently wins, losing the others' records.
    action_lock: Mutex<()>,
    sync_lock: Mutex<()>,
    sync_state: Mutex<SyncState>,
}

fn load_sync_state(file: &Path) -> SyncState {
    let mut state = SyncState::default();
    let Ok(text) = std::fs::read_to_string(file) else {
        return state;
    };
    let Ok(value) = serde_json::from_str::<Value>(&text) else {
        return state;
    };
    let text_field = |key: &str| value.get(key).and_then(Value::as_str).map(str::to_string);
    if let (Some(base_url), Some(clinic_id), Some(device_id)) = (
        text_field("baseUrl"),
        text_field("clinicId"),
        text_field("deviceId"),
    ) {
        state.config = Some(SyncConfig {
            base_url,
            token: text_field("token").unwrap_or_default(),
            clinic_id,
            device_id,
            device_name: text_field("deviceName").unwrap_or_default(),
        });
    }
    state.base_version = value
        .get("baseVersion")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    state.last_synced_hash = text_field("lastSyncedHash");
    if let Some(pending) = value.get("pending").filter(|pending| !pending.is_null()) {
        state.pending = Some(PendingPush {
            request_id: pending
                .get("requestId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            base_version: pending
                .get("baseVersion")
                .and_then(Value::as_i64)
                .unwrap_or(0),
            document_hash: pending
                .get("documentHash")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
        });
    }
    state.conflict = value.get("conflict").cloned().filter(|c| !c.is_null());
    state
}

fn doc_hash(document: &Value) -> String {
    let canonical = serde_json::to_string(document).unwrap_or_default();
    let digest = Sha256::digest(canonical.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn map_sync_error(error: SyncError) -> DomainError {
    if error.code == "version_conflict" {
        DomainError::SyncConflict(error.message)
    } else {
        DomainError::SyncFailed(format!("{}: {}", error.code, error.message))
    }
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
        let sync_file = data_dir.join("sync-state.json");
        let sync_state = load_sync_state(&sync_file);
        Ok(Engine {
            database,
            photo_store,
            sync_file,
            action_lock: Mutex::new(()),
            sync_lock: Mutex::new(()),
            sync_state: Mutex::new(sync_state),
        })
    }

    /// In-memory store for tests and shells that manage their own files.
    pub fn open_in_memory() -> Result<Engine, String> {
        let database = db::open_in_memory().map_err(|e| e.to_string())?;
        let dir = std::env::temp_dir().join(format!("vetcare-photos-{}", uuid::Uuid::new_v4()));
        let photo_store = photos::init(&dir)?;
        let sync_file = dir.join("sync-state.json");
        Ok(Engine {
            database,
            photo_store,
            sync_file,
            action_lock: Mutex::new(()),
            sync_lock: Mutex::new(()),
            sync_state: Mutex::new(SyncState::default()),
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
        let _serialized = self
            .action_lock
            .lock()
            .map_err(|_| "action lock poisoned".to_string())?;
        clinic::state_save(&self.database, document)
    }

    fn lock_actions(&self) -> DomainResult<std::sync::MutexGuard<'_, ()>> {
        self.action_lock
            .lock()
            .map_err(|_| DomainError::Storage("action lock poisoned".to_string()))
    }

    /// Applies one clinic action (see `vetcare_domain::actions`): loads
    /// the stored document, applies the rule in the core, saves, and
    /// returns `{document, result}` — the reviewed target shape where
    /// apps send intents and the core owns the transition. The whole
    /// load→apply→save cycle is serialized on `action_lock`.
    pub fn apply_clinic_action(&self, action: &Value) -> DomainResult<Value> {
        let _serialized = self.lock_actions()?;
        let is_create = action.get("type").and_then(Value::as_str) == Some("clinic.create");
        let document = if is_create {
            json!({})
        } else {
            self.load_clinic_document()
                .map_err(DomainError::Storage)?
                .ok_or(DomainError::NoClinicDocument)?
        };
        let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let applied = vetcare_domain::actions::apply_clinic_action(&document, action, &now)?;
        let new_document = applied
            .get("document")
            .cloned()
            .ok_or_else(|| DomainError::Storage("action produced no document".to_string()))?;
        clinic::state_save(&self.database, &new_document).map_err(DomainError::Storage)?;
        Ok(applied)
    }

    /// Applies one pharmacy action in the core (see
    /// `vetcare_domain::actions::apply_pharmacy_action`): load → apply →
    /// save → return `{document, result}`.
    pub fn apply_pharmacy_action(&self, action: &Value) -> DomainResult<Value> {
        let _serialized = self.lock_actions()?;
        let is_create = action.get("type").and_then(Value::as_str) == Some("pharmacy.create");
        let document = if is_create {
            json!({})
        } else {
            self.load_pharmacy_document()
                .map_err(DomainError::Storage)?
                .ok_or(DomainError::NoPharmacyDocument)?
        };
        let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let applied = vetcare_domain::actions::apply_pharmacy_action(&document, action, &now)?;
        let new_document = applied
            .get("document")
            .cloned()
            .ok_or_else(|| DomainError::Storage("action produced no document".to_string()))?;
        pharmacy::state_save(&self.database, &new_document).map_err(DomainError::Storage)?;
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
        let _serialized = self
            .action_lock
            .lock()
            .map_err(|_| "action lock poisoned".to_string())?;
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
        // A backup carries both documents: the clinic document passed in
        // and the pharmacy document stored beside it (v2), falling back to
        // the clinic-only v1 container when no pharmacy document is saved.
        let pharmacy_document = pharmacy::state_load(&self.database)?;
        let pharmacy = if pharmacy_document.is_null() {
            None
        } else {
            Some(&pharmacy_document)
        };
        let manifest = backup::create_with_pharmacy(document, pharmacy, &self.photo_store, path)?;
        serde_json::to_value(manifest).map_err(|e| e.to_string())
    }

    pub fn backup_inspect(&self, path: &Path) -> Result<Value, String> {
        let manifest = backup::inspect(path)?;
        serde_json::to_value(manifest).map_err(|e| e.to_string())
    }

    pub fn backup_restore(&self, path: &Path) -> Result<Value, String> {
        // A restore replaces the whole document: serialize it against
        // concurrent actions so neither overwrites the other silently.
        let _serialized = self
            .action_lock
            .lock()
            .map_err(|_| "action lock poisoned".to_string())?;
        let outcome = backup::restore(&self.database, &self.photo_store, path)?;
        serde_json::to_value(outcome).map_err(|e| e.to_string())
    }

    pub fn snapshots(&self) -> Result<Value, String> {
        let snapshots = backup::list_snapshots(&self.photo_store)?;
        serde_json::to_value(snapshots).map_err(|e| e.to_string())
    }

    /// Read projections (Milestone 1): derived views over the stored
    /// documents, computed in the core so shells render, not filter.
    pub fn search_patients(&self, query: &str) -> DomainResult<Vec<Value>> {
        let document = self
            .load_clinic_document()
            .map_err(DomainError::Storage)?
            .ok_or(DomainError::NoClinicDocument)?;
        Ok(vetcare_domain::projections::search_patients(
            &document, query,
        ))
    }

    pub fn patient_medical_record(&self, patient_id: &str) -> DomainResult<Value> {
        let document = self
            .load_clinic_document()
            .map_err(DomainError::Storage)?
            .ok_or(DomainError::NoClinicDocument)?;
        vetcare_domain::projections::patient_medical_record(&document, patient_id)
    }

    pub fn day_board(&self, date: &str) -> DomainResult<Value> {
        let document = self
            .load_clinic_document()
            .map_err(DomainError::Storage)?
            .ok_or(DomainError::NoClinicDocument)?;
        Ok(vetcare_domain::projections::day_board(&document, date))
    }

    pub fn pharmacy_overview(&self) -> DomainResult<Vec<Value>> {
        let document = self
            .load_pharmacy_document()
            .map_err(DomainError::Storage)?
            .ok_or(DomainError::NoPharmacyDocument)?;
        // "Today" for expiry: the engine's current date, like the
        // `now` every pharmacy action is applied with.
        let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
        Ok(vetcare_domain::projections::pharmacy_overview(
            &document, &today,
        ))
    }

    pub fn low_stock_products(&self) -> DomainResult<Vec<Value>> {
        let document = self
            .load_pharmacy_document()
            .map_err(DomainError::Storage)?
            .ok_or(DomainError::NoPharmacyDocument)?;
        let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
        Ok(vetcare_domain::projections::low_stock_products(
            &document, &today,
        ))
    }

    fn persist_sync(&self, state: &SyncState) {
        let mut value = json!({ "baseVersion": state.base_version });
        if let Some(config) = &state.config {
            value["baseUrl"] = json!(config.base_url);
            value["token"] = json!(config.token);
            value["clinicId"] = json!(config.clinic_id);
            value["deviceId"] = json!(config.device_id);
            value["deviceName"] = json!(config.device_name);
        }
        value["lastSyncedHash"] = state
            .last_synced_hash
            .clone()
            .map(Value::String)
            .unwrap_or(Value::Null);
        value["pending"] = match &state.pending {
            Some(pending) => json!({
                "requestId": pending.request_id,
                "baseVersion": pending.base_version,
                "documentHash": pending.document_hash,
            }),
            None => Value::Null,
        };
        value["conflict"] = state.conflict.clone().unwrap_or(Value::Null);
        let _ = std::fs::write(&self.sync_file, value.to_string());
    }

    fn sync_config(&self) -> DomainResult<SyncConfig> {
        let state = self
            .sync_state
            .lock()
            .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
        state.config.clone().ok_or_else(|| {
            DomainError::InvalidRequest("sync is not configured on this device".to_string())
        })
    }

    /// Configures (or reconfigures) sync for this device. Changing the
    /// clinic, device, *or server URL* resets the base version, hash,
    /// pending push, and conflict — bookkeeping from a different server
    /// must never be reused against the new one (the local document is
    /// then dirty against the new server and pushes on the next cycle).
    pub fn sync_configure(&self, config: SyncConfig) -> DomainResult<()> {
        let mut state = self
            .sync_state
            .lock()
            .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
        let reset = match &state.config {
            Some(existing) => {
                existing.clinic_id != config.clinic_id
                    || existing.device_id != config.device_id
                    || existing.base_url.trim_end_matches('/')
                        != config.base_url.trim_end_matches('/')
            }
            None => false,
        };
        if reset {
            state.base_version = 0;
            state.last_synced_hash = None;
            state.pending = None;
            state.conflict = None;
        }
        state.config = Some(config);
        self.persist_sync(&state);
        Ok(())
    }

    /// Current sync state for settings screens: configuration presence,
    /// base version, pending push, and any unresolved conflict.
    pub fn sync_state(&self) -> Value {
        let state = self.sync_state.lock().expect("sync state lock poisoned");
        json!({
            "configured": state.config.is_some(),
            "baseVersion": state.base_version,
            "hasPending": state.pending.is_some(),
            "conflict": state.conflict.clone().unwrap_or(Value::Null),
        })
    }

    /// Registers this device with the server (administrator token).
    /// Serialized with other sync operations.
    pub fn sync_register(&self) -> DomainResult<Value> {
        let _serialized = self
            .sync_lock
            .lock()
            .map_err(|_| DomainError::Storage("sync lock poisoned".to_string()))?;
        let config = self.sync_config()?;
        sync::register_typed(&config).map_err(map_sync_error)
    }

    /// Pushes the stored clinic document. Retries of the same document
    /// reuse the pending request id + base version, so a retry after a
    /// network failure is idempotent on the server. A version conflict
    /// is recorded (`sync_state.conflict`) and returned as
    /// `SyncConflict` — resolve by pulling or pushing from the other
    /// device, never by silently overwriting.
    pub fn sync_push(&self) -> DomainResult<Value> {
        let _serialized = self
            .sync_lock
            .lock()
            .map_err(|_| DomainError::Storage("sync lock poisoned".to_string()))?;
        let config = self.sync_config()?;
        let document = self
            .load_clinic_document()
            .map_err(DomainError::Storage)?
            .ok_or(DomainError::NoClinicDocument)?;
        let hash = doc_hash(&document);
        let pending = {
            let mut state = self
                .sync_state
                .lock()
                .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
            let pending = match &state.pending {
                Some(existing) if existing.document_hash == hash => existing.clone(),
                _ => PendingPush {
                    request_id: uuid::Uuid::new_v4().to_string(),
                    base_version: state.base_version,
                    document_hash: hash.clone(),
                },
            };
            state.pending = Some(pending.clone());
            self.persist_sync(&state);
            pending
        };
        match sync::push_typed(
            &config,
            pending.base_version,
            &pending.request_id,
            &document,
        ) {
            Ok(reply) => {
                let version = reply
                    .get("version")
                    .and_then(Value::as_i64)
                    .ok_or_else(|| {
                        DomainError::Storage("sync reply carried no version".to_string())
                    })?;
                let mut state = self
                    .sync_state
                    .lock()
                    .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
                state.base_version = version;
                state.last_synced_hash = Some(hash);
                state.pending = None;
                state.conflict = None;
                self.persist_sync(&state);
                Ok(reply)
            }
            Err(error) if error.code == "version_conflict" => {
                let mut state = self
                    .sync_state
                    .lock()
                    .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
                state.conflict = Some(json!({ "serverVersion": error.version }));
                self.persist_sync(&state);
                Err(DomainError::SyncConflict(error.message))
            }
            Err(error) => Err(map_sync_error(error)),
        }
    }

    /// Pulls the server copy. Applies it only when the local document
    /// has no unsynced changes (its hash still matches the last synced
    /// hash) or `force` is set; otherwise records a conflict and fails
    /// with `SyncConflict` instead of discarding local work.
    pub fn sync_pull(&self, force: bool) -> DomainResult<Value> {
        let _serialized = self
            .sync_lock
            .lock()
            .map_err(|_| DomainError::Storage("sync lock poisoned".to_string()))?;
        // Hold the action lock across the local load → hash check → save
        // so a concurrent action can neither be overwritten by the pull
        // nor slip past its divergence check.
        let _actions_serialized = self.lock_actions()?;
        let config = self.sync_config()?;
        let reply = sync::pull_typed(&config, 0).map_err(map_sync_error)?;
        let server_document = reply
            .get("document")
            .cloned()
            .ok_or_else(|| DomainError::Storage("sync reply carried no document".to_string()))?;
        let server_version = reply
            .get("version")
            .and_then(Value::as_i64)
            .unwrap_or_else(|| {
                self.sync_state
                    .lock()
                    .map(|state| state.base_version)
                    .unwrap_or(0)
            });
        let local = self.load_clinic_document().map_err(DomainError::Storage)?;
        let local_hash = local.as_ref().map(doc_hash);
        let (can_apply, last_hash) = {
            let state = self
                .sync_state
                .lock()
                .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
            let can_apply = force
                || local.is_none()
                || local.as_ref() == Some(&server_document)
                || state.last_synced_hash.is_some() && state.last_synced_hash == local_hash;
            (can_apply, state.last_synced_hash.clone())
        };
        let _ = last_hash;
        if !can_apply {
            let mut state = self
                .sync_state
                .lock()
                .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
            state.conflict = Some(json!({ "serverVersion": server_version }));
            self.persist_sync(&state);
            return Err(DomainError::SyncConflict(format!(
                "local changes diverge from server version {server_version}"
            )));
        }
        clinic::state_save(&self.database, &server_document).map_err(DomainError::Storage)?;
        let mut state = self
            .sync_state
            .lock()
            .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
        state.base_version = server_version;
        state.last_synced_hash = Some(doc_hash(&server_document));
        state.pending = None;
        state.conflict = None;
        self.persist_sync(&state);
        Ok(json!({
            "applied": true,
            "version": server_version,
            "document": server_document,
        }))
    }

    /// Resolves a recorded conflict in favour of this device (the web
    /// banner's "Keep this device's version"): rebases the next push on
    /// the server version the conflict was recorded against, so the
    /// following `sync_push` deliberately overwrites the server copy.
    /// Nothing is pushed by this call itself.
    pub fn sync_resolve_keep_local(&self) -> DomainResult<Value> {
        let _serialized = self
            .sync_lock
            .lock()
            .map_err(|_| DomainError::Storage("sync lock poisoned".to_string()))?;
        let mut state = self
            .sync_state
            .lock()
            .map_err(|_| DomainError::Storage("sync state lock poisoned".to_string()))?;
        let server_version = state
            .conflict
            .as_ref()
            .and_then(|conflict| conflict.get("serverVersion"))
            .and_then(Value::as_i64)
            .ok_or_else(|| {
                DomainError::InvalidRequest("there is no sync conflict to resolve".to_string())
            })?;
        state.base_version = server_version;
        state.pending = None;
        state.conflict = None;
        self.persist_sync(&state);
        Ok(json!({ "baseVersion": server_version }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(base_url: &str) -> SyncConfig {
        SyncConfig {
            base_url: base_url.to_string(),
            token: "token".to_string(),
            clinic_id: "clinic-01".to_string(),
            device_id: "dev-1".to_string(),
            device_name: "Front desk".to_string(),
        }
    }

    #[test]
    fn sync_configure_resets_bookkeeping_when_the_server_url_changes() {
        let engine = Engine::open_in_memory().unwrap();
        engine
            .sync_configure(config("http://127.0.0.1:8799"))
            .unwrap();
        // Pretend a successful sync against server A (in-crate seam: the
        // public API only reaches this state via a live server).
        {
            let mut state = engine.sync_state.lock().unwrap();
            state.base_version = 7;
            state.last_synced_hash = Some("hash-a".to_string());
            state.pending = Some(PendingPush {
                request_id: "req-1".to_string(),
                base_version: 7,
                document_hash: "hash-a".to_string(),
            });
            state.conflict = Some(json!({ "serverVersion": 8 }));
        }
        // Same server (trailing slash aside): bookkeeping survives.
        engine
            .sync_configure(config("http://127.0.0.1:8799/"))
            .unwrap();
        assert_eq!(engine.sync_state()["baseVersion"], 7);
        // A different server: version/hash/pending/conflict all reset,
        // and the reset is persisted.
        engine
            .sync_configure(config("http://127.0.0.1:8800"))
            .unwrap();
        let state = engine.sync_state();
        assert_eq!(state["baseVersion"], 0, "{state}");
        assert_eq!(state["hasPending"], false, "{state}");
        assert_eq!(state["conflict"], Value::Null, "{state}");
        let persisted = load_sync_state(&engine.sync_file);
        assert_eq!(persisted.base_version, 0);
        assert_eq!(persisted.last_synced_hash, None);
        assert!(persisted.pending.is_none());
        assert_eq!(
            persisted.config.expect("config persists").base_url,
            "http://127.0.0.1:8800"
        );
    }

    #[test]
    fn sync_resolve_keep_local_rebases_next_push_on_the_conflict_version() {
        let engine = Engine::open_in_memory().unwrap();
        // No conflict recorded yet: resolving is an error, not a rebase.
        assert!(engine.sync_resolve_keep_local().is_err());
        {
            let mut state = engine.sync_state.lock().unwrap();
            state.base_version = 7;
            state.pending = Some(PendingPush {
                request_id: "req-1".to_string(),
                base_version: 7,
                document_hash: "hash-a".to_string(),
            });
            state.conflict = Some(json!({ "serverVersion": 9 }));
        }
        let resolved = engine.sync_resolve_keep_local().unwrap();
        assert_eq!(resolved["baseVersion"], 9);
        let state = engine.sync_state();
        assert_eq!(state["baseVersion"], 9, "{state}");
        assert_eq!(state["hasPending"], false, "{state}");
        assert_eq!(state["conflict"], Value::Null, "{state}");
        // The rebase is persisted, so the next push starts from v9 even
        // after a restart.
        assert_eq!(load_sync_state(&engine.sync_file).base_version, 9);
    }
}
