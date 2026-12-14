//! VetCare shared domain core (ADR-0034): everything every native platform
//! must agree on, with no OS or UI dependencies — document guards derived
//! from the single-source fixtures, and the small pure rules ported from
//! `apps/desktop` (`types.ts` `newVisit`, `format.ts` `formatMrn`, the
//! store's MRN sequencing). Platform phases extend this crate with the
//! reducer/invariants port; until then the legacy web/Tauri app keeps its
//! TypeScript reducer and this crate is the Rust home they converge on.
//!
//! The document shape has one home: `contracts/fixtures/clinic-document.json` and
//! `contracts/fixtures/pharmacy-document.json`. Their top-level arrays are the
//! collection lists every guard derives (AGENT.md rule 6).

use std::sync::OnceLock;

use serde_json::{Value, json};

pub mod actions;
pub mod import;
pub mod projections;

/// Typed domain errors with stable machine-readable codes (M1 typed
/// contract): shells branch on `code()`, never on message text. The
/// `Display` form is `"<code>: <message>"` for logs/legacy string paths.
#[derive(Debug, Clone, PartialEq)]
pub enum DomainError {
    InvalidRequest(String),
    InvalidDocument(String),
    NotFound {
        entity: String,
        id: String,
    },
    AppointmentClash(String),
    InvalidTransition {
        from: String,
        to: String,
    },
    InsufficientStock(String),
    UnknownAction(String),
    NoClinicDocument,
    NoPharmacyDocument,
    SyncFailed(String),
    SyncConflict(String),
    Storage(String),
    /// A TS-parity rejection carrying its own stable dotted code
    /// (e.g. `purchase.duplicate_invoice`, `batch.expiry_conflict`) so
    /// shells branch on `code()` exactly as web callers see the TS codes.
    Rejected {
        code: &'static str,
        message: String,
    },
}

/// Builds a [`DomainError::Rejected`] with a stable dotted code.
pub fn domain_error(code: &'static str, message: impl Into<String>) -> DomainError {
    DomainError::Rejected {
        code,
        message: message.into(),
    }
}

impl DomainError {
    pub fn code(&self) -> &'static str {
        match self {
            DomainError::InvalidRequest(_) => "invalid_request",
            DomainError::InvalidDocument(_) => "invalid_document",
            DomainError::NotFound { .. } => "not_found",
            DomainError::AppointmentClash(_) => "appointment_clash",
            DomainError::InvalidTransition { .. } => "invalid_transition",
            DomainError::InsufficientStock(_) => "insufficient_stock",
            DomainError::UnknownAction(_) => "unknown_action",
            DomainError::NoClinicDocument => "no_clinic_document",
            DomainError::NoPharmacyDocument => "no_pharmacy_document",
            DomainError::SyncFailed(_) => "sync_failed",
            DomainError::SyncConflict(_) => "sync_conflict",
            DomainError::Storage(_) => "storage_error",
            DomainError::Rejected { code, .. } => code,
        }
    }

    pub fn message(&self) -> String {
        match self {
            DomainError::InvalidRequest(message)
            | DomainError::InvalidDocument(message)
            | DomainError::AppointmentClash(message)
            | DomainError::InsufficientStock(message)
            | DomainError::UnknownAction(message)
            | DomainError::SyncFailed(message)
            | DomainError::SyncConflict(message)
            | DomainError::Storage(message) => message.clone(),
            DomainError::NotFound { entity, id } => format!("{entity} {id} does not exist"),
            DomainError::InvalidTransition { from, to } => {
                format!("cannot move an appointment from {from} to {to}")
            }
            DomainError::NoClinicDocument => {
                "no clinic has been created on this device yet".to_string()
            }
            DomainError::Rejected { message, .. } => message.clone(),
            DomainError::NoPharmacyDocument => {
                "no pharmacy has been created on this device yet".to_string()
            }
        }
    }
}

impl std::fmt::Display for DomainError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code(), self.message())
    }
}

impl std::error::Error for DomainError {}

impl From<String> for DomainError {
    fn from(message: String) -> Self {
        DomainError::Storage(message)
    }
}

pub type DomainResult<T> = Result<T, DomainError>;

