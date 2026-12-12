use std::rc::Rc;

use gtk4::prelude::*;
use gtk4::{Box as GtkBox, Button, Orientation, ScrolledWindow, Separator};
use serde_json::{json, Value};

use crate::core::*;
use crate::ui::*;

pub fn build_visits_page(state: &Shared, pages: &Rc<Pages>) -> GtkBox {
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
            let diagnoses = pages_clone.diag_items.borrow().clone();
            let treatments = pages_clone.tx_items.borrow().clone();
            let prescriptions = pages_clone.rx_items.borrow().clone();
            let patch = json!({
                "cc": view_text(&pages_clone.v_cc),
                "hx": view_text(&pages_clone.v_hx),
                "pe": {
                    "weightKg": entry_text(&pages_clone.pe_weight),
                    "tempC": entry_text(&pages_clone.pe_temp),
                    "heartRate": entry_text(&pages_clone.pe_hr),
                    "respRate": entry_text(&pages_clone.pe_rr),
                    "notes": view_text(&pages_clone.v_pe_notes),
                },
                "assessment": {
                    "notes": view_text(&pages_clone.v_assessment),
                    "diagnoses": diagnoses,
                },
                "tx": { "items": treatments },
                "rx": { "items": prescriptions },
                "plan": { "text": view_text(&pages_clone.v_plan) },
            });
            let action = json!({
                "type": "visit.update",
                "visitId": visit_id,
                "patch": patch,
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_clinic_action(&action) {
                Ok(applied) => {
                    guard.clinic = applied["document"].clone();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    set_status(&pages_clone, "Encounter saved.");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                }
            }
        });
    }
    visits_page.append(&v_save);
    visits_page
}
