//! `make generate` — the single codegen pipeline (Milestone 2):
//! reads the canonical sources in `shared/` (`locales/{en,th}.po`,
//! `design/tokens.json`) and writes every platform's generated locale
//! and token files. Platform folders never hand-copy strings or hex
//! values; `make generate-check` fails CI on drift.
//!
//! Outputs:
//! - Android: `res/values*/strings.xml`, `java/com/vetcare/design/Tokens.kt`
//! - Apple: `Resources/Localizable.xcstrings` (ios + macos), `GeneratedTokens.swift`
//! - Windows: `Strings/{en-US,th-TH}/Resources.resw`, `Styles/Tokens.xaml`
//! - Linux: `src/generated/strings.rs`, `src/generated/tokens.css`
//! - Web: `src/shared/styles/tokens.generated.css` (Lingui reads the
//!   canonical PO files directly; compiled `.mjs` via `make i18n-compile`)

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

/// (resource key, English source text) shared by the native shells'
/// chrome: Android `strings.xml` names, Windows resw names, and the
/// English lookup keys for Linux/Swift. Keep in step with the keys the
/// shells reference (`R.string.*`, `ResourceLoader.GetString`, `tr(..)`).
const KEYS: &[(&str, &str)] = &[
    ("app_name", "VetCare"),
    ("nav_patients", "Patients"),
    ("nav_appointments", "Appointments"),
    ("nav_visits", "Visits"),
    ("nav_pharmacy", "Pharmacy"),
    ("nav_settings", "Settings"),
    ("welcome_title", "Welcome to VetCare"),
    (
        "welcome_body",
        "Name your clinic to create the local store. Everything stays on this device.",
    ),
    ("book_appointment", "Book appointment"),
    ("walk_in", "Walk in"),
    ("start_visit", "Start visit"),
    ("save_encounter", "Save encounter"),
    ("add_diagnosis", "Add diagnosis"),
    ("add_treatment", "Add treatment"),
    ("add_prescription", "Add prescription"),
    ("register_patient", "Register patient"),
    ("add_product", "Add product"),
    ("receive_stock", "Receive stock"),
    ("sell_dispense", "Sell / dispense"),
    ("adjust_stock", "Adjust stock"),
    ("save_settings", "Save settings"),
    ("create_backup", "Create backup"),
    ("restore_backup", "Restore backup"),
    ("export_json", "Export clinic records as JSON"),
    ("import_csv", "Import CSV"),
    ("sync_push", "Push now"),
    ("sync_pull", "Pull & apply server copy"),
    ("register_device", "Register this device"),
    // Form labels + section titles for the native shells' screens
    // (Android stringResource names; other shells gain the same keys).
    ("clinic_name", "Clinic name"),
    ("create_clinic", "Create clinic"),
    ("pharmacy_name", "Pharmacy name"),
    ("timezone", "Timezone"),
    ("pharmacy_name_optional", "Pharmacy name (optional)"),
    ("address", "Address"),
    ("phone", "Phone"),
    ("email", "Email"),
    ("patient_name", "Patient name"),
    ("species", "Species"),
    ("breed", "Breed"),
    ("sex", "Sex"),
    ("birth_date", "Birth date"),
    ("birth_date_optional", "Birth date (YYYY-MM-DD, optional)"),
    ("owner_name", "Owner name"),
    ("owner_phone", "Owner phone"),
    ("owner", "Owner"),
    ("weight_kg", "Weight kg"),
    ("microchip", "Microchip"),
    ("allergies", "Allergies (comma-separated)"),
    ("medical_alerts", "Medical alerts (comma-separated)"),
    ("search_by_name_or_mrn", "Search by name or MRN"),
    ("patient_mrn_or_name", "Patient MRN or name"),
    ("patient_profile", "Patient profile"),
    ("overview", "Overview"),
    ("visit_history", "Visit history"),
    ("files", "Documents & photos"),
    ("recent_visits", "Recent visits"),
    ("view", "View"),
    ("delete", "Delete"),
    ("attach_file", "Attach file"),
    ("edit", "Edit"),
    ("save", "Save"),
    ("open_encounter", "Open encounter"),
    ("cc_label", "CC — Chief complaint"),
    ("hx_label", "Hx — History"),
    ("temp_c", "Temp °C"),
    ("heart_rate", "Heart rate"),
    ("resp_rate", "Resp. rate"),
    ("pe_notes", "PE — examination notes"),
    ("assessment_notes", "Assessment notes"),
    ("diagnosis_text", "Diagnosis text"),
    ("confirmed", "Confirmed"),
    ("treatment_performed", "Treatment performed (TX)"),
    ("medication", "Medication"),
    ("dose", "Dose"),
    ("route", "Route"),
    ("frequency", "Frequency"),
    ("duration", "Duration"),
    ("plan", "Plan"),
    (
        "follow_up_date_optional",
        "Follow-up date (YYYY-MM-DD, optional)",
    ),
    ("follow_up", "Follow-up"),
    ("review_summary", "Review summary"),
    ("visit_summary", "Visit summary"),
    ("share_summary", "Share summary"),
    ("share", "Share"),
    ("encounter", "Encounter"),
    ("prev", "Prev"),
    ("next", "Next"),
    ("today", "Today"),
    ("calendar", "Calendar"),
    ("month", "Month"),
    ("day", "Day"),
    (
        "appointments_per_day_hint",
        "Appointments per day — select a day to open it",
    ),
    ("datetime_utc", "Date/time (YYYY-MM-DD HH:MM, UTC)"),
    ("duration_minutes", "Duration (minutes)"),
    ("vet_name", "Veterinarian name"),
    ("reason", "Reason"),
    ("check_in", "Check in"),
    ("cancel", "Cancel"),
    ("no_show", "No-show"),
    ("complete", "Complete"),
    ("waiting_queue", "Waiting queue"),
    (
        "lifecycle_hint",
        "Lifecycle: booked → checked_in → in_consult → completed (cancelled/no_show exits).",
    ),
    ("weekday_mon", "Mon"),
    ("weekday_tue", "Tue"),
    ("weekday_wed", "Wed"),
    ("weekday_thu", "Thu"),
    ("weekday_fri", "Fri"),
    ("weekday_sat", "Sat"),
    ("weekday_sun", "Sun"),
    ("product_name", "Product name"),
    ("sku", "SKU"),
    ("unit", "Unit"),
    ("purchase_price_thb", "Purchase price (THB)"),
    ("selling_price_thb", "Selling price (THB)"),
    ("supplier_name", "Supplier name"),
    ("invoice_number", "Invoice number"),
    ("batch_lot_number", "Batch / lot number"),
    ("batch_number", "Batch number"),
    ("expiry_yyyy_mm", "Expiry (YYYY-MM)"),
    ("expiry_month", "Expiry month"),
    ("quantity", "Quantity"),
    ("unit_cost_thb", "Unit cost (THB)"),
    ("retail_sale", "Retail sale"),
    ("clinical_dispensing", "Clinical dispensing"),
    ("pos_cart", "POS — cart"),
    ("cart", "Cart"),
    ("add_to_cart", "Add to cart"),
    ("remove", "Remove"),
    ("discount_thb_optional", "Discount (THB, optional)"),
    ("discount", "Discount"),
    ("payment_method", "Payment method"),
    ("cash", "Cash"),
    ("bank_transfer", "Bank transfer"),
    ("qr", "QR"),
    ("card", "Card"),
    ("other", "Other"),
    ("charge_sale", "Charge sale"),
    ("charge", "Charge"),
    ("sales_history", "Sales history"),
    ("no_sales_yet", "No sales yet."),
    ("receipt", "Receipt"),
    ("reports", "Reports"),
    ("compliance", "Compliance"),
    ("suppliers", "Suppliers"),
    ("add_supplier", "Add supplier"),
    ("supplier_hint", "Supplier contacts for receiving stock."),
    ("license_profile", "License profile"),
    ("license_number", "License number"),
    ("license_type", "License type"),
    ("responsible_practitioner", "Responsible practitioner"),
    ("premises_address", "Premises address"),
    ("valid_from", "Valid from"),
    ("valid_until", "Valid until"),
    ("conditions_notes", "Conditions and notes"),
    ("save_license_profile", "Save license profile"),
    ("what_needs_attention", "What needs attention"),
    ("export_records", "Export records"),
    ("nothing_flagged", "Nothing flagged."),
    ("low_stock", "Low stock"),
    ("expired", "Expired"),
    ("expiring_90d", "Expiring within 90 days"),
    ("sales", "sales"),
    ("bills_issued", "Bills issued"),
    ("average_sale", "Average sale"),
    ("refunded", "refunded"),
    ("stock_value", "stock value"),
    ("stock_value_at_cost", "Stock value at cost"),
    ("top_products", "Top products"),
    ("no_sales_in_period", "No sales in this period."),
    ("sold", "sold"),
    ("purchases_in_period", "Purchases in this period"),
    ("dispensing_records", "dispensing records"),
    ("batches_with_stock", "Batches with stock"),
    ("stock_movements_recorded", "Stock movements recorded"),
    ("supplier_invoices_received", "Supplier invoices received"),
    ("refunds_recorded", "Refunds recorded"),
    (
        "unclassified_label",
        "products have no regulatory classification",
    ),
    ("expired_batches_label", "expired batches still hold stock"),
    ("license_number_missing", "License number is not recorded."),
    (
        "no_practitioner_recorded",
        "No responsible practitioner is recorded.",
    ),
    ("report_period", "Report period"),
    ("last_7_days", "Last 7 days"),
    ("last_30_days", "Last 30 days"),
    ("all_time", "All time"),
    ("batch", "Batch"),
    ("quantity_delta", "Quantity delta (e.g. -2 or 5)"),
    ("clinic_profile", "Clinic profile"),
    ("backup", "Backup"),
    ("backup_file_path", "Backup file path"),
    ("daily_snapshots", "Daily snapshots"),
    ("refresh_snapshots", "Refresh snapshots"),
    ("restore", "Restore"),
    ("synchronization", "Synchronization"),
    ("server_url", "Server URL"),
    ("token_label", "Token (administrator or device)"),
    ("access_token_optional", "Access token (optional)"),
    ("clinic_id", "Clinic ID"),
    ("device_id", "Device ID"),
    ("device_name", "Device name"),
    ("save_sync_settings", "Save sync settings"),
    (
        "sync_conflict_title",
        "Sync conflict: another device changed the clinic data",
    ),
    (
        "sync_conflict_body",
        "This device has changes the server has not seen. Nothing is merged automatically — choose which copy to keep.",
    ),
    ("keep_this_device", "Keep this device's version"),
    ("use_server_version", "Use the other device's version"),
    ("try_again", "Try again"),
    ("import_records", "Import records"),
    (
        "import_hint",
        "CSV, spreadsheet (.xlsx), or a VetCare export (.json).",
    ),
    ("choose_file", "Choose a file…"),
    ("import_action", "Import"),
    ("rows_ready", "rows ready to import."),
    ("close", "Close"),
    ("kind", "Kind"),
    ("no_visits_yet", "No visits yet"),
    ("view_all", "View all"),
    ("patients_word", "patients"),
    ("visits_word", "visits"),
    ("attachments_word", "attachments"),
    ("backup_zip", "Backup (one ZIP: document + photos)"),
    ("csv_file_path", "CSV file path"),
    ("charge_record_sale", "Charge (record sale)"),
    (
        "compliance_expiring_low_stock",
        "Compliance — expiring & low stock",
    ),
    ("delete_selected_attachment", "Delete selected attachment"),
    ("cc_chief_complaint", "CC — chief complaint"),
    ("hx_history", "Hx — history"),
    ("import_vetcare_merge", "Import VetCare file (merge)"),
    (
        "lifecycle_note",
        "Lifecycle: booked → checked_in → in_consult → completed (cancelled/no_show exits).",
    ),
    ("medication_rx", "Medication (RX)"),
    (
        "merge_document_hint",
        "Merge another clinic document (.json exported from VetCare) into this one. Existing records are kept; new records are added; duplicate MRNs are renumbered.",
    ),
    ("merge_file", "Merge file"),
    (
        "clinic_name_hint",
        "Name your clinic to create the local store. Everything stays on this device.",
    ),
    ("attach_file_path", "Photo/document file path to attach"),
    ("product", "Product"),
    ("pull_apply_server_copy", "Pull & apply server copy"),
    (
        "receive_stock_batch_ledger",
        "Receive stock (batch + ledger movement)",
    ),
    ("register_a_patient", "Register a patient"),
    ("remove_line", "Remove line"),
    ("restore_selected_snapshot", "Restore selected snapshot"),
    ("review_print_summary", "Review / print summary"),
    ("save_supplier", "Save supplier"),
    ("sell_dispense_fefo", "Sell / dispense (FEFO)"),
    (
        "share_one_clinic_document",
        "Share one clinic document between devices. Stored on this device only.",
    ),
    ("start_visit_for_patient", "Start visit for patient"),
    ("synchronization_server", "Synchronization (server/)"),
    ("unit_bottle_tablet", "Unit (bottle, tablet, …)"),
    (
        "vetcare_document_path",
        "VetCare document file (.json) path",
    ),
    ("view_photo", "View photo"),
    ("view_receipt", "View receipt"),
    ("walk_in_checked_in_now", "Walk-in (checked in now)"),
    ("timezone_example", "Timezone (e.g. Asia/Bangkok)"),
];

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .expect("workspace root must resolve")
}