/// Domain crate version — matched against `vetcare_storage::VERSION` by
/// shells at startup (the FFI handshake serves the same value as text).
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

const CLINIC_FIXTURE_DOCUMENT: &str =
    include_str!("../../../../contracts/fixtures/clinic-document.json");
const PHARMACY_FIXTURE_DOCUMENT: &str =
    include_str!("../../../../contracts/fixtures/pharmacy-document.json");

/// Extracts a fixture document's collection keys (its top-level arrays),
/// sorted. Shared by every runtime guard and pinned against the fixtures
/// by the tests below.
fn fixture_collections(document: &str) -> Vec<String> {
    let value: Value = serde_json::from_str(document).expect("fixture document must parse");
    let mut keys: Vec<String> = value
        .as_object()
        .expect("fixture document must be an object")
        .iter()
        .filter(|(_, collection)| collection.is_array())
        .map(|(key, _)| key.clone())
        .collect();
    keys.sort();
    keys
}

/// The clinic document's collection keys, derived from
/// `contracts/fixtures/clinic-document.json`.
pub fn clinic_document_collections() -> &'static [String] {
    static COLLECTIONS: OnceLock<Vec<String>> = OnceLock::new();
    COLLECTIONS.get_or_init(|| fixture_collections(CLINIC_FIXTURE_DOCUMENT))
}

/// The pharmacy document's collection keys, derived from
/// `contracts/fixtures/pharmacy-document.json`.
pub fn pharmacy_document_collections() -> &'static [String] {
    static COLLECTIONS: OnceLock<Vec<String>> = OnceLock::new();
    COLLECTIONS.get_or_init(|| fixture_collections(PHARMACY_FIXTURE_DOCUMENT))
}

fn validate_collections(
    document: &Value,
    collections: &[String],
    root_key: &str,
) -> Result<(), String> {
    let object = document
        .as_object()
        .ok_or_else(|| "document must be a JSON object".to_string())?;
    for key in collections {
        let value = object
            .get(key)
            .ok_or_else(|| format!("document.{key} is required"))?;
        if !value.is_array() {
            return Err(format!("document.{key} must be an array"));
        }
    }
    if !object.contains_key(root_key) {
        return Err(format!("document.{root_key} is required"));
    }
    Ok(())
}

/// Structural guard for a clinic document: it must be the clinic's own
/// record (`document.clinic`) carrying every collection the fixture
/// carries, each an array. Mirrors `isClinicState` (TS), the storage
/// `validate_state`, and the sync server.
pub fn validate_clinic_document(document: &Value) -> Result<(), String> {
    validate_collections(document, clinic_document_collections(), "clinic")
}

/// [`validate_clinic_document`] plus the tenant check the sync contract
/// needs: `document.clinic.id` must name `clinic_id`.
pub fn validate_clinic_document_for_clinic(
    document: &Value,
    clinic_id: &str,
) -> Result<(), String> {
    validate_clinic_document(document)?;
    let id = document
        .get("clinic")
        .and_then(|clinic| clinic.get("id"))
        .and_then(Value::as_str)
        .ok_or_else(|| "document.clinic.id is required".to_string())?;
    if id != clinic_id {
        return Err("document.clinic.id does not match clinicId".to_string());
    }
    Ok(())
}

/// Structural guard for a pharmacy document, mirroring `isPharmacyState`.
pub fn validate_pharmacy_document(document: &Value) -> Result<(), String> {
    validate_collections(document, pharmacy_document_collections(), "pharmacy")
}

/// A blank Visit with every section present (port of `newVisit` in
/// `apps/desktop/src/shared/domain/types.ts`): the reducer never sees
/// undefined section objects on documents saved by older builds.
pub fn blank_visit(id: &str, patient_id: &str, opened_at: &str) -> Value {
    json!({
        "id": id,
        "patientId": patient_id,
        "openedAt": opened_at,
        "cc": "",
        "hx": "",
        "pe": { "weightKg": "", "tempC": "", "heartRate": "", "respRate": "", "notes": "" },
        "assessment": { "notes": "", "diagnoses": [] },
        "tx": { "items": [] },
        "rx": { "items": [] },
        "plan": { "text": "" },
        "version": 1,
    })
}

