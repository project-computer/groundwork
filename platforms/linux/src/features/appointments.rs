use std::cell::RefCell;
use std::rc::Rc;

use gtk4::prelude::*;
use gtk4::{Box as GtkBox, Button, Orientation, ScrolledWindow, Separator};
use serde_json::{json, Value};

use crate::core::*;
use crate::ui::*;

pub fn build_appointments_page(state: &Shared, pages: &Rc<Pages>) -> GtkBox {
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
    ap_scroll.set_child(Some(&pages.appointments_list));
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
                Err(error) if error.code() == "appointment_clash" => {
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
    appointments_page
}
