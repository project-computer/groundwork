//! Read projections (Milestone 1): derived views shells render instead
//! of filtering whole documents themselves. Pure functions over the
//! clinic/pharmacy documents; the storage engine exposes them over the
//! stored documents.

use serde_json::{Value, json};

use crate::{DomainError, DomainResult};

fn records<'a>(document: &'a Value, key: &str) -> &'a [Value] {
    document
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

fn field<'a>(record: &'a Value, key: &str) -> &'a str {
    record.get(key).and_then(Value::as_str).unwrap_or("")
}

/// Patients matching `query` (name or MRN, case-insensitive), each
/// projected with its owner's name. Empty query returns everyone.
pub fn search_patients(document: &Value, query: &str) -> Vec<Value> {
    let needle = query.trim().to_lowercase();
    records(document, "patients")
        .iter()
        .filter(|patient| {
            needle.is_empty()
                || field(patient, "name").to_lowercase().contains(&needle)
                || field(patient, "mrn").to_lowercase().contains(&needle)
        })
        .map(|patient| {
            let owner_id = field(patient, "ownerId");
            let owner_name = records(document, "owners")
                .iter()
                .find(|owner| field(owner, "id") == owner_id)
                .map(|owner| field(owner, "name").to_string())
                .unwrap_or_default();
            json!({
                "id": field(patient, "id"),
                "name": field(patient, "name"),
                "mrn": field(patient, "mrn"),
                "species": field(patient, "species"),
                "breed": field(patient, "breed"),
                "sex": field(patient, "sex"),
                "birthDate": field(patient, "birthDate"),
                "ownerId": owner_id,
                "ownerName": owner_name,
            })
        })
        .collect()
}

/// One patient's medical record: the patient, its owner, its visits
/// (newest first) and attachment metadata.
pub fn patient_medical_record(document: &Value, patient_id: &str) -> DomainResult<Value> {
    let patient = records(document, "patients")
        .iter()
        .find(|patient| field(patient, "id") == patient_id)
        .cloned()
        .ok_or_else(|| DomainError::NotFound {
            entity: "patient".to_string(),
            id: patient_id.to_string(),
        })?;
    let owner_id = field(&patient, "ownerId").to_string();
    let owner = records(document, "owners")
        .iter()
        .find(|owner| field(owner, "id") == owner_id)
        .cloned()
        .unwrap_or(Value::Null);
    let mut visits: Vec<Value> = records(document, "visits")
        .iter()
        .filter(|visit| field(visit, "patientId") == patient_id)
        .map(|visit| {
            json!({
                "id": field(visit, "id"),
                "openedAt": field(visit, "openedAt"),
                "cc": field(visit, "cc"),
                "appointmentId": visit.get("appointmentId").cloned().unwrap_or(Value::Null),
            })
        })
        .collect();
    visits.sort_by(|a, b| field(b, "openedAt").cmp(field(a, "openedAt")));
    let attachments: Vec<Value> = records(document, "attachments")
        .iter()
        .filter(|attachment| field(attachment, "patientId") == patient_id)
        .map(|attachment| {
            json!({
                "id": field(attachment, "id"),
                "kind": field(attachment, "kind"),
                "caption": field(attachment, "caption"),
                "mime": field(attachment, "mime"),
                "bytes": attachment.get("bytes").cloned().unwrap_or(json!(0)),
                "storage": field(attachment, "storage"),
                "storageKey": attachment.get("storageKey").cloned().unwrap_or(Value::Null),
                "createdAt": field(attachment, "createdAt"),
            })
        })
        .collect();
    Ok(json!({
        "patient": patient,
        "owner": owner,
        "visits": visits,
        "attachments": attachments,
    }))
}