/// Medical record number: `PT-<year>-<sequence>`, zero-padded to 4 digits
/// (port of `formatMrn` in `apps/desktop/src/shared/lib/format.ts`).
pub fn format_mrn(sequence: i64, year: i32) -> String {
    format!("PT-{year}-{sequence:04}")
}

/// Highest MRN sequence for `year` among `mrns`, so callers can keep
/// counting (port of the store's `maxMrnSequence`): MRNs from other years
/// and unparseable tails are ignored.
pub fn max_mrn_sequence<'a>(mrns: impl Iterator<Item = &'a str>, year: i32) -> i64 {
    let prefix = format!("PT-{year}-");
    mrns.filter_map(|mrn| mrn.strip_prefix(&prefix))
        .filter_map(|tail| tail.parse::<i64>().ok())
        .max()
        .unwrap_or(0)
}

/// Next MRN for `year`: highest existing sequence + 1, formatted.
pub fn next_mrn<'a>(mrns: impl Iterator<Item = &'a str>, year: i32) -> String {
    format_mrn(max_mrn_sequence(mrns, year) + 1, year)
}

/// A fresh, uninitialised clinic document (onboarding fills the identity):
/// every fixture collection present and empty, `setupComplete: false`.
pub fn new_clinic_document(id: &str, name: &str, timezone: &str) -> Value {
    let mut document = json!({
        "clinic": {
            "id": id,
            "name": name,
            "timezone": timezone,
            "currency": "THB",
            "setupComplete": false,
        },
    });
    for key in clinic_document_collections() {
        document[key] = json!([]);
    }
    document
}

/// A fresh, uninitialised pharmacy document (see [`new_clinic_document`]).
pub fn new_pharmacy_document(id: &str, name: &str, timezone: &str) -> Value {
    let mut document = json!({
        "pharmacy": {
            "id": id,
            "name": name,
            "timezone": timezone,
            "currency": "THB",
            "setupComplete": false,
        },
    });
    for key in pharmacy_document_collections() {
        document[key] = json!([]);
    }
    document
}

/// Every appointment status (CONTEXT.md): booked → checked_in →
/// in_consult → completed, with cancelled / no_show exits.
pub const APPOINTMENT_STATUSES: &[&str] = &[
    "booked",
    "checked_in",
    "in_consult",
    "completed",
    "cancelled",
    "no_show",
];

/// Whether an appointment may move `from` → `to`. The lifecycle guard the
/// reducer enforces (ADR-0013 clash policy is separate — bookings warn,
/// they are never blocked silently).
pub fn can_transition_appointment(from: &str, to: &str) -> bool {
    matches!(
        (from, to),
        ("booked", "checked_in")
            | ("booked", "cancelled")
            | ("booked", "no_show")
            | ("checked_in", "in_consult")
            | ("checked_in", "cancelled")
            | ("checked_in", "no_show")
            | ("in_consult", "completed")
            | ("in_consult", "cancelled")
    )
}

/// Parses an appointment timestamp into a UTC instant. RFC 3339 is the
/// canonical form; naive `YYYY-MM-DDTHH:MM[:SS]` and date-only values are
/// also accepted (read as UTC) so older stored rows never poison checks.
pub(crate) fn parse_appointment_instant(
    value: &str,
) -> Result<chrono::DateTime<chrono::Utc>, String> {
    use chrono::{DateTime, NaiveDate, NaiveDateTime, TimeZone, Utc};
    let text = value.trim();
    if let Ok(parsed) = DateTime::parse_from_rfc3339(text) {
        return Ok(parsed.with_timezone(&Utc));
    }
    for format in [
        "%Y-%m-%dT%H:%M:%S%.f",
        "%Y-%m-%dT%H:%M",
        "%Y-%m-%d %H:%M:%S%.f",
        "%Y-%m-%d %H:%M",
    ] {
        if let Ok(parsed) = NaiveDateTime::parse_from_str(text, format) {
            return Ok(Utc.from_utc_datetime(&parsed));
        }
    }
    if let Ok(date) = NaiveDate::parse_from_str(text, "%Y-%m-%d")
        && let Some(midnight) = date.and_hms_opt(0, 0, 0)
    {
        return Ok(Utc.from_utc_datetime(&midnight));
    }
    Err(format!("invalid appointment time {value}"))
}

