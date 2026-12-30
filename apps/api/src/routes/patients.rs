use axum::{Json, Router, extract::State, routing::get};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    AppState, change_log,
    domain::clinical::Diagnosis,
    error::AppError,
    validation::{self, MAX_MEDIUM_TEXT, MAX_SHORT_TEXT},
};

use super::{
    extract::{ApiJson, ApiQuery, CurrentDevice},
    sync::{PatientFields, validate_patient_fields},
};

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct NewOwnerRequest {
    pub full_name: String,
    pub phone: String,
    #[serde(default)]
    #[ts(optional)]
    pub email: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub address: Option<String>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct NewPatientRequest {
    /// Client-generated ids keep a retried registration idempotent.
    #[serde(default)]
    #[ts(optional)]
    pub id: Option<Uuid>,
    #[serde(default)]
    #[ts(optional)]
    pub client_id: Option<Uuid>,
    pub name: String,
    pub species: String,
    #[serde(default)]
    #[ts(optional)]
    pub mrn: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub breed: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub sex: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub dob: Option<NaiveDate>,
    #[serde(default)]
    #[ts(optional)]
    pub weight_kg: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub microchip: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub alerts_text: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub allergies: Option<Vec<String>>,
    #[serde(default)]
    #[ts(optional)]
    pub medical_alerts: Option<Vec<String>>,
    #[serde(default)]
    #[ts(optional)]
    pub diagnoses: Option<Vec<Diagnosis>>,
    pub owner: NewOwnerRequest,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PatientSummary {
    pub id: Uuid,
    pub name: String,
    pub species: String,
    pub breed: Option<String>,
    pub sex: Option<String>,
    pub alerts_text: Option<String>,
    pub owner_name: String,
    pub owner_phone: String,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PatientQuery {
    pub query: Option<String>,
}

const LIST_SQL: &str = "SELECT p.id, p.name, p.species, p.breed, p.sex, p.alerts_text,
        c.full_name AS owner_name, c.phone AS owner_phone, p.updated_at
     FROM patients p JOIN clients c ON c.id = p.client_id
     WHERE p.clinic_id = $1 AND c.clinic_id = $1
       AND ($2 = '%%' OR p.name ILIKE $2 ESCAPE '\\' OR c.full_name ILIKE $2 ESCAPE '\\')
     ORDER BY p.updated_at DESC LIMIT 100";

const BY_ID_SQL: &str = "SELECT p.id, p.name, p.species, p.breed, p.sex, p.alerts_text,
        c.full_name AS owner_name, c.phone AS owner_phone, p.updated_at
     FROM patients p JOIN clients c ON c.id = p.client_id
     WHERE p.id = $1 AND p.clinic_id = $2 AND c.clinic_id = $2";

pub(crate) fn routes() -> Router<AppState> {
    Router::new().route("/v1/patients", get(list).post(create))
}

pub(crate) async fn list(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiQuery(query): ApiQuery<PatientQuery>,
) -> Result<Json<Vec<PatientSummary>>, AppError> {
    let raw = query.query.unwrap_or_default();
    let trimmed = raw.trim();
    validation::bounded_text(trimmed, "query", MAX_SHORT_TEXT)?;
    // Treat LIKE wildcards in the search text literally.
    let escaped = trimmed
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    let needle = format!("%{escaped}%");
    let rows = sqlx::query_as::<_, PatientSummary>(LIST_SQL)
        .bind(device.clinic_id)
        .bind(needle)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

pub(crate) async fn create(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiJson(body): ApiJson<NewPatientRequest>,
) -> Result<Json<PatientSummary>, AppError> {
    validate_new_patient(&body)?;
    if body.client_id.is_some_and(|id| id.is_nil()) {
        return Err(AppError::validation("client_id must not be the nil UUID"));
    }
    if body.id.is_some_and(|id| id.is_nil()) {
        return Err(AppError::validation("id must not be the nil UUID"));
    }

    let clinic_id = device.clinic_id;
    let client_id = body.client_id.unwrap_or_else(Uuid::new_v4);
    let patient_id = body.id.unwrap_or_else(Uuid::new_v4);

    let mut tx = state.db.begin().await?;
    change_log::lock_clinic(tx.as_mut(), clinic_id).await?;

    // Upserts are clinic-scoped: an id owned by another clinic conflicts with
    // the primary key, updates no row and is reported as not found.
    let client = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO clients (id, clinic_id, full_name, phone, email, address)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE
         SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone,
             email = EXCLUDED.email, address = EXCLUDED.address, updated_at = NOW()
         WHERE clients.clinic_id = EXCLUDED.clinic_id
         RETURNING id",
    )
    .bind(client_id)
    .bind(clinic_id)
    .bind(body.owner.full_name.trim())
    .bind(body.owner.phone.trim())
    .bind(&body.owner.email)
    .bind(&body.owner.address)
    .fetch_optional(tx.as_mut())
    .await?;
    if client.is_none() {
        return Err(AppError::NotFound);
    }

    let allergies = serde_json::to_value(body.allergies.clone().unwrap_or_default())
        .map_err(|error| AppError::validation(format!("invalid allergies: {error}")))?;
    let medical_alerts = serde_json::to_value(body.medical_alerts.clone().unwrap_or_default())
        .map_err(|error| AppError::validation(format!("invalid medical_alerts: {error}")))?;
    let diagnoses = serde_json::to_value(body.diagnoses.clone().unwrap_or_default())
        .map_err(|error| AppError::validation(format!("invalid diagnoses: {error}")))?;
    let weight = body
        .weight_kg
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());

    let patient = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO patients
             (id, clinic_id, client_id, mrn, name, species, breed, sex, dob, weight_kg,
              microchip, alerts_text, allergies, medical_alerts, diagnoses, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
                 NULLIF($10, '')::numeric(6, 2), $11, $12, $13, $14, $15, NOW())
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, species = EXCLUDED.species, mrn = EXCLUDED.mrn,
             breed = EXCLUDED.breed, sex = EXCLUDED.sex, dob = EXCLUDED.dob,
             weight_kg = EXCLUDED.weight_kg, microchip = EXCLUDED.microchip,
             alerts_text = EXCLUDED.alerts_text, allergies = EXCLUDED.allergies,
             medical_alerts = EXCLUDED.medical_alerts, diagnoses = EXCLUDED.diagnoses,
             updated_at = NOW()
         WHERE patients.clinic_id = EXCLUDED.clinic_id
         RETURNING id",
    )
    .bind(patient_id)
    .bind(clinic_id)
    .bind(client_id)
    .bind(body.mrn.as_deref().unwrap_or("").trim())
    .bind(body.name.trim())
    .bind(body.species.trim())
    .bind(&body.breed)
    .bind(&body.sex)
    .bind(body.dob)
    .bind(weight)
    .bind(&body.microchip)
    .bind(&body.alerts_text)
    .bind(&allergies)
    .bind(&medical_alerts)
    .bind(&diagnoses)
    .fetch_optional(tx.as_mut())
    .await?;
    if patient.is_none() {
        return Err(AppError::NotFound);
    }

    let device_id = Some(device.device_id);
    change_log::record(tx.as_mut(), clinic_id, "client", client_id, device_id).await?;
    change_log::record(tx.as_mut(), clinic_id, "patient", patient_id, device_id).await?;
    tx.commit().await?;

    let summary = sqlx::query_as::<_, PatientSummary>(BY_ID_SQL)
        .bind(patient_id)
        .bind(clinic_id)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(summary))
}

