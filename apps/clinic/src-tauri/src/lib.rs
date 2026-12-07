//! Tauri shell: opens the local SQLite database, stores the clinic document
//! and the attachment bytes. The webview talks only to these commands —
//! there is no loopback service anymore: SQLite via `db`/`clinic` is the
//! operational store, `photos` keeps the attachment files beside it.

pub mod clinic;
pub mod db;
pub mod photos;

use serde_json::Value;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let database =
                db::open(&data_dir.join("clinic.db")).expect("failed to initialize local database");
            app.manage(database);
            let photos = photos::init(&data_dir).expect("failed to initialize the photo directory");
            app.manage(photos);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            state_load_command,
            state_save_command,
            photo_save_command,
            photo_load_command,
            photo_delete_command,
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
