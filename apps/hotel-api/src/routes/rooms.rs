use axum::{
    Json, Router,
    extract::State,
    routing::{get, post},
};
use chrono::NaiveDate;
use serde::Deserialize;
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    AppState,
    domain::room::{Room, RoomStatus, RoomView},
    error::AppError,
};

use super::extract::{ApiJson, ApiPath, ApiQuery};

const MIN_FLOOR: i32 = -5;
const MAX_FLOOR: i32 = 200;

const ROOM_VIEW_SELECT: &str = "SELECT r.id, r.room_type_id, rt.name AS room_type_name,
        rt.capacity AS room_type_capacity, rt.base_rate, r.number, r.floor, r.status,
        r.notes, r.archived_at, b.id AS current_booking_id,
        g.full_name AS current_guest_name, b.check_out_date AS current_check_out_date,
        r.created_at, r.updated_at
     FROM rooms r
     JOIN room_types rt ON rt.id = r.room_type_id
     LEFT JOIN bookings b ON b.room_id = r.id AND b.status = 'checked_in'
     LEFT JOIN guests g ON g.id = b.guest_id";

#[derive(Debug, Clone, Deserialize)]
pub struct RoomQuery {
    pub status: Option<RoomStatus>,
    pub floor: Option<i32>,
    pub room_type_id: Option<Uuid>,
    #[serde(default)]
    pub include_archived: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AvailableRoomsQuery {
    pub check_in: NaiveDate,
    pub check_out: NaiveDate,
    pub exclude_booking: Option<Uuid>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct NewRoomRequest {
    /// Client-generated id keeps a retried creation idempotent.
    #[serde(default)]
    #[ts(optional)]
    pub id: Option<Uuid>,
    pub room_type_id: Uuid,
    pub number: String,
    pub floor: i32,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct UpdateRoomRequest {
    pub room_type_id: Uuid,
    pub number: String,
    pub floor: i32,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct SetRoomStatusRequest {
    pub status: RoomStatus,
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/rooms", get(list).post(create))
        // Static segment: registered before `{id}` so "available" is not read as an id.
        .route("/v1/rooms/available", get(available))
        .route("/v1/rooms/{id}", get(fetch).put(update))
        .route("/v1/rooms/{id}/status", post(set_status))
        .route("/v1/rooms/{id}/archive", post(archive))
        .route("/v1/rooms/{id}/restore", post(restore))
}

pub(crate) async fn list(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<RoomQuery>,
) -> Result<Json<Vec<RoomView>>, AppError> {
    let sql = format!(
        "{ROOM_VIEW_SELECT}
         WHERE ($1::text IS NULL OR r.status = $1)
           AND ($2::int IS NULL OR r.floor = $2)
           AND ($3::uuid IS NULL OR r.room_type_id = $3)
           AND ($4 OR r.archived_at IS NULL)
         ORDER BY r.floor, length(r.number), r.number"
    );
    let rows = sqlx::query_as::<_, RoomView>(sqlx::AssertSqlSafe(sql))
        .bind(query.status)
        .bind(query.floor)
        .bind(query.room_type_id)
        .bind(query.include_archived)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

pub(crate) async fn fetch(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<RoomView>, AppError> {
    let row = sqlx::query_as::<_, RoomView>(sqlx::AssertSqlSafe(format!(
        "{ROOM_VIEW_SELECT} WHERE r.id = $1"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

/// Active rooms that can take a stay covering `[check_in, check_out)`: not
/// archived, not out of order, and no overlapping reserved / checked-in booking.
pub(crate) async fn available(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<AvailableRoomsQuery>,
) -> Result<Json<Vec<RoomView>>, AppError> {
    if query.check_out <= query.check_in {
        return Err(AppError::validation(
            "check-out date must be after the check-in date",
        ));
    }
    let sql = format!(
        "{ROOM_VIEW_SELECT}
         WHERE r.archived_at IS NULL
           AND r.status <> 'out_of_order'
           AND NOT EXISTS (
               SELECT 1 FROM bookings ob
               WHERE ob.room_id = r.id
                 AND ob.status IN ('reserved', 'checked_in')
                 AND ob.check_in_date < $2
                 AND ob.check_out_date > $1
                 AND ($3::uuid IS NULL OR ob.id <> $3)
           )
         ORDER BY r.floor, length(r.number), r.number"
    );
    let rows = sqlx::query_as::<_, RoomView>(sqlx::AssertSqlSafe(sql))
        .bind(query.check_in)
        .bind(query.check_out)
        .bind(query.exclude_booking)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

pub(crate) async fn create(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<NewRoomRequest>,
) -> Result<Json<RoomView>, AppError> {
    validate_room(&body.number, body.floor)?;
    let id = body.id.unwrap_or_else(Uuid::new_v4);

    let mut tx = state.db.begin().await?;
    ensure_room_type_open(&mut tx, body.room_type_id).await?;

    // A retried create with the same client id keeps the room it already made.
    sqlx::query(
        "INSERT INTO rooms (id, room_type_id, number, floor, notes)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(id)
    .bind(body.room_type_id)
    .bind(body.number.trim())
    .bind(body.floor)
    .bind(body.notes.trim())
    .execute(&mut *tx)
    .await
    .map_err(|error| AppError::from_db(error, "a room with this number already exists", ""))?;

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

pub(crate) async fn update(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<UpdateRoomRequest>,
) -> Result<Json<RoomView>, AppError> {
    validate_room(&body.number, body.floor)?;

    let mut tx = state.db.begin().await?;
    let existing = sqlx::query_as::<_, Room>("SELECT * FROM rooms WHERE id = $1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(AppError::NotFound)?;
    if existing.archived_at.is_some() {
        return Err(AppError::conflict(
            "this room is archived; restore it first",
        ));
    }
    ensure_room_type_open(&mut tx, body.room_type_id).await?;

    sqlx::query(
        "UPDATE rooms
         SET room_type_id = $2, number = $3, floor = $4, notes = $5, updated_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .bind(body.room_type_id)
    .bind(body.number.trim())
    .bind(body.floor)
    .bind(body.notes.trim())
    .execute(&mut *tx)
    .await
    .map_err(|error| AppError::from_db(error, "a room with this number already exists", ""))?;

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

/// Staff move a room between available / cleaning / out of order. `occupied`
/// is refused here: only check-in occupies a room and check-out frees it.
pub(crate) async fn set_status(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<SetRoomStatusRequest>,
) -> Result<Json<RoomView>, AppError> {
    if !body.status.can_set_manually() {
        return Err(AppError::invalid_transition(
            "occupied is set by check-in and cleared by check-out, not manually",
        ));
    }

    let mut tx = state.db.begin().await?;
    let room = sqlx::query_as::<_, Room>("SELECT * FROM rooms WHERE id = $1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(AppError::NotFound)?;
    if room.archived_at.is_some() {
        return Err(AppError::conflict(
            "this room is archived; restore it first",
        ));
    }
    if room.status == RoomStatus::Occupied {
        return Err(AppError::invalid_transition(
            "this room has a checked-in guest; check them out before changing its status",
        ));
    }

    sqlx::query("UPDATE rooms SET status = $2, updated_at = NOW() WHERE id = $1")
        .bind(id)
        .bind(body.status)
        .execute(&mut *tx)
        .await?;

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

pub(crate) async fn archive(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<RoomView>, AppError> {
    let mut tx = state.db.begin().await?;
    let room = sqlx::query_as::<_, Room>("SELECT * FROM rooms WHERE id = $1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(AppError::NotFound)?;

    if room.archived_at.is_none() {
        if room.status == RoomStatus::Occupied {
            return Err(AppError::conflict("cannot archive an occupied room"));
        }
        let active_bookings: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM bookings
             WHERE room_id = $1 AND status IN ('reserved', 'checked_in')",
        )
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
        if active_bookings > 0 {
            return Err(AppError::conflict(
                "this room has active bookings; cancel or move them first",
            ));
        }
        sqlx::query("UPDATE rooms SET archived_at = NOW(), updated_at = NOW() WHERE id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

pub(crate) async fn restore(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<RoomView>, AppError> {
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE rooms SET archived_at = NULL, updated_at = NOW() WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|error| {
            AppError::from_db(error, "an active room with this number already exists", "")
        })?;
    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

async fn fetch_view_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: Uuid,
) -> Result<Option<RoomView>, sqlx::Error> {
    sqlx::query_as::<_, RoomView>(sqlx::AssertSqlSafe(format!(
        "{ROOM_VIEW_SELECT} WHERE r.id = $1"
    )))
    .bind(id)
    .fetch_optional(&mut **tx)
    .await
}

/// A room can only belong to a room type that exists and is not archived.
async fn ensure_room_type_open(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    room_type_id: Uuid,
) -> Result<(), AppError> {
    let archived_at = sqlx::query_scalar::<_, Option<chrono::DateTime<chrono::Utc>>>(
        "SELECT archived_at FROM room_types WHERE id = $1",
    )
    .bind(room_type_id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| AppError::validation("room_type_id does not reference a known room type"))?;
    if archived_at.is_some() {
        return Err(AppError::conflict("this room type is archived"));
    }
    Ok(())
}

fn validate_room(number: &str, floor: i32) -> Result<(), AppError> {
    if number.trim().is_empty() {
        return Err(AppError::validation("room number is required"));
    }
    if number.trim().chars().count() > 20 {
        return Err(AppError::validation("room number is too long"));
    }
    if !(MIN_FLOOR..=MAX_FLOOR).contains(&floor) {
        return Err(AppError::validation(format!(
            "floor must be between {MIN_FLOOR} and {MAX_FLOOR}"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_room;

    #[test]
    fn room_needs_a_number_and_a_sane_floor() {
        assert!(validate_room("101", 1).is_ok());
        assert!(validate_room("B01", -1).is_ok());
        assert!(validate_room("  ", 1).is_err());
        assert!(validate_room("101", 500).is_err());
        assert!(validate_room("101", -50).is_err());
        assert!(validate_room(&"1".repeat(21), 1).is_err());
    }
}
