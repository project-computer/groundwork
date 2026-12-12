//! Shared app state and core-driven operations (Milestone 4): the
//! engine handle, document helpers, read-projection refresh, visit
//! editor plumbing, photo viewer, snapshots, and threaded sync work.

use std::cell::RefCell;
use std::rc::Rc;

use chrono::Utc;
use gtk4::prelude::*;
use gtk4::{Box as GtkBox, Button, ListBox, Orientation, Picture, Window};
use serde_json::{Value, json};
use uuid::Uuid;
use vetcare_storage::engine::Engine;

use crate::ui::{Pages, clear_list, entry_text, label, row_with, set_status, set_view_text};

pub struct State {
    pub(crate) engine: std::sync::Arc<Engine>,
    pub(crate) clinic: Value,
    pub(crate) pharmacy: Value,
}

pub(crate) type Shared = Rc<RefCell<State>>;

pub(crate) fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub(crate) fn new_id() -> String {
    Uuid::new_v4().to_string()
}

pub(crate) fn reload(state: &Shared) {
    let mut state = state.borrow_mut();
    if let Ok(Some(document)) = state.engine.load_clinic_document() {
        state.clinic = document;
    }
    if let Ok(Some(document)) = state.engine.load_pharmacy_document() {
        state.pharmacy = document;
    }
}

pub(crate) fn records<'a>(document: &'a Value, key: &str) -> &'a [Value] {
    document
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

pub(crate) fn owner_name(document: &Value, owner_id: &str) -> String {
    records(document, "owners")
        .iter()
        .find(|owner| owner.get("id").and_then(Value::as_str) == Some(owner_id))
        .and_then(|owner| owner.get("name").and_then(Value::as_str))
        .unwrap_or_default()
        .to_string()
}

pub(crate) fn patient_name(document: &Value, patient_id: &str) -> String {
    records(document, "patients")
        .iter()
        .find(|patient| patient.get("id").and_then(Value::as_str) == Some(patient_id))
        .and_then(|patient| patient.get("name").and_then(Value::as_str))
        .unwrap_or_default()
        .to_string()
}

/// Parses a form time: full RFC 3339, or `YYYY-MM-DD HH:MM` read as UTC.
pub(crate) fn parse_time(text: &str) -> Result<String, String> {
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

pub(crate) fn baht_to_minor(text: &str) -> Result<i64, String> {
    let value: f64 = text
        .trim()
        .parse()
        .map_err(|_| format!("“{text}” is not an amount"))?;
    Ok((value * 100.0).round() as i64)
}

pub(crate) fn rebuild_text_list(list: &ListBox, items: &[String]) {
    clear_list(list);
    for item in items {
        list.append(&row_with(item.clone(), None));
    }
}

pub(crate) fn diag_label(item: &Value) -> String {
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
pub(crate) fn open_visit(pages: &Rc<Pages>, state: &Shared, visit_id: &str) {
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
pub(crate) fn fill_patient_detail(pages: &Rc<Pages>, state: &Shared, patient_id: &str) {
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
        patient
            .get("birthDate")
            .and_then(Value::as_str)
            .unwrap_or(""),
        patient
            .get("weightKg")
            .and_then(Value::as_str)
            .unwrap_or(""),
        patient
            .get("microchip")
            .and_then(Value::as_str)
            .unwrap_or(""),
        patient
            .get("allergies")
            .and_then(Value::as_array)
            .map_or(0, Vec::len),
        patient
            .get("medicalAlerts")
            .and_then(Value::as_array)
            .map_or(0, Vec::len),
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
            let remove_action = json!({
                "type": "attachment.remove",
                "attachmentId": attachment_id,
            });
            let result = guard.engine.apply_clinic_action(&remove_action);
            match result {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    fill_patient_detail(&pages_clone, &shared, &patient_id_for(&pages_clone));
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                }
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
pub(crate) fn open_photo_viewer(pages: &Rc<Pages>, state: &Shared, attachment: &Value) {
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
pub(crate) fn fill_snapshots(list: &ListBox, pages: &Rc<Pages>, state: &Shared) {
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

pub(crate) fn patient_id_for(pages: &Rc<Pages>) -> String {
    pages.detail_patient.borrow().clone().unwrap_or_default()
}

/// Applies an appointment lifecycle transition (guarded by the core's
/// transition table). `in_consult` also opens the encounter visit.
pub(crate) fn apply_appointment_status(
    pages: &Rc<Pages>,
    state: &Shared,
    appointment_id: &str,
    to: &str,
) {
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
pub(crate) fn refresh(pages: &Rc<Pages>, state: &Shared) {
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

pub(crate) fn spawn_sync_work<T, F, D>(button: &Button, work: F, done: D)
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

pub(crate) fn check_versions() -> Result<(), String> {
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
