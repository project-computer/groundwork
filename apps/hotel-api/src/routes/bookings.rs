use axum::{
    Json, Router,
    extract::State,
    routing::{get, post},
};
use chrono::NaiveDate;
use serde::Deserialize;
use sqlx::{Postgres, Transaction};
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    AppState,
    domain::{
        booking::{Booking, BookingStatus, BookingView},
        room::{Room, RoomStatus},
    },
    error::AppError,
};

use super::extract::{ApiJson, ApiPath, ApiQuery};

const BOOKING_VIEW_SELECT: &str = "SELECT b.id, b.room_id, r.number AS room_number,
        rt.name AS room_type_name, b.guest_id, g.full_name AS guest_name,
        g.phone AS guest_phone, g.email AS guest_email, b.status,
        b.check_in_date, b.check_out_date,
        (b.check_out_date - b.check_in_date) AS nights,
        b.adults, b.children, b.nightly_rate,
        ((b.check_out_date - b.check_in_date)::bigint * b.nightly_rate) AS total_amount,
        b.notes, b.booked_at, b.checked_in_at, b.checked_out_at, b.cancelled_at,
        b.created_at, b.updated_at
     FROM bookings b
     JOIN rooms r ON r.id = b.room_id
     JOIN room_types rt ON rt.id = r.room_type_id
     JOIN guests g ON g.id = b.guest_id";

