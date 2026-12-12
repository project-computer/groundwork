//! VetCare WebAssembly bridge (ADR-0034): the surface the web app
//! (`platforms/web`, Phase 1) calls into. Phase 0 ships the document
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
}
