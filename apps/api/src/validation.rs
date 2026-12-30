use uuid::Uuid;

use crate::{
    domain::{clinical::Diagnosis, sync::VisitSectionPayload},
    error::AppError,
};

/// Input bounds for clinical text. They protect the database and pull
/// responses from oversized payloads while leaving ample room for real notes.
pub const MAX_SHORT_TEXT: usize = 200;
pub const MAX_MEDIUM_TEXT: usize = 2_000;
pub const MAX_LONG_TEXT: usize = 20_000;
pub const MAX_LIST_ITEMS: usize = 200;

pub fn required_text(value: &str, field: &str, max_chars: usize) -> Result<(), AppError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(format!("{field} is required")));
    }
    bounded_text(trimmed, field, max_chars)
}

pub fn bounded_text(value: &str, field: &str, max_chars: usize) -> Result<(), AppError> {
    if value.chars().count() > max_chars {
        return Err(AppError::validation(format!(
            "{field} must be at most {max_chars} characters"
        )));
    }
    Ok(())
}

pub fn optional_text(value: Option<&str>, field: &str, max_chars: usize) -> Result<(), AppError> {
    if let Some(value) = value {
        bounded_text(value.trim(), field, max_chars)?;
    }
    Ok(())
}

pub fn non_nil(id: Uuid, field: &str) -> Result<(), AppError> {
    if id.is_nil() {
        return Err(AppError::validation(format!(
            "{field} must not be the nil UUID"
        )));
    }
    Ok(())
}

pub fn text_list(values: &[String], field: &str, max_items: usize) -> Result<(), AppError> {
    if values.len() > max_items {
        return Err(AppError::validation(format!(
            "{field} must have at most {max_items} entries"
        )));
    }
    for value in values {
        bounded_text(value, field, MAX_SHORT_TEXT)?;
    }
    Ok(())
}

pub fn diagnoses(items: &[Diagnosis]) -> Result<(), AppError> {
    if items.len() > MAX_LIST_ITEMS {
        return Err(AppError::validation(format!(
            "diagnoses must have at most {MAX_LIST_ITEMS} entries"
        )));
    }
    for item in items {
        required_text(&item.id, "diagnosis id", MAX_SHORT_TEXT)?;
        required_text(&item.description, "diagnosis description", MAX_MEDIUM_TEXT)?;
        if item.status != "provisional" && item.status != "confirmed" {
            return Err(AppError::validation(
                "diagnosis status must be provisional or confirmed",
            ));
        }
    }
    Ok(())
}

/// Validates the optional text and JSON fields of a visit section payload.
pub fn visit_section(payload: &VisitSectionPayload) -> Result<(), AppError> {
    if let Some(value) = &payload.cc {
        bounded_text(value, "cc", MAX_LONG_TEXT)?;
    }
    if let Some(value) = &payload.hx {
        bounded_text(value, "hx", MAX_LONG_TEXT)?;
    }
    if let Some(value) = &payload.pe_notes {
        bounded_text(value, "pe_notes", MAX_LONG_TEXT)?;
    }
    if let Some(value) = &payload.assessment {
        bounded_text(value, "assessment", MAX_LONG_TEXT)?;
    }
    if let Some(value) = &payload.plan {
        bounded_text(value, "plan", MAX_LONG_TEXT)?;
    }
    if let Some(vitals) = &payload.pe_vitals {
        let object = vitals.as_object().ok_or_else(|| {
            AppError::validation("pe_vitals must be a JSON object of measurements")
        })?;
        if object.len() > 16 {
            return Err(AppError::validation("pe_vitals has too many fields"));
        }
        for (key, value) in object {
            bounded_text(key, "pe_vitals key", 64)?;
            if !value.is_string() && !value.is_number() {
                return Err(AppError::validation(format!(
                    "pe_vitals.{key} must be a string or number"
                )));
            }
            let rendered = value.to_string();
            bounded_text(&rendered, "pe_vitals value", 64)?;
        }
    }
    if let Some(items) = &payload.diagnoses {
        let parsed: Vec<Diagnosis> = serde_json::from_value(items.clone())
            .map_err(|error| AppError::validation(format!("invalid diagnoses: {error}")))?;
        self::diagnoses(&parsed)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn section(fields: serde_json::Value) -> VisitSectionPayload {
        serde_json::from_value(fields).expect("section payload should parse")
    }

    #[test]
    fn rejects_empty_and_oversized_text() {
        let long = "x".repeat(11);
        assert!(required_text("  ", "name", 10).is_err());
        assert!(required_text("ok", "name", 10).is_ok());
        assert!(bounded_text(&long, "name", 10).is_err());
        assert!(optional_text(Some("ok"), "note", 10).is_ok());
        assert!(optional_text(Some(long.as_str()), "note", 10).is_err());
        assert!(non_nil(Uuid::nil(), "id").is_err());
        assert!(non_nil(Uuid::from_u128(1), "id").is_ok());
    }

    #[test]
    fn validates_lists_and_diagnoses() {
        let too_many = vec!["x".to_owned(); MAX_LIST_ITEMS + 1];
        assert!(text_list(&too_many, "allergies", MAX_LIST_ITEMS).is_err());
        let long = vec!["x".repeat(MAX_SHORT_TEXT + 1)];
        assert!(text_list(&long, "allergies", MAX_LIST_ITEMS).is_err());

        let bad_status = Diagnosis {
            id: "d-1".to_owned(),
            description: "x".to_owned(),
            status: "unknown".to_owned(),
        };
        assert!(diagnoses(&[bad_status]).is_err());
        let good = Diagnosis {
            id: "d-1".to_owned(),
            description: "x".to_owned(),
            status: "confirmed".to_owned(),
        };
        assert!(diagnoses(&[good]).is_ok());
        assert!(
            diagnoses(&[Diagnosis {
                id: String::new(),
                description: "x".to_owned(),
                status: "confirmed".to_owned()
            }])
            .is_err()
        );
    }

    #[test]
    fn validates_visit_sections_and_vitals() {
        assert!(
            visit_section(&section(
                serde_json::json!({"section":"cc","cc":"vomiting"})
            ))
            .is_ok()
        );
        assert!(
            visit_section(&section(
                serde_json::json!({"section":"cc","cc":"x".repeat(MAX_LONG_TEXT + 1)})
            ))
            .is_err()
        );
        assert!(
            visit_section(&section(
                serde_json::json!({"section":"pe","pe_vitals":{"weightKg":"12.5"}})
            ))
            .is_ok()
        );
        assert!(
            visit_section(&section(
                serde_json::json!({"section":"pe","pe_vitals":[1]})
            ))
            .is_err()
        );
        assert!(
            visit_section(&section(
                serde_json::json!({"section":"pe","pe_vitals":{"x":true}})
            ))
            .is_err()
        );
        assert!(visit_section(&section(serde_json::json!({"section":"assessment","diagnoses":[{"id":"d-1","description":"x","status":"confirmed"}]}))).is_ok());
        assert!(
            visit_section(&section(
                serde_json::json!({"section":"assessment","diagnoses":"nope"})
            ))
            .is_err()
        );
    }
}