fn write(path: &Path, content: &str) {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).expect("create output dir");
    }
    std::fs::write(path, content).unwrap_or_else(|e| panic!("write {path:?}: {e}"));
    println!("generated {}", path.display());
}

/// Minimal PO parser: msgid/msgstr pairs with multi-line strings and
/// C-style escapes. Returns (msgid, msgstr) in file order.
fn parse_po(text: &str) -> Vec<(String, String)> {
    let mut entries = Vec::new();
    let mut msgid = String::new();
    let mut msgstr = String::new();
    let mut state = 0u8; // 0 idle, 1 in msgid, 2 in msgstr
    let unquote = |line: &str, out: &mut String| {
        let line = line.trim();
        if let Some(inner) = line.strip_prefix('"').and_then(|s| s.strip_suffix('"')) {
            let mut chars = inner.chars();
            while let Some(c) = chars.next() {
                if c == '\\' {
                    match chars.next() {
                        Some('n') => out.push('\n'),
                        Some('t') => out.push('\t'),
                        Some('r') => out.push('\r'),
                        Some(other) => out.push(other),
                        None => out.push('\\'),
                    }
                } else {
                    out.push(c);
                }
            }
        }
    };
    let flush = |msgid: &String, msgstr: &String, entries: &mut Vec<(String, String)>| {
        if !msgid.is_empty() {
            entries.push((msgid.clone(), msgstr.clone()));
        }
    };
    for raw_line in text.lines() {
        let line = raw_line.trim();
        if let Some(rest) = line.strip_prefix("msgid ") {
            if state == 2 {
                flush(&msgid, &msgstr, &mut entries);
            }
            msgid.clear();
            msgstr.clear();
            unquote(rest, &mut msgid);
            state = 1;
        } else if let Some(rest) = line.strip_prefix("msgstr ") {
            unquote(rest, &mut msgstr);
            state = 2;
        } else if line.starts_with('"') {
            match state {
                1 => unquote(line, &mut msgid),
                2 => unquote(line, &mut msgstr),
                _ => {}
            }
        } else if line.is_empty() && state == 2 {
            flush(&msgid, &msgstr, &mut entries);
            msgid.clear();
            msgstr.clear();
            state = 0;
        }
    }
    if state == 2 {
        flush(&msgid, &msgstr, &mut entries);
    }
    entries
}

