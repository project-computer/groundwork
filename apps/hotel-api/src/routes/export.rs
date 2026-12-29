use axum::{Json, Router, extract::State, routing::get};
use chrono::{DateTime, Utc};
use serde::Serialize;
use ts_rs::TS;

use crate::{
    AppState,
    domain::{
        booking::Booking, guest::Guest, room::Room, room_type::RoomType, settings::HotelSettings,
    },
    error::AppError,
};

use super::settings::SETTINGS_COLUMNS;

/// One JSON file holding every hotel record — the one-way download that keeps
/// the data portable without a cloud account.
#[derive(Debug, Clone, Serialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct HotelExport {
    pub exported_at: DateTime<Utc>,
    pub settings: HotelSettings,
    pub room_types: Vec<RoomType>,
    pub rooms: Vec<Room>,
    pub guests: Vec<Guest>,
    pub bookings: Vec<Booking>,
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new().route("/v1/export", get(export))
}

pub(crate) async fn export(State(state): State<AppState>) -> Result<Json<HotelExport>, AppError> {
    let settings = sqlx::query_as::<_, HotelSettings>(sqlx::AssertSqlSafe(format!(
        "SELECT {SETTINGS_COLUMNS} FROM hotel_settings WHERE id = 1"
    )))
    .fetch_one(&state.db)
    .await?;
    let room_types = sqlx::query_as::<_, RoomType>("SELECT * FROM room_types ORDER BY created_at")
        .fetch_all(&state.db)
        .await?;
    let rooms = sqlx::query_as::<_, Room>(
        "SELECT * FROM rooms ORDER BY floor, length(number), number, created_at",
    )
    .fetch_all(&state.db)
    .await?;
    let guests =
        sqlx::query_as::<_, Guest>("SELECT * FROM guests ORDER BY lower(full_name), created_at")
            .fetch_all(&state.db)
            .await?;
    let bookings =
        sqlx::query_as::<_, Booking>("SELECT * FROM bookings ORDER BY check_in_date, created_at")
            .fetch_all(&state.db)
            .await?;

    Ok(Json(HotelExport {
        exported_at: Utc::now(),
        settings,
        room_types,
        rooms,
        guests,
        bookings,
    }))
}
