use axum::{
    Json, Router,
    extract::State,
    routing::{get, post},
};
use serde::Deserialize;
use ts_rs::TS;
use uuid::Uuid;

use crate::{AppState, domain::room_type::RoomType, error::AppError};

use super::extract::{ApiJson, ApiPath, ApiQuery};

#[derive(Debug, Clone, Deserialize)]
pub struct RoomTypeQuery {
    #[serde(default)]
    pub include_archived: bool,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct NewRoomTypeRequest {
    /// Client-generated id keeps a retried creation idempotent.
    #[serde(default)]
    #[ts(optional)]
    pub id: Option<Uuid>,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub capacity: i32,
    pub base_rate: i32,
    #[serde(default)]
    pub amenities: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct UpdateRoomTypeRequest {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub capacity: i32,
    pub base_rate: i32,
    #[serde(default)]
    pub amenities: Vec<String>,
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/room-types", get(list).post(create))
        .route("/v1/room-types/{id}", get(fetch).put(update))
        .route("/v1/room-types/{id}/archive", post(archive))
        .route("/v1/room-types/{id}/restore", post(restore))
}

pub(crate) async fn list(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<RoomTypeQuery>,
) -> Result<Json<Vec<RoomType>>, AppError> {
    let rows = sqlx::query_as::<_, RoomType>(
        "SELECT * FROM room_types
         WHERE $1 OR archived_at IS NULL
         ORDER BY archived_at NULLS FIRST, lower(name)",
    )
    .bind(query.include_archived)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

pub(crate) async fn fetch(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<RoomType>, AppError> {
    let row = sqlx::query_as::<_, RoomType>("SELECT * FROM room_types WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

pub(crate) async fn create(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<NewRoomTypeRequest>,
) -> Result<Json<RoomType>, AppError> {
    validate_room_type(&body.name, body.capacity, body.base_rate)?;
    let id = body.id.unwrap_or_else(Uuid::new_v4);

    let inserted = sqlx::query_as::<_, RoomType>(
        "INSERT INTO room_types (id, name, description, capacity, base_rate, amenities)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING *",
    )
    .bind(id)
    .bind(body.name.trim())
    .bind(body.description.trim())
    .bind(body.capacity)
    .bind(body.base_rate)
    .bind(clean_amenities(&body.amenities))
    .fetch_optional(&state.db)
    .await
    .map_err(|error| {
        AppError::from_db(
            error,
            "a room type with this name already exists",
            "referenced record does not exist",
        )
    })?;

    let room_type = match inserted {
        Some(room_type) => room_type,
        None => find_room_type(&state, id).await?,
    };
    Ok(Json(room_type))
}

pub(crate) async fn update(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<UpdateRoomTypeRequest>,
) -> Result<Json<RoomType>, AppError> {
    validate_room_type(&body.name, body.capacity, body.base_rate)?;

    let updated = sqlx::query_as::<_, RoomType>(
        "UPDATE room_types
         SET name = $2, description = $3, capacity = $4, base_rate = $5,
             amenities = $6, updated_at = NOW()
         WHERE id = $1
         RETURNING *",
    )
    .bind(id)
    .bind(body.name.trim())
    .bind(body.description.trim())
    .bind(body.capacity)
    .bind(body.base_rate)
    .bind(clean_amenities(&body.amenities))
    .fetch_optional(&state.db)
    .await
    .map_err(|error| AppError::from_db(error, "a room type with this name already exists", ""))?
    .ok_or(AppError::NotFound)?;
    Ok(Json(updated))
}

/// Archives a room type. Refused while it still has active rooms so those
/// rooms never point at a retired category.
pub(crate) async fn archive(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<RoomType>, AppError> {
    let mut tx = state.db.begin().await?;
    let room_type =
        sqlx::query_as::<_, RoomType>("SELECT * FROM room_types WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(AppError::NotFound)?;

    if room_type.archived_at.is_none() {
        let active_rooms: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM rooms WHERE room_type_id = $1 AND archived_at IS NULL",
        )
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
        if active_rooms > 0 {
            return Err(AppError::conflict(
                "this room type still has active rooms; archive or move them first",
            ));
        }
        sqlx::query("UPDATE room_types SET archived_at = NOW(), updated_at = NOW() WHERE id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }

    let updated = sqlx::query_as::<_, RoomType>("SELECT * FROM room_types WHERE id = $1")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(updated))
}

pub(crate) async fn restore(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<RoomType>, AppError> {
    let restored = sqlx::query_as::<_, RoomType>(
        "UPDATE room_types SET archived_at = NULL, updated_at = NOW()
         WHERE id = $1
         RETURNING *",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .map_err(|error| {
        AppError::from_db(
            error,
            "an active room type with this name already exists",
            "",
        )
    })?
    .ok_or(AppError::NotFound)?;
    Ok(Json(restored))
}

async fn find_room_type(state: &AppState, id: Uuid) -> Result<RoomType, AppError> {
    sqlx::query_as::<_, RoomType>("SELECT * FROM room_types WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(AppError::NotFound)
}

fn clean_amenities(amenities: &[String]) -> Vec<String> {
    amenities
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
        .map(str::to_owned)
        .collect()
}

fn validate_room_type(name: &str, capacity: i32, base_rate: i32) -> Result<(), AppError> {
    if name.trim().is_empty() {
        return Err(AppError::validation("room type name is required"));
    }
    if !(1..=20).contains(&capacity) {
        return Err(AppError::validation(
            "capacity must be between 1 and 20 guests",
        ));
    }
    if base_rate < 0 {
        return Err(AppError::validation("base rate cannot be negative"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{clean_amenities, validate_room_type};

    #[test]
    fn requires_name_capacity_within_range_and_non_negative_rate() {
        assert!(validate_room_type("Deluxe", 2, 150_000).is_ok());
        assert!(validate_room_type("  ", 2, 150_000).is_err());
        assert!(validate_room_type("Deluxe", 0, 150_000).is_err());
        assert!(validate_room_type("Deluxe", 21, 150_000).is_err());
        assert!(validate_room_type("Deluxe", 2, -1).is_err());
    }

    #[test]
    fn amenities_are_trimmed_and_blank_entries_dropped() {
        let cleaned = clean_amenities(&[
            " Wi-Fi ".to_owned(),
            "".to_owned(),
            "  ".to_owned(),
            "Breakfast".to_owned(),
        ]);
        assert_eq!(cleaned, vec!["Wi-Fi".to_owned(), "Breakfast".to_owned()]);
    }
}
