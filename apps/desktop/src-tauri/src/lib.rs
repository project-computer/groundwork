//! Tauri desktop shell (ADR-0036): hosts the `apps/desktop` React app
//! and exposes the shared Rust storage engine (`vetcare-storage`) as
//! commands. The webview talks only to these commands — SQLite via the
//! engine is the operational store, photo files live beside it, and the
//! data directory is the same `com.vetclinic.desktop` the native apps
//! use, so existing installs migrate in place. Command names match the
//! pre-ADR-0034 shell so the TypeScript adapters stay familiar.

use std::path::Path;
use std::sync::Arc;

use serde_json::Value;
use tauri::Manager;
use vetcare_storage::engine::Engine;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let engine = Engine::open(&data_dir).expect("failed to initialize local store");
            app.manage(Arc::new(engine));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            state_load_command,
            state_save_command,
            pharmacy_state_load_command,
            pharmacy_state_save_command,
            photo_save_command,
            photo_load_command,
            photo_delete_command,
            photos_missing_command,
            database_status_command,
            snapshots_list_command,
            backup_inspect_command,
            backup_restore_command,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[tauri::command]
fn state_load_command(engine: tauri::State<'_, Arc<Engine>>) -> Result<Value, String> {
    Ok(engine.load_clinic_document()?.unwrap_or(Value::Null))
}

#[tauri::command]
fn state_save_command(engine: tauri::State<'_, Arc<Engine>>, state: Value) -> Result<(), String> {
    engine.save_clinic_document(&state)
}

#[tauri::command]
fn pharmacy_state_load_command(engine: tauri::State<'_, Arc<Engine>>) -> Result<Value, String> {
    Ok(engine.load_pharmacy_document()?.unwrap_or(Value::Null))
}

#[tauri::command]
fn pharmacy_state_save_command(
    engine: tauri::State<'_, Arc<Engine>>,
    state: Value,
) -> Result<(), String> {
    engine.save_pharmacy_document(&state)
}

#[tauri::command]
fn photo_save_command(
    engine: tauri::State<'_, Arc<Engine>>,
    id: String,
    data_url: String,
) -> Result<String, String> {
    engine.save_photo(&id, &data_url)
}

#[tauri::command]
fn photo_load_command(engine: tauri::State<'_, Arc<Engine>>, key: String) -> Result<String, String> {
    engine.load_photo(&key)
}

#[tauri::command]
fn photo_delete_command(engine: tauri::State<'_, Arc<Engine>>, key: String) -> Result<(), String> {
    engine.delete_photo(&key)
}

/// Attachment files that have disappeared (Settings → Data).
#[tauri::command]
fn photos_missing_command(engine: tauri::State<'_, Arc<Engine>>) -> Result<Vec<String>, String> {
    Ok(match engine.load_clinic_document()? {
        Some(document) => engine.missing_photos(&document),
        None => Vec::new(),
    })
}

/// Local database health, for Settings → Data.
#[tauri::command]
fn database_status_command(engine: tauri::State<'_, Arc<Engine>>) -> Value {
    engine.database_status()
}

/// Daily snapshots on this computer (Settings → Backup & restore).
#[tauri::command]
fn snapshots_list_command(engine: tauri::State<'_, Arc<Engine>>) -> Result<Value, String> {
    engine.snapshots()
}

/// Reads one backup/snapshot manifest without changing anything.
#[tauri::command]
fn backup_inspect_command(
    engine: tauri::State<'_, Arc<Engine>>,
    path: String,
) -> Result<Value, String> {
    engine.backup_inspect(Path::new(&path))
}

/// Restores one backup/snapshot after the engine verifies it.
#[tauri::command]
fn backup_restore_command(
    engine: tauri::State<'_, Arc<Engine>>,
    path: String,
) -> Result<Value, String> {
    engine.backup_restore(Path::new(&path))
}
