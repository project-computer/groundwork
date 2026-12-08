//! Tauri shell: opens the local SQLite database, stores the clinic document
//! and the attachment bytes. The webview talks only to these commands —
//! there is no loopback service anymore: SQLite via `db`/`clinic` is the
//! operational store, `photos` keeps the attachment files beside it, and
//! `backup` packs both into the one restore-able container.

pub mod backup;
pub mod clinic;
pub mod db;
pub mod pharmacy;
pub mod photos;

use serde_json::{json, Value};
use std::path::Path;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let database =
                db::open(&data_dir.join("clinic.db")).expect("failed to initialize local database");
            let photo_store =
                photos::init(&data_dir).expect("failed to initialize the photo directory");
            // The local snapshot for today, if there isn't one yet (B1.3).
            // A failure must never block the clinic from working.
            if let Err(error) = backup::create_daily_snapshot(&database, &photo_store) {
                eprintln!("snapshot skipped: {error}");
            }
            app.manage(database);
            app.manage(photo_store);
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
            backup_create_command,
            backup_inspect_command,
            backup_restore_command,
            snapshots_list_command,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[tauri::command]
fn state_load_command(db: tauri::State<db::Db>) -> Result<Value, String> {
    clinic::state_load(&db)
}

#[tauri::command]
fn state_save_command(db: tauri::State<db::Db>, state: Value) -> Result<(), String> {
    clinic::state_save(&db, &state)
}

#[tauri::command]
fn pharmacy_state_load_command(db: tauri::State<db::Db>) -> Result<Value, String> {
    pharmacy::state_load(&db)
}

#[tauri::command]
fn pharmacy_state_save_command(db: tauri::State<db::Db>, state: Value) -> Result<(), String> {
    pharmacy::state_save(&db, &state)
}

#[tauri::command]
fn photo_save_command(
    store: tauri::State<photos::PhotoStore>,
    id: String,
    data_url: String,
) -> Result<String, String> {
    photos::save(&store, &id, &data_url)
}

#[tauri::command]
fn photo_load_command(
    store: tauri::State<photos::PhotoStore>,
    key: String,
) -> Result<String, String> {
    photos::load(&store, &key)
}

#[tauri::command]
fn photo_delete_command(
    store: tauri::State<photos::PhotoStore>,
    key: String,
) -> Result<(), String> {
    photos::delete(&store, &key)
}

/// Attachment files that have disappeared (Settings → Data, B1.3).
#[tauri::command]
fn photos_missing_command(
    db: tauri::State<db::Db>,
    store: tauri::State<photos::PhotoStore>,
) -> Result<Vec<String>, String> {
    let state = clinic::state_load(&db)?;
    Ok(photos::missing_files(&state, &store))
}

/// Local database health, for Settings → Data (B1.3).
#[tauri::command]
fn database_status_command(db: tauri::State<db::Db>) -> Value {
    json!({ "ok": db.check_ok, "recoveredFrom": db.recovered })
}

#[tauri::command]
fn backup_create_command(
    store: tauri::State<photos::PhotoStore>,
    state: Value,
    path: String,
) -> Result<backup::BackupManifest, String> {
    backup::create(&state, &store, Path::new(&path))
}

#[tauri::command]
fn backup_inspect_command(path: String) -> Result<backup::BackupManifest, String> {
    backup::inspect(Path::new(&path))
}

#[tauri::command]
fn backup_restore_command(
    db: tauri::State<db::Db>,
    store: tauri::State<photos::PhotoStore>,
    path: String,
) -> Result<backup::RestoreOutcome, String> {
    backup::restore(&db, &store, Path::new(&path))
}

#[tauri::command]
fn snapshots_list_command(
    store: tauri::State<photos::PhotoStore>,
) -> Result<Vec<backup::SnapshotSummary>, String> {
    backup::list_snapshots(&store)
}