fn translations(entries: &[(String, String)], fallback_to_msgid: bool) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    for (msgid, msgstr) in entries {
        if msgid.is_empty() {
            continue;
        }
        let value = if msgstr.is_empty() && fallback_to_msgid {
            msgid.clone()
        } else {
            msgstr.clone()
        };
        map.entry(msgid.clone()).or_insert(value);
    }
    map
}

fn kebab(camel: &str) -> String {
    let mut out = String::new();
    let mut prev_alpha = false;
    for ch in camel.chars() {
        if ch.is_ascii_uppercase() {
            out.push('-');
            out.push(ch.to_ascii_lowercase());
            prev_alpha = true;
        } else if ch.is_ascii_digit() && prev_alpha {
            // chart1 -> chart-1 (the web stylesheet's token names)
            out.push('-');
            out.push(ch);
            prev_alpha = false;
        } else {
            out.push(ch);
            prev_alpha = ch.is_ascii_alphabetic();
        }
    }
    out
}

fn token_entries(value: &Value) -> Vec<(String, String)> {
    let mut entries = Vec::new();
    if let Some(object) = value.as_object() {
        for (key, val) in object {
            if let Some(text) = val.as_str() {
                entries.push((kebab(key), text.to_string()));
            }
        }
    }
    entries
}

