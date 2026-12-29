use axum::{Json, Router, extract::State, routing::get};
use serde::Deserialize;
use ts_rs::TS;

use crate::{
    AppState,
    domain::{
        guest::looks_like_email,
        settings::{HotelSettings, is_hhmm},
    },
    error::AppError,
};

use super::extract::ApiJson;

pub(super) const SETTINGS_COLUMNS: &str =
    "name, address, phone, email, currency, check_in_time, check_out_time, updated_at";

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct UpdateSettingsRequest {
    pub name: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
    pub currency: String,
    pub check_in_time: String,
    pub check_out_time: String,
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new().route("/v1/settings", get(fetch).put(update))
}

pub(crate) async fn fetch(State(state): State<AppState>) -> Result<Json<HotelSettings>, AppError> {
    let row = sqlx::query_as::<_, HotelSettings>(sqlx::AssertSqlSafe(format!(
        "SELECT {SETTINGS_COLUMNS} FROM hotel_settings WHERE id = 1"
    )))
    .fetch_one(&state.db)
    .await?;
    Ok(Json(row))
}

pub(crate) async fn update(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<UpdateSettingsRequest>,
) -> Result<Json<HotelSettings>, AppError> {
    let currency = validate_settings(&body)?;

    let row = sqlx::query_as::<_, HotelSettings>(sqlx::AssertSqlSafe(format!(
        "UPDATE hotel_settings
         SET name = $1, address = $2, phone = $3, email = $4, currency = $5,
             check_in_time = $6, check_out_time = $7, updated_at = NOW()
         WHERE id = 1
         RETURNING {SETTINGS_COLUMNS}"
    )))
    .bind(body.name.trim())
    .bind(body.address.trim())
    .bind(body.phone.trim())
    .bind(body.email.trim())
    .bind(currency)
    .bind(&body.check_in_time)
    .bind(&body.check_out_time)
    .fetch_one(&state.db)
    .await?;
    Ok(Json(row))
}

/// Validates the settings body and returns the normalised currency code.
fn validate_settings(body: &UpdateSettingsRequest) -> Result<String, AppError> {
    if body.name.trim().is_empty() {
        return Err(AppError::validation("hotel name is required"));
    }
    let currency = body.currency.trim().to_ascii_uppercase();
    if currency.len() != 3 || !currency.chars().all(|c| c.is_ascii_alphabetic()) {
        return Err(AppError::validation(
            "currency must be a three-letter code such as THB",
        ));
    }
    if !is_hhmm(&body.check_in_time) {
        return Err(AppError::validation(
            "check-in time must be HH:MM (24-hour)",
        ));
    }
    if !is_hhmm(&body.check_out_time) {
        return Err(AppError::validation(
            "check-out time must be HH:MM (24-hour)",
        ));
    }
    if !body.email.trim().is_empty() && !looks_like_email(&body.email) {
        return Err(AppError::validation("email address is not valid"));
    }
    Ok(currency)
}

#[cfg(test)]
mod tests {
    use super::{UpdateSettingsRequest, validate_settings};

    fn settings() -> UpdateSettingsRequest {
        UpdateSettingsRequest {
            name: "Baan Sukhumvit".to_owned(),
            address: "1 Sukhumvit Rd".to_owned(),
            phone: "021234567".to_owned(),
            email: "stay@example.com".to_owned(),
            currency: "thb".to_owned(),
            check_in_time: "14:00".to_owned(),
            check_out_time: "12:00".to_owned(),
        }
    }

    #[test]
    fn normalises_currency_and_accepts_complete_settings() {
        assert_eq!(validate_settings(&settings()).unwrap(), "THB");
    }

    #[test]
    fn rejects_missing_name_bad_currency_bad_times_and_bad_email() {
        let mut body = settings();
        body.name = "  ".to_owned();
        assert!(validate_settings(&body).is_err());

        let mut body = settings();
        body.currency = "baht".to_owned();
        assert!(validate_settings(&body).is_err());

        let mut body = settings();
        body.check_in_time = "2pm".to_owned();
        assert!(validate_settings(&body).is_err());

        let mut body = settings();
        body.check_out_time = "25:00".to_owned();
        assert!(validate_settings(&body).is_err());

        let mut body = settings();
        body.email = "not-an-email".to_owned();
        assert!(validate_settings(&body).is_err());

        let mut body = settings();
        body.email = String::new();
        assert!(validate_settings(&body).is_ok());
    }
}
