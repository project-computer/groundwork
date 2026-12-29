use axum::{Json, Router, extract::State, routing::get};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::{AppState, error::AppError};

use super::extract::{ApiJson, ApiQuery};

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

pub(crate) fn routes() -> Router<AppState> {
    Router::new().route("/v1/patients", get(list).post(create))
}

pub(crate) async fn list(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<PatientQuery>,
) -> Result<Json<Vec<PatientSummary>>, AppError> {
    let needle = format!("%{}%", query.query.unwrap_or_default().trim());
    let rows = sqlx::query_as::<_, PatientSummary>(LIST_SQL)
        .bind(needle)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

pub(crate) async fn create(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<NewPatientRequest>,
) -> Result<Json<PatientSummary>, AppError> {
    validate_new_patient(&body)?;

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

fn validate_new_patient(body: &NewPatientRequest) -> Result<(), AppError> {
    if body.name.trim().is_empty()
        || body.owner.full_name.trim().is_empty()
        || body.owner.phone.trim().is_empty()
    {
        return Err(AppError::validation(
            "patient name, owner name and owner phone are required",
        ));
    }
    Ok(())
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
            breed: None,
            sex: None,
            dob: None,
            alerts_text: None,
            owner: NewOwnerRequest {
                full_name: "Somchai".to_owned(),
                phone: "0800000000".to_owned(),
                email: None,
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
    }
}