/// The day board for `date` (`YYYY-MM-DD`): that day's appointments
/// (soonest first, with patient names) plus the waiting queue
/// (checked-in appointments of the day and walk-ins). Bucketing uses
/// the clinic-local date of each appointment instant (parsed, then
/// converted at the clinic's fixed offset), never a string prefix —
/// so a 01:30 ICT walk-in stored in UTC still lands on today.
pub fn day_board(document: &Value, date: &str) -> Value {
    let timezone = document
        .get("clinic")
        .and_then(|clinic| clinic.get("timezone"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let patient_name = |patient_id: &str| {
        records(document, "patients")
            .iter()
            .find(|patient| field(patient, "id") == patient_id)
            .map(|patient| field(patient, "name").to_string())
            .unwrap_or_default()
    };
    let on_day = |appointment: &Value| {
        let starts_at = field(appointment, "startsAt");
        match crate::clinic_local_date(starts_at, timezone) {
            // Unparseable legacy values fall back to their date prefix.
            Some(local) => local == date,
            None => starts_at.get(..10).unwrap_or(starts_at) == date,
        }
    };
    let mut todays: Vec<Value> = records(document, "appointments")
        .iter()
        .filter(|appointment| on_day(appointment))
        .map(|appointment| {
            let mut projection = appointment.clone();
            projection["patientName"] = json!(patient_name(field(appointment, "patientId")));
            projection
        })
        .collect();
    todays.sort_by(|a, b| {
        let instant = |value: &Value| {
            crate::parse_appointment_instant(field(value, "startsAt"))
                .map(|parsed| parsed.timestamp_millis())
                .unwrap_or(0)
        };
        instant(a)
            .cmp(&instant(b))
            .then_with(|| field(a, "startsAt").cmp(field(b, "startsAt")))
    });
    let waiting: Vec<Value> = todays
        .iter()
        .filter(|appointment| {
            field(appointment, "status") == "checked_in"
                || appointment.get("durationMin").and_then(Value::as_i64) == Some(0)
                    && field(appointment, "status") == "checked_in"
        })
        .cloned()
        .collect();
    json!({
        "date": date,
        "appointments": todays,
        "waitingQueue": waiting,
    })
}

/// Pharmacy overview: every product enriched with its derived stock
/// and low-stock flag. `stock` is the *available* (non-expired) total
/// for `today` (`YYYY-MM` or `YYYY-MM-DD`) — expired batches stay on
/// hand (`onHandStock`) but never count towards availability or the
/// low-stock decision (TS `productAvailable` parity).
pub fn pharmacy_overview(document: &Value, today: &str) -> Vec<Value> {
    records(document, "products")
        .iter()
        .map(|product| {
            let product_id = field(product, "id");
            let mut stock: f64 = 0.0;
            let mut on_hand: f64 = 0.0;
            for batch in records(document, "batches")
                .iter()
                .filter(|batch| field(batch, "productId") == product_id)
            {
                let quantity = crate::batch_quantity(document, field(batch, "id"));
                on_hand += quantity;
                if !crate::is_expired(field(batch, "expiryDate"), today) {
                    stock += quantity;
                }
            }
            let minimum = product
                .get("minimumStock")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let mut projection = product.clone();
            projection["stock"] = json!(stock);
            projection["availableStock"] = json!(stock);
            projection["onHandStock"] = json!(on_hand);
            projection["lowStock"] = json!(stock <= minimum as f64);
            projection
        })
        .collect()
}

/// Products at or below their minimum *available* stock level.
pub fn low_stock_products(document: &Value, today: &str) -> Vec<Value> {
    pharmacy_overview(document, today)
        .into_iter()
        .filter(|product| product["lowStock"].as_bool().unwrap_or(false))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seeded() -> Value {
        let mut doc = crate::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok");
        doc["clinic"]["setupComplete"] = json!(true);
        doc["owners"] = json!([{ "id": "o-1", "name": "Kanya", "phone": "081", "version": 1 }]);
        doc["patients"] = json!([
            { "id": "p-1", "ownerId": "o-1", "mrn": "PT-2026-0001", "name": "Mocha", "species": "Dog", "breed": "x", "sex": "Male", "birthDate": "", "allergies": [], "medicalAlerts": [], "version": 1 },
            { "id": "p-2", "ownerId": "o-1", "mrn": "PT-2026-0002", "name": "Milo", "species": "Cat", "breed": "", "sex": "Female", "birthDate": "", "allergies": [], "medicalAlerts": [], "version": 1 },
        ]);
        doc["appointments"] = json!([
            { "id": "a-1", "patientId": "p-1", "startsAt": "2026-12-08T10:00:00+07:00", "durationMin": 30, "reason": "Check", "vetName": "Dr. Pim", "status": "checked_in", "version": 1 },
            { "id": "a-2", "patientId": "p-2", "startsAt": "2026-12-08T09:00:00+07:00", "durationMin": 30, "reason": "Walk", "vetName": "", "status": "checked_in", "version": 1 },
            { "id": "a-3", "patientId": "p-1", "startsAt": "2026-12-09T09:00:00+07:00", "durationMin": 30, "reason": "Next day", "vetName": "Dr. Pim", "status": "booked", "version": 1 },
        ]);
        doc["visits"] = json!([
            { "id": "v-1", "patientId": "p-1", "openedAt": "2026-12-01T09:00:00Z", "cc": "Fever" },
            { "id": "v-2", "patientId": "p-1", "openedAt": "2026-12-08T10:05:00Z", "cc": "Check-up" },
        ]);
        doc
    }

    #[test]
    fn search_projects_owner_names() {
        let results = search_patients(&seeded(), "moc");
        assert_eq!(results.len(), 1);
        assert_eq!(results[0]["ownerName"], "Kanya");
        assert_eq!(search_patients(&seeded(), "").len(), 2);
    }

    #[test]
    fn medical_record_groups_visits_newest_first() {
        let record = patient_medical_record(&seeded(), "p-1").unwrap();
        assert_eq!(record["patient"]["name"], "Mocha");
        assert_eq!(record["owner"]["name"], "Kanya");
        assert_eq!(record["visits"][0]["cc"], "Check-up");
        let missing = patient_medical_record(&seeded(), "nope").unwrap_err();
        assert_eq!(missing.code(), "not_found");
    }

    #[test]
    fn day_board_sorts_and_queues_the_day() {
        let board = day_board(&seeded(), "2026-12-08");
        let appointments = board["appointments"].as_array().unwrap();
        assert_eq!(appointments.len(), 2);
        assert_eq!(appointments[0]["patientName"], "Milo");
        assert_eq!(board["waitingQueue"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn pharmacy_overview_derives_stock_and_flags_low() {
        let mut doc = crate::new_pharmacy_document("ph-1", "Pharmacy", "Asia/Bangkok");
        doc["products"] = json!([{
            "id": "prod-1", "name": "Amoxicillin", "sku": "AMX", "unit": "tablet",
            "minimumStock": 5, "version": 1,
        }]);
        doc["batches"] = json!([{ "id": "b-1", "productId": "prod-1", "batchNumber": "L1" }]);
        doc["stockMovements"] = json!([
            { "id": "m-1", "batchId": "b-1", "productId": "prod-1", "quantityDelta": 3.0 },
        ]);
        let overview = pharmacy_overview(&doc, "2026-12-12");
        assert_eq!(overview[0]["stock"], 3.0);
        assert_eq!(overview[0]["lowStock"], true);
        assert_eq!(low_stock_products(&doc, "2026-12-12").len(), 1);
    }

    #[test]
    fn day_board_buckets_a_utc_walkin_on_its_local_day() {
        let mut doc = seeded();
        // 01:30 ICT on Dec 13, stored in UTC — the BUG-13 walk-in shape.
        doc["appointments"] = json!([{
            "id": "a-walk", "patientId": "p-1", "startsAt": "2026-12-12T18:30:00.000Z",
            "durationMin": 0, "reason": "Walk-in", "vetName": "", "status": "checked_in", "version": 1,
        }]);
        let board = day_board(&doc, "2026-12-13");
        assert_eq!(board["appointments"].as_array().unwrap().len(), 1);
        assert_eq!(board["waitingQueue"].as_array().unwrap().len(), 1);
        assert_eq!(
            day_board(&doc, "2026-12-12")["appointments"]
                .as_array()
                .unwrap()
                .len(),
            0
        );
    }

    #[test]
    fn pharmacy_overview_excludes_expired_stock_from_availability() {
        let mut doc = crate::new_pharmacy_document("ph-1", "Pharmacy", "Asia/Bangkok");
        doc["products"] = json!([{
            "id": "prod-1", "name": "Amoxicillin", "sku": "AMX", "unit": "tablet",
            "minimumStock": 5, "version": 1,
        }]);
        doc["batches"] = json!([
            { "id": "b-expired", "productId": "prod-1", "batchNumber": "E1", "expiryDate": "2026-01" },
            { "id": "b-fresh", "productId": "prod-1", "batchNumber": "F1", "expiryDate": "2027-06" },
        ]);
        doc["stockMovements"] = json!([
            { "id": "m-1", "batchId": "b-expired", "productId": "prod-1", "quantityDelta": 20.0 },
            { "id": "m-2", "batchId": "b-fresh", "productId": "prod-1", "quantityDelta": 2.0 },
        ]);
        let overview = pharmacy_overview(&doc, "2026-12-12");
        assert_eq!(overview[0]["stock"], 2.0, "available excludes expired");
        assert_eq!(overview[0]["availableStock"], 2.0);
        assert_eq!(overview[0]["onHandStock"], 22.0, "expired stays on hand");
        assert_eq!(
            overview[0]["lowStock"], true,
            "2 <= minimum despite 22 on hand"
        );
        assert_eq!(low_stock_products(&doc, "2026-12-12").len(), 1);
    }
}