fn css_tokens(tokens: &Value) -> String {
    let mut out = String::from(
        "/* @@generated by tools/vetcare-codegen — do not edit. Source: shared/design/tokens.json */\n",
    );
    out.push_str(":root {\n    color-scheme: light;\n");
    for (key, value) in token_entries(&tokens["light"]) {
        out.push_str(&format!("    --{key}: {value};\n"));
    }
    out.push_str("}\n\n.dark {\n    color-scheme: dark;\n");
    for (key, value) in token_entries(&tokens["dark"]) {
        out.push_str(&format!("    --{key}: {value};\n"));
    }
    out.push_str("}\n");
    out
}

fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn android_escape(text: &str) -> String {
    // Android string resources: escape &, <, >, quotes, apostrophes.
    xml_escape(text)
        .replace('\'', "\\'")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
}

fn hex_components(hex: &str) -> Option<(u8, u8, u8)> {
    let hex = hex.strip_prefix('#')?;
    if hex.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
    let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
    let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
    Some((r, g, b))
}

fn android_strings(
    en: &BTreeMap<String, String>,
    th: &BTreeMap<String, String>,
    thai: bool,
) -> String {
    let mut out = String::from(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<!-- @@generated by tools/vetcare-codegen — do not edit. Source: shared/locales/*.po (Thai unresolved entries fall back to English). -->\n<resources>\n",
    );
    for (key, english) in KEYS {
        let en_text = en
            .get(*english)
            .cloned()
            .unwrap_or_else(|| english.to_string());
        let value = if thai {
            th.get(*english)
                .filter(|v| !v.is_empty())
                .cloned()
                .unwrap_or(en_text)
        } else {
            en_text
        };
        out.push_str(&format!(
            "    <string name=\"{}\">{}</string>\n",
            key,
            android_escape(&value)
        ));
    }
    out.push_str("</resources>\n");
    out
}

const COLOR_KEYS: &[(&str, &str)] = &[
    ("Accent", "accent"),
    ("Primary", "primary"),
    ("OnPrimary", "primaryForeground"),
    ("Background", "background"),
    ("Surface", "card"),
    ("OnSurface", "foreground"),
    ("Error", "destructive"),
    ("Outline", "border"),
];

fn token_value<'a>(tokens: &'a Value, theme: &str, key: &str) -> Option<&'a str> {
    tokens
        .get(theme)
        .and_then(|theme| theme.get(key))
        .and_then(Value::as_str)
}

fn android_tokens(tokens: &Value) -> String {
    let mut out = String::from(
        "package com.vetcare.design\n\nimport androidx.compose.ui.graphics.Color\n\n// @@generated by tools/vetcare-codegen — do not edit.\n// Source: shared/design/tokens.json\nobject VetCareTokens {\n",
    );
    for (name, key) in COLOR_KEYS {
        for theme in ["Light", "Dark"] {
            let theme_key = theme.to_lowercase();
            if let Some(hex) = token_value(tokens, &theme_key, key).and_then(hex_components) {
                out.push_str(&format!(
                    "    val {name}{theme} = Color(0xFF{:02X}{:02X}{:02X})\n",
                    hex.0, hex.1, hex.2
                ));
            }
        }
    }
    out.push_str("}\n");
    out
}

fn apple_tokens(tokens: &Value) -> String {
    let mut out = String::from(
        "import SwiftUI\n\n// @@generated by tools/vetcare-codegen — do not edit.\n// Source: shared/design/tokens.json\nenum VetCareTokens {\n",
    );
    for (name, key) in COLOR_KEYS {
        for theme in ["Light", "Dark"] {
            let theme_key = theme.to_lowercase();
            if let Some((r, g, b)) = token_value(tokens, &theme_key, key).and_then(hex_components) {
                out.push_str(&format!(
                    "    static let {}{} = Color(red: {:.4}, green: {:.4}, blue: {:.4})\n",
                    name.to_lowercase(),
                    theme,
                    r as f64 / 255.0,
                    g as f64 / 255.0,
                    b as f64 / 255.0
                ));
            }
        }
    }
    out.push_str("}\n");
    out
}

fn windows_tokens(tokens: &Value) -> String {
    let mut out = String::from(
        "<ResourceDictionary xmlns=\"http://schemas.microsoft.com/winfx/2006/xaml/presentation\" xmlns:x=\"http://schemas.microsoft.com/winfx/2006/xaml\">\n    <!-- @@generated by tools/vetcare-codegen — do not edit. Source: shared/design/tokens.json -->\n",
    );
    for (name, key) in COLOR_KEYS {
        for theme in ["Light", "Dark"] {
            let theme_key = theme.to_lowercase();
            if let Some(hex) = token_value(tokens, &theme_key, key)
                && hex_components(hex).is_some()
            {
                out.push_str(&format!(
                    "    <Color x:Key=\"{}{}Color\">{}</Color>\n",
                    name, theme, hex
                ));
            }
        }
    }
    // Theme-aware brushes the shells bind to ({ThemeResource XBrush}).
    out.push_str("    <ResourceDictionary.ThemeDictionaries>\n");
    for theme in ["Light", "Dark"] {
        let theme_key = theme.to_lowercase();
        out.push_str(&format!("        <ResourceDictionary x:Key=\"{theme}\">\n"));
        for (name, key) in COLOR_KEYS {
            if let Some(hex) = token_value(tokens, &theme_key, key)
                && hex_components(hex).is_some()
            {
                out.push_str(&format!(
                    "            <SolidColorBrush x:Key=\"{name}Brush\" Color=\"{hex}\" />\n"
                ));
            }
        }
        // Extra brushes the shells use for chrome (card surface / page bg).
        if let Some(hex) = token_value(tokens, &theme_key, "card")
            && hex_components(hex).is_some()
        {
            out.push_str(&format!(
                "            <SolidColorBrush x:Key=\"CardBackgroundBrush\" Color=\"{hex}\" />\n"
            ));
        }
        // BackgroundBrush already comes from COLOR_KEYS above.
        if let Some(hex) = token_value(tokens, &theme_key, "accent")
            && hex_components(hex).is_some()
        {
            out.push_str(&format!(
                "            <SolidColorBrush x:Key=\"AccentBackgroundBrush\" Color=\"{hex}\" />\n"
            ));
        }
        out.push_str("        </ResourceDictionary>\n");
    }
    out.push_str("    </ResourceDictionary.ThemeDictionaries>\n");
    out.push_str("</ResourceDictionary>\n");
    out
}

/// GTK4 stylesheet: @define-color tokens (light in :root-level rules,
/// dark under a prefers-color-scheme media block) plus the widget
/// rules that make GTK shells match the web design system.
fn gtk_tokens_css(tokens: &Value) -> String {
    let define = |theme: &str, out: &mut String| {
        for (name, key) in COLOR_KEYS {
            if let Some(hex) = token_value(tokens, theme, key) {
                out.push_str(&format!(
                    "@define-color vetcare_{} {};",
                    name.to_lowercase(),
                    hex
                ));
                out.push('\n');
            }
        }
        for extra in ["accentForeground", "mutedForeground", "secondary"] {
            if let Some(hex) = token_value(tokens, theme, extra) {
                out.push_str(&format!("@define-color vetcare_{} {};", kebab(extra), hex));
                out.push('\n');
            }
        }
    };
    let mut out = String::from(
        "/* @@generated by tools/vetcare-codegen — do not edit. Source: shared/design/tokens.json */\n",
    );
    define("light", &mut out);
    out.push_str("@media (prefers-color-scheme: dark) {\n");
    let mut dark = String::new();
    define("dark", &mut dark);
    for line in dark.lines() {
        out.push_str("    ");
        out.push_str(line);
        out.push('\n');
    }
    out.push_str("}\n\n");
    out.push_str(
        "window, button, label, entry, textview, list, treeview, dropdown, spinbutton { font-family: 'LINE Seed Sans TH', 'Noto Sans Thai', sans-serif; }\n         \
         window { background-color: @vetcare_background; color: @vetcare_onsurface; }\n         \
         headerbar { background-color: @vetcare_surface; border-bottom: 1px solid @vetcare_outline; box-shadow: none; }\n         \
         .sidebar { background-color: @vetcare_surface; border-right: 1px solid @vetcare_outline; }\n         \
         .nav-button { background-color: transparent; border: none; box-shadow: none; border-radius: 6px; padding: 8px 12px; color: @vetcare_onsurface; }\n         \
         .nav-button:hover { background-color: @vetcare_accent; }\n         \
         .nav-button.active { background-color: @vetcare_accent; color: @vetcare_primary; font-weight: 600; }\n         \
         button { background-color: @vetcare_surface; border: 1px solid @vetcare_outline; border-radius: 6px; padding: 6px 12px; box-shadow: none; color: @vetcare_onsurface; }\n         \
         button:hover { background-color: @vetcare_accent; }\n         \
         button.suggested-action { background-color: @vetcare_primary; border-color: @vetcare_primary; color: @vetcare_onprimary; }\n         \
         button.suggested-action:hover { background-color: @vetcare_primary; }\n         \
         entry, spinbutton, dropdown { background-color: @vetcare_surface; border: 1px solid @vetcare_outline; border-radius: 6px; color: @vetcare_onsurface; padding: 5px 8px; box-shadow: none; }\n         \
         entry:focus, entry:focus-within, spinbutton:focus, spinbutton:focus-within, dropdown:focus, dropdown:focus-within { border-color: @vetcare_primary; }\n         \
         textview { background-color: @vetcare_surface; border: 1px solid @vetcare_outline; border-radius: 6px; color: @vetcare_onsurface; }\n         \
         textview text { background-color: transparent; color: @vetcare_onsurface; }\n         \
         list { background-color: transparent; }\n         \
         list row { background-color: @vetcare_surface; border: 1px solid @vetcare_outline; border-radius: 8px; padding: 8px 12px; margin: 4px 0; }\n         \
         .card { background-color: @vetcare_surface; border: 1px solid @vetcare_outline; border-radius: 10px; padding: 14px; }\n         \
         .section-title { font-weight: 600; font-size: 15px; color: @vetcare_onsurface; }\n         \
         .muted { color: @vetcare_muted-foreground; }\n         \
         separator { background-color: transparent; }\nbutton.suggested-action { border-radius: 6px; }\n",
    );
    out
}

