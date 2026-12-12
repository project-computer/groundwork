//! VetCare Linux (ADR-0034 Phase 5): a native GTK4 app over the shared
//! Rust core. Links `vetcare-domain` + `vetcare-storage` directly (no
//! FFI): the engine owns the on-device SQLite store, photo files, daily
//! snapshots and ZIP backups; this binary owns the window, the six
//! feature pages (onboarding, patients, visits, appointments, pharmacy,
//! settings), and form state. Business rules that every platform shares
//! (MRN sequencing, appointment transitions/clashes, FEFO allocation,
//! document guards) come from `vetcare-domain`.
//!
//! Times are entered as `YYYY-MM-DD HH:MM` (UTC) or full RFC 3339.
//! `--smoke` runs the headless core check used by CI containers.

use std::cell::RefCell;
use std::path::PathBuf;
use std::process::exit;
use std::rc::Rc;

use chrono::Utc;
use gtk4::prelude::*;
use gtk4::{
    Adjustment, Align, Application, ApplicationWindow, Box as GtkBox, Button, DropDown, Entry,
    HeaderBar, Label, ListBox, Orientation, Picture, ScrolledWindow, Separator, SpinButton, Stack,
    TextView, Window,
};
use serde_json::{json, Value};
use uuid::Uuid;
use vetcare_storage::engine::Engine;

const APP_ID: &str = "com.vetclinic.desktop";

struct State {
    engine: Engine,
    clinic: Value,
    pharmacy: Value,
}

type Shared = Rc<RefCell<State>>;

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn new_id() -> String {
    Uuid::new_v4().to_string()
}

fn audit(document: &mut Value, action: &str, entity_type: &str, entity_id: &str, summary: &str) {
    if let Some(events) = document.get_mut("audit").and_then(Value::as_array_mut) {
        events.insert(
            0,
            json!({
                "id": new_id(),
                "action": action,
                "entityType": entity_type,
                "entityId": entity_id,
                "summary": summary,
                "occurredAt": now_iso(),
                "version": 1,
            }),
        );
    }
}

fn reload(state: &Shared) {
    let mut state = state.borrow_mut();
    if let Ok(Some(document)) = state.engine.load_clinic_document() {
        state.clinic = document;
    }
    if let Ok(Some(document)) = state.engine.load_pharmacy_document() {
        state.pharmacy = document;
    }
}

fn records<'a>(document: &'a Value, key: &str) -> &'a [Value] {
    document
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

fn owner_name(document: &Value, owner_id: &str) -> String {
    records(document, "owners")
        .iter()
        .find(|owner| owner.get("id").and_then(Value::as_str) == Some(owner_id))
        .and_then(|owner| owner.get("name").and_then(Value::as_str))
        .unwrap_or_default()
        .to_string()
}

fn patient_name(document: &Value, patient_id: &str) -> String {
    records(document, "patients")
        .iter()
        .find(|patient| patient.get("id").and_then(Value::as_str) == Some(patient_id))
        .and_then(|patient| patient.get("name").and_then(Value::as_str))
        .unwrap_or_default()
        .to_string()
}

