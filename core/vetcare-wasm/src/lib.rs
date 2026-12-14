//! VetCare WebAssembly bridge (ADR-0034): the surface the web app
//! (`groundwork-desktop`, Phase 1) calls into. Phase 0 ships the document
//! guard; Phase 1 extends this with the store engine (dispatch a clinic
//! or pharmacy action, read the document snapshot) as the web reducer
//! moves from TypeScript to this crate.

use serde_json::Value;
use wasm_bindgen::prelude::*;

/// Validates clinic document JSON text. Returns `None` when valid,
/// otherwise the guard's error message. Pure Rust (no wasm types) so host
/// tests can exercise it.
pub fn validate_clinic_document_json(text: &str) -> Option<String> {
    let document: Value = match serde_json::from_str(text) {
        Ok(document) => document,
        Err(error) => return Some(format!("document must be valid JSON: {error}")),
    };
    vetcare_domain::validate_clinic_document(&document).err()
}

#[wasm_bindgen]
pub fn vetcare_validate_clinic_document(text: &str) -> Option<String> {
    validate_clinic_document_json(text)
}

/// Applies a clinic action to a document JSON string, returning the new
/// `{document, result}` JSON string. Pure (the web store persists the
/// result through its IndexedDB adapter).
pub fn apply_clinic_action_json(document: &str, action: &str, now: &str) -> Result<String, String> {
    let document: Value =
        serde_json::from_str(document).map_err(|e| format!("document must be valid JSON: {e}"))?;
    let action: Value =
        serde_json::from_str(action).map_err(|e| format!("action must be valid JSON: {e}"))?;
    let applied = vetcare_domain::actions::apply_clinic_action(&document, &action, now)
        .map_err(|e| e.to_string())?;
    Ok(applied.to_string())
}

#[wasm_bindgen]
pub fn vetcare_apply_clinic_action(
    document: &str,
    action: &str,
    now: &str,
) -> Result<String, String> {
    apply_clinic_action_json(document, action, now)
}

/// Pharmacy counterpart of [`apply_clinic_action_json`].
pub fn apply_pharmacy_action_json(
    document: &str,
    action: &str,
    now: &str,
) -> Result<String, String> {
    let document: Value =
        serde_json::from_str(document).map_err(|e| format!("document must be valid JSON: {e}"))?;
    let action: Value =
        serde_json::from_str(action).map_err(|e| format!("action must be valid JSON: {e}"))?;
    let applied = vetcare_domain::actions::apply_pharmacy_action(&document, &action, now)
        .map_err(|e| e.to_string())?;
    Ok(applied.to_string())
}

#[wasm_bindgen]
pub fn vetcare_apply_pharmacy_action(
    document: &str,
    action: &str,
    now: &str,
) -> Result<String, String> {
    apply_pharmacy_action_json(document, action, now)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_valid_document_validates() {
        let valid = r#"{"clinic":{"id":"clinic-01"},"owners":[],"patients":[],"appointments":[],"visits":[],"attachments":[],"audit":[]}"#;
        assert_eq!(validate_clinic_document_json(valid), None);
    }

    #[test]
    fn an_invalid_document_reports_the_problem() {
        assert_eq!(
            validate_clinic_document_json(r#"{"clinic":{}}"#),
            Some("document.appointments is required".to_string())
        );
    }
    #[test]
    fn clinic_action_json_runs_the_contract_register_and_book() {
        let now = "2026-12-12T09:00:00.000Z";
        let empty =
            vetcare_domain::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok")
                .to_string();
        let created = apply_clinic_action_json(
            &empty,
            r#"{"type":"clinic.create","id":"clinic-01","name":"Baan Sathorn","timezone":"Asia/Bangkok"}"#,
            now,
        )
        .unwrap();
        let created_doc: Value = serde_json::from_str(&created).unwrap();
        let document = created_doc["document"].to_string();
        let registered = apply_clinic_action_json(
            &document,
            r#"{"type":"patient.register","ownerName":"Kanya","ownerPhone":"081","patient":{"name":"Mocha","species":"Dog","breed":"","sex":"Male","birthDate":""},"year":2026}"#,
            now,
        )
        .unwrap();
        let registered_doc: Value = serde_json::from_str(&registered).unwrap();
        assert_eq!(registered_doc["result"]["mrn"], "PT-2026-0001");
        let clash = apply_clinic_action_json(
            &registered_doc["document"].to_string(),
            r#"{"type":"appointment.book","patientId":"x","startsAt":"2026-12-08T10:00:00+07:00","vetName":"Dr. Pim"}"#,
            now,
        )
        .unwrap_err();
        assert!(clash.starts_with("not_found:"), "{clash}");
    }

    #[test]
    fn pharmacy_action_json_creates_a_product() {
        let now = "2026-12-12T09:00:00.000Z";
        let empty =
            vetcare_domain::new_pharmacy_document("ph-1", "Pharmacy", "Asia/Bangkok").to_string();
        let created = apply_pharmacy_action_json(
            &empty,
            r#"{"type":"pharmacy.create","id":"ph-1","name":"Pharmacy","timezone":"Asia/Bangkok"}"#,
            now,
        )
        .unwrap();
        let created_doc: Value = serde_json::from_str(&created).unwrap();
        let with_product = apply_pharmacy_action_json(
            &created_doc["document"].to_string(),
            r#"{"type":"product.create","product":{"name":"Amoxicillin","sku":"AMX-250","unit":"tablet","purchasePriceMinor":500,"sellingPriceMinor":900}}"#,
            now,
        )
        .unwrap();
        let doc: Value = serde_json::from_str(&with_product).unwrap();
        assert_eq!(doc["document"]["products"].as_array().unwrap().len(), 1);
    }
}