/// Fixed UTC offset (seconds) for a clinic timezone name. `chrono-tz` is
/// deliberately not a dependency of this crate, so conversions use the
/// fixed offsets of the (no-DST) zones the product targets plus any
/// explicit `+HH:MM` offset string; unknown zones return `None` and
/// callers fall back to the timestamp's own offset. This mirrors the TS
/// `CLINIC_TZ_SUFFIX = '+07:00'` convention for Asia/Bangkok.
pub fn clinic_offset_seconds(timezone: &str) -> Option<i32> {
    let zone = timezone.trim();
    let fixed = match zone {
        "UTC" | "GMT" | "Etc/UTC" | "Etc/GMT" => Some(0),
        "Asia/Bangkok" | "Asia/Jakarta" | "Asia/Ho_Chi_Minh" | "Asia/Phnom_Penh"
        | "Asia/Vientiane" | "Asia/Pontianak" => Some(7 * 3600),
        "Asia/Singapore" | "Asia/Kuala_Lumpur" | "Asia/Manila" | "Asia/Shanghai"
        | "Asia/Taipei" | "Asia/Hong_Kong" | "Asia/Makassar" | "Asia/Kuching" => Some(8 * 3600),
        "Asia/Kolkata" | "Asia/Calcutta" | "Asia/Colombo" => Some(5 * 3600 + 1800),
        "Asia/Kathmandu" | "Asia/Katmandu" => Some(5 * 3600 + 2700),
        "Asia/Dhaka" => Some(6 * 3600),
        "Asia/Yangon" => Some(6 * 3600 + 1800),
        "Asia/Tokyo" | "Asia/Seoul" | "Asia/Jayapura" => Some(9 * 3600),
        "Asia/Dubai" => Some(4 * 3600),
        "Asia/Riyadh" | "Asia/Qatar" => Some(3 * 3600),
        "Asia/Tehran" => Some(3 * 3600 + 1800),
        _ => None,
    };
    if fixed.is_some() {
        return fixed;
    }
    // An explicit offset stored as the timezone, e.g. "+07:00".
    let bytes = zone.as_bytes();
    if bytes.len() >= 3 && (bytes[0] == b'+' || bytes[0] == b'-') {
        let sign = if bytes[0] == b'-' { -1 } else { 1 };
        let digits: String = zone[1..].chars().filter(|c| c.is_ascii_digit()).collect();
        if digits.len() >= 3 {
            let hours: i32 = digits.get(..2).and_then(|h| h.parse().ok()).unwrap_or(0);
            let minutes: i32 = digits.get(2..4).and_then(|m| m.parse().ok()).unwrap_or(0);
            return Some(sign * (hours * 3600 + minutes * 60));
        }
    }
    None
}

/// The clinic-local `YYYY-MM-DD` date of an instant timestamp. Parses the
/// instant first (never a bare string prefix, so a UTC timestamp late in
/// the UTC day still lands on the correct clinic-local day).
pub fn clinic_local_date(value: &str, timezone: &str) -> Option<String> {
    use chrono::{DateTime, FixedOffset};
    let instant = parse_appointment_instant(value).ok()?;
    let offset_seconds = clinic_offset_seconds(timezone).unwrap_or_else(|| {
        DateTime::parse_from_rfc3339(value.trim())
            .map(|parsed| parsed.offset().local_minus_utc())
            .unwrap_or(0)
    });
    let offset = FixedOffset::east_opt(offset_seconds)?;
    Some(
        instant
            .with_timezone(&offset)
            .format("%Y-%m-%d")
            .to_string(),
    )
}

/// Re-expresses an instant (`now` from the engine, usually UTC RFC 3339)
/// as a clinic-local timestamp with an offset suffix — the format TS
/// bookings use (`CLINIC_TZ_SUFFIX`). Unparseable input is returned as-is.
pub(crate) fn to_clinic_local_timestamp(now: &str, timezone: &str) -> String {
    use chrono::{DateTime, FixedOffset};
    let Ok(instant) = parse_appointment_instant(now) else {
        return now.to_string();
    };
    let offset_seconds = clinic_offset_seconds(timezone).unwrap_or_else(|| {
        DateTime::parse_from_rfc3339(now.trim())
            .map(|parsed| parsed.offset().local_minus_utc())
            .unwrap_or(0)
    });
    let Some(offset) = FixedOffset::east_opt(offset_seconds) else {
        return now.to_string();
    };
    instant
        .with_timezone(&offset)
        .format("%Y-%m-%dT%H:%M:%S%.3f%:z")
        .to_string()
}

