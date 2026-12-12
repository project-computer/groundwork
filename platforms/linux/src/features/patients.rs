use std::path::PathBuf;
use std::rc::Rc;

use chrono::Utc;
use gtk4::prelude::*;
use gtk4::{Box as GtkBox, Button, DropDown, Orientation, ScrolledWindow, Separator};
use serde_json::json;

use crate::core::*;
use crate::ui::*;

pub fn build_patients_page(state: &Shared, pages: &Rc<Pages>) -> GtkBox {
    // --- patients ------------------------------------------------------------
    let patients_page = GtkBox::new(Orientation::Vertical, 10);
    patients_page.set_margin_top(16);
    patients_page.set_margin_bottom(16);
    patients_page.set_margin_start(16);
    patients_page.set_margin_end(16);
    patients_page.append(&heading("Patients"));
    patients_page.append(&pages.patient_search);
    {
        let shared_c = state.clone();
        let pages_c = pages.clone();
        pages
            .patient_search
            .connect_changed(move |_| refresh(&pages_c, &shared_c));
    }
    let patients_scroll = ScrolledWindow::new();
    patients_scroll.set_vexpand(true);
    patients_scroll.set_child(Some(&pages.patients_list));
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
            let record = json!({
                "id": attachment_id,
                "patientId": patient_id,
                "kind": kind,
                "caption": caption,
                "mime": mime,
                "bytes": byte_count,
                "storage": "local-file",
                "storageKey": saved_key,
                "contentHash": "",
                "createdAt": now_iso(),
            });
            let add_action = json!({ "type": "attachment.add", "attachment": record });
            let result = guard.engine.apply_clinic_action(&add_action);
            match result {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    fill_patient_detail(&pages_clone, &shared, &patient_id);
                    set_status(&pages_clone, "File attached.");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                }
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
    patients_page
}
