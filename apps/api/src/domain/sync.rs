use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use super::{
    clinical::{Diagnosis, Owner, Patient},
    visit::{Visit, VisitAmendment, VisitAttachment, VisitPrescription, VisitTreatment},
};

/// The seven labelled sections of a Visit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub enum VisitSection {
    Cc,
    Hx,
    Pe,
    Assessment,
    Tx,
    Rx,
    Plan,
}

/// Kinds of entities the outbox can mutate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub enum EntityType {
    Owner,
    Patient,
    Visit,
    VisitSection,
    VisitTreatment,
    VisitPrescription,
}

/// Upserts an Owner (historic `clients` table) inside the calling clinic.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct OwnerPayload {
    pub name: String,
    pub phone: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub address: Option<String>,
}

/// Upserts a Patient inside the calling clinic.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PatientPayload {
    pub owner_id: Uuid,
    pub mrn: String,
    pub name: String,
    pub species: String,
    #[serde(default)]
    pub breed: String,
    #[serde(default)]
    pub sex: String,
    #[serde(default)]
    pub birth_date: Option<NaiveDate>,
    #[serde(default)]
    pub weight_kg: Option<String>,
    #[serde(default)]
    pub microchip: Option<String>,
    #[serde(default)]
    pub allergies: Vec<String>,
    #[serde(default)]
    pub medical_alerts: Vec<String>,
    #[serde(default)]
    pub diagnoses: Vec<Diagnosis>,
}

/// Creates a Draft Visit for a Patient, or refreshes its opening timestamp
/// while it is still a Draft. Finalized visits reject this mutation.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct VisitPayload {
    pub patient_id: Uuid,
    #[serde(default)]
    pub opened_at: Option<DateTime<Utc>>,
}

/// One idempotent client mutation from the outbox.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct Mutation {
    pub mutation_id: Uuid,
    pub entity_type: EntityType,
    pub entity_id: Uuid,
    #[ts(type = "Record<string, unknown>")]
    pub payload: serde_json::Value,
    #[ts(type = "number")]
    pub client_timestamp: i64,
}