/// The `YYYY-MM` month prefix of a date/expiry string (safe on short or
/// non-ASCII input).
pub(crate) fn month_prefix(value: &str) -> &str {
    value.get(..7).unwrap_or(value)
}

/// Whether an expiry month has passed relative to `today`
/// (`YYYY-MM` or `YYYY-MM-DD`). Mirrors TS `isExpired`: a batch expires
/// after the last day of its expiry month, so the current month is live.
pub fn is_expired(expiry_date: &str, today: &str) -> bool {
    !expiry_date.trim().is_empty()
        && !today.trim().is_empty()
        && month_prefix(expiry_date.trim()) < month_prefix(today.trim())
}

/// Whether `value` is a strict `YYYY-MM` expiry month (month 01–12).
pub fn is_valid_expiry_month(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 7
        && bytes[4] == b'-'
        && bytes[..4].iter().all(|b| b.is_ascii_digit())
        && bytes[5..].iter().all(|b| b.is_ascii_digit())
        && value
            .get(5..7)
            .and_then(|month| month.parse::<u32>().ok())
            .is_some_and(|month| (1..=12).contains(&month))
}

/// True when the slot overlaps another appointment for the same
/// veterinarian that is still live (booked / checked_in / in_consult) —
/// the warning the appointment form surfaces (ADR-0013). `exclude_id`
/// ignores the appointment being rescheduled.
pub fn has_appointment_clash(
    document: &Value,
    vet_name: &str,
    starts_at: &str,
    duration_min: i64,
    exclude_id: Option<&str>,
) -> Result<bool, String> {
    use chrono::Duration;
    // An empty veterinarian name never conflicts (documented rule; TS
    // `findAppointmentConflict` parity) — unassigned is the common case.
    if vet_name.trim().is_empty() {
        return Ok(false);
    }
    let start = parse_appointment_instant(starts_at)?;
    let end = start + Duration::minutes(duration_min);
    let appointments = document
        .get("appointments")
        .and_then(Value::as_array)
        .ok_or_else(|| "document.appointments is required".to_string())?;
    for appointment in appointments {
        let same_vet = appointment.get("vetName").and_then(Value::as_str) == Some(vet_name);
        let live = matches!(
            appointment.get("status").and_then(Value::as_str),
            Some("booked" | "checked_in" | "in_consult")
        );
        let excluded =
            exclude_id.is_some_and(|id| appointment.get("id").and_then(Value::as_str) == Some(id));
        if !same_vet || !live || excluded {
            continue;
        }
        let other_start_text = appointment
            .get("startsAt")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let other_duration = appointment
            .get("durationMin")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        // A stored unparseable appointment is skipped, never allowed to
        // fail the whole booking.
        let Ok(other_start) = parse_appointment_instant(other_start_text) else {
            continue;
        };
        let other_end = other_start + Duration::minutes(other_duration);
        if start < other_end && other_start < end {
            return Ok(true);
        }
    }
    Ok(false)
}

/// A batch's remaining quantity: always the sum of its stock movements,
/// never an editable balance (ADR-0031).
pub fn batch_quantity(document: &Value, batch_id: &str) -> f64 {
    document
        .get("stockMovements")
        .and_then(Value::as_array)
        .map(|movements| {
            movements
                .iter()
                .filter(|movement| {
                    movement.get("batchId").and_then(Value::as_str) == Some(batch_id)
                })
                .filter_map(|movement| movement.get("quantityDelta").and_then(Value::as_f64))
                .sum()
        })
        .unwrap_or(0.0)
}

