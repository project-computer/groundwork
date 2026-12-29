use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

/// A category of room (e.g. Deluxe) carrying the capacity and base rate every
/// room of that type starts from. Archived room types stay readable but cannot
/// take new rooms.
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct RoomType {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub capacity: i32,
    /// Nightly base rate in integer minor units (satang).
    pub base_rate: i32,
    pub amenities: Vec<String>,
    pub archived_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}