/// Partial update of a Visit. Only fields present in the payload are
/// considered, so concurrent edits to different sections never clobber each
/// other.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct VisitSectionPayload {
    pub section: VisitSection,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hx: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(type = "Record<string, unknown> | undefined")]
    pub pe_vitals: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pe_notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assessment: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(type = "Array<{ id: string; description: string; status: string }> | undefined")]
    pub diagnoses: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub follow_up_date: Option<NaiveDate>,
    /// Explicit removal of the follow-up date (JSON `null`/absent cannot
    /// distinguish "no change" from "clear" on its own).
    #[serde(default)]
    pub clear_follow_up_date: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct TreatmentPayload {
    pub visit_id: Uuid,
    pub name: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub deleted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PrescriptionPayload {
    pub visit_id: Uuid,
    pub medication: String,
    pub dose: String,
    pub route: String,
    pub frequency: String,
    pub duration: String,
    pub quantity: String,
    #[serde(default)]
    pub instructions: String,
    #[serde(default)]
    pub deleted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PushRequest {
    pub mutations: Vec<Mutation>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub enum MutationStatus {
    Applied,
    Duplicate,
    Rejected,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PushResult {
    pub mutation_id: Uuid,
    pub status: MutationStatus,
    pub code: Option<String>,
    pub message: Option<String>,
}

impl PushResult {
    pub fn applied(mutation_id: Uuid) -> Self {
        Self {
            mutation_id,
            status: MutationStatus::Applied,
            code: None,
            message: None,
        }
    }

    pub fn duplicate(mutation_id: Uuid) -> Self {
        Self {
            mutation_id,
            status: MutationStatus::Duplicate,
            code: None,
            message: None,
        }
    }

    pub fn rejected(mutation_id: Uuid, code: &str, message: &str) -> Self {
        Self {
            mutation_id,
            status: MutationStatus::Rejected,
            code: Some(code.to_owned()),
            message: Some(message.to_owned()),
        }
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PushResponse {
    pub results: Vec<PushResult>,
    pub server_time: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PullQuery {
    /// Server change-log sequence returned as the previous pull's `cursor`.
    pub since: Option<i64>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PullResponse {
    pub server_time: DateTime<Utc>,
    /// Sequence cursor to pass as `since` on the next pull.
    #[ts(type = "number")]
    pub cursor: i64,
    pub owners: Vec<Owner>,
    pub patients: Vec<Patient>,
    pub visits: Vec<Visit>,
    pub treatments: Vec<VisitTreatment>,
    pub prescriptions: Vec<VisitPrescription>,
    pub attachments: Vec<VisitAttachment>,
    pub amendments: Vec<VisitAmendment>,
}

/// Applies the fields present in `payload` when the client timestamp is at
/// least as new as the stored version of that field. Returns whether anything
/// changed.
pub fn apply_visit_section(
    visit: &mut Visit,
    payload: &VisitSectionPayload,
    client_timestamp: i64,
) -> bool {
    let mut versions = match std::mem::take(&mut visit.field_versions) {
        serde_json::Value::Object(map) => map,
        _ => serde_json::Map::new(),
    };
    let mut changed = false;

    let mut merge_text = |field: &str, value: &str, target: &mut String| {
        if should_apply(&mut versions, field, client_timestamp) && target != value {
            *target = value.to_owned();
            changed = true;
        }
    };

    if let Some(value) = &payload.cc {
        merge_text("cc", value, &mut visit.cc);
    }
    if let Some(value) = &payload.hx {
        merge_text("hx", value, &mut visit.hx);
    }
    if let Some(value) = &payload.pe_notes {
        merge_text("pe_notes", value, &mut visit.pe_notes);
    }
    if let Some(value) = &payload.assessment {
        merge_text("assessment", value, &mut visit.assessment);
    }
    if let Some(value) = &payload.plan {
        merge_text("plan", value, &mut visit.plan);
    }
    if let Some(value) = &payload.diagnoses
        && should_apply(&mut versions, "diagnoses", client_timestamp)
        && &visit.diagnoses != value
    {
        visit.diagnoses = value.clone();
        changed = true;
    }
    if let Some(value) = &payload.pe_vitals
        && should_apply(&mut versions, "pe_vitals", client_timestamp)
        && &visit.pe_vitals != value
    {
        visit.pe_vitals = value.clone();
        changed = true;
    }
    if payload.clear_follow_up_date
        && should_apply(&mut versions, "follow_up_date", client_timestamp)
        && visit.follow_up_date.is_some()
    {
        visit.follow_up_date = None;
        changed = true;
    }
    if let Some(value) = &payload.follow_up_date
        && should_apply(&mut versions, "follow_up_date", client_timestamp)
        && visit.follow_up_date != Some(*value)
    {
        visit.follow_up_date = Some(*value);
        changed = true;
    }

    visit.field_versions = serde_json::Value::Object(versions);
    changed
}

fn should_apply(
    versions: &mut serde_json::Map<String, serde_json::Value>,
    field: &str,
    client_timestamp: i64,
) -> bool {
    let current = versions
        .get(field)
        .and_then(serde_json::Value::as_i64)
        .unwrap_or(0);
    if client_timestamp < current {
        return false;
    }
    versions.insert(field.to_owned(), serde_json::Value::from(client_timestamp));
    true
}

#[cfg(test)]
mod tests {
    use super::{VisitSection, VisitSectionPayload, apply_visit_section};
    use crate::domain::visit::{Visit, VisitStatus};
    use chrono::{NaiveDate, Utc};
    use uuid::Uuid;

    fn visit() -> Visit {
        Visit {
            id: Uuid::nil(),
            patient_id: Uuid::nil(),
            veterinarian_id: Uuid::nil(),
            status: VisitStatus::Draft,
            cc: String::new(),
            hx: String::new(),
            pe_vitals: serde_json::json!({}),
            pe_notes: String::new(),
            assessment: String::new(),
            diagnoses: serde_json::json!([]),
            plan: String::new(),
            follow_up_date: None,
            opened_at: Utc::now(),
            finalized_at: None,
            finalized_by: None,
            version: 1,
            updated_at: Utc::now(),
            field_versions: serde_json::json!({}),
        }
    }

    fn payload(pe_notes: Option<&str>, assessment: Option<&str>) -> VisitSectionPayload {
        VisitSectionPayload {
            section: VisitSection::Pe,
            cc: None,
            hx: None,
            pe_vitals: None,
            pe_notes: pe_notes.map(str::to_owned),
            assessment: assessment.map(str::to_owned),
            diagnoses: None,
            plan: None,
            follow_up_date: None,
            clear_follow_up_date: false,
        }
    }

    #[test]
    fn newer_fields_win_and_older_fields_are_ignored() {
        let mut visit = visit();
        assert!(apply_visit_section(
            &mut visit,
            &payload(Some("HR 110"), None),
            100
        ));
        assert_eq!(visit.pe_notes, "HR 110");

        // An older concurrent edit to the same field is discarded.
        assert!(!apply_visit_section(
            &mut visit,
            &payload(Some("HR 90"), None),
            90
        ));
        assert_eq!(visit.pe_notes, "HR 110");

        // A different field from the older edit still applies: fields are
        // versioned independently.
        assert!(apply_visit_section(
            &mut visit,
            &payload(None, Some("gastritis")),
            90
        ));
        assert_eq!(visit.assessment, "gastritis");
    }

    #[test]
    fn clears_follow_up_date_only_when_requested() {
        let mut visit = visit();
        visit.follow_up_date = NaiveDate::from_ymd_opt(2027, 1, 5);
        let mut clear = payload(None, None);
        clear.clear_follow_up_date = true;
        assert!(apply_visit_section(&mut visit, &clear, 100));
        assert_eq!(visit.follow_up_date, None);
        // Repeating an already-cleared date is not a change.
        assert!(!apply_visit_section(&mut visit, &clear, 101));
    }

    #[test]
    fn identical_values_are_not_a_change() {
        let mut visit = visit();
        assert!(apply_visit_section(
            &mut visit,
            &payload(Some("normal"), None),
            100
        ));
        assert!(!apply_visit_section(
            &mut visit,
            &payload(Some("normal"), None),
            101
        ));
    }
}
