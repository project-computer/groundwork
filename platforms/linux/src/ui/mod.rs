//! Widget constructors and the shared `Pages` registry (Milestone 4):
//! every feature page receives one `Pages` handle to the widgets
//! `refresh()` rebuilds.

use std::cell::RefCell;
use std::rc::Rc;

use gtk4::prelude::*;
use gtk4::{
    Adjustment, Align, Box as GtkBox, Button, DropDown, Entry, Label, ListBox, Orientation,
    SpinButton, Stack, TextView, Window,
};
use serde_json::Value;

use crate::generated;

pub(crate) fn label(text: &str) -> Label {
    let label = Label::new(Some(text));
    label.set_halign(Align::Start);
    label.set_wrap(true);
    label
}

/// Web-style card section (Panel): surface box, hairline border, radius,
/// semibold title — appended to `page` and returned for filling. Mirrors
/// the Android `SectionCard` / Swift `SectionCard` / Windows card Borders.
pub(crate) fn section_card(page: &GtkBox, title: &str) -> GtkBox {
    let card = GtkBox::new(Orientation::Vertical, 10);
    card.add_css_class("card");
    let heading_label = label(title);
    heading_label.add_css_class("section-title");
    card.append(&heading_label);
    page.append(&card);
    card
}

pub(crate) fn heading(text: &str) -> Label {
    let text = tr(text);
    let label = label(text);
    label.set_markup(&format!("<big><b>{text}</b></big>"));
    label
}

/// Primary action button: token-green suggested-action style (web Button).
pub(crate) fn primary_button(text: &str) -> Button {
    let button = Button::with_label(text);
    button.add_css_class("suggested-action");
    button
}

pub(crate) fn entry(placeholder: &str) -> Entry {
    let entry = Entry::new();
    entry.set_placeholder_text(Some(placeholder));
    entry.set_hexpand(true);
    entry
}

pub(crate) fn entry_text(entry: &Entry) -> String {
    entry.text().to_string()
}

pub(crate) fn text_view(_placeholder: &str) -> TextView {
    // The caption label above each view serves as its prompt.
    let view = TextView::new();
    view.set_wrap_mode(gtk4::WrapMode::WordChar);
    view.set_size_request(-1, 56);
    view.set_hexpand(true);
    view
}

pub(crate) fn view_text(view: &TextView) -> String {
    let buffer = view.buffer();
    let (start, end) = buffer.bounds();
    buffer.text(&start, &end, false).to_string()
}

pub(crate) fn set_view_text(view: &TextView, text: &str) {
    view.buffer().set_text(text);
}

pub(crate) fn spin(min: f64, max: f64, value: f64) -> SpinButton {
    SpinButton::new(
        Some(&Adjustment::new(value, min, max, 1.0, 10.0, 0.0)),
        1.0,
        2,
    )
}

pub(crate) fn clear_list(list: &ListBox) {
    while let Some(child) = list.first_child() {
        list.remove(&child);
    }
}

pub(crate) fn row_with(text: String, action: Option<(String, Button)>) -> GtkBox {
    let row_box = GtkBox::new(Orientation::Horizontal, 8);
    let text_label = label(&text);
    text_label.set_hexpand(true);
    row_box.append(&text_label);
    if let Some((_, button)) = action {
        row_box.append(&button);
    }
    row_box
}

pub struct Pages {
    pub(crate) patients_list: ListBox,
    pub(crate) patient_search: Entry,
    pub(crate) appointments_list: ListBox,
    pub(crate) visits_list: ListBox,
    pub(crate) products_list: ListBox,
    pub(crate) status: Label,
    pub(crate) stack: Stack,
    pub(crate) clinic_name: Entry,
    pub(crate) clinic_address: Entry,
    pub(crate) clinic_phone: Entry,
    pub(crate) clinic_email: Entry,
    pub(crate) pharmacy_name: Entry,
    pub(crate) ph_product: DropDown,
    pub(crate) sell_product: DropDown,
    // Parity widgets (ADR-0034 follow-up): waiting queue, patient
    // profile detail, structured visit editor, batch adjust picker.
    pub(crate) queue_label: Label,
    pub(crate) detail_label: Label,
    pub(crate) detail_patient: Rc<RefCell<Option<String>>>,
    pub(crate) attach_list: ListBox,
    pub(crate) attach_path: Entry,
    pub(crate) bat_product: DropDown,
    pub(crate) bat_ids: Rc<RefCell<Vec<String>>>,
    pub(crate) current_visit: Rc<RefCell<Option<String>>>,
    pub(crate) v_cc: TextView,
    pub(crate) v_hx: TextView,
    pub(crate) v_pe_notes: TextView,
    pub(crate) v_assessment: TextView,
    pub(crate) v_plan: TextView,
    pub(crate) pe_weight: Entry,
    pub(crate) pe_temp: Entry,
    pub(crate) pe_hr: Entry,
    pub(crate) pe_rr: Entry,
    pub(crate) diag_input: Entry,
    pub(crate) diag_status: DropDown,
    pub(crate) diag_list: ListBox,
    pub(crate) diag_items: Rc<RefCell<Vec<Value>>>,
    pub(crate) tx_input: Entry,
    pub(crate) tx_list: ListBox,
    pub(crate) tx_items: Rc<RefCell<Vec<Value>>>,
    pub(crate) rx_med: Entry,
    pub(crate) rx_dose: Entry,
    pub(crate) rx_route: Entry,
    pub(crate) rx_list: ListBox,
    pub(crate) rx_items: Rc<RefCell<Vec<Value>>>,
    pub(crate) preview_window: Rc<RefCell<Option<Window>>>,
}
pub(crate) fn set_status(pages: &Pages, text: &str) {
    pages.status.set_text(text);
}
pub(crate) fn fail(pages: &Pages, error: &str) {
    set_status(pages, &format!("⚠ {error}"));
}

/// Runs blocking sync work on a thread and delivers the result back on
/// the GTK main loop (review point 5: sync/backup must not freeze the UI).
pub(crate) fn thai_locale() -> bool {
    static THAI: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *THAI.get_or_init(|| {
        std::env::var("LANG")
            .or_else(|_| std::env::var("LC_ALL"))
            .map(|value| value.to_lowercase().starts_with("th"))
            .unwrap_or(false)
    })
}

pub(crate) fn tr(key: &str) -> &str {
    generated::strings::translate(key, thai_locale())
}
