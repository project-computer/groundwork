use std::path::PathBuf;
use std::rc::Rc;

use chrono::Utc;
use gtk4::prelude::*;
use gtk4::{Box as GtkBox, Button, Entry, ListBox, Orientation, ScrolledWindow, Separator};
use serde_json::{Value, json};

use crate::core::*;
use crate::ui::*;

pub fn build_settings_page(state: &Shared, pages: &Rc<Pages>) -> GtkBox {
    // --- settings ------------------------------------------------------------------
    let settings_page = GtkBox::new(Orientation::Vertical, 10);
    settings_page.set_margin_top(16);
    settings_page.set_margin_bottom(16);
    settings_page.set_margin_start(16);
    settings_page.set_margin_end(16);
    settings_page.append(&heading("Settings"));
    settings_page.append(&label("Clinic profile:"));
    for field in [
        &pages.clinic_name,
        &pages.clinic_address,
        &pages.clinic_phone,
        &pages.clinic_email,
    ] {
        settings_page.append(field);
    }
    settings_page.append(&pages.pharmacy_name);
    let settings_save = Button::with_label("Save settings");
    {
        let shared = state.clone();
        let pages = pages.clone();
        settings_save.connect_clicked(move |_| {
            let clinic_action = json!({
                "type": "clinic.update",
                "patch": {
                    "name": entry_text(&pages.clinic_name).trim(),
                    "address": entry_text(&pages.clinic_address).trim(),
                    "phone": entry_text(&pages.clinic_phone).trim(),
                    "email": entry_text(&pages.clinic_email).trim(),
                    "setupComplete": true,
                },
            });
            let pharmacy_action = json!({
                "type": "pharmacy.update",
                "patch": {
                    "name": entry_text(&pages.pharmacy_name).trim(),
                    "setupComplete": true,
                },
            });
            let mut guard = shared.borrow_mut();
            let clinic_result = guard.engine.apply_clinic_action(&clinic_action);
            let pharmacy_result = match &clinic_result {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    guard.engine.apply_pharmacy_action(&pharmacy_action)
                }
                Err(error) => Err(error.clone()),
            };
            match pharmacy_result {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages, &shared);
                    set_status(&pages, "Settings saved.");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    settings_page.append(&settings_save);
    settings_page.append(&Separator::new(Orientation::Horizontal));
    settings_page.append(&label(
        "Data — backup is one ZIP with the document and every photo beside the database:",
    ));
    let backup_path = entry("Backup file path");
    {
        let state = state.borrow();
        let default_path = state.engine.data_dir().join("vetcare-backup.zip");
        backup_path.set_text(&default_path.to_string_lossy());
    }
    settings_page.append(&backup_path);
    let backup_create = Button::with_label("Create backup at path");
    let backup_restore = Button::with_label("Restore backup from path");
    let export_json = Button::with_label("Export clinic records as JSON to path");
    let data_status = label("");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let backup_path = backup_path.clone();
        let data_status = data_status.clone();
        backup_create.connect_clicked(move |_| {
            let state = shared.borrow();
            let path = PathBuf::from(entry_text(&backup_path));
            match state.engine.backup_create(&state.clinic, &path) {
                Ok(manifest) => {
                    let missing = manifest
                        .get("missing")
                        .and_then(Value::as_array)
                        .map_or(0, Vec::len);
                    data_status.set_text(&format!(
                        "Backup written to {} ({} missing photos).",
                        path.display(),
                        missing
                    ));
                }
                Err(error) => {
                    drop(state);
                    fail(&pages, &error);
                }
            }
        });
    }
    {
        let shared = state.clone();
        let pages = pages.clone();
        let backup_path = backup_path.clone();
        let data_status = data_status.clone();
        backup_restore.connect_clicked(move |_| {
            let path = PathBuf::from(entry_text(&backup_path));
            let result = shared.borrow().engine.backup_restore(&path);
            match result {
                Ok(_) => {
                    reload(&shared);
                    refresh(&pages, &shared);
                    data_status.set_text("Backup restored.");
                }
                Err(error) => fail(&pages, &error),
            }
        });
    }
    {
        let shared = state.clone();
        let pages = pages.clone();
        let backup_path = backup_path.clone();
        let data_status = data_status.clone();
        export_json.connect_clicked(move |_| {
            let state = shared.borrow();
            let path = PathBuf::from(entry_text(&backup_path));
            let json_path = path.with_extension("json");
            let text = serde_json::to_string_pretty(&state.clinic).unwrap_or_default();
            match std::fs::write(&json_path, text) {
                Ok(()) => {
                    data_status.set_text(&format!("Records exported to {}.", json_path.display()))
                }
                Err(error) => {
                    drop(state);
                    fail(&pages, &error.to_string());
                }
            }
        });
    }
    settings_page.append(&backup_create);
    settings_page.append(&backup_restore);
    settings_page.append(&export_json);
    settings_page.append(&data_status);
    {
        let state = state.borrow();
        let status = state.engine.database_status();
        let missing = state.engine.missing_photos(&state.clinic).len();
        data_status.set_text(&format!(
            "Database {} · {} missing photo files · {} patients · {} visits",
            if status.get("ok").and_then(Value::as_bool).unwrap_or(false) {
                "healthy"
            } else {
                "needs attention"
            },
            missing,
            records(&state.clinic, "patients").len(),
            records(&state.clinic, "visits").len(),
        ));
    }
    // --- sync panel (whole-document sync, ADR-0032) ---------------------------
    settings_page.append(&Separator::new(Orientation::Horizontal));
    settings_page.append(&label(
        "Synchronization — share one clinic document between devices (server/):",
    ));
    let sync_file = {
        let data_dir = state.borrow().engine.data_dir();
        data_dir.join("sync-state.json")
    };
    let sync_saved: Value = std::fs::read_to_string(&sync_file)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_else(|| json!({}));
    let sync_url = entry("Server URL (e.g. http://192.168.1.20:8799)");
    let sync_token = entry("Token (administrator or device)");
    let sync_clinic = entry("Clinic ID");
    let sync_device = entry("Device ID");
    let sync_device_name = entry("Device name");
    sync_url.set_text(
        sync_saved
            .get("baseUrl")
            .and_then(Value::as_str)
            .unwrap_or(""),
    );
    sync_token.set_text(
        sync_saved
            .get("token")
            .and_then(Value::as_str)
            .unwrap_or(""),
    );
    sync_clinic.set_text(
        sync_saved
            .get("clinicId")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| {
                state
                    .borrow()
                    .clinic
                    .get("clinic")
                    .and_then(|clinic| clinic.get("id"))
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string()
            })
            .as_str(),
    );
    sync_device.set_text(
        sync_saved
            .get("deviceId")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .unwrap_or_else(new_id)
            .as_str(),
    );
    sync_device_name.set_text(
        sync_saved
            .get("deviceName")
            .and_then(Value::as_str)
            .unwrap_or("Front desk"),
    );
    for field in [
        &sync_url,
        &sync_token,
        &sync_clinic,
        &sync_device,
        &sync_device_name,
    ] {
        settings_page.append(field);
    }
    let sync_status = label("");
    settings_page.append(&sync_status);
    let sync_config_of =
        |url: &Entry, token: &Entry, clinic: &Entry, device: &Entry, name: &Entry| {
            vetcare_storage::sync::SyncConfig {
                base_url: entry_text(url),
                token: entry_text(token),
                clinic_id: entry_text(clinic),
                device_id: entry_text(device),
                device_name: entry_text(name),
            }
        };
    let sync_save_button = Button::with_label("Save sync settings");
    let sync_register_button = Button::with_label("Register this device (admin token)");
    let sync_push_button = Button::with_label("Push now");
    let sync_pull_button = Button::with_label("Pull & apply server copy");
    settings_page.append(&sync_save_button);
    settings_page.append(&sync_register_button);
    settings_page.append(&sync_push_button);
    settings_page.append(&sync_pull_button);
    {
        let shared = state.clone();
        let fields = (
            sync_url.clone(),
            sync_token.clone(),
            sync_clinic.clone(),
            sync_device.clone(),
            sync_device_name.clone(),
        );
        let sync_status = sync_status.clone();
        sync_save_button.connect_clicked(move |_| {
            let (url, token, clinic, device, name) = &fields;
            let config = sync_config_of(url, token, clinic, device, name);
            match shared.borrow().engine.sync_configure(config) {
                Ok(()) => sync_status.set_text("Sync settings saved on this device."),
                Err(error) => sync_status.set_text(&format!("⚠ {error}")),
            }
        });
    }
    {
        let shared = state.clone();
        let fields = (
            sync_url.clone(),
            sync_token.clone(),
            sync_clinic.clone(),
            sync_device.clone(),
            sync_device_name.clone(),
        );
        let sync_status = sync_status.clone();
        let button = sync_register_button.clone();
        sync_register_button.connect_clicked(move |_| {
            let (url, token, clinic, device, name) = &fields;
            let config = sync_config_of(url, token, clinic, device, name);
            let engine = shared.borrow().engine.clone();
            let status_label = sync_status.clone();
            if let Err(error) = engine.sync_configure(config) {
                status_label.set_text(&format!("⚠ {error}"));
                return;
            }
            spawn_sync_work(
                &button,
                move || {
                    engine
                        .sync_register()
                        .map(|registration| format!("Device registered: {registration}"))
                        .map_err(|error| error.to_string())
                },
                move |result| match result {
                    Ok(message) => status_label.set_text(&message),
                    Err(error) => status_label.set_text(&format!("⚠ {error}")),
                },
            );
        });
    }
    {
        let shared = state.clone();
        let sync_status = sync_status.clone();
        let button = sync_push_button.clone();
        sync_push_button.connect_clicked(move |_| {
            let engine = shared.borrow().engine.clone();
            let status_label = sync_status.clone();
            spawn_sync_work(
                &button,
                move || {
                    engine
                        .sync_push()
                        .map(|_| "Pushed to the sync server.".to_string())
                        .map_err(|error| error.to_string())
                },
                move |result| match result {
                    Ok(message) => status_label.set_text(&message),
                    Err(error) => status_label.set_text(&format!("⚠ {error}")),
                },
            );
        });
    }
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        let sync_status = sync_status.clone();
        let button = sync_pull_button.clone();
        sync_pull_button.connect_clicked(move |_| {
            let engine = shared.borrow().engine.clone();
            let status_label = sync_status.clone();
            let shared_done = shared.clone();
            let pages_done = pages_clone.clone();
            spawn_sync_work(
                &button,
                move || {
                    engine
                        .sync_pull(false)
                        .map(|_| "Server copy applied.".to_string())
                        .map_err(|error| error.to_string())
                },
                move |result| match result {
                    Ok(message) => {
                        reload(&shared_done);
                        refresh(&pages_done, &shared_done);
                        status_label.set_text(&message);
                    }
                    Err(error) => status_label.set_text(&format!("⚠ {error}")),
                },
            );
        });
    }
    // --- import panel (CSV spreadsheet → owners/patients/visits) ---
    settings_page.append(&Separator::new(Orientation::Horizontal));
    settings_page.append(&label("Import — CSV with ownerName, ownerPhone, patientName (+ species, sex, visitAt, visitNote):"));
    let import_path = entry("CSV file path");
    settings_page.append(&import_path);
    let import_button = Button::with_label("Import CSV");
    let import_status = label("");
    settings_page.append(&import_button);
    settings_page.append(&import_status);
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        let import_path = import_path.clone();
        let import_status = import_status.clone();
        import_button.connect_clicked(move |_| {
            let path = entry_text(&import_path);
            let text = match std::fs::read_to_string(&path) {
                Ok(text) => text,
                Err(error) => {
                    import_status.set_text(&format!("⚠ {error}"));
                    return;
                }
            };
            let rows = match vetcare_domain::import::parse_csv_rows(&text) {
                Ok(rows) => rows,
                Err(error) => {
                    import_status.set_text(&format!("⚠ {error}"));
                    return;
                }
            };
            let year = Utc::now()
                .format("%Y")
                .to_string()
                .parse::<i32>()
                .unwrap_or(2026);
            let source = std::path::Path::new(&path)
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("a spreadsheet")
                .to_string();
            let action = json!({
                "type": "import.apply",
                "rows": rows,
                "source": source,
                "year": year,
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_clinic_action(&action) {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    let report = applied["result"].clone();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    import_status.set_text(&format!(
                        "Imported {} patients ({} skipped), {} visits; {} owners added.",
                        report["patientsAdded"],
                        report["patientsSkipped"],
                        report["visitsAdded"],
                        report["ownersAdded"],
                    ));
                }
                Err(error) => {
                    drop(guard);
                    import_status.set_text(&format!("⚠ {error}"));
                }
            }
        });
    }
    settings_page.append(&Separator::new(Orientation::Horizontal));
    settings_page.append(&label("Daily snapshots (last 7 kept beside the database):"));
    let snapshots_list = ListBox::new();
    let snapshots_scroll = ScrolledWindow::new();
    snapshots_scroll.set_size_request(-1, 120);
    snapshots_scroll.set_child(Some(&snapshots_list));
    settings_page.append(&snapshots_scroll);
    let snapshots_refresh = Button::with_label("Refresh snapshots");
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        let snapshots_list = snapshots_list.clone();
        snapshots_refresh.connect_clicked(move |_| {
            fill_snapshots(&snapshots_list, &pages_clone, &shared);
        });
    }
    settings_page.append(&snapshots_refresh);
    fill_snapshots(&snapshots_list, pages, state);
    settings_page
}