fn copy_font(root: &Path, rel_src: &str, rel_dst: &str) {
    let src = root.join(rel_src);
    let dst = root.join(rel_dst);
    if let Some(parent) = dst.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::copy(&src, &dst).unwrap_or_else(|e| panic!("copy font {rel_src} -> {rel_dst}: {e}"));
}

fn resw(map: &BTreeMap<String, String>, en: &BTreeMap<String, String>, thai: bool) -> String {
    let mut out = String::from(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<!-- @@generated by tools/vetcare-codegen — do not edit. Source: shared/locales/*.po -->\n<root>\n  <resheader name=\"resmimetype\"><value>text/microsoft-resx</value></resheader>\n  <resheader name=\"version\"><value>2.0</value></resheader>\n  <resheader name=\"reader\"><value>System.Resources.ResXResourceReader, System.Windows.Forms</value></resheader>\n  <resheader name=\"writer\"><value>System.Resources.ResXResourceWriter, System.Windows.Forms</value></resheader>\n",
    );
    for (key, english) in KEYS {
        let en_text = en
            .get(*english)
            .cloned()
            .unwrap_or_else(|| english.to_string());
        let value = if thai {
            map.get(*english)
                .filter(|v| !v.is_empty())
                .cloned()
                .unwrap_or(en_text)
        } else {
            en_text
        };
        // x:Uid aliases only: WinUI resolves {Uid}.Text / {Uid}.Content /
        // {Uid}.Header per control type. A plain entry alongside dotted
        // aliases makes PRI reject the resource as both value and scope.
        for suffix in [".Text", ".Content", ".Header"] {
            out.push_str(&format!(
                "  <data name=\"{}{}\" xml:space=\"preserve\"><value>{}</value></data>\n",
                key,
                suffix,
                xml_escape(&value)
            ));
        }
    }
    out.push_str("</root>\n");
    out
}

fn linux_strings(en: &BTreeMap<String, String>, th: &BTreeMap<String, String>) -> String {
    let mut out = String::from(
        "// @@generated by tools/vetcare-codegen — do not edit.\n// Source: shared/locales/*.po. Lookup is by English source text;\n// unmapped keys fall back to the key itself (English).\n\npub fn translate(key: &str, thai: bool) -> &str {\n    match (key, thai) {\n",
    );
    let mut seen_english = std::collections::BTreeSet::new();
    for (_key, english) in KEYS {
        if !seen_english.insert(*english) {
            continue;
        }
        let en_text = en
            .get(*english)
            .cloned()
            .unwrap_or_else(|| english.to_string());
        let th_text = th
            .get(*english)
            .filter(|v| !v.is_empty())
            .cloned()
            .unwrap_or_else(|| en_text.clone());
        if th_text != en_text {
            out.push_str(&format!(
                "        ({:?}, true) => {:?},\n",
                english, th_text
            ));
        }
        let _ = en_text;
    }
    out.push_str("        _ => key,\n    }\n}\n");
    out
}

fn xcstrings(entries: &[(String, String)], th: &BTreeMap<String, String>) -> String {
    let mut strings = Map::new();
    let mut seen = std::collections::BTreeSet::new();
    for (msgid, _msgstr) in entries {
        if msgid.is_empty() || !seen.insert(msgid.clone()) {
            continue;
        }
        let th_value = th
            .get(msgid)
            .filter(|v| !v.is_empty())
            .cloned()
            .unwrap_or_else(|| msgid.clone());
        strings.insert(
            msgid.clone(),
            json!({
                "localizations": {
                    "en": { "stringUnit": { "state": "translated", "value": msgid } },
                    "th": { "stringUnit": { "state": "translated", "value": th_value } },
                }
            }),
        );
    }
    let document = json!({ "sourceLanguage": "en", "strings": strings, "version": "1.0" });
    let mut text = serde_json::to_string_pretty(&document).expect("xcstrings serialize");
    text.push('\n');
    text
}

fn main() {
    let root = root();
    let tokens: Value = serde_json::from_str(
        &std::fs::read_to_string(root.join("shared/design/tokens.json")).expect("read tokens.json"),
    )
    .expect("tokens.json must parse");
    let en_entries =
        parse_po(&std::fs::read_to_string(root.join("shared/locales/en.po")).expect("read en.po"));
    let th_entries =
        parse_po(&std::fs::read_to_string(root.join("shared/locales/th.po")).expect("read th.po"));
    let en_map = translations(&en_entries, true);
    let th_map = translations(&th_entries, false);

    // Web + Linux token CSS (same generated stylesheet content).
    let css = css_tokens(&tokens);
    write(
        &root.join("platforms/web/src/shared/styles/tokens.generated.css"),
        &css,
    );
    write(
        &root.join("platforms/linux/src/generated/tokens.css"),
        &gtk_tokens_css(&tokens),
    );

    // Bundled LINE Seed Sans TH TTFs (converted from the canonical
    // woff2 in shared/design/fonts) for every native shell.
    copy_font(
        &root,
        "shared/design/fonts/LINESeedSansTH_Rg.ttf",
        "platforms/android/app/src/main/res/font/line_seed_regular.ttf",
    );
    copy_font(
        &root,
        "shared/design/fonts/LINESeedSansTH_Bd.ttf",
        "platforms/android/app/src/main/res/font/line_seed_bold.ttf",
    );
    for app in ["ios", "macos"] {
        copy_font(
            &root,
            "shared/design/fonts/LINESeedSansTH_Rg.ttf",
            &format!("platforms/{app}/Resources/Fonts/LINESeedSansTH_Rg.ttf"),
        );
        copy_font(
            &root,
            "shared/design/fonts/LINESeedSansTH_Bd.ttf",
            &format!("platforms/{app}/Resources/Fonts/LINESeedSansTH_Bd.ttf"),
        );
    }
    copy_font(
        &root,
        "shared/design/fonts/LINESeedSansTH_Rg.ttf",
        "platforms/windows/VetCare.Windows/Assets/Fonts/LINESeedSansTH_Rg.ttf",
    );
    copy_font(
        &root,
        "shared/design/fonts/LINESeedSansTH_Bd.ttf",
        "platforms/windows/VetCare.Windows/Assets/Fonts/LINESeedSansTH_Bd.ttf",
    );

    // Android strings + tokens.
    let android_res = root.join("platforms/android/app/src/main/res");
    write(
        &android_res.join("values/strings.xml"),
        &android_strings(&en_map, &th_map, false),
    );
    write(
        &android_res.join("values-th/strings.xml"),
        &android_strings(&en_map, &th_map, true),
    );
    write(
        &root.join("platforms/android/app/src/main/java/com/vetcare/design/Tokens.kt"),
        &android_tokens(&tokens),
    );

    // Apple catalogs + tokens (ios/macos copies until Milestone 4).
    let xc = xcstrings(&en_entries, &th_map);
    write(
        &root.join("platforms/ios/Resources/Localizable.xcstrings"),
        &xc,
    );
    write(
        &root.join("platforms/macos/Resources/Localizable.xcstrings"),
        &xc,
    );
    let swift_tokens = apple_tokens(&tokens);
    write(
        &root.join("platforms/apple-shared/Sources/VetCareAppleKit/Core/GeneratedTokens.swift"),
        &swift_tokens,
    );

    // Windows resw + token dictionary.
    write(
        &root.join("platforms/windows/VetCare.Windows/Strings/en-US/Resources.resw"),
        &resw(&en_map, &en_map, false),
    );
    write(
        &root.join("platforms/windows/VetCare.Windows/Strings/th-TH/Resources.resw"),
        &resw(&th_map, &en_map, true),
    );
    write(
        &root.join("platforms/windows/VetCare.Windows/Styles/Tokens.xaml"),
        &windows_tokens(&tokens),
    );

    // Linux string table.
    write(
        &root.join("platforms/linux/src/generated/strings.rs"),
        &linux_strings(&en_map, &th_map),
    );

    println!("codegen complete");
}
