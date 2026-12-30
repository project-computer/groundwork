use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

/// Structured diagnosis recorded on a Visit assessment or a Patient record.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct Diagnosis {
    pub id: String,
    pub description: String,
    /// `provisional` or `confirmed`.
    pub status: String,
}

/// The person responsible for one or more Patients (historic table `clients`).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct Owner {
    pub id: Uuid,
    pub name: String,
    pub phone: String,
    pub email: Option<String>,
    pub address: Option<String>,
    pub updated_at: DateTime<Utc>,
}

/// A patient animal with the clinical fields the web document carries.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct Patient {
    pub id: Uuid,
    pub owner_id: Uuid,
    pub mrn: String,
    pub name: String,
    pub species: String,
    pub breed: Option<String>,
    pub sex: Option<String>,
    pub birth_date: Option<NaiveDate>,
    #[ts(type = "string | null")]
    pub weight_kg: Option<String>,
    pub microchip: Option<String>,
    #[ts(type = "string[]")]
    pub allergies: serde_json::Value,
    #[ts(type = "string[]")]
    pub medical_alerts: serde_json::Value,
    #[ts(type = "Array<{ id: string; description: string; status: string }>")]
    pub diagnoses: serde_json::Value,
    pub updated_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::Diagnosis;

    #[test]
    fn diagnosis_round_trips_through_json() {
        let diagnosis = Diagnosis {
            id: "diag-1".to_owned(),
            description: "Parasitic otitis externa".to_owned(),
            status: "provisional".to_owned(),
        };
        let json = serde_json::to_string(&diagnosis).expect("serialize diagnosis");
        let parsed: Diagnosis = serde_json::from_str(&json).expect("deserialize diagnosis");
        assert_eq!(parsed, diagnosis);
    }
}
