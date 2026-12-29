use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The hotel profile. One hotel per database, so this is a singleton row.
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct HotelSettings {
    pub name: String,
    pub address: String,
    pub phone: String,
    pub email: String,
    /// ISO 4217 code; every supported currency has two minor-unit digits.
    pub currency: String,
    /// Local check-in time, `HH:MM` (24-hour).
    pub check_in_time: String,
    /// Local check-out time, `HH:MM` (24-hour).
    pub check_out_time: String,
    pub updated_at: DateTime<Utc>,
}

/// `HH:MM` in 24-hour time, `00:00` through `23:59`.
pub fn is_hhmm(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' {
        return false;
    }
    let digits_ok = [0, 1, 3, 4]
        .iter()
        .all(|&index| bytes[index].is_ascii_digit());
    if !digits_ok {
        return false;
    }
    let (Ok(hours), Ok(minutes)) = (value[0..2].parse::<u32>(), value[3..5].parse::<u32>()) else {
        return false;
    };
    hours < 24 && minutes < 60
}

#[cfg(test)]
mod tests {
    use super::is_hhmm;

    #[test]
    fn accepts_only_real_24_hour_times() {
        assert!(is_hhmm("00:00"));
        assert!(is_hhmm("14:00"));
        assert!(is_hhmm("23:59"));
        assert!(!is_hhmm("24:00"));
        assert!(!is_hhmm("12:60"));
        assert!(!is_hhmm("9:00"));
        assert!(!is_hhmm("12-00"));
        assert!(!is_hhmm("noon"));
        assert!(!is_hhmm(""));
    }
}
