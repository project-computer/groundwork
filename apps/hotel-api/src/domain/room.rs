use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

/// Housekeeping state of a room. `occupied` is owned by check-in/check-out;
/// staff may set the other three directly.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, TS)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub enum RoomStatus {
    Available,
    Occupied,
    Cleaning,
    OutOfOrder,
}

impl RoomStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Available => "available",
            Self::Occupied => "occupied",
            Self::Cleaning => "cleaning",
            Self::OutOfOrder => "out_of_order",
        }
    }

    /// `occupied` is only entered through check-in and left through check-out.
    pub const fn can_set_manually(self) -> bool {
        !matches!(self, Self::Occupied)
    }
}

/// A rentable room, as stored.
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct Room {
    pub id: Uuid,
    pub room_type_id: Uuid,
    pub number: String,
    pub floor: i32,
    pub status: RoomStatus,
    pub notes: String,
    pub archived_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// A room joined with its type and, when occupied, its checked-in guest — what
/// the room board shows.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct RoomView {
    pub id: Uuid,
    pub room_type_id: Uuid,
    pub room_type_name: String,
    pub room_type_capacity: i32,
    pub base_rate: i32,
    pub number: String,
    pub floor: i32,
    pub status: RoomStatus,
    pub notes: String,
    pub archived_at: Option<DateTime<Utc>>,
    pub current_booking_id: Option<Uuid>,
    pub current_guest_name: Option<String>,
    pub current_check_out_date: Option<NaiveDate>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::RoomStatus;

    #[test]
    fn occupied_is_never_set_by_hand() {
        assert!(RoomStatus::Available.can_set_manually());
        assert!(RoomStatus::Cleaning.can_set_manually());
        assert!(RoomStatus::OutOfOrder.can_set_manually());
        assert!(
            !RoomStatus::Occupied.can_set_manually(),
            "occupied must come from check-in, never from a manual status change"
        );
    }

    #[test]
    fn room_status_serializes_as_snake_case() {
        for (status, expected) in [
            (RoomStatus::Available, "\"available\""),
            (RoomStatus::Occupied, "\"occupied\""),
            (RoomStatus::Cleaning, "\"cleaning\""),
            (RoomStatus::OutOfOrder, "\"out_of_order\""),
        ] {
            assert_eq!(serde_json::to_string(&status).unwrap(), expected);
            assert_eq!(status.as_str(), expected.trim_matches('"'));
        }
    }
}
