use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

/// A person who books and stays at the hotel.
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow, TS)]
#[ts(
    export,
    export_to = "../../../packages/hotel-api-client/src/generated/"
)]
pub struct Guest {
    pub id: Uuid,
    pub full_name: String,
    pub phone: String,
    pub email: String,
    pub nationality: String,
    pub notes: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Minimal shape check: one `@` with text on both sides and no whitespace.
/// Full deliverability is out of scope for a back-office record.
pub fn looks_like_email(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_whitespace) {
        return false;
    }
    let mut parts = trimmed.split('@');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(local), Some(domain), None) => {
            !local.is_empty()
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::looks_like_email;

    #[test]
    fn accepts_plain_addresses_and_rejects_broken_ones() {
        assert!(looks_like_email("somchai@example.com"));
        assert!(looks_like_email("a@b.co"));
        assert!(!looks_like_email(""));
        assert!(!looks_like_email("somchai"));
        assert!(!looks_like_email("somchai@"));
        assert!(!looks_like_email("@example.com"));
        assert!(!looks_like_email("som chai@example.com"));
        assert!(!looks_like_email("a@b@c.com"));
        assert!(!looks_like_email("a@localhost"));
    }
}