fn validate_new_patient(body: &NewPatientRequest) -> Result<(), AppError> {
    if body.name.trim().is_empty()
        || body.owner.full_name.trim().is_empty()
        || body.owner.phone.trim().is_empty()
    {
        return Err(AppError::validation(
            "patient name, owner name and owner phone are required",
        ));
    }
    validation::bounded_text(
        body.owner.full_name.trim(),
        "owner full_name",
        MAX_SHORT_TEXT,
    )?;
    validation::bounded_text(body.owner.phone.trim(), "owner phone", 60)?;
    validation::optional_text(body.owner.email.as_deref(), "owner email", 254)?;
    validation::optional_text(body.owner.address.as_deref(), "owner address", 500)?;
    validation::optional_text(body.alerts_text.as_deref(), "alerts_text", MAX_MEDIUM_TEXT)?;
    let diagnoses = body.diagnoses.clone().unwrap_or_default();
    validate_patient_fields(&PatientFields {
        name: &body.name,
        species: &body.species,
        mrn: body.mrn.as_deref().unwrap_or(""),
        breed: body.breed.as_deref().unwrap_or(""),
        sex: body.sex.as_deref().unwrap_or(""),
        weight_kg: body.weight_kg.as_deref(),
        microchip: body.microchip.as_deref(),
        allergies: body.allergies.as_deref().unwrap_or(&[]),
        medical_alerts: body.medical_alerts.as_deref().unwrap_or(&[]),
        diagnoses: &diagnoses,
    })
}

#[cfg(test)]
mod tests {
    use super::{NewOwnerRequest, NewPatientRequest, validate_new_patient};

    fn new_patient() -> NewPatientRequest {
        NewPatientRequest {
            id: None,
            client_id: None,
            name: "Mochi".to_owned(),
            species: "cat".to_owned(),
            mrn: None,
            breed: None,
            sex: None,
            dob: None,
            weight_kg: None,
            microchip: None,
            alerts_text: None,
            allergies: None,
            medical_alerts: None,
            diagnoses: None,
            owner: NewOwnerRequest {
                full_name: "Somchai".to_owned(),
                phone: "0800000000".to_owned(),
                email: None,
                address: None,
            },
        }
    }

    #[test]
    fn requires_patient_and_owner_contact_details() {
        let mut body = new_patient();
        body.name = "  ".to_owned();
        assert!(validate_new_patient(&body).is_err());

        let mut body = new_patient();
        body.owner.full_name = "  ".to_owned();
        assert!(validate_new_patient(&body).is_err());

        let mut body = new_patient();
        body.owner.phone = "  ".to_owned();
        assert!(validate_new_patient(&body).is_err());
    }

    #[test]
    fn accepts_complete_patient_registration() {
        assert!(validate_new_patient(&new_patient()).is_ok());
        let mut weighted = new_patient();
        weighted.weight_kg = Some("4.25".to_owned());
        assert!(validate_new_patient(&weighted).is_ok());
        weighted.weight_kg = Some("heavy".to_owned());
        assert!(validate_new_patient(&weighted).is_err());
    }
}
