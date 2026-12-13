//! VetCare Linux (ADR-0034 Phase 5, Milestone 4 layout): a native GTK4
//! app over the shared Rust core, split into `core/` (state + driven
//! operations), `ui/` (widgets + Pages registry), and `features/`
//! (one module per screen, mirroring `platforms/web/src/features/`).
//! Links `vetcare-domain` + `vetcare-storage` directly (no FFI).

mod core;
mod features;
mod generated;
mod ui;

use std::cell::RefCell;
use std::path::PathBuf;
use std::process::exit;
use std::rc::Rc;

use gtk4::prelude::*;
use gtk4::{
    Application, ApplicationWindow, Box as GtkBox, Button, DropDown, HeaderBar, ListBox,
    Orientation, Separator, Stack, Window,
};
use serde_json::Value;
use vetcare_storage::engine::Engine;

use crate::core::{Shared, State, check_versions, new_id, refresh};
use crate::ui::*;

const APP_ID: &str = "com.vetclinic.desktop";

fn build_ui(app: &Application, state: Shared) {
    let window = ApplicationWindow::builder()
        .application(app)
        .title("VetCare")
        .default_width(1150)
        .default_height(760)
        .build();

    if let Some(display) = gtk4::gdk::Display::default() {
        let provider = gtk4::CssProvider::new();
        provider.load_from_data(include_str!("generated/tokens.css"));
        gtk4::style_context_add_provider_for_display(
            &display,
            &provider,
            gtk4::STYLE_PROVIDER_PRIORITY_APPLICATION,
        );
    }
    let root = GtkBox::new(Orientation::Vertical, 0);
    // The header bar IS the window titlebar (single integrated bar with
    // working min/max/close controls) — appending it inside the window
    // instead would double it with the compositor's own decorations.
    let header = HeaderBar::new();
    header.set_title_widget(Some(&label("VetCare — clinic management")));
    window.set_titlebar(Some(&header));

    let body = GtkBox::new(Orientation::Horizontal, 0);
    root.append(&body);
    body.set_vexpand(true);

    let sidebar = GtkBox::new(Orientation::Vertical, 6);
    sidebar.add_css_class("sidebar");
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
    let _sell_kind = DropDown::from_strings(&["Retail sale", "Clinical dispensing"]);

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

    // Web-style sidebar nav: the active button carries `.active`
    // (accent pill + primary text, see generated tokens.css).
    let nav_buttons: Rc<RefCell<Vec<(String, Button)>>> = Rc::new(RefCell::new(Vec::new()));
    let nav = |text: &str, page: &str, sidebar: &GtkBox, stack: Stack| {
        let button = Button::with_label(tr(text));
        button.add_css_class("nav-button");
        button.set_halign(gtk4::Align::Fill);
        let stack = stack.clone();
        let page = page.to_string();
        let buttons = nav_buttons.clone();
        let clicked_page = page.clone();
        button.connect_clicked(move |_| {
            stack.set_visible_child_name(&clicked_page);
            for (name, item) in buttons.borrow().iter() {
                if name == &clicked_page {
                    item.add_css_class("active");
                } else {
                    item.remove_css_class("active");
                }
            }
        });
        nav_buttons.borrow_mut().push((page, button.clone()));
        sidebar.append(&button);
    };
    nav("Patients", "patients", &sidebar, stack.clone());
    nav("Appointments", "appointments", &sidebar, stack.clone());
    nav("Visits", "visits", &sidebar, stack.clone());
    nav("Pharmacy", "pharmacy", &sidebar, stack.clone());
    nav("Settings", "settings", &sidebar, stack.clone());
    sidebar.append(&Separator::new(Orientation::Horizontal));
    sidebar.append(&status);

    stack.add_titled(
        &features::onboarding::build_onboarding_page(&state, &pages),
        Some("onboarding"),
        "Welcome",
    );
    stack.add_titled(
        &features::patients::build_patients_page(&state, &pages),
        Some("patients"),
        "Patients",
    );
    stack.add_titled(
        &features::appointments::build_appointments_page(&state, &pages),
        Some("appointments"),
        "Appointments",
    );
    stack.add_titled(
        &features::visits::build_visits_page(&state, &pages),
        Some("visits"),
        "Visits",
    );
    stack.add_titled(
        &features::pharmacy::build_pharmacy_page(&state, &pages),
        Some("pharmacy"),
        "Pharmacy",
    );
    stack.add_titled(
        &features::settings::build_settings_page(&state, &pages),
        Some("settings"),
        "Settings",
    );

    // Initial page: onboarding until the clinic is named.
    refresh(&pages, &state);
    let setup_complete = state
        .borrow()
        .clinic
        .get("clinic")
        .and_then(|clinic| clinic.get("setupComplete"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let initial_page = if setup_complete {
        "patients"
    } else {
        "onboarding"
    };
    stack.set_visible_child_name(initial_page);
    for (name, item) in nav_buttons.borrow().iter() {
        if name == initial_page {
            item.add_css_class("active");
        }
    }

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

const FONT_REGULAR: &[u8] = include_bytes!("../../../shared/design/fonts/LINESeedSansTH_Rg.ttf");
const FONT_BOLD: &[u8] = include_bytes!("../../../shared/design/fonts/LINESeedSansTH_Bd.ttf");

/// Install the bundled LINE Seed Sans TH TTFs into the per-user fonts
/// dir so GTK/fontconfig resolves the web app's font family. Runs
/// before the Application is created (fontconfig initializes lazily
/// inside GTK init, after this). Best-effort: failures fall back to
/// the CSS font stack's Noto Sans Thai / sans-serif.
fn ensure_bundled_fonts() {
    let Some(home) = std::env::var_os("HOME") else {
        return;
    };
    let dir = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(&home).join(".local/share"))
        .join("fonts")
        .join("vetcare");
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    for (name, bytes) in [
        ("LINESeedSansTH_Rg.ttf", FONT_REGULAR),
        ("LINESeedSansTH_Bd.ttf", FONT_BOLD),
    ] {
        let target = dir.join(name);
        let current = std::fs::read(&target).ok();
        if current.as_deref() != Some(bytes) {
            let _ = std::fs::write(&target, bytes);
        }
    }
}

fn main() {
    ensure_bundled_fonts();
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
        engine: std::sync::Arc::new(engine),
        clinic,
        pharmacy,
    }));

    let app = Application::new(Some(APP_ID), gtk4::gio::ApplicationFlags::empty());
    app.connect_activate(move |app| build_ui(app, state.clone()));
    app.run();
}