#[derive(Debug, Clone, Deserialize)]
pub struct BookingQuery {
    pub status: Option<BookingStatus>,
    pub room_id: Option<Uuid>,
    pub guest_id: Option<Uuid>,
    /// Only stays ending after this date (check_out_date > from).
    pub from: Option<NaiveDate>,
    /// Only stays starting before this date (check_in_date < to).
    pub to: Option<NaiveDate>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct NewBookingRequest {
    /// Client-generated id keeps a retried creation idempotent.
    #[serde(default)]
    #[ts(optional)]
    pub id: Option<Uuid>,
    pub room_id: Uuid,
    pub guest_id: Uuid,
    pub check_in_date: NaiveDate,
    pub check_out_date: NaiveDate,
    #[serde(default = "default_adults")]
    pub adults: i32,
    #[serde(default)]
    pub children: i32,
    /// Defaults to the room type's base rate when omitted.
    #[serde(default)]
    #[ts(optional)]
    pub nightly_rate: Option<i32>,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct UpdateBookingRequest {
    pub room_id: Uuid,
    pub guest_id: Uuid,
    pub check_in_date: NaiveDate,
    pub check_out_date: NaiveDate,
    pub adults: i32,
    pub children: i32,
    pub nightly_rate: i32,
    #[serde(default)]
    pub notes: String,
}

fn default_adults() -> i32 {
    1
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/bookings", get(list).post(create))
        .route("/v1/bookings/{id}", get(fetch).put(update))
        .route("/v1/bookings/{id}/check-in", post(check_in))
        .route("/v1/bookings/{id}/check-out", post(check_out))
        .route("/v1/bookings/{id}/cancel", post(cancel))
        .route("/v1/bookings/{id}/no-show", post(no_show))
}

pub(crate) async fn list(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<BookingQuery>,
) -> Result<Json<Vec<BookingView>>, AppError> {
    let sql = format!(
        "{BOOKING_VIEW_SELECT}
         WHERE ($1::text IS NULL OR b.status = $1)
           AND ($2::uuid IS NULL OR b.room_id = $2)
           AND ($3::uuid IS NULL OR b.guest_id = $3)
           AND ($4::date IS NULL OR b.check_out_date > $4)
           AND ($5::date IS NULL OR b.check_in_date < $5)
         ORDER BY b.check_in_date DESC, b.created_at DESC
         LIMIT 500"
    );
    let rows = sqlx::query_as::<_, BookingView>(sqlx::AssertSqlSafe(sql))
        .bind(query.status)
        .bind(query.room_id)
        .bind(query.guest_id)
        .bind(query.from)
        .bind(query.to)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

pub(crate) async fn fetch(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<BookingView>, AppError> {
    let row = sqlx::query_as::<_, BookingView>(sqlx::AssertSqlSafe(format!(
        "{BOOKING_VIEW_SELECT} WHERE b.id = $1"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

pub(crate) async fn create(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<NewBookingRequest>,
) -> Result<Json<BookingView>, AppError> {
    validate_stay_dates(
        body.check_in_date,
        body.check_out_date,
        body.adults,
        body.children,
    )?;
    if let Some(rate) = body.nightly_rate {
        validate_rate(rate)?;
    }
    let id = body.id.unwrap_or_else(Uuid::new_v4);

    let mut tx = state.db.begin().await?;
    // A retried create with the same client id returns the booking it made.
    if let Some(existing) = fetch_view_in_tx(&mut tx, id).await? {
        tx.commit().await?;
        return Ok(Json(existing));
    }

    ensure_guest_exists(&mut tx, body.guest_id).await?;
    let base_rate = check_stay_bookable(
        &mut tx,
        body.room_id,
        body.check_in_date,
        body.check_out_date,
        body.adults + body.children,
        None,
    )
    .await?;
    let nightly_rate = body.nightly_rate.unwrap_or(base_rate);

    sqlx::query(
        "INSERT INTO bookings
             (id, room_id, guest_id, check_in_date, check_out_date, adults, children, nightly_rate, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    )
    .bind(id)
    .bind(body.room_id)
    .bind(body.guest_id)
    .bind(body.check_in_date)
    .bind(body.check_out_date)
    .bind(body.adults)
    .bind(body.children)
    .bind(nightly_rate)
    .bind(body.notes.trim())
    .execute(&mut *tx)
    .await
    .map_err(|error| {
        AppError::from_db(
            error,
            "this booking already exists",
            "room_id or guest_id does not reference a known record",
        )
    })?;

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

/// Edits a reserved booking: dates, room, guest, party or rate. Once a guest
/// has checked in the stay record is fixed.
pub(crate) async fn update(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<UpdateBookingRequest>,
) -> Result<Json<BookingView>, AppError> {
    validate_stay_dates(
        body.check_in_date,
        body.check_out_date,
        body.adults,
        body.children,
    )?;
    validate_rate(body.nightly_rate)?;

    let mut tx = state.db.begin().await?;
    let booking = load_booking_for_update(&mut tx, id).await?;
    if !booking.status.is_editable() {
        return Err(AppError::invalid_transition(format!(
            "only a reserved booking can be edited (this one is {})",
            booking.status.as_str()
        )));
    }

    ensure_guest_exists(&mut tx, body.guest_id).await?;
    check_stay_bookable(
        &mut tx,
        body.room_id,
        body.check_in_date,
        body.check_out_date,
        body.adults + body.children,
        Some(id),
    )
    .await?;

    sqlx::query(
        "UPDATE bookings
         SET room_id = $2, guest_id = $3, check_in_date = $4, check_out_date = $5,
             adults = $6, children = $7, nightly_rate = $8, notes = $9, updated_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .bind(body.room_id)
    .bind(body.guest_id)
    .bind(body.check_in_date)
    .bind(body.check_out_date)
    .bind(body.adults)
    .bind(body.children)
    .bind(body.nightly_rate)
    .bind(body.notes.trim())
    .execute(&mut *tx)
    .await?;

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

/// Reserved -> CheckedIn. The room must be available (occupied rooms are held
/// by another guest; cleaning / out-of-order rooms are not ready) and becomes
/// occupied in the same transaction.
pub(crate) async fn check_in(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<BookingView>, AppError> {
    let mut tx = state.db.begin().await?;
    let booking = load_booking_for_update(&mut tx, id).await?;
    if !booking.status.can_transition(BookingStatus::CheckedIn) {
        return Err(AppError::invalid_transition(format!(
            "only a reserved booking can be checked in (this one is {})",
            booking.status.as_str()
        )));
    }

    let room = sqlx::query_as::<_, Room>("SELECT * FROM rooms WHERE id = $1 FOR UPDATE")
        .bind(booking.room_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::conflict("the booking's room no longer exists"))?;
    if room.archived_at.is_some() {
        return Err(AppError::conflict("this room is archived"));
    }
    if room.status != RoomStatus::Available {
        return Err(AppError::invalid_transition(format!(
            "room {} must be available before check-in (it is {})",
            room.number,
            room.status.as_str()
        )));
    }

    sqlx::query(
        "UPDATE bookings SET status = 'checked_in', checked_in_at = NOW(), updated_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(|error| AppError::from_db(error, "this room already has a checked-in guest", ""))?;

    sqlx::query("UPDATE rooms SET status = 'occupied', updated_at = NOW() WHERE id = $1")
        .bind(room.id)
        .execute(&mut *tx)
        .await?;

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

/// CheckedIn -> CheckedOut. The room moves to `cleaning` so housekeeping can
/// turn it around (an out-of-order room stays out of order).
pub(crate) async fn check_out(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<BookingView>, AppError> {
    let mut tx = state.db.begin().await?;
    let booking = load_booking_for_update(&mut tx, id).await?;
    if !booking.status.can_transition(BookingStatus::CheckedOut) {
        return Err(AppError::invalid_transition(format!(
            "only a checked-in booking can be checked out (this one is {})",
            booking.status.as_str()
        )));
    }

    sqlx::query(
        "UPDATE bookings SET status = 'checked_out', checked_out_at = NOW(), updated_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "UPDATE rooms
         SET status = CASE WHEN status = 'occupied' THEN 'cleaning' ELSE status END,
             updated_at = NOW()
         WHERE id = $1",
    )
    .bind(booking.room_id)
    .execute(&mut *tx)
    .await?;

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

pub(crate) async fn cancel(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<BookingView>, AppError> {
    close_reserved(state, id, BookingStatus::Cancelled).await
}

pub(crate) async fn no_show(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<BookingView>, AppError> {
    close_reserved(state, id, BookingStatus::NoShow).await
}

/// Cancelled / NoShow exits from Reserved. The room is not touched because a
/// reserved booking never changed its status.
async fn close_reserved(
    state: AppState,
    id: Uuid,
    target: BookingStatus,
) -> Result<Json<BookingView>, AppError> {
    let mut tx = state.db.begin().await?;
    let booking = load_booking_for_update(&mut tx, id).await?;
    if !booking.status.can_transition(target) {
        return Err(AppError::invalid_transition(format!(
            "only a reserved booking can be marked {} (this one is {})",
            target.as_str(),
            booking.status.as_str()
        )));
    }

    let sql = match target {
        BookingStatus::Cancelled => {
            "UPDATE bookings SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW() WHERE id = $1"
        }
        BookingStatus::NoShow => {
            "UPDATE bookings SET status = 'no_show', updated_at = NOW() WHERE id = $1"
        }
        _ => return Err(AppError::internal("unsupported close transition")),
    };
    sqlx::query(sql).bind(id).execute(&mut *tx).await?;

    let view = fetch_view_in_tx(&mut tx, id)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    Ok(Json(view))
}

async fn fetch_view_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
) -> Result<Option<BookingView>, sqlx::Error> {
    sqlx::query_as::<_, BookingView>(sqlx::AssertSqlSafe(format!(
        "{BOOKING_VIEW_SELECT} WHERE b.id = $1"
    )))
    .bind(id)
    .fetch_optional(&mut **tx)
    .await
}

async fn load_booking_for_update(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
) -> Result<Booking, AppError> {
    sqlx::query_as::<_, Booking>("SELECT * FROM bookings WHERE id = $1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(AppError::NotFound)
}

async fn ensure_guest_exists(
    tx: &mut Transaction<'_, Postgres>,
    guest_id: Uuid,
) -> Result<(), AppError> {
    let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM guests WHERE id = $1)")
        .bind(guest_id)
        .fetch_one(&mut **tx)
        .await?;
    if !exists {
        return Err(AppError::validation(
            "guest_id does not reference a known guest",
        ));
    }
    Ok(())
}

/// Locks the room row (serialising bookings for the same room), then checks
/// that the room can take this stay: open for business, big enough for the
/// party, and no overlapping reserved / checked-in booking other than
/// `exclude_booking` (the booking being edited). Returns the room type's base
/// rate so a new booking can default its nightly rate to it.
async fn check_stay_bookable(
    tx: &mut Transaction<'_, Postgres>,
    room_id: Uuid,
    check_in: NaiveDate,
    check_out: NaiveDate,
    party_size: i32,
    exclude_booking: Option<Uuid>,
) -> Result<i32, AppError> {
    let room = sqlx::query_as::<_, Room>("SELECT * FROM rooms WHERE id = $1 FOR UPDATE")
        .bind(room_id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or_else(|| AppError::validation("room_id does not reference a known room"))?;
    if room.archived_at.is_some() {
        return Err(AppError::conflict("this room is archived"));
    }
    if room.status == RoomStatus::OutOfOrder {
        return Err(AppError::conflict(
            "this room is out of order and cannot be booked",
        ));
    }

    let (capacity, base_rate): (i32, i32) =
        sqlx::query_as("SELECT capacity, base_rate FROM room_types WHERE id = $1")
            .bind(room.room_type_id)
            .fetch_one(&mut **tx)
            .await?;
    if party_size > capacity {
        return Err(AppError::validation(format!(
            "room {} sleeps at most {capacity} guests",
            room.number
        )));
    }

    let overlaps: bool = sqlx::query_scalar(
        "SELECT EXISTS (
             SELECT 1 FROM bookings
             WHERE room_id = $1
               AND status IN ('reserved', 'checked_in')
               AND check_in_date < $3
               AND check_out_date > $2
               AND ($4::uuid IS NULL OR id <> $4)
         )",
    )
    .bind(room_id)
    .bind(check_in)
    .bind(check_out)
    .bind(exclude_booking)
    .fetch_one(&mut **tx)
    .await?;
    if overlaps {
        return Err(AppError::room_unavailable(format!(
            "room {} already has a booking for these dates",
            room.number
        )));
    }
    Ok(base_rate)
}

fn validate_stay_dates(
    check_in: NaiveDate,
    check_out: NaiveDate,
    adults: i32,
    children: i32,
) -> Result<(), AppError> {
    if check_out <= check_in {
        return Err(AppError::validation(
            "check-out date must be after the check-in date",
        ));
    }
    if adults < 0 || children < 0 {
        return Err(AppError::validation("guest counts cannot be negative"));
    }
    if adults + children == 0 {
        return Err(AppError::validation("a booking needs at least one guest"));
    }
    Ok(())
}

fn validate_rate(rate: i32) -> Result<(), AppError> {
    if rate < 0 {
        return Err(AppError::validation("nightly rate cannot be negative"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{validate_rate, validate_stay_dates};
    use chrono::NaiveDate;

    fn date(day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, day).expect("valid date")
    }

    #[test]
    fn stay_needs_a_positive_length_and_at_least_one_guest() {
        assert!(validate_stay_dates(date(10), date(12), 2, 0).is_ok());
        assert!(validate_stay_dates(date(10), date(10), 2, 0).is_err());
        assert!(validate_stay_dates(date(12), date(10), 2, 0).is_err());
        assert!(validate_stay_dates(date(10), date(11), 0, 0).is_err());
        assert!(validate_stay_dates(date(10), date(11), -1, 2).is_err());
        assert!(validate_stay_dates(date(10), date(11), 0, 1).is_ok());
    }

    #[test]
    fn nightly_rate_cannot_be_negative() {
        assert!(validate_rate(0).is_ok());
        assert!(validate_rate(150_000).is_ok());
        assert!(validate_rate(-1).is_err());
    }
}
