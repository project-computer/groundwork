use axum::{
    Json,
    extract::{Query, State},
};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::{AppState, error::AppError};

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct NewOwnerRequest {
    pub full_name: String,
    pub phone: String,
    #[serde(default)]
    #[ts(optional)]
    pub email: Option<String>,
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
    pub breed: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub sex: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub dob: Option<NaiveDate>,
    #[serde(default)]
    #[ts(optional)]
    pub alerts_text: Option<String>,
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
     WHERE $1 = '%%' OR p.name ILIKE $1 OR c.full_name ILIKE $1
     ORDER BY p.updated_at DESC LIMIT 100";

const BY_ID_SQL: &str = "SELECT p.id, p.name, p.species, p.breed, p.sex, p.alerts_text,
        c.full_name AS owner_name, c.phone AS owner_phone, p.updated_at
     FROM patients p JOIN clients c ON c.id = p.client_id
     WHERE p.id = $1";

pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<PatientQuery>,
) -> Result<Json<Vec<PatientSummary>>, AppError> {
    let needle = format!("%{}%", query.query.unwrap_or_default().trim());
    let rows = sqlx::query_as::<_, PatientSummary>(LIST_SQL)
        .bind(needle)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

pub async fn create(
    State(state): State<AppState>,
    Json(body): Json<NewPatientRequest>,
) -> Result<Json<PatientSummary>, AppError> {
    if body.name.trim().is_empty()
        || body.owner.full_name.trim().is_empty()
        || body.owner.phone.trim().is_empty()
    {
        return Err(AppError::Validation(
            "patient name, owner name and owner phone are required".to_owned(),
        ));
    }

    let client_id = body.client_id.unwrap_or_else(Uuid::new_v4);
    let patient_id = body.id.unwrap_or_else(Uuid::new_v4);

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "INSERT INTO clients (id, full_name, phone, email)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE
         SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone,
             email = EXCLUDED.email, updated_at = NOW()",
    )
    .bind(client_id)
    .bind(body.owner.full_name.trim())
    .bind(body.owner.phone.trim())
    .bind(&body.owner.email)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO patients
             (id, client_id, name, species, breed, sex, dob, alerts_text, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, species = EXCLUDED.species, breed = EXCLUDED.breed,
             sex = EXCLUDED.sex, dob = EXCLUDED.dob, alerts_text = EXCLUDED.alerts_text,
             updated_at = NOW()",
    )
    .bind(patient_id)
    .bind(client_id)
    .bind(body.name.trim())
    .bind(body.species.trim())
    .bind(&body.breed)
    .bind(&body.sex)
    .bind(body.dob)
    .bind(&body.alerts_text)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let summary = sqlx::query_as::<_, PatientSummary>(BY_ID_SQL)
        .bind(patient_id)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(summary))
}