/// FEFO allocation (ADR-0031): the batches dispensing/selling `quantity`
/// of a product draws from, earliest expiry first (no-expiry batches
/// last), each `{batchId, quantity}`. Expired batches (expiry month
/// before `today`'s month; `today` is `YYYY-MM` or `YYYY-MM-DD`) are
/// never allocated — expired stock stays on hand but is not available
/// (TS `allocateFromLedger` parity). Errors when non-expired stock is
/// insufficient — the caller records the rejection, never dispenses
/// silently short.
pub fn allocate_fefo(
    document: &Value,
    product_id: &str,
    quantity: f64,
    today: &str,
) -> DomainResult<Vec<Value>> {
    if quantity <= 0.0 {
        return Ok(Vec::new());
    }
    let batches = document
        .get("batches")
        .and_then(Value::as_array)
        .ok_or_else(|| DomainError::InvalidDocument("document.batches is required".to_string()))?;
    // Sort keys are owned strings so the comparator needs no lifetimes:
    // (expiry with no-expiry last, receivedAt, id, batch, remaining).
    let text = |batch: &Value, key: &str| {
        batch
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let mut candidates: Vec<(String, String, String, &Value, f64)> = batches
        .iter()
        .filter(|batch| batch.get("productId").and_then(Value::as_str) == Some(product_id))
        .filter(|batch| {
            !is_expired(
                batch
                    .get("expiryDate")
                    .and_then(Value::as_str)
                    .unwrap_or(""),
                today,
            )
        })
        .filter_map(|batch| {
            let id = batch.get("id").and_then(Value::as_str)?;
            let remaining = batch_quantity(document, id);
            (remaining > 1e-9).then_some((
                {
                    let expiry = text(batch, "expiryDate");
                    if expiry.is_empty() {
                        "9999-99".to_string()
                    } else {
                        expiry
                    }
                },
                text(batch, "receivedAt"),
                id.to_string(),
                batch,
                remaining,
            ))
        })
        .collect();
    candidates.sort_by(|a, b| (a.0.cmp(&b.0)).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    let available: f64 = candidates
        .iter()
        .map(|(_, _, _, _, remaining)| remaining)
        .sum();
    if available < quantity - 1e-9 {
        return Err(DomainError::InsufficientStock(format!(
            "product {product_id}: have {available}, need {quantity}"
        )));
    }
    let mut allocations = Vec::new();
    let mut needed = quantity;
    for (_, _, _, batch, remaining) in candidates {
        if needed <= 1e-9 {
            break;
        }
        let taken = needed.min(remaining);
        allocations.push(json!({
            "batchId": batch.get("id").cloned().unwrap_or(Value::Null),
            "quantity": taken,
        }));
        needed -= taken;
    }
    Ok(allocations)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clinic_document() -> Value {
        serde_json::from_str(CLINIC_FIXTURE_DOCUMENT).expect("clinic fixture parses")
    }

    fn pharmacy_document() -> Value {
        serde_json::from_str(PHARMACY_FIXTURE_DOCUMENT).expect("pharmacy fixture parses")
    }

    #[test]
    fn clinic_fixture_is_a_valid_clinic_document() {
        validate_clinic_document(&clinic_document()).expect("fixture must validate");
        validate_clinic_document_for_clinic(&clinic_document(), "clinic-01")
            .expect("fixture clinic id must validate");
    }

    #[test]
    fn pharmacy_fixture_is_a_valid_pharmacy_document() {
        validate_pharmacy_document(&pharmacy_document()).expect("fixture must validate");
    }

    #[test]
    fn a_missing_collection_is_rejected() {
        let mut document = clinic_document();
        document.as_object_mut().unwrap().remove("patients");
        let error = validate_clinic_document(&document).unwrap_err();
        assert_eq!(error, "document.patients is required");
    }

    #[test]
    fn a_non_array_collection_is_rejected() {
        let mut document = clinic_document();
        document["visits"] = json!({});
        let error = validate_clinic_document(&document).unwrap_err();
        assert_eq!(error, "document.visits must be an array");
    }

    #[test]
    fn a_wrong_clinic_id_is_rejected() {
        let error =
            validate_clinic_document_for_clinic(&clinic_document(), "clinic-99").unwrap_err();
        assert_eq!(error, "document.clinic.id does not match clinicId");
    }

    #[test]
    fn collections_are_the_fixture_collections() {
        let clinic = clinic_document();
        let derived: Vec<String> = clinic
            .as_object()
            .unwrap()
            .iter()
            .filter(|(_, value)| value.is_array())
            .map(|(key, _)| key.clone())
            .collect();
        let mut derived = derived;
        derived.sort();
        assert_eq!(clinic_document_collections(), derived.as_slice());
    }

    #[test]
    fn blank_visit_has_every_section() {
        let visit = blank_visit("v-1", "p-1", "2026-12-08T09:00:00Z");
        assert_eq!(visit["id"], "v-1");
        assert_eq!(visit["patientId"], "p-1");
        assert_eq!(visit["pe"]["notes"], "");
        assert_eq!(visit["assessment"]["diagnoses"], json!([]));
        assert_eq!(visit["version"], 1);
    }

    #[test]
    fn mrn_sequencing_counts_the_current_year_only() {
        assert_eq!(format_mrn(42, 2026), "PT-2026-0042");
        let mrns = ["PT-2026-0007", "PT-2025-0099", "PT-2026-0042", "not-an-mrn"];
        assert_eq!(max_mrn_sequence(mrns.iter().copied(), 2026), 42);
        assert_eq!(next_mrn(mrns.iter().copied(), 2026), "PT-2026-0043");
        assert_eq!(next_mrn(std::iter::empty(), 2026), "PT-2026-0001");
    }

    #[test]
    fn new_documents_carry_every_collection() {
        let clinic = new_clinic_document("c-1", "Baan Sathorn", "Asia/Bangkok");
        validate_clinic_document(&clinic).expect("a new clinic document must validate");
        assert_eq!(clinic["clinic"]["setupComplete"], false);
        let pharmacy = new_pharmacy_document("ph-1", "Baan Sathorn Pharmacy", "Asia/Bangkok");
        validate_pharmacy_document(&pharmacy).expect("a new pharmacy document must validate");
    }

    #[test]
    fn appointment_lifecycle_is_guarded() {
        assert!(can_transition_appointment("booked", "checked_in"));
        assert!(can_transition_appointment("checked_in", "in_consult"));
        assert!(can_transition_appointment("in_consult", "completed"));
        assert!(can_transition_appointment("booked", "no_show"));
        assert!(!can_transition_appointment("booked", "completed"));
        assert!(!can_transition_appointment("completed", "checked_in"));
        assert!(!can_transition_appointment("cancelled", "booked"));
    }

    #[test]
    fn overlapping_live_appointments_clash() {
        let document = json!({
            "clinic": { "id": "clinic-01" },
            "owners": [], "patients": [], "visits": [], "attachments": [], "audit": [],
            "appointments": [
                { "id": "a-1", "patientId": "p-1", "startsAt": "2026-12-08T10:00:00+07:00",
                  "durationMin": 30, "reason": "Check-up", "vetName": "Dr. Pim",
                  "status": "booked", "version": 1 },
                { "id": "a-2", "patientId": "p-2", "startsAt": "2026-12-08T10:00:00+07:00",
                  "durationMin": 30, "reason": "Surgery", "vetName": "Dr. Pim",
                  "status": "completed", "version": 1 }
            ]
        });
        assert!(
            has_appointment_clash(&document, "Dr. Pim", "2026-12-08T10:15:00+07:00", 30, None)
                .unwrap()
        );
        assert!(
            !has_appointment_clash(&document, "Dr. Pim", "2026-12-08T10:30:00+07:00", 30, None)
                .unwrap(),
            "back-to-back slots do not overlap"
        );
        assert!(
            !has_appointment_clash(
                &document,
                "Dr. Pim",
                "2026-12-08T10:15:00+07:00",
                30,
                Some("a-1")
            )
            .unwrap(),
            "the appointment itself never clashes with its own slot"
        );
    }

    #[test]
    fn fefo_draws_earliest_expiry_first() {
        let document = json!({
            "batches": [
                { "id": "b-late", "productId": "prod-1", "batchNumber": "L2",
                  "expiryDate": "2027-06", "receivedAt": "2026-01-01T00:00:00Z" },
                { "id": "b-early", "productId": "prod-1", "batchNumber": "L1",
                  "expiryDate": "2026-08", "receivedAt": "2026-02-01T00:00:00Z" }
            ],
            "stockMovements": [
                { "id": "m1", "batchId": "b-late", "productId": "prod-1", "quantityDelta": 10.0 },
                { "id": "m2", "batchId": "b-early", "productId": "prod-1", "quantityDelta": 5.0 },
                { "id": "m3", "batchId": "b-early", "productId": "prod-1", "quantityDelta": -2.0 }
            ]
        });
        assert_eq!(batch_quantity(&document, "b-early"), 3.0);
        let allocations = allocate_fefo(&document, "prod-1", 5.0, "2026-07-15").unwrap();
        assert_eq!(allocations.len(), 2);
        assert_eq!(allocations[0]["batchId"], "b-early");
        assert_eq!(allocations[0]["quantity"], 3.0);
        assert_eq!(allocations[1]["batchId"], "b-late");
        assert_eq!(allocations[1]["quantity"], 2.0);
        let error = allocate_fefo(&document, "prod-1", 99.0, "2026-07-15").unwrap_err();
        assert_eq!(error.code(), "insufficient_stock", "{error}");
    }

    #[test]
    fn fefo_skips_expired_batches() {
        let document = json!({
            "batches": [
                { "id": "b-fresh", "productId": "prod-1", "batchNumber": "F1",
                  "expiryDate": "2027-06", "receivedAt": "2026-01-01T00:00:00Z" },
                { "id": "b-expired", "productId": "prod-1", "batchNumber": "E1",
                  "expiryDate": "2026-01", "receivedAt": "2025-01-01T00:00:00Z" }
            ],
            "stockMovements": [
                { "id": "m1", "batchId": "b-fresh", "productId": "prod-1", "quantityDelta": 10.0 },
                { "id": "m2", "batchId": "b-expired", "productId": "prod-1", "quantityDelta": 15.0 }
            ]
        });
        let allocations = allocate_fefo(&document, "prod-1", 3.0, "2026-12-12").unwrap();
        assert_eq!(allocations.len(), 1);
        assert_eq!(allocations[0]["batchId"], "b-fresh");
        assert_eq!(allocations[0]["quantity"], 3.0);
        // 20 units exist on paper, but only 10 are fresh.
        let error = allocate_fefo(&document, "prod-1", 20.0, "2026-12").unwrap_err();
        assert_eq!(error.code(), "insufficient_stock", "{error}");
        // The current expiry month itself is still live.
        assert!(!is_expired("2026-12", "2026-12-31"));
        assert!(is_expired("2026-11", "2026-12-01"));
    }

    #[test]
    fn empty_vet_never_clashes_and_garbage_stored_slots_are_skipped() {
        let document = json!({
            "clinic": { "id": "clinic-01", "timezone": "Asia/Bangkok" },
            "owners": [], "patients": [], "visits": [], "attachments": [], "audit": [],
            "appointments": [
                { "id": "a-1", "patientId": "p-1", "startsAt": "2026-12-08T10:00:00+07:00",
                  "durationMin": 30, "reason": "x", "vetName": "", "status": "booked", "version": 1 },
                { "id": "a-2", "patientId": "p-1", "startsAt": "not-a-date",
                  "durationMin": 30, "reason": "x", "vetName": "Dr. Pim", "status": "booked", "version": 1 }
            ]
        });
        assert!(
            !has_appointment_clash(&document, "", "2026-12-08T10:15:00+07:00", 30, None).unwrap(),
            "empty vetName never conflicts"
        );
        assert!(
            !has_appointment_clash(&document, "  ", "2026-12-08T10:15:00+07:00", 30, None).unwrap()
        );
        assert!(
            !has_appointment_clash(&document, "Dr. Pim", "2026-12-08T10:15:00+07:00", 30, None)
                .unwrap(),
            "unparseable stored appointments are skipped, not propagated"
        );
    }

    #[test]
    fn clinic_local_date_converts_the_instant() {
        // 18:30Z on Dec 12 is 01:30 on Dec 13 in Bangkok.
        assert_eq!(
            clinic_local_date("2026-12-12T18:30:00.000Z", "Asia/Bangkok").as_deref(),
            Some("2026-12-13")
        );
        assert_eq!(
            clinic_local_date("2026-12-08T10:00:00+07:00", "Asia/Bangkok").as_deref(),
            Some("2026-12-08")
        );
        assert_eq!(clinic_local_date("not-a-date", "Asia/Bangkok"), None);
    }
}
