use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

/// Lifecycle of a clinical Visit. Finalized visits are read-only; later
/// corrections are appended as amendments.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, TS)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub enum VisitStatus {
    Draft,
    Finalized,
}

impl VisitStatus {
    pub const fn is_locked(self) -> bool {
        matches!(self, Self::Finalized)
    }
}

/// A clinical encounter. `field_versions` is server bookkeeping for
/// field-level last-write-wins and never leaves the API.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct Visit {
    pub id: Uuid,
    pub patient_id: Uuid,
    pub veterinarian_id: Uuid,
    pub status: VisitStatus,
    pub cc: String,
    pub hx: String,
    #[ts(type = "Record<string, unknown>")]
    pub pe_vitals: serde_json::Value,
    pub pe_notes: String,
    pub assessment: String,
    /// Structured assessment diagnoses (web `Visit.assessment.diagnoses`).
    #[ts(type = "Array<{ id: string; description: string; status: string }>")]
    pub diagnoses: serde_json::Value,
    pub plan: String,
    pub follow_up_date: Option<NaiveDate>,
    pub opened_at: DateTime<Utc>,
    pub finalized_at: Option<DateTime<Utc>>,
    pub finalized_by: Option<Uuid>,
    #[ts(type = "number")]
    pub version: i64,
    pub updated_at: DateTime<Utc>,
    #[serde(skip_serializing)]
    #[ts(skip)]
    pub field_versions: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct VisitTreatment {
    pub id: Uuid,
    pub visit_id: Uuid,
    pub name: String,
    pub notes: String,
    pub performed_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct VisitPrescription {
    pub id: Uuid,
    pub visit_id: Uuid,
    pub medication: String,
    pub dose: String,
    pub route: String,
    pub frequency: String,
    pub duration: String,
    pub quantity: String,
    pub instructions: String,
    pub deleted_at: Option<DateTime<Utc>>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, TS)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub enum MediaType {
    Photo,
    Audio,
    Document,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, sqlx::Type, TS)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub enum UploadStatus {
    Pending,
    Uploaded,
    Failed,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct VisitAttachment {
    pub id: Uuid,
    /// Null for a patient-level document not linked to one Visit.
    pub visit_id: Option<Uuid>,
    pub patient_id: Uuid,
    pub media_type: MediaType,
    pub mime_type: String,
    pub storage_key: String,
    pub caption: String,
    pub category: String,
    pub upload_status: UploadStatus,
    /// Verified object size recorded by `media/confirm` after HEAD.
    #[ts(type = "number | null")]
    pub byte_size: Option<i64>,
    pub content_hash: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct VisitAmendment {
    pub id: Uuid,
    pub visit_id: Uuid,
    pub author_id: Uuid,
    pub reason: String,
    pub content: String,
    pub created_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::VisitStatus;

    #[test]
    fn finalized_visits_are_locked() {
        assert!(!VisitStatus::Draft.is_locked());
        assert!(VisitStatus::Finalized.is_locked());
    }
}
