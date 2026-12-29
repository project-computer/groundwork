use axum::{Json, Router, extract::State, routing::get};
use serde::Deserialize;
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    AppState,
    domain::guest::{Guest, looks_like_email},
    error::AppError,
};

use super::extract::{ApiJson, ApiPath, ApiQuery};

#[derive(Debug, Clone, Deserialize)]
pub struct GuestQuery {
    pub query: Option<String>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct NewGuestRequest {
    /// Client-generated id keeps a retried creation idempotent.
    #[serde(default)]
    #[ts(optional)]
    pub id: Option<Uuid>,
    pub full_name: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub nationality: String,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct UpdateGuestRequest {
    pub full_name: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub nationality: String,
    #[serde(default)]
    pub notes: String,
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/guests", get(list).post(create))
        .route("/v1/guests/{id}", get(fetch).put(update))
}

pub(crate) async fn list(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<GuestQuery>,
) -> Result<Json<Vec<Guest>>, AppError> {
    let needle = format!("%{}%", query.query.unwrap_or_default().trim());
    let rows = sqlx::query_as::<_, Guest>(
        "SELECT * FROM guests
         WHERE $1 = '%%' OR full_name ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1
         ORDER BY lower(full_name)
         LIMIT 200",
    )
    .bind(needle)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

pub(crate) async fn fetch(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<Guest>, AppError> {
    let row = sqlx::query_as::<_, Guest>("SELECT * FROM guests WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

pub(crate) async fn create(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<NewGuestRequest>,
) -> Result<Json<Guest>, AppError> {
    validate_guest(&body.full_name, &body.phone, &body.email)?;
    let id = body.id.unwrap_or_else(Uuid::new_v4);

    let inserted = sqlx::query_as::<_, Guest>(
        "INSERT INTO guests (id, full_name, phone, email, nationality, notes)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING *",
    )
    .bind(id)
    .bind(body.full_name.trim())
    .bind(body.phone.trim())
    .bind(body.email.trim())
    .bind(body.nationality.trim())
    .bind(body.notes.trim())
    .fetch_optional(&state.db)
    .await?;

    let guest = match inserted {
        Some(guest) => guest,
        None => find_guest(&state, id).await?,
    };
    Ok(Json(guest))
}

pub(crate) async fn update(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<UpdateGuestRequest>,
) -> Result<Json<Guest>, AppError> {
    validate_guest(&body.full_name, &body.phone, &body.email)?;

    let updated = sqlx::query_as::<_, Guest>(
        "UPDATE guests
         SET full_name = $2, phone = $3, email = $4, nationality = $5, notes = $6,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *",
    )
    .bind(id)
    .bind(body.full_name.trim())
    .bind(body.phone.trim())
    .bind(body.email.trim())
    .bind(body.nationality.trim())
    .bind(body.notes.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(updated))
}

async fn find_guest(state: &AppState, id: Uuid) -> Result<Guest, AppError> {
    sqlx::query_as::<_, Guest>("SELECT * FROM guests WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(AppError::NotFound)
}

fn validate_guest(full_name: &str, phone: &str, email: &str) -> Result<(), AppError> {
    if full_name.trim().is_empty() {
        return Err(AppError::validation("guest name is required"));
    }
    if phone.trim().is_empty() && email.trim().is_empty() {
        return Err(AppError::validation(
            "a guest needs a phone number or an email address",
        ));
    }
    if !email.trim().is_empty() && !looks_like_email(email) {
        return Err(AppError::validation("email address is not valid"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_guest;

    #[test]
    fn guest_needs_a_name_and_at_least_one_contact() {
        assert!(validate_guest("Somchai", "0800000000", "").is_ok());
        assert!(validate_guest("Somchai", "", "somchai@example.com").is_ok());
        assert!(validate_guest(" ", "0800000000", "").is_err());
        assert!(validate_guest("Somchai", " ", " ").is_err());
    }

    #[test]
    fn an_optional_email_must_still_be_valid_when_given() {
        assert!(validate_guest("Somchai", "0800000000", "not-an-email").is_err());
        assert!(validate_guest("Somchai", "0800000000", "somchai@example.com").is_ok());
    }
}