/// Parses a form time: full RFC 3339, or `YYYY-MM-DD HH:MM` read as UTC.
fn parse_time(text: &str) -> Result<String, String> {
    let text = text.trim();
    if let Ok(parsed) = chrono::DateTime::parse_from_rfc3339(text) {
        return Ok(parsed
            .with_timezone(&Utc)
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
    }
    chrono::NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M")
        .or_else(|_| chrono::NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M"))
        .map(|naive| {
            naive
                .and_utc()
                .to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
        })
        .map_err(|_| format!("time “{text}” is not YYYY-MM-DD HH:MM"))
}

fn baht_to_minor(text: &str) -> Result<i64, String> {
    let value: f64 = text
        .trim()
        .parse()
        .map_err(|_| format!("“{text}” is not an amount"))?;
    Ok((value * 100.0).round() as i64)
}

fn label(text: &str) -> Label {
    let label = Label::new(Some(text));
    label.set_halign(Align::Start);
    label.set_wrap(true);
    label
}

fn heading(text: &str) -> Label {
    let label = label(text);
    label.set_markup(&format!("<big><b>{text}</b></big>"));
    label
}

fn entry(placeholder: &str) -> Entry {
    let entry = Entry::new();
    entry.set_placeholder_text(Some(placeholder));
    entry.set_hexpand(true);
    entry
}

fn entry_text(entry: &Entry) -> String {
    entry.text().to_string()
}

fn text_view(_placeholder: &str) -> TextView {
    // The caption label above each view serves as its prompt.
    let view = TextView::new();
    view.set_wrap_mode(gtk4::WrapMode::WordChar);
    view.set_size_request(-1, 56);
    view.set_hexpand(true);
    view
}

fn view_text(view: &TextView) -> String {
    let buffer = view.buffer();
    let (start, end) = buffer.bounds();
    buffer.text(&start, &end, false).to_string()
}

fn set_view_text(view: &TextView, text: &str) {
    view.buffer().set_text(text);
}

fn spin(min: f64, max: f64, value: f64) -> SpinButton {
    SpinButton::new(
        Some(&Adjustment::new(value, min, max, 1.0, 10.0, 0.0)),
        1.0,
        2,
    )
}

fn clear_list(list: &ListBox) {
    while let Some(child) = list.first_child() {
        list.remove(&child);
    }
}

fn row_with(text: String, action: Option<(String, Button)>) -> GtkBox {
    let row_box = GtkBox::new(Orientation::Horizontal, 8);
    let text_label = label(&text);
    text_label.set_hexpand(true);
    row_box.append(&text_label);
    if let Some((_, button)) = action {
        row_box.append(&button);
    }
    row_box
}

struct Pages {
    patients_list: ListBox,
    patient_search: Entry,
    appointments_list: ListBox,
    visits_list: ListBox,
    products_list: ListBox,
    status: Label,
    stack: Stack,
    clinic_name: Entry,
    clinic_address: Entry,
    clinic_phone: Entry,
    clinic_email: Entry,
    pharmacy_name: Entry,
    ph_product: DropDown,
    sell_product: DropDown,
    // Parity widgets (ADR-0034 follow-up): waiting queue, patient
    // profile detail, structured visit editor, batch adjust picker.
    queue_label: Label,
    detail_label: Label,
    detail_patient: Rc<RefCell<Option<String>>>,
    attach_list: ListBox,
    attach_path: Entry,
    bat_product: DropDown,
    bat_ids: Rc<RefCell<Vec<String>>>,
    current_visit: Rc<RefCell<Option<String>>>,
    v_cc: TextView,
    v_hx: TextView,
    v_pe_notes: TextView,
    v_assessment: TextView,
    v_plan: TextView,
    pe_weight: Entry,
    pe_temp: Entry,
    pe_hr: Entry,
    pe_rr: Entry,
    diag_input: Entry,
    diag_status: DropDown,
    diag_list: ListBox,
    diag_items: Rc<RefCell<Vec<Value>>>,
    tx_input: Entry,
    tx_list: ListBox,
    tx_items: Rc<RefCell<Vec<Value>>>,
    rx_med: Entry,
    rx_dose: Entry,
    rx_route: Entry,
    rx_list: ListBox,
    rx_items: Rc<RefCell<Vec<Value>>>,
    preview_window: Rc<RefCell<Option<Window>>>,
}

fn set_status(pages: &Pages, text: &str) {
    pages.status.set_text(text);
}

fn rebuild_text_list(list: &ListBox, items: &[String]) {
    clear_list(list);
    for item in items {
        list.append(&row_with(item.clone(), None));
    }
}

fn diag_label(item: &Value) -> String {
    format!(
        "{} ({})",
        item.get("text").and_then(Value::as_str).unwrap_or(""),
        item.get("status")
            .and_then(Value::as_str)
            .unwrap_or("provisional")
    )
}

/// Loads a visit into the structured editor (fields, PE vitals, and the
/// diagnoses / TX / RX pending lists).
fn open_visit(pages: &Rc<Pages>, state: &Shared, visit_id: &str) {
    let borrowed = state.borrow();
    let Some(visit) = records(&borrowed.clinic, "visits")
        .iter()
        .find(|v| v.get("id").and_then(Value::as_str) == Some(visit_id))
        .cloned()
    else {
        return;
    };
    *pages.current_visit.borrow_mut() = Some(visit_id.to_string());
    set_view_text(
        &pages.v_cc,
        visit.get("cc").and_then(Value::as_str).unwrap_or(""),
    );
    set_view_text(
        &pages.v_hx,
        visit.get("hx").and_then(Value::as_str).unwrap_or(""),
    );
    let pe = visit.get("pe").cloned().unwrap_or(json!({}));
    pages
        .pe_weight
        .set_text(pe.get("weightKg").and_then(Value::as_str).unwrap_or(""));
    pages
        .pe_temp
        .set_text(pe.get("tempC").and_then(Value::as_str).unwrap_or(""));
    pages
        .pe_hr
        .set_text(pe.get("heartRate").and_then(Value::as_str).unwrap_or(""));
    pages
        .pe_rr
        .set_text(pe.get("respRate").and_then(Value::as_str).unwrap_or(""));
    set_view_text(
        &pages.v_pe_notes,
        pe.get("notes").and_then(Value::as_str).unwrap_or(""),
    );
    let assessment = visit.get("assessment").cloned().unwrap_or(json!({}));
    set_view_text(
        &pages.v_assessment,
        assessment
            .get("notes")
            .and_then(Value::as_str)
            .unwrap_or(""),
    );
    set_view_text(
        &pages.v_plan,
        visit
            .get("plan")
            .and_then(|plan| plan.get("text"))
            .and_then(Value::as_str)
            .unwrap_or(""),
    );
    *pages.diag_items.borrow_mut() = assessment
        .get("diagnoses")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    *pages.tx_items.borrow_mut() = visit
        .get("tx")
        .and_then(|tx| tx.get("items"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    *pages.rx_items.borrow_mut() = visit
        .get("rx")
        .and_then(|rx| rx.get("items"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    drop(borrowed);
    let diags: Vec<String> = pages.diag_items.borrow().iter().map(diag_label).collect();
    rebuild_text_list(&pages.diag_list, &diags);
    let txs: Vec<String> = pages
        .tx_items
        .borrow()
        .iter()
        .map(|item| {
            item.get("description")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string()
        })
        .collect();
    rebuild_text_list(&pages.tx_list, &txs);
    let rxs: Vec<String> = pages
        .rx_items
        .borrow()
        .iter()
        .map(|item| {
            format!(
                "{} {} {}",
                item.get("medication").and_then(Value::as_str).unwrap_or(""),
                item.get("dose").and_then(Value::as_str).unwrap_or(""),
                item.get("route").and_then(Value::as_str).unwrap_or("")
            )
        })
        .collect();
    rebuild_text_list(&pages.rx_list, &rxs);
}

/// Fills the patient profile detail (overview + visit history +
/// attachments, mirroring the web profile tabs) and rebuilds the
/// attachment list with delete buttons.
fn fill_patient_detail(pages: &Rc<Pages>, state: &Shared, patient_id: &str) {
    let borrowed = state.borrow();
    let Some(patient) = records(&borrowed.clinic, "patients")
        .iter()
        .find(|p| p.get("id").and_then(Value::as_str) == Some(patient_id))
        .cloned()
    else {
        return;
    };
    *pages.detail_patient.borrow_mut() = Some(patient_id.to_string());
    let owner_id = patient.get("ownerId").and_then(Value::as_str).unwrap_or("");
    let owner = records(&borrowed.clinic, "owners")
        .iter()
        .find(|o| o.get("id").and_then(Value::as_str) == Some(owner_id))
        .cloned()
        .unwrap_or(json!({}));
    let visits: Vec<&Value> = records(&borrowed.clinic, "visits")
        .iter()
        .filter(|v| v.get("patientId").and_then(Value::as_str) == Some(patient_id))
        .collect();
    let attachments: Vec<Value> = records(&borrowed.clinic, "attachments")
        .iter()
        .filter(|a| a.get("patientId").and_then(Value::as_str) == Some(patient_id))
        .cloned()
        .collect();
    let text = format!(
        "{} · {} · {} {}\nSex {} · Born {} · Weight {} · Microchip {}\nAllergies: {} · Alerts: {}\nOwner: {} · {} · {}\nVisits: {} · Attachments: {}",
        patient.get("name").and_then(Value::as_str).unwrap_or(""),
        patient.get("mrn").and_then(Value::as_str).unwrap_or(""),
        patient.get("species").and_then(Value::as_str).unwrap_or(""),
        patient.get("breed").and_then(Value::as_str).unwrap_or(""),
        patient.get("sex").and_then(Value::as_str).unwrap_or(""),
        patient.get("birthDate").and_then(Value::as_str).unwrap_or(""),
        patient.get("weightKg").and_then(Value::as_str).unwrap_or(""),
        patient.get("microchip").and_then(Value::as_str).unwrap_or(""),
        patient.get("allergies").and_then(Value::as_array).map_or(0, Vec::len),
        patient.get("medicalAlerts").and_then(Value::as_array).map_or(0, Vec::len),
        owner.get("name").and_then(Value::as_str).unwrap_or(""),
        owner.get("phone").and_then(Value::as_str).unwrap_or(""),
        owner.get("email").and_then(Value::as_str).unwrap_or(""),
        visits.len(),
        attachments.len(),
    );
    pages.detail_label.set_text(&text);
    clear_list(&pages.attach_list);
    drop(borrowed);
    for attachment in attachments {
        let caption = attachment
            .get("caption")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let kind = attachment
            .get("kind")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let bytes = attachment.get("bytes").and_then(Value::as_i64).unwrap_or(0);
        let attachment_id = attachment
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let storage_key = attachment
            .get("storageKey")
            .and_then(Value::as_str)
            .map(str::to_string);
        let shared = state.clone();
        let pages_clone = pages.clone();
        let button = Button::with_label("Delete");
        button.connect_clicked(move |_| {
            let mut guard = shared.borrow_mut();
            if let Some(key) = &storage_key {
                let _ = guard.engine.delete_photo(key);
            }
            let _ = guard.engine.delete_photo(&attachment_id);
            if let Some(list) = guard
                .clinic
                .get_mut("attachments")
                .and_then(Value::as_array_mut)
            {
                list.retain(|a| {
                    a.get("id").and_then(Value::as_str) != Some(attachment_id.as_str())
                });
            }
            audit(
                &mut guard.clinic,
                "attachment.remove",
                "Attachment",
                &attachment_id,
                "Removed attachment",
            );
            let result = guard.engine.save_clinic_document(&guard.clinic);
            drop(guard);
            match result {
                Ok(()) => {
                    refresh(&pages_clone, &shared);
                    fill_patient_detail(&pages_clone, &shared, &patient_id_for(&pages_clone));
                }
                Err(error) => set_status(&pages_clone, &format!("⚠ {error}")),
            }
        });
        let row_box = GtkBox::new(Orientation::Horizontal, 8);
        let text_label = label(&format!("{caption} · {kind} · {bytes} bytes"));
        text_label.set_hexpand(true);
        row_box.append(&text_label);
        if kind == "photo" {
            let viewer_pages = pages.clone();
            let viewer_state = state.clone();
            let viewer_attachment = attachment.clone();
            let view_button = Button::with_label("View");
            view_button.connect_clicked(move |_| {
                open_photo_viewer(&viewer_pages, &viewer_state, &viewer_attachment);
            });
            row_box.append(&view_button);
        }
        row_box.append(&button);
        pages.attach_list.append(&row_box);
    }
}

/// Opens a photo attachment in a small viewer window (decoded from the
/// core's data URL to a temp file GtkPicture can display).
fn open_photo_viewer(pages: &Rc<Pages>, state: &Shared, attachment: &Value) {
    use base64::Engine as _;
    let attachment_id = attachment
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("photo")
        .to_string();
    let key = attachment
        .get("storageKey")
        .and_then(Value::as_str)
        .map(str::to_string);
    let data_url = {
        let borrowed = state.borrow();
        key.as_deref()
            .and_then(|key| borrowed.engine.load_photo(key).ok())
            .or_else(|| borrowed.engine.load_photo(&attachment_id).ok())
    };
    let Some(data_url) = data_url else {
        set_status(pages, "⚠ Photo bytes are missing.");
        return;
    };
    let Some(encoded) = data_url.split(',').nth(1) else {
        set_status(pages, "⚠ Photo bytes are unreadable.");
        return;
    };
    let bytes = match base64::engine::general_purpose::STANDARD.decode(encoded) {
        Ok(bytes) => bytes,
        Err(error) => {
            set_status(pages, &format!("⚠ {error}"));
            return;
        }
    };
    let mime = attachment
        .get("mime")
        .and_then(Value::as_str)
        .unwrap_or("image/jpeg");
    let extension = match mime {
        "image/png" => "png",
        "image/gif" => "gif",
        "image/webp" => "webp",
        _ => "jpg",
    };
    let path = std::env::temp_dir().join(format!("vetcare-preview-{attachment_id}.{extension}"));
    if std::fs::write(&path, &bytes).is_err() {
        set_status(pages, "⚠ Could not stage the photo preview.");
        return;
    }
    let window = Window::builder()
        .title(
            attachment
                .get("caption")
                .and_then(Value::as_str)
                .unwrap_or("Photo"),
        )
        .default_width(640)
        .default_height(520)
        .modal(false)
        .build();
    let content = GtkBox::new(Orientation::Vertical, 8);
    content.set_margin_top(12);
    content.set_margin_bottom(12);
    content.set_margin_start(12);
    content.set_margin_end(12);
    let picture = Picture::for_filename(&path);
    picture.set_can_shrink(true);
    picture.set_size_request(600, 440);
    content.append(&picture);
    content.append(&label(
        attachment
            .get("caption")
            .and_then(Value::as_str)
            .unwrap_or(""),
    ));
    window.set_child(Some(&content));
    *pages.preview_window.borrow_mut() = Some(window.clone());
    window.present();
}

/// Rebuilds the daily-snapshots list (Settings) with restore buttons.
fn fill_snapshots(list: &ListBox, pages: &Rc<Pages>, state: &Shared) {
    clear_list(list);
    let snapshots = state
        .borrow()
        .engine
        .snapshots()
        .ok()
        .and_then(|value| value.as_array().cloned())
        .unwrap_or_default();
    for snapshot in snapshots {
        let path = snapshot
            .get("path")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let created = snapshot
            .get("manifest")
            .and_then(|manifest| manifest.get("createdAt"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let file = snapshot
            .get("file")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let shared = state.clone();
        let pages_clone = pages.clone();
        let list_clone = list.clone();
        let path_clone = path.clone();
        let button = Button::with_label("Restore");
        button.connect_clicked(move |_| {
            let result = shared
                .borrow()
                .engine
                .backup_restore(std::path::Path::new(&path_clone));
            match result {
                Ok(_) => {
                    reload(&shared);
                    refresh(&pages_clone, &shared);
                    fill_snapshots(&list_clone, &pages_clone, &shared);
                    set_status(&pages_clone, "Snapshot restored.");
                }
                Err(error) => set_status(&pages_clone, &format!("⚠ {error}")),
            }
        });
        let row = row_with(format!("{file} · {created}"), Some((String::new(), button)));
        list.append(&row);
    }
}

fn patient_id_for(pages: &Rc<Pages>) -> String {
    pages.detail_patient.borrow().clone().unwrap_or_default()
}

/// Applies an appointment lifecycle transition (guarded by the core's
/// transition table). `in_consult` also opens the encounter visit.
fn apply_appointment_status(pages: &Rc<Pages>, state: &Shared, appointment_id: &str, to: &str) {
    let shared = state.clone();
    let pages_clone = pages.clone();
    let appointment_id = appointment_id.to_string();
    let to = to.to_string();
    gtk4::glib::MainContext::default().spawn_local(async move {
        let action = json!({
            "type": "appointment.transition",
            "appointmentId": appointment_id,
            "to": to,
        });
        let result = {
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_clinic_action(&action) {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    Ok(applied["result"].clone())
                }
                Err(error) => Err(error),
            }
        };
        match result {
            Ok(result) => {
                refresh(&pages_clone, &shared);
                if let Some(visit_id) = result.get("visitId").and_then(Value::as_str) {
                    open_visit(&pages_clone, &shared, visit_id);
                    pages_clone.stack.set_visible_child_name("visits");
                    set_status(
                        &pages_clone,
                        "Visit started — fill the encounter under Visits.",
                    );
                } else {
                    set_status(&pages_clone, &format!("Appointment → {to}."));
                }
            }
            Err(error) => set_status(&pages_clone, &format!("⚠ {error}")),
        }
    });
}

/// Rebuilds every list from the in-memory documents. Called after each save.
fn refresh(pages: &Rc<Pages>, state: &Shared) {
    let borrowed = state.borrow();
    let clinic = &borrowed.clinic;
    let pharmacy = &borrowed.pharmacy;
    let shared_all = state.clone();

    // Patients (search-filtered), each with a Profile button.
    clear_list(&pages.patients_list);
    let query = entry_text(&pages.patient_search).to_lowercase();
    for patient in records(clinic, "patients") {
        let name = patient.get("name").and_then(Value::as_str).unwrap_or("");
        let mrn = patient.get("mrn").and_then(Value::as_str).unwrap_or("");
        let species = patient.get("species").and_then(Value::as_str).unwrap_or("");
        let breed = patient.get("breed").and_then(Value::as_str).unwrap_or("");
        if !query.is_empty()
            && !name.to_lowercase().contains(&query)
            && !mrn.to_lowercase().contains(&query)
        {
            continue;
        }
        let owner_id = patient.get("ownerId").and_then(Value::as_str).unwrap_or("");
        let text = format!(
            "{name} · {mrn} · {species} {breed} · owner {}",
            owner_name(clinic, owner_id)
        );
        let patient_id = patient
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let pages_clone = pages.clone();
        let shared = shared_all.clone();
        let button = Button::with_label("Profile");
        button.connect_clicked(move |_| {
            fill_patient_detail(&pages_clone, &shared, &patient_id);
        });
        pages
            .patients_list
            .append(&row_with(text, Some((String::new(), button))));
    }

    // Appointments (soonest first) with lifecycle action buttons, and the
    // waiting-queue count (checked-in appointments).
    clear_list(&pages.appointments_list);
    let mut appointments: Vec<&Value> = records(clinic, "appointments").iter().collect();
    appointments.sort_by_key(|a| {
        a.get("startsAt")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string()
    });
    let waiting = appointments
        .iter()
        .filter(|a| a.get("status").and_then(Value::as_str) == Some("checked_in"))
        .count();
    pages
        .queue_label
        .set_text(&format!("Waiting queue: {waiting} checked in"));
    for appointment in appointments {
        let patient_id = appointment
            .get("patientId")
            .and_then(Value::as_str)
            .unwrap_or("");
        let starts = appointment
            .get("startsAt")
            .and_then(Value::as_str)
            .unwrap_or("");
        let status = appointment
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("");
        let vet = appointment
            .get("vetName")
            .and_then(Value::as_str)
            .unwrap_or("");
        let reason = appointment
            .get("reason")
            .and_then(Value::as_str)
            .unwrap_or("");
        let text = format!(
            "{starts} · {} · {status} · {vet} — {reason}",
            patient_name(clinic, patient_id)
        );
        let row_box = GtkBox::new(Orientation::Horizontal, 8);
        let text_label = label(&text);
        text_label.set_hexpand(true);
        row_box.append(&text_label);
        let appointment_id = appointment
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let actions: &[(&str, &str)] = match status {
            "booked" => &[("Check in", "checked_in"), ("Cancel", "cancelled")],
            "checked_in" => &[("Start visit", "in_consult"), ("No-show", "no_show")],
            "in_consult" => &[("Complete", "completed")],
            _ => &[],
        };
        for (caption, to) in actions {
            let button = Button::with_label(caption);
            let pages_clone = pages.clone();
            let shared = shared_all.clone();
            let appointment_id_clone = appointment_id.clone();
            let to_clone = (*to).to_string();
            button.connect_clicked(move |_| {
                apply_appointment_status(&pages_clone, &shared, &appointment_id_clone, &to_clone);
            });
            row_box.append(&button);
        }
        pages.appointments_list.append(&row_box);
    }

    // Visits, each with an Open button into the structured editor.
    clear_list(&pages.visits_list);
    for visit in records(clinic, "visits") {
        let patient_id = visit.get("patientId").and_then(Value::as_str).unwrap_or("");
        let opened = visit.get("openedAt").and_then(Value::as_str).unwrap_or("");
        let cc = visit.get("cc").and_then(Value::as_str).unwrap_or("");
        let text = format!("{} · {} — {}", patient_name(clinic, patient_id), opened, cc);
        let visit_id = visit
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let pages_clone = pages.clone();
        let shared = shared_all.clone();
        let button = Button::with_label("Open");
        button.connect_clicked(move |_| {
            open_visit(&pages_clone, &shared, &visit_id);
        });
        pages
            .visits_list
            .append(&row_with(text, Some((String::new(), button))));
    }

    // Pharmacy products with derived stock levels.
    clear_list(&pages.products_list);
    let mut product_names: Vec<String> = Vec::new();
    for product in records(pharmacy, "products") {
        let id = product.get("id").and_then(Value::as_str).unwrap_or("");
        let name = product.get("name").and_then(Value::as_str).unwrap_or("");
        let sku = product.get("sku").and_then(Value::as_str).unwrap_or("");
        let unit = product.get("unit").and_then(Value::as_str).unwrap_or("");
        let stock: f64 = records(pharmacy, "batches")
            .iter()
            .filter(|batch| batch.get("productId").and_then(Value::as_str) == Some(id))
            .map(|batch| {
                vetcare_domain::batch_quantity(
                    pharmacy,
                    batch.get("id").and_then(Value::as_str).unwrap_or(""),
                )
            })
            .sum();
        product_names.push(name.to_string());
        let text = format!("{name} · SKU {sku} · stock {stock} {unit}");
        pages.products_list.append(&row_with(text, None));
    }
    let names: Vec<&str> = product_names.iter().map(String::as_str).collect();
    pages
        .ph_product
        .set_model(Some(&gtk4::StringList::new(&names)));
    pages
        .sell_product
        .set_model(Some(&gtk4::StringList::new(&names)));

    // Batch picker for stock adjustments (label ⇔ batch id kept in Pages).
    let mut batch_labels: Vec<String> = Vec::new();
    let mut batch_ids: Vec<String> = Vec::new();
    for batch in records(pharmacy, "batches") {
        let batch_id = batch.get("id").and_then(Value::as_str).unwrap_or("");
        let product_id = batch.get("productId").and_then(Value::as_str).unwrap_or("");
        let product_name = records(pharmacy, "products")
            .iter()
            .find(|p| p.get("id").and_then(Value::as_str) == Some(product_id))
            .and_then(|p| p.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let qty = vetcare_domain::batch_quantity(pharmacy, batch_id);
        batch_labels.push(format!(
            "{product_name} · batch {} · {qty}",
            batch
                .get("batchNumber")
                .and_then(Value::as_str)
                .unwrap_or("")
        ));
        batch_ids.push(batch_id.to_string());
    }
    drop(borrowed);
    *pages.bat_ids.borrow_mut() = batch_ids;
    let batch_refs: Vec<&str> = batch_labels.iter().map(String::as_str).collect();
    pages
        .bat_product
        .set_model(Some(&gtk4::StringList::new(&batch_refs)));

    // Settings fields.
    let borrowed = state.borrow();
    if let Some(clinic_record) = borrowed.clinic.get("clinic") {
        pages.clinic_name.set_text(
            clinic_record
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(""),
        );
        pages.clinic_address.set_text(
            clinic_record
                .get("address")
                .and_then(Value::as_str)
                .unwrap_or(""),
        );
        pages.clinic_phone.set_text(
            clinic_record
                .get("phone")
                .and_then(Value::as_str)
                .unwrap_or(""),
        );
        pages.clinic_email.set_text(
            clinic_record
                .get("email")
                .and_then(Value::as_str)
                .unwrap_or(""),
        );
    }
    if let Some(pharmacy_record) = borrowed.pharmacy.get("pharmacy") {
        pages.pharmacy_name.set_text(
            pharmacy_record
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(""),
        );
    }
}

fn fail(pages: &Pages, error: &str) {
    set_status(pages, &format!("⚠ {error}"));
}

/// Runs blocking sync work on a thread and delivers the result back on
/// the GTK main loop (review point 5: sync/backup must not freeze the UI).
fn spawn_sync_work<T, F, D>(button: &Button, work: F, done: D)
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
    D: FnOnce(Result<T, String>) + 'static,
{
    button.set_sensitive(false);
    let (tx, rx) = std::sync::mpsc::channel::<Result<T, String>>();
    std::thread::spawn(move || {
        let _ = tx.send(work());
    });
    let rx = Rc::new(RefCell::new(Some(rx)));
    let mut done = Some(done);
    let button = button.clone();
    let _source = gtk4::glib::timeout_add_local(std::time::Duration::from_millis(120), move || {
        match rx.borrow().as_ref().map(|r| r.try_recv()) {
            Some(Ok(result)) => {
                button.set_sensitive(true);
                if let Some(callback) = done.take() {
                    callback(result);
                }
                gtk4::glib::ControlFlow::Break
            }
            Some(Err(std::sync::mpsc::TryRecvError::Empty)) => gtk4::glib::ControlFlow::Continue,
            _ => {
                button.set_sensitive(true);
                gtk4::glib::ControlFlow::Break
            }
        }
    });
}

fn build_ui(app: &Application, state: Shared) {
    let window = ApplicationWindow::builder()
        .application(app)
        .title("VetCare")
        .default_width(1150)
        .default_height(760)
        .build();

    let root = GtkBox::new(Orientation::Vertical, 0);
    let header = HeaderBar::new();
    header.set_title_widget(Some(&label("VetCare — clinic management")));
    root.append(&header);

    let body = GtkBox::new(Orientation::Horizontal, 0);
    root.append(&body);
    body.set_vexpand(true);

    let sidebar = GtkBox::new(Orientation::Vertical, 6);
    sidebar.set_margin_top(10);
    sidebar.set_margin_bottom(10);
    sidebar.set_margin_start(10);
    sidebar.set_margin_end(10);
    sidebar.set_size_request(190, -1);
    body.append(&sidebar);

    let stack = Stack::new();
    stack.set_hexpand(true);
    body.append(&stack);

    let status = label("");
    status.set_wrap(true);

    // --- shared widgets whose refs refresh() needs -------------------------
    let patient_search = entry("Search patients by name or MRN…");
    let patients_list = ListBox::new();
    let appointments_list = ListBox::new();
    let visits_list = ListBox::new();
    let products_list = ListBox::new();

    let clinic_name = entry("Clinic name");
    let clinic_address = entry("Address");
    let clinic_phone = entry("Phone");
    let clinic_email = entry("Email");
    let pharmacy_name = entry("Pharmacy name");

    let ph_product = DropDown::from_strings(&["(no products yet)"]);
    let sell_product = DropDown::from_strings(&["(no products yet)"]);
    let sell_kind = DropDown::from_strings(&["Retail sale", "Clinical dispensing"]);

    // Parity widgets created up front so refresh() can rebuild them.
    let queue_label = label("");
    let detail_label = label("Select a patient (Profile) to see their record.");
    let detail_patient: Rc<RefCell<Option<String>>> = Rc::new(RefCell::new(None));
    let attach_list = ListBox::new();
    let attach_path = entry("Photo/document file path to attach");
    let bat_product = DropDown::from_strings(&["(no batches yet)"]);
    let bat_ids: Rc<RefCell<Vec<String>>> = Rc::new(RefCell::new(Vec::new()));
    let current_visit: Rc<RefCell<Option<String>>> = Rc::new(RefCell::new(None));
    let v_cc = text_view("Chief complaint (CC)");
    let v_hx = text_view("History (Hx)");
    let v_pe_notes = text_view("Physical examination notes (PE)");
    let v_assessment = text_view("Assessment notes");
    let v_plan = text_view("Plan");
    let pe_weight = entry("Weight (kg)");
    let pe_temp = entry("Temp (°C)");
    let pe_hr = entry("Heart rate");
    let pe_rr = entry("Resp. rate");
    let diag_input = entry("Diagnosis text");
    let diag_status = DropDown::from_strings(&["provisional", "confirmed"]);
    let diag_list = ListBox::new();
    let diag_items: Rc<RefCell<Vec<Value>>> = Rc::new(RefCell::new(Vec::new()));
    let tx_input = entry("Treatment performed (TX)");
    let tx_list = ListBox::new();
    let tx_items: Rc<RefCell<Vec<Value>>> = Rc::new(RefCell::new(Vec::new()));
    let rx_med = entry("Medication (RX)");
    let rx_dose = entry("Dose");
    let rx_route = entry("Route");
    let rx_list = ListBox::new();
    let rx_items: Rc<RefCell<Vec<Value>>> = Rc::new(RefCell::new(Vec::new()));
    let preview_window: Rc<RefCell<Option<Window>>> = Rc::new(RefCell::new(None));

    let pages = Rc::new(Pages {
        patients_list: patients_list.clone(),
        patient_search: patient_search.clone(),
        appointments_list: appointments_list.clone(),
        visits_list: visits_list.clone(),
        products_list: products_list.clone(),
        status: status.clone(),
        stack: stack.clone(),
        clinic_name: clinic_name.clone(),
        clinic_address: clinic_address.clone(),
        clinic_phone: clinic_phone.clone(),
        clinic_email: clinic_email.clone(),
        pharmacy_name: pharmacy_name.clone(),
        ph_product: ph_product.clone(),
        sell_product: sell_product.clone(),
        queue_label: queue_label.clone(),
        detail_label: detail_label.clone(),
        detail_patient: detail_patient.clone(),
        attach_list: attach_list.clone(),
        attach_path: attach_path.clone(),
        bat_product: bat_product.clone(),
        bat_ids: bat_ids.clone(),
        current_visit: current_visit.clone(),
        v_cc: v_cc.clone(),
        v_hx: v_hx.clone(),
        v_pe_notes: v_pe_notes.clone(),
        v_assessment: v_assessment.clone(),
        v_plan: v_plan.clone(),
        pe_weight: pe_weight.clone(),
        pe_temp: pe_temp.clone(),
        pe_hr: pe_hr.clone(),
        pe_rr: pe_rr.clone(),
        diag_input: diag_input.clone(),
        diag_status: diag_status.clone(),
        diag_list: diag_list.clone(),
        diag_items: diag_items.clone(),
        tx_input: tx_input.clone(),
        tx_list: tx_list.clone(),
        tx_items: tx_items.clone(),
        rx_med: rx_med.clone(),
        rx_dose: rx_dose.clone(),
        rx_route: rx_route.clone(),
        rx_list: rx_list.clone(),
        rx_items: rx_items.clone(),
        preview_window: preview_window.clone(),
    });

    let nav = |text: &str, page: &str, sidebar: &GtkBox, stack: Stack| {
        let button = Button::with_label(text);
        let stack = stack.clone();
        let page = page.to_string();
        button.connect_clicked(move |_| {
            stack.set_visible_child_name(&page);
        });
        sidebar.append(&button);
    };
    nav("Patients", "patients", &sidebar, stack.clone());
    nav("Appointments", "appointments", &sidebar, stack.clone());
    nav("Visits", "visits", &sidebar, stack.clone());
    nav("Pharmacy", "pharmacy", &sidebar, stack.clone());
    nav("Settings", "settings", &sidebar, stack.clone());
    sidebar.append(&Separator::new(Orientation::Horizontal));
    sidebar.append(&status);

    // --- onboarding ----------------------------------------------------------
    let onboarding = GtkBox::new(Orientation::Vertical, 10);
    onboarding.set_margin_top(24);
    onboarding.set_margin_bottom(24);
    onboarding.set_margin_start(24);
    onboarding.set_margin_end(24);
    onboarding.append(&heading("Welcome to VetCare"));
    onboarding.append(&label(
        "Name your clinic to create the local store. Everything stays on this device.",
    ));
    let ob_clinic = entry("Clinic name (e.g. Baan Sathorn Animal Clinic)");
    let ob_timezone = entry("Timezone (e.g. Asia/Bangkok)");
    ob_timezone.set_text("Asia/Bangkok");
    onboarding.append(&ob_clinic);
    onboarding.append(&ob_timezone);
    let ob_pharmacy = entry("Pharmacy name (optional)");
    onboarding.append(&ob_pharmacy);
    let ob_button = Button::with_label("Create clinic");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let ob_clinic = ob_clinic.clone();
        let ob_timezone = ob_timezone.clone();
        let ob_pharmacy = ob_pharmacy.clone();
        ob_button.connect_clicked(move |_| {
            let mut state = shared.borrow_mut();
            let name = entry_text(&ob_clinic);
            let timezone = entry_text(&ob_timezone);
            let timezone = if timezone.trim().is_empty() {
                "Asia/Bangkok"
            } else {
                timezone.trim()
            };
            let clinic = vetcare_domain::new_clinic_document(&new_id(), name.trim(), timezone);
            if let Err(error) = state.engine.save_clinic_document(&clinic) {
                drop(state);
                fail(&pages, &error);
                return;
            }
            state.clinic = clinic;
            let pharmacy_name = entry_text(&ob_pharmacy);
            let pharmacy_name = if pharmacy_name.trim().is_empty() {
                format!("{} Pharmacy", name.trim())
            } else {
                pharmacy_name.trim().to_string()
            };
            let pharmacy =
                vetcare_domain::new_pharmacy_document(&new_id(), &pharmacy_name, timezone);
            if let Err(error) = state.engine.save_pharmacy_document(&pharmacy) {
                drop(state);
                fail(&pages, &error);
                return;
            }
            state.pharmacy = pharmacy;
            drop(state);
            refresh(&pages, &shared);
            set_status(
                &pages,
                "Clinic created. Add your first patient under Patients.",
            );
            pages.stack.set_visible_child_name("patients");
        });
    }
    onboarding.append(&ob_button);
    stack.add_titled(&onboarding, Some("onboarding"), "Welcome");

    // --- patients ------------------------------------------------------------
    let patients_page = GtkBox::new(Orientation::Vertical, 10);
    patients_page.set_margin_top(16);
    patients_page.set_margin_bottom(16);
    patients_page.set_margin_start(16);
    patients_page.set_margin_end(16);
    patients_page.append(&heading("Patients"));
    patients_page.append(&patient_search);
    {
        let shared = state.clone();
        let pages = pages.clone();
        patient_search.connect_changed(move |_| refresh(&pages, &shared));
    }
    let patients_scroll = ScrolledWindow::new();
    patients_scroll.set_vexpand(true);
    patients_scroll.set_child(Some(&patients_list));
    patients_page.append(&patients_scroll);
    patients_page.append(&Separator::new(Orientation::Horizontal));
    patients_page.append(&label(
        "Patient profile (Overview · Visit history · Files):",
    ));
    patients_page.append(&pages.detail_label);
    let attach_scroll = ScrolledWindow::new();
    attach_scroll.set_size_request(-1, 110);
    attach_scroll.set_child(Some(&pages.attach_list));
    patients_page.append(&attach_scroll);
    patients_page.append(&pages.attach_path);
    let detail_row = GtkBox::new(Orientation::Horizontal, 8);
    let attach_button = Button::with_label("Attach file from path");
    let detail_visit_button = Button::with_label("Start visit for this patient");
    detail_row.append(&attach_button);
    detail_row.append(&detail_visit_button);
    patients_page.append(&detail_row);
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        attach_button.connect_clicked(move |_| {
            use base64::Engine as _;
            let patient_id = pages_clone.detail_patient.borrow().clone();
            let Some(patient_id) = patient_id else {
                set_status(&pages_clone, "⚠ Select a patient profile first.");
                return;
            };
            let path = PathBuf::from(entry_text(&pages_clone.attach_path));
            let bytes = match std::fs::read(&path) {
                Ok(bytes) => bytes,
                Err(error) => {
                    set_status(&pages_clone, &format!("⚠ {error}"));
                    return;
                }
            };
            let extension = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or("")
                .to_lowercase();
            let (mime, kind) = match extension.as_str() {
                "jpg" | "jpeg" => ("image/jpeg", "photo"),
                "png" => ("image/png", "photo"),
                "webp" => ("image/webp", "photo"),
                "gif" => ("image/gif", "photo"),
                "pdf" => ("application/pdf", "document"),
                _ => ("application/octet-stream", "document"),
            };
            let attachment_id = new_id();
            let data_url = format!(
                "data:{mime};base64,{}",
                base64::engine::general_purpose::STANDARD.encode(&bytes)
            );
            let byte_count = bytes.len() as i64;
            let caption = path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("attachment")
                .to_string();
            let mut guard = shared.borrow_mut();
            let saved_key = match guard.engine.save_photo(&attachment_id, &data_url) {
                Ok(key) => key,
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                    return;
                }
            };
            if let Some(list) = guard
                .clinic
                .get_mut("attachments")
                .and_then(Value::as_array_mut)
            {
                list.push(json!({
                    "id": attachment_id,
                    "patientId": patient_id,
                    "kind": kind,
                    "caption": caption,
                    "mime": mime,
                    "bytes": byte_count,
                    "storage": "local-file",
                    "storageKey": saved_key,
                    "createdAt": now_iso(),
                }));
            }
            audit(
                &mut guard.clinic,
                "attachment.add",
                "Attachment",
                &attachment_id,
                "Attached a file",
            );
            let result = guard.engine.save_clinic_document(&guard.clinic);
            drop(guard);
            match result {
                Ok(()) => {
                    refresh(&pages_clone, &shared);
                    fill_patient_detail(&pages_clone, &shared, &patient_id);
                    set_status(&pages_clone, "File attached.");
                }
                Err(error) => set_status(&pages_clone, &format!("⚠ {error}")),
            }
        });
    }
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        detail_visit_button.connect_clicked(move |_| {
            let patient_id = pages_clone.detail_patient.borrow().clone();
            let Some(patient_id) = patient_id else {
                set_status(&pages_clone, "⚠ Select a patient profile first.");
                return;
            };
            let action = json!({ "type": "visit.start", "patientId": patient_id });
            let mut guard = shared.borrow_mut();
            let applied = guard.engine.apply_clinic_action(&action);
            match applied {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    let visit_id = applied["result"]["visitId"]
                        .as_str()
                        .unwrap_or("")
                        .to_string();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    open_visit(&pages_clone, &shared, &visit_id);
                    pages_clone.stack.set_visible_child_name("visits");
                    set_status(
                        &pages_clone,
                        "Visit started — fill the encounter under Visits.",
                    );
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                }
            }
        });
    }
    detail_row.append(&attach_button);
    detail_row.append(&detail_visit_button);
    patients_page.append(&detail_row);
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        attach_button.connect_clicked(move |_| {
            use base64::Engine as _;
            let patient_id = pages_clone.detail_patient.borrow().clone();
            let Some(patient_id) = patient_id else {
                set_status(&pages_clone, "⚠ Select a patient profile first.");
                return;
            };
            let path = PathBuf::from(entry_text(&pages_clone.attach_path));
            let bytes = match std::fs::read(&path) {
                Ok(bytes) => bytes,
                Err(error) => {
                    set_status(&pages_clone, &format!("⚠ {error}"));
                    return;
                }
            };
            let extension = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or("")
                .to_lowercase();
            let (mime, kind) = match extension.as_str() {
                "jpg" | "jpeg" => ("image/jpeg", "photo"),
                "png" => ("image/png", "photo"),
                "webp" => ("image/webp", "photo"),
                "gif" => ("image/gif", "photo"),
                "pdf" => ("application/pdf", "document"),
                _ => ("application/octet-stream", "document"),
            };
            let attachment_id = new_id();
            let data_url = format!(
                "data:{mime};base64,{}",
                base64::engine::general_purpose::STANDARD.encode(&bytes)
            );
            let byte_count = bytes.len() as i64;
            let caption = path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("attachment")
                .to_string();
            let mut guard = shared.borrow_mut();
            let saved_key = match guard.engine.save_photo(&attachment_id, &data_url) {
                Ok(key) => key,
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                    return;
                }
            };
            if let Some(list) = guard
                .clinic
                .get_mut("attachments")
                .and_then(Value::as_array_mut)
            {
                list.push(json!({
                    "id": attachment_id,
                    "patientId": patient_id,
                    "kind": kind,
                    "caption": caption,
                    "mime": mime,
                    "bytes": byte_count,
                    "storage": "local-file",
                    "storageKey": saved_key,
                    "createdAt": now_iso(),
                }));
            }
            audit(
                &mut guard.clinic,
                "attachment.add",
                "Attachment",
                &attachment_id,
                "Attached a file",
            );
            let result = guard.engine.save_clinic_document(&guard.clinic);
            drop(guard);
            match result {
                Ok(()) => {
                    refresh(&pages_clone, &shared);
                    fill_patient_detail(&pages_clone, &shared, &patient_id);
                    set_status(&pages_clone, "File attached.");
                }
                Err(error) => set_status(&pages_clone, &format!("⚠ {error}")),
            }
        });
    }
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        detail_visit_button.connect_clicked(move |_| {
            let patient_id = pages_clone.detail_patient.borrow().clone();
            let Some(patient_id) = patient_id else {
                set_status(&pages_clone, "⚠ Select a patient profile first.");
                return;
            };
            let visit_id = new_id();
            let mut guard = shared.borrow_mut();
            let visit = vetcare_domain::blank_visit(&visit_id, &patient_id, &now_iso());
            if let Some(visits) = guard.clinic.get_mut("visits").and_then(Value::as_array_mut) {
                visits.push(visit);
            }
            audit(
                &mut guard.clinic,
                "visit.start",
                "Visit",
                &visit_id,
                "Started visit",
            );
            let result = guard.engine.save_clinic_document(&guard.clinic);
            drop(guard);
            match result {
                Ok(()) => {
                    refresh(&pages_clone, &shared);
                    open_visit(&pages_clone, &shared, &visit_id);
                    pages_clone.stack.set_visible_child_name("visits");
                    set_status(
                        &pages_clone,
                        "Visit started — fill the encounter under Visits.",
                    );
                }
                Err(error) => set_status(&pages_clone, &format!("⚠ {error}")),
            }
        });
    }
    patients_page.append(&Separator::new(Orientation::Horizontal));
    patients_page.append(&label(
        "Register a patient (owner is found or created by phone):",
    ));
    let p_name = entry("Patient name");
    let p_species = DropDown::from_strings(&["Dog", "Cat", "Rabbit", "Bird", "Other"]);
    let p_breed = entry("Breed");
    let p_sex = DropDown::from_strings(&[
        "Male",
        "Female",
        "Male (neutered)",
        "Female (spayed)",
        "Unknown",
    ]);
    let p_birth = entry("Birth date (YYYY-MM-DD, optional)");
    let p_weight = entry("Weight kg (optional)");
    let p_owner = entry("Owner name");
    let p_phone = entry("Owner phone");
    patients_page.append(&p_name);
    patients_page.append(&p_breed);
    patients_page.append(&p_birth);
    patients_page.append(&p_weight);
    patients_page.append(&p_owner);
    patients_page.append(&p_phone);
    patients_page.append(&p_species);
    patients_page.append(&p_sex);
    let p_button = Button::with_label("Register patient");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (
            p_name.clone(),
            p_species.clone(),
            p_breed.clone(),
            p_sex.clone(),
            p_birth.clone(),
            p_weight.clone(),
            p_owner.clone(),
            p_phone.clone(),
        );
        p_button.connect_clicked(move |_| {
            let (p_name, p_species, p_breed, p_sex, p_birth, p_weight, p_owner, p_phone) = &fields;
            if entry_text(p_name).trim().is_empty() || entry_text(p_phone).trim().is_empty() {
                set_status(&pages, "⚠ Patient name and owner phone are required.");
                return;
            }
            let sex = [
                "Male",
                "Female",
                "Male (neutered)",
                "Female (spayed)",
                "Unknown",
            ][p_sex.selected() as usize];
            let species = ["Dog", "Cat", "Rabbit", "Bird", "Other"][p_species.selected() as usize];
            let year: i32 = Utc::now().format("%Y").to_string().parse().unwrap_or(2026);
            let action = json!({
                "type": "patient.register",
                "ownerName": entry_text(p_owner).trim(),
                "ownerPhone": entry_text(p_phone).trim(),
                "patient": {
                    "name": entry_text(p_name).trim(),
                    "species": species,
                    "breed": entry_text(p_breed).trim(),
                    "sex": sex,
                    "birthDate": entry_text(p_birth).trim(),
                    "weightKg": entry_text(p_weight).trim(),
                },
                "year": year,
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_clinic_action(&action) {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    let mrn = applied["result"]["mrn"].as_str().unwrap_or("").to_string();
                    drop(guard);
                    refresh(&pages, &shared);
                    set_status(&pages, &format!("Registered with MRN {mrn}."));
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    patients_page.append(&p_button);
    stack.add_titled(&patients_page, Some("patients"), "Patients");

    // --- appointments ----------------------------------------------------------
    let appointments_page = GtkBox::new(Orientation::Vertical, 10);
    appointments_page.set_margin_top(16);
    appointments_page.set_margin_bottom(16);
    appointments_page.set_margin_start(16);
    appointments_page.set_margin_end(16);
    appointments_page.append(&heading("Appointments"));
    appointments_page.append(&pages.queue_label);
    let ap_scroll = ScrolledWindow::new();
    ap_scroll.set_vexpand(true);
    ap_scroll.set_child(Some(&appointments_list));
    appointments_page.append(&ap_scroll);
    appointments_page.append(&Separator::new(Orientation::Horizontal));
    appointments_page.append(&label("Book: patient MRN or name, then date/time (UTC):"));
    let a_patient = entry("Patient MRN (searches your patients)");
    let a_when = entry("Date/time (YYYY-MM-DD HH:MM)");
    let a_duration = spin(5.0, 240.0, 30.0);
    let a_vet = entry("Veterinarian name");
    let a_reason = entry("Reason");
    let a_clash = label("");
    appointments_page.append(&a_patient);
    appointments_page.append(&a_when);
    let duration_row = GtkBox::new(Orientation::Horizontal, 8);
    duration_row.append(&label("Duration (min)"));
    duration_row.append(&a_duration);
    appointments_page.append(&duration_row);
    appointments_page.append(&a_vet);
    appointments_page.append(&a_reason);
    appointments_page.append(&a_clash);
    let a_button = Button::with_label("Book appointment");
    let clash_ack = Rc::new(RefCell::new(false));
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (
            a_patient.clone(),
            a_when.clone(),
            a_duration.clone(),
            a_vet.clone(),
            a_reason.clone(),
            a_clash.clone(),
        );
        a_button.connect_clicked(move |_| {
            let (a_patient, a_when, a_duration, a_vet, a_reason, a_clash) = &fields;
            let query = entry_text(a_patient);
            let patient_id = {
                let borrowed = shared.borrow();
                records(&borrowed.clinic, "patients")
                    .iter()
                    .find(|p| {
                        p.get("mrn").and_then(Value::as_str) == Some(query.trim())
                            || p.get("name").and_then(Value::as_str) == Some(query.trim())
                    })
                    .and_then(|p| p.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            let Some(patient_id) = patient_id else {
                set_status(&pages, "⚠ No patient matches that MRN or name.");
                return;
            };
            let starts_at = match parse_time(&entry_text(a_when)) {
                Ok(parsed) => parsed,
                Err(error) => {
                    set_status(&pages, &format!("⚠ {error}"));
                    return;
                }
            };
            let action = json!({
                "type": "appointment.book",
                "patientId": patient_id,
                "startsAt": starts_at,
                "durationMin": a_duration.value() as i64,
                "reason": entry_text(a_reason).trim(),
                "vetName": entry_text(a_vet).trim(),
                "allowClash": *clash_ack.borrow(),
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_clinic_action(&action) {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    drop(guard);
                    *clash_ack.borrow_mut() = false;
                    a_clash.set_text("");
                    refresh(&pages, &shared);
                    set_status(&pages, "Appointment booked.");
                }
                Err(error) if error.starts_with("appointment_clash") => {
                    drop(guard);
                    *clash_ack.borrow_mut() = true;
                    a_clash.set_text(&format!("⚠ {error} — click Book again to book anyway."));
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    appointments_page.append(&a_button);
    appointments_page.append(&Separator::new(Orientation::Horizontal));
    appointments_page.append(&label("Walk-in (checked in now, joins the waiting queue):"));
    let walk_patient = entry("Patient MRN or name");
    let walk_reason = entry("Reason");
    appointments_page.append(&walk_patient);
    appointments_page.append(&walk_reason);
    let walk_button = Button::with_label("Walk in");
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        let walk_patient = walk_patient.clone();
        let walk_reason = walk_reason.clone();
        walk_button.connect_clicked(move |_| {
            let query = entry_text(&walk_patient);
            let patient_id = {
                let borrowed = shared.borrow();
                records(&borrowed.clinic, "patients")
                    .iter()
                    .find(|p| {
                        p.get("mrn").and_then(Value::as_str) == Some(query.trim())
                            || p.get("name").and_then(Value::as_str) == Some(query.trim())
                    })
                    .and_then(|p| p.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            let Some(patient_id) = patient_id else {
                set_status(&pages_clone, "⚠ No patient matches that MRN or name.");
                return;
            };
            let action = json!({
                "type": "appointment.walkIn",
                "patientId": patient_id,
                "reason": entry_text(&walk_reason).trim(),
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_clinic_action(&action) {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    set_status(&pages_clone, "Walk-in checked in (waiting queue).");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                }
            }
        });
    }
    appointments_page.append(&walk_button);
    appointments_page.append(&label(
        "Lifecycle: booked → checked_in → in_consult → completed (cancelled/no_show exits). Use Visits to start and finish encounters.",
    ));
    stack.add_titled(&appointments_page, Some("appointments"), "Appointments");

    // --- visits ------------------------------------------------------------------
    let visits_page = GtkBox::new(Orientation::Vertical, 10);
    visits_page.set_margin_top(16);
    visits_page.set_margin_bottom(16);
    visits_page.set_margin_start(16);
    visits_page.set_margin_end(16);
    visits_page.append(&heading("Visits"));
    let v_scroll = ScrolledWindow::new();
    v_scroll.set_size_request(-1, 140);
    v_scroll.set_child(Some(&pages.visits_list));
    visits_page.append(&v_scroll);
    let v_patient = entry("Patient MRN or name");
    let v_start = Button::with_label("Start visit for patient");
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        let v_patient = v_patient.clone();
        v_start.connect_clicked(move |_| {
            let query = entry_text(&v_patient);
            let patient_id = {
                let borrowed = shared.borrow();
                records(&borrowed.clinic, "patients")
                    .iter()
                    .find(|p| {
                        p.get("mrn").and_then(Value::as_str) == Some(query.trim())
                            || p.get("name").and_then(Value::as_str) == Some(query.trim())
                    })
                    .and_then(|p| p.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            let Some(patient_id) = patient_id else {
                set_status(&pages_clone, "⚠ No patient matches that MRN or name.");
                return;
            };
            let action = json!({ "type": "visit.start", "patientId": patient_id });
            let mut guard = shared.borrow_mut();
            let applied = guard.engine.apply_clinic_action(&action);
            match applied {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    let visit_id = applied["result"]["visitId"]
                        .as_str()
                        .unwrap_or("")
                        .to_string();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    open_visit(&pages_clone, &shared, &visit_id);
                    set_status(
                        &pages_clone,
                        "Visit started — fill the encounter below and Save.",
                    );
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                }
            }
        });
    }
    visits_page.append(&v_patient);
    visits_page.append(&v_start);
    visits_page.append(&Separator::new(Orientation::Horizontal));
    visits_page.append(&label("Encounter — CC · Hx · PE · Assessment · TX · RX · Plan (stays editable; corrections in place):"));
    visits_page.append(&label("CC — chief complaint"));
    visits_page.append(&pages.v_cc);
    visits_page.append(&label("Hx — history"));
    visits_page.append(&pages.v_hx);
    let pe_row = GtkBox::new(Orientation::Horizontal, 6);
    pe_row.append(&pages.pe_weight);
    pe_row.append(&pages.pe_temp);
    pe_row.append(&pages.pe_hr);
    pe_row.append(&pages.pe_rr);
    visits_page.append(&pe_row);
    visits_page.append(&label("PE — examination notes"));
    visits_page.append(&pages.v_pe_notes);
    visits_page.append(&label("Assessment notes"));
    visits_page.append(&pages.v_assessment);
    let diag_row = GtkBox::new(Orientation::Horizontal, 6);
    diag_row.append(&pages.diag_input);
    diag_row.append(&pages.diag_status);
    let diag_add = Button::with_label("Add diagnosis");
    diag_row.append(&diag_add);
    visits_page.append(&diag_row);
    visits_page.append(&pages.diag_list);
    {
        let pages_clone = pages.clone();
        diag_add.connect_clicked(move |_| {
            let text = entry_text(&pages_clone.diag_input);
            if text.trim().is_empty() {
                return;
            }
            let status = if pages_clone.diag_status.selected() == 1 {
                "confirmed"
            } else {
                "provisional"
            };
            pages_clone.diag_items.borrow_mut().push(json!({
                "id": new_id(),
                "text": text.trim(),
                "status": status,
            }));
            pages_clone.diag_input.set_text("");
            let items: Vec<String> = pages_clone
                .diag_items
                .borrow()
                .iter()
                .map(diag_label)
                .collect();
            rebuild_text_list(&pages_clone.diag_list, &items);
        });
    }
    let tx_row = GtkBox::new(Orientation::Horizontal, 6);
    tx_row.append(&pages.tx_input);
    let tx_add = Button::with_label("Add treatment (TX)");
    tx_row.append(&tx_add);
    visits_page.append(&tx_row);
    visits_page.append(&pages.tx_list);
    {
        let pages_clone = pages.clone();
        tx_add.connect_clicked(move |_| {
            let text = entry_text(&pages_clone.tx_input);
            if text.trim().is_empty() {
                return;
            }
            pages_clone.tx_items.borrow_mut().push(json!({
                "id": new_id(),
                "description": text.trim(),
            }));
            pages_clone.tx_input.set_text("");
            let items: Vec<String> = pages_clone
                .tx_items
                .borrow()
                .iter()
                .map(|item| {
                    item.get("description")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string()
                })
                .collect();
            rebuild_text_list(&pages_clone.tx_list, &items);
        });
    }
    let rx_row = GtkBox::new(Orientation::Horizontal, 6);
    rx_row.append(&pages.rx_med);
    rx_row.append(&pages.rx_dose);
    rx_row.append(&pages.rx_route);
    let rx_add = Button::with_label("Add prescription (RX)");
    rx_row.append(&rx_add);
    visits_page.append(&rx_row);
    visits_page.append(&pages.rx_list);
    {
        let pages_clone = pages.clone();
        rx_add.connect_clicked(move |_| {
            let medication = entry_text(&pages_clone.rx_med);
            if medication.trim().is_empty() {
                return;
            }
            pages_clone.rx_items.borrow_mut().push(json!({
                "id": new_id(),
                "medication": medication.trim(),
                "dose": entry_text(&pages_clone.rx_dose).trim(),
                "route": entry_text(&pages_clone.rx_route).trim(),
                "frequency": "",
                "duration": "",
            }));
            pages_clone.rx_med.set_text("");
            pages_clone.rx_dose.set_text("");
            pages_clone.rx_route.set_text("");
            let items: Vec<String> = pages_clone
                .rx_items
                .borrow()
                .iter()
                .map(|item| {
                    format!(
                        "{} {} {}",
                        item.get("medication").and_then(Value::as_str).unwrap_or(""),
                        item.get("dose").and_then(Value::as_str).unwrap_or(""),
                        item.get("route").and_then(Value::as_str).unwrap_or("")
                    )
                })
                .collect();
            rebuild_text_list(&pages_clone.rx_list, &items);
        });
    }
    visits_page.append(&label("Plan"));
    visits_page.append(&pages.v_plan);
    let v_save = Button::with_label("Save encounter");
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        v_save.connect_clicked(move |_| {
            let Some(visit_id) = pages_clone.current_visit.borrow().clone() else {
                set_status(&pages_clone, "⚠ Start or open a visit first.");
                return;
            };
            let mut guard = shared.borrow_mut();
            let found = records(&guard.clinic, "visits")
                .iter()
                .any(|v| v.get("id").and_then(Value::as_str) == Some(visit_id.as_str()));
            if !found {
                drop(guard);
                set_status(&pages_clone, "⚠ The current visit no longer exists.");
                return;
            }
            let diagnoses = pages_clone.diag_items.borrow().clone();
            let treatments = pages_clone.tx_items.borrow().clone();
            let prescriptions = pages_clone.rx_items.borrow().clone();
            if let Some(visits) = guard.clinic.get_mut("visits").and_then(Value::as_array_mut) {
                if let Some(visit) = visits
                    .iter_mut()
                    .find(|v| v.get("id").and_then(Value::as_str) == Some(visit_id.as_str()))
                {
                    visit["cc"] = json!(view_text(&pages_clone.v_cc));
                    visit["hx"] = json!(view_text(&pages_clone.v_hx));
                    visit["pe"] = json!({
                        "weightKg": entry_text(&pages_clone.pe_weight),
                        "tempC": entry_text(&pages_clone.pe_temp),
                        "heartRate": entry_text(&pages_clone.pe_hr),
                        "respRate": entry_text(&pages_clone.pe_rr),
                        "notes": view_text(&pages_clone.v_pe_notes),
                    });
                    visit["assessment"] = json!({
                        "notes": view_text(&pages_clone.v_assessment),
                        "diagnoses": diagnoses,
                    });
                    visit["tx"] = json!({ "items": treatments });
                    visit["rx"] = json!({ "items": prescriptions });
                    visit["plan"]["text"] = json!(view_text(&pages_clone.v_plan));
                    visit["version"] =
                        json!(visit.get("version").and_then(Value::as_i64).unwrap_or(1) + 1);
                }
            }
            let result = guard.engine.save_clinic_document(&guard.clinic);
            drop(guard);
            match result {
                Ok(()) => {
                    refresh(&pages_clone, &shared);
                    set_status(&pages_clone, "Encounter saved.");
                }
                Err(error) => set_status(&pages_clone, &format!("⚠ {error}")),
            }
        });
    }
    visits_page.append(&v_save);
    stack.add_titled(&visits_page, Some("visits"), "Visits");

    // --- pharmacy ------------------------------------------------------------------
    let pharmacy_page = GtkBox::new(Orientation::Vertical, 10);
    pharmacy_page.set_margin_top(16);
    pharmacy_page.set_margin_bottom(16);
    pharmacy_page.set_margin_start(16);
    pharmacy_page.set_margin_end(16);
    pharmacy_page.append(&heading("Pharmacy"));
    let ph_scroll = ScrolledWindow::new();
    ph_scroll.set_vexpand(true);
    ph_scroll.set_size_request(-1, 150);
    ph_scroll.set_child(Some(&products_list));
    pharmacy_page.append(&ph_scroll);
    pharmacy_page.append(&Separator::new(Orientation::Horizontal));
    pharmacy_page.append(&label("Add product:"));
    let prod_name = entry("Product name");
    let prod_sku = entry("SKU");
    let prod_unit = entry("Unit (bottle, tablet, …)");
    let prod_buy = entry("Purchase price (THB)");
    let prod_sell = entry("Selling price (THB)");
    for field in [&prod_name, &prod_sku, &prod_unit, &prod_buy, &prod_sell] {
        pharmacy_page.append(field);
    }
    let prod_button = Button::with_label("Add product");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (
            prod_name.clone(),
            prod_sku.clone(),
            prod_unit.clone(),
            prod_buy.clone(),
            prod_sell.clone(),
        );
        prod_button.connect_clicked(move |_| {
            let (prod_name, prod_sku, prod_unit, prod_buy, prod_sell) = &fields;
            let buy = match baht_to_minor(&entry_text(prod_buy)) {
                Ok(value) => value,
                Err(error) => {
                    set_status(&pages, &format!("⚠ {error}"));
                    return;
                }
            };
            let sell = match baht_to_minor(&entry_text(prod_sell)) {
                Ok(value) => value,
                Err(error) => {
                    set_status(&pages, &format!("⚠ {error}"));
                    return;
                }
            };
            let action = json!({
                "type": "product.create",
                "product": {
                    "name": entry_text(prod_name).trim(),
                    "sku": entry_text(prod_sku).trim(),
                    "unit": entry_text(prod_unit).trim(),
                    "purchasePriceMinor": buy,
                    "sellingPriceMinor": sell,
                },
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_pharmacy_action(&action) {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages, &shared);
                    set_status(&pages, "Product added.");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    pharmacy_page.append(&prod_button);
    pharmacy_page.append(&Separator::new(Orientation::Horizontal));
    pharmacy_page.append(&label("Receive stock (creates a batch + ledger movement):"));
    pharmacy_page.append(&ph_product);
    let ph_supplier = entry("Supplier name");
    let ph_batch = entry("Batch / lot number");
    let ph_expiry = entry("Expiry (YYYY-MM, optional)");
    let ph_qty = entry("Quantity");
    let ph_cost = entry("Unit cost (THB)");
    for field in [&ph_supplier, &ph_batch, &ph_expiry, &ph_qty, &ph_cost] {
        pharmacy_page.append(field);
    }
    let ph_receive = Button::with_label("Receive stock");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (
            ph_product.clone(),
            ph_supplier.clone(),
            ph_batch.clone(),
            ph_expiry.clone(),
            ph_qty.clone(),
            ph_cost.clone(),
        );
        ph_receive.connect_clicked(move |_| {
            let (ph_product, ph_supplier, ph_batch, ph_expiry, ph_qty, ph_cost) = &fields;
            let quantity: f64 = match entry_text(ph_qty).trim().parse() {
                Ok(value) if value > 0.0 => value,
                _ => {
                    set_status(&pages, "⚠ Quantity must be a positive number.");
                    return;
                }
            };
            let unit_cost = match baht_to_minor(&entry_text(ph_cost)) {
                Ok(value) => value,
                Err(error) => {
                    set_status(&pages, &format!("⚠ {error}"));
                    return;
                }
            };
            let product_id = {
                let borrowed = shared.borrow();
                records(&borrowed.pharmacy, "products")
                    .get(ph_product.selected() as usize)
                    .and_then(|p| p.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            let Some(product_id) = product_id else {
                set_status(&pages, "⚠ Add a product first.");
                return;
            };
            let mut line = json!({
                "productId": product_id,
                "batchNumber": entry_text(ph_batch).trim(),
                "quantity": quantity,
                "unitCostMinor": unit_cost,
            });
            let expiry = entry_text(ph_expiry);
            if !expiry.trim().is_empty() {
                line["expiryDate"] = json!(expiry.trim());
            }
            let action = json!({
                "type": "purchase.receive",
                "supplierName": entry_text(ph_supplier).trim(),
                "lines": [line],
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_pharmacy_action(&action) {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages, &shared);
                    set_status(&pages, "Stock received (FEFO batch created).");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    pharmacy_page.append(&ph_receive);
    pharmacy_page.append(&Separator::new(Orientation::Horizontal));
    pharmacy_page.append(&label("Sell / dispense (FEFO allocation from the core):"));
    pharmacy_page.append(&sell_product);
    pharmacy_page.append(&sell_kind);
    let sell_qty = entry("Quantity");
    pharmacy_page.append(&sell_qty);
    let sell_button = Button::with_label("Sell / dispense");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (sell_product.clone(), sell_kind.clone(), sell_qty.clone());
        sell_button.connect_clicked(move |_| {
            let (sell_product, sell_kind, sell_qty) = &fields;
            let quantity: f64 = match entry_text(sell_qty).trim().parse() {
                Ok(value) if value > 0.0 => value,
                _ => {
                    set_status(&pages, "⚠ Quantity must be a positive number.");
                    return;
                }
            };
            let product_id = {
                let borrowed = shared.borrow();
                records(&borrowed.pharmacy, "products")
                    .get(sell_product.selected() as usize)
                    .and_then(|p| p.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            let Some(product_id) = product_id else {
                set_status(&pages, "⚠ Add a product first.");
                return;
            };
            let action = json!({
                "type": "sale.dispense",
                "productId": product_id,
                "quantity": quantity,
                "kind": if sell_kind.selected() == 0 { "sale" } else { "dispensing" },
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_pharmacy_action(&action) {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages, &shared);
                    set_status(&pages, "Stock moved (FEFO batches consumed).");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    pharmacy_page.append(&sell_button);
    pharmacy_page.append(&Separator::new(Orientation::Horizontal));
    pharmacy_page.append(&label(
        "Adjust stock (ledger movement; quantity can be negative):",
    ));
    pharmacy_page.append(&pages.bat_product);
    let adj_delta = entry("Quantity delta (e.g. -2 or 5)");
    let adj_reason = entry("Reason");
    pharmacy_page.append(&adj_delta);
    pharmacy_page.append(&adj_reason);
    let adj_button = Button::with_label("Adjust stock");
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        let adj_delta = adj_delta.clone();
        let adj_reason = adj_reason.clone();
        adj_button.connect_clicked(move |_| {
            let index = pages_clone.bat_product.selected() as usize;
            let batch_id = pages_clone.bat_ids.borrow().get(index).cloned();
            let Some(batch_id) = batch_id else {
                set_status(&pages_clone, "⚠ Receive stock into a batch first.");
                return;
            };
            let delta: f64 = match entry_text(&adj_delta).trim().parse() {
                Ok(value) => value,
                Err(_) => {
                    set_status(&pages_clone, "⚠ Delta must be a number.");
                    return;
                }
            };
            let action = json!({
                "type": "stock.adjust",
                "batchId": batch_id,
                "delta": delta,
                "reason": entry_text(&adj_reason).trim(),
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_pharmacy_action(&action) {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    set_status(&pages_clone, "Stock adjusted.");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                }
            }
        });
    }
    pharmacy_page.append(&adj_button);
    stack.add_titled(&pharmacy_page, Some("pharmacy"), "Pharmacy");

    // --- settings ------------------------------------------------------------------
    let settings_page = GtkBox::new(Orientation::Vertical, 10);
    settings_page.set_margin_top(16);
    settings_page.set_margin_bottom(16);
    settings_page.set_margin_start(16);
    settings_page.set_margin_end(16);
    settings_page.append(&heading("Settings"));
    settings_page.append(&label("Clinic profile:"));
    for field in [&clinic_name, &clinic_address, &clinic_phone, &clinic_email] {
        settings_page.append(field);
    }
    settings_page.append(&pharmacy_name);
    let settings_save = Button::with_label("Save settings");
    {
        let shared = state.clone();
        let pages = pages.clone();
        settings_save.connect_clicked(move |_| {
            let mut state = shared.borrow_mut();
            if let Some(clinic) = state.clinic.get_mut("clinic") {
                clinic["name"] = json!(entry_text(&pages.clinic_name).trim());
                clinic["address"] = json!(entry_text(&pages.clinic_address).trim());
                clinic["phone"] = json!(entry_text(&pages.clinic_phone).trim());
                clinic["email"] = json!(entry_text(&pages.clinic_email).trim());
                clinic["setupComplete"] = json!(true);
            }
            if let Some(pharmacy_record) = state.pharmacy.get_mut("pharmacy") {
                pharmacy_record["name"] = json!(entry_text(&pages.pharmacy_name).trim());
                pharmacy_record["setupComplete"] = json!(true);
            }
            audit(
                &mut state.clinic,
                "clinic.update",
                "Clinic",
                "clinic",
                "Updated clinic profile",
            );
            let clinic_result = state.engine.save_clinic_document(&state.clinic);
            let pharmacy_result = state.engine.save_pharmacy_document(&state.pharmacy);
            drop(state);
            match (clinic_result, pharmacy_result) {
                (Ok(()), Ok(())) => {
                    refresh(&pages, &shared);
                    set_status(&pages, "Settings saved.");
                }
                (Err(error), _) | (_, Err(error)) => fail(&pages, &error),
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
        let sync_file = sync_file.clone();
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
            let mut saved: Value = std::fs::read_to_string(&sync_file)
                .ok()
                .and_then(|text| serde_json::from_str(&text).ok())
                .unwrap_or_else(|| json!({}));
            saved["baseUrl"] = json!(config.base_url);
            saved["token"] = json!(config.token);
            saved["clinicId"] = json!(config.clinic_id);
            saved["deviceId"] = json!(config.device_id);
            saved["deviceName"] = json!(config.device_name);
            match std::fs::write(&sync_file, saved.to_string()) {
                Ok(()) => sync_status.set_text("Sync settings saved on this device."),
                Err(error) => sync_status.set_text(&format!("⚠ {error}")),
            }
        });
    }
    {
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
            let status_label = sync_status.clone();
            spawn_sync_work(
                &button,
                move || {
                    vetcare_storage::sync::register_device(&config)
                        .map(|registration| format!("Device registered: {registration}"))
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
        let sync_file = sync_file.clone();
        let fields = (
            sync_url.clone(),
            sync_token.clone(),
            sync_clinic.clone(),
            sync_device.clone(),
            sync_device_name.clone(),
        );
        let sync_status = sync_status.clone();
        let button = sync_push_button.clone();
        sync_push_button.connect_clicked(move |_| {
            let (url, token, clinic, device, name) = &fields;
            let config = sync_config_of(url, token, clinic, device, name);
            let saved: Value = std::fs::read_to_string(&sync_file)
                .ok()
                .and_then(|text| serde_json::from_str(&text).ok())
                .unwrap_or_else(|| json!({}));
            let base_version = saved
                .get("baseVersion")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let document = shared.borrow().clinic.clone();
            let request_id = new_id();
            let status_label = sync_status.clone();
            let sync_file_done = sync_file.clone();
            spawn_sync_work(
                &button,
                move || {
                    vetcare_storage::sync::push(&config, base_version, &request_id, &document)
                        .and_then(|reply| {
                            reply
                                .get("version")
                                .and_then(Value::as_i64)
                                .ok_or_else(|| "sync_failed: reply carried no version".to_string())
                        })
                },
                move |result| match result {
                    Ok(version) => {
                        let mut saved: Value = std::fs::read_to_string(&sync_file_done)
                            .ok()
                            .and_then(|text| serde_json::from_str(&text).ok())
                            .unwrap_or_else(|| json!({}));
                        saved["baseVersion"] = json!(version);
                        let _ = std::fs::write(&sync_file_done, saved.to_string());
                        status_label.set_text("Pushed to the sync server.");
                    }
                    Err(error) => status_label.set_text(&format!("⚠ {error}")),
                },
            );
        });
    }
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        let sync_file = sync_file.clone();
        let fields = (
            sync_url.clone(),
            sync_token.clone(),
            sync_clinic.clone(),
            sync_device.clone(),
            sync_device_name.clone(),
        );
        let sync_status = sync_status.clone();
        let button = sync_pull_button.clone();
        sync_pull_button.connect_clicked(move |_| {
            let (url, token, clinic, device, name) = &fields;
            let config = sync_config_of(url, token, clinic, device, name);
            let status_label = sync_status.clone();
            let sync_file_done = sync_file.clone();
            let shared_done = shared.clone();
            let pages_done = pages_clone.clone();
            spawn_sync_work(
                &button,
                move || vetcare_storage::sync::pull(&config, 0),
                move |result| match result {
                    Ok(reply) => {
                        let Some(document) = reply.get("document").cloned() else {
                            status_label.set_text("⚠ The server reply carries no document.");
                            return;
                        };
                        let mut guard = shared_done.borrow_mut();
                        match guard.engine.save_clinic_document(&document) {
                            Ok(()) => {
                                guard.clinic = document;
                                drop(guard);
                                let mut saved: Value = std::fs::read_to_string(&sync_file_done)
                                    .ok()
                                    .and_then(|text| serde_json::from_str(&text).ok())
                                    .unwrap_or_else(|| json!({}));
                                saved["baseVersion"] =
                                    reply.get("version").cloned().unwrap_or(json!(0));
                                let _ = std::fs::write(&sync_file_done, saved.to_string());
                                refresh(&pages_done, &shared_done);
                                status_label.set_text("Server copy applied.");
                            }
                            Err(error) => status_label.set_text(&format!("⚠ {error}")),
                        }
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
            let mut guard = shared.borrow_mut();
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
            match vetcare_domain::import::apply_import_rows(&guard.clinic, &rows, year, &source) {
                Ok(result) => {
                    let document = result["document"].clone();
                    let report = result["report"].clone();
                    match guard.engine.save_clinic_document(&document) {
                        Ok(()) => {
                            guard.clinic = document;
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
                        Err(error) => import_status.set_text(&format!("⚠ {error}")),
                    }
                }
                Err(error) => import_status.set_text(&format!("⚠ {error}")),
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
    fill_snapshots(&snapshots_list, &pages, &state);
    stack.add_titled(&settings_page, Some("settings"), "Settings");

    // Initial page: onboarding until the clinic is named.
    refresh(&pages, &state);
    let setup_complete = state
        .borrow()
        .clinic
        .get("clinic")
        .and_then(|clinic| clinic.get("setupComplete"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    stack.set_visible_child_name(if setup_complete {
        "patients"
    } else {
        "onboarding"
    });

    window.set_child(Some(&root));
    window.present();
}

fn smoke_check() -> i32 {
    let fixture = include_str!("../../../fixtures/clinic-document.json");
    let document: Value = match serde_json::from_str(fixture) {
        Ok(document) => document,
        Err(error) => {
            eprintln!("clinic fixture must parse: {error}");
            return 1;
        }
    };
    if let Err(error) = vetcare_domain::validate_clinic_document(&document) {
        eprintln!("clinic fixture must validate: {error}");
        return 1;
    }
    let engine = match Engine::open_in_memory() {
        Ok(engine) => engine,
        Err(error) => {
            eprintln!("local store must open: {error}");
            return 1;
        }
    };
    println!(
        "VetCare Linux (core smoke): clinic document valid, store status {}",
        engine.database_status()
    );
    0
}

fn check_versions() -> Result<(), String> {
    if vetcare_storage::VERSION == vetcare_domain::VERSION {
        Ok(())
    } else {
        Err(format!(
            "core version mismatch: storage {} vs domain {} (rebuild the app)",
            vetcare_storage::VERSION,
            vetcare_domain::VERSION
        ))
    }
}

fn main() {
    if let Err(error) = check_versions() {
        eprintln!("{error}");
        exit(1);
    }
    if std::env::args().any(|arg| arg == "--smoke") {
        exit(smoke_check());
    }
    let data_dir = std::env::var_os("VETCARE_DATA_DIR")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("XDG_DATA_HOME").map(|home| PathBuf::from(home).join(APP_ID)))
        .unwrap_or_else(|| {
            std::env::var_os("HOME")
                .map(|home| PathBuf::from(home).join(".local/share").join(APP_ID))
                .unwrap_or_else(|| PathBuf::from(".vetcare"))
        });
    let engine = match Engine::open(&data_dir) {
        Ok(engine) => engine,
        Err(error) => {
            eprintln!(
                "failed to open the VetCare store at {}: {error}",
                data_dir.display()
            );
            exit(1);
        }
    };
    let clinic = engine
        .load_clinic_document()
        .ok()
        .flatten()
        .unwrap_or_else(|| vetcare_domain::new_clinic_document(&new_id(), "", "Asia/Bangkok"));
    let pharmacy = engine
        .load_pharmacy_document()
        .ok()
        .flatten()
        .unwrap_or_else(|| vetcare_domain::new_pharmacy_document(&new_id(), "", "Asia/Bangkok"));
    let state: Shared = Rc::new(RefCell::new(State {
        engine,
        clinic,
        pharmacy,
    }));

    let app = Application::new(Some(APP_ID), gtk4::gio::ApplicationFlags::empty());
    app.connect_activate(move |app| build_ui(app, state.clone()));
    app.run();
}
