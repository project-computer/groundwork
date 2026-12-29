use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

/// Lifecycle of a booking.
///
/// `reserved -> checked_in -> checked_out`, with `cancelled` and `no_show`
/// exits from `reserved` only. The room follows along: check-in makes it
/// `occupied`, check-out moves it to `cleaning`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, TS)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub enum BookingStatus {
    Reserved,
    CheckedIn,
    CheckedOut,
    Cancelled,
    NoShow,
}

impl BookingStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Reserved => "reserved",
            Self::CheckedIn => "checked_in",
            Self::CheckedOut => "checked_out",
            Self::Cancelled => "cancelled",
            Self::NoShow => "no_show",
        }
    }

    pub const fn can_transition(self, next: Self) -> bool {
        matches!(
            (self, next),
            (Self::Reserved, Self::CheckedIn)
                | (Self::Reserved, Self::Cancelled)
                | (Self::Reserved, Self::NoShow)
                | (Self::CheckedIn, Self::CheckedOut)
        )
    }

    /// Statuses that still hold a claim on the room's dates.
    pub const fn holds_room(self) -> bool {
        matches!(self, Self::Reserved | Self::CheckedIn)
    }

    /// Only a booking that has not checked in yet may have its details edited.
    pub const fn is_editable(self) -> bool {
        matches!(self, Self::Reserved)
    }
}

/// A booking, as stored.
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct Booking {
    pub id: Uuid,
    pub room_id: Uuid,
    pub guest_id: Uuid,
    pub status: BookingStatus,
    pub check_in_date: NaiveDate,
    pub check_out_date: NaiveDate,
    pub adults: i32,
    pub children: i32,
    /// Agreed nightly rate in integer minor units (satang).
    pub nightly_rate: i32,
    pub notes: String,
    pub booked_at: DateTime<Utc>,
    pub checked_in_at: Option<DateTime<Utc>>,
    pub checked_out_at: Option<DateTime<Utc>>,
    pub cancelled_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// A booking joined with its room and guest, with the stay total derived —
/// what the bookings list and detail show.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct BookingView {
    pub id: Uuid,
    pub room_id: Uuid,
    pub room_number: String,
    pub room_type_name: String,
    pub guest_id: Uuid,
    pub guest_name: String,
    pub guest_phone: String,
    pub guest_email: String,
    pub status: BookingStatus,
    pub check_in_date: NaiveDate,
    pub check_out_date: NaiveDate,
    pub nights: i32,
    pub adults: i32,
    pub children: i32,
    pub nightly_rate: i32,
    /// nights x nightly_rate, in integer minor units (satang).
    #[ts(type = "number")]
    pub total_amount: i64,
    pub notes: String,
    pub booked_at: DateTime<Utc>,
    pub checked_in_at: Option<DateTime<Utc>>,
    pub checked_out_at: Option<DateTime<Utc>>,
    pub cancelled_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::BookingStatus;

    #[test]
    fn happy_path_is_reserved_to_checked_in_to_checked_out() {
        assert!(BookingStatus::Reserved.can_transition(BookingStatus::CheckedIn));
        assert!(BookingStatus::CheckedIn.can_transition(BookingStatus::CheckedOut));
        assert!(!BookingStatus::Reserved.can_transition(BookingStatus::CheckedOut));
        assert!(!BookingStatus::Reserved.can_transition(BookingStatus::Reserved));
        assert!(!BookingStatus::CheckedIn.can_transition(BookingStatus::Reserved));
    }

    #[test]
    fn only_reserved_bookings_can_be_cancelled_or_marked_no_show() {
        assert!(BookingStatus::Reserved.can_transition(BookingStatus::Cancelled));
        assert!(BookingStatus::Reserved.can_transition(BookingStatus::NoShow));
        for closed in [
            BookingStatus::CheckedIn,
            BookingStatus::CheckedOut,
            BookingStatus::Cancelled,
            BookingStatus::NoShow,
        ] {
            assert!(!closed.can_transition(BookingStatus::Cancelled));
            assert!(!closed.can_transition(BookingStatus::NoShow));
            assert!(!closed.can_transition(BookingStatus::CheckedIn));
        }
        assert!(BookingStatus::CheckedIn.can_transition(BookingStatus::CheckedOut));
        for terminal in [
            BookingStatus::CheckedOut,
            BookingStatus::Cancelled,
            BookingStatus::NoShow,
        ] {
            assert!(!terminal.can_transition(BookingStatus::CheckedOut));
        }
    }

    #[test]
    fn closed_bookings_release_the_room_dates() {
        assert!(BookingStatus::Reserved.holds_room());
        assert!(BookingStatus::CheckedIn.holds_room());
        for closed in [
            BookingStatus::CheckedOut,
            BookingStatus::Cancelled,
            BookingStatus::NoShow,
        ] {
            assert!(!closed.holds_room());
            assert!(!closed.is_editable());
        }
        assert!(BookingStatus::Reserved.is_editable());
        assert!(!BookingStatus::CheckedIn.is_editable());
    }
}
