use std::rc::Rc;

use gtk4::prelude::*;
use gtk4::{Box as GtkBox, Button, Orientation};
use serde_json::json;

use crate::core::*;
use crate::ui::*;

pub fn build_onboarding_page(state: &Shared, pages: &Rc<Pages>) -> GtkBox {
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
            let name = entry_text(&ob_clinic);
            let timezone = entry_text(&ob_timezone);
            let timezone = if timezone.trim().is_empty() {
                "Asia/Bangkok"
            } else {
                timezone.trim()
            };
            let pharmacy_name = entry_text(&ob_pharmacy);
            let pharmacy_name = if pharmacy_name.trim().is_empty() {
                format!("{} Pharmacy", name.trim())
            } else {
                pharmacy_name.trim().to_string()
            };
            let mut state = shared.borrow_mut();
            let clinic_action = json!({
                "type": "clinic.create",
                "id": new_id(),
                "name": name.trim(),
                "timezone": timezone,
            });
            match state.engine.apply_clinic_action(&clinic_action) {
                Ok(applied) => {
                    state.clinic = applied["document"].clone();
                }
                Err(error) => {
                    drop(state);
                    fail(&pages, &error.to_string());
                    return;
                }
            }
            let pharmacy_action = json!({
                "type": "pharmacy.create",
                "id": new_id(),
                "name": pharmacy_name,
                "timezone": timezone,
            });
            match state.engine.apply_pharmacy_action(&pharmacy_action) {
                Ok(applied) => {
                    state.pharmacy = applied["document"].clone();
                }
                Err(error) => {
                    drop(state);
                    fail(&pages, &error.to_string());
                    return;
                }
            }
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
    onboarding
}
