use serde_json::json;
use vet_clinic_lib::{clinic, db, photos};

fn open_temp() -> db::Db {
    let dir = tempfile::tempdir().expect("failed to create temp dir");
    let path = dir.path().join("clinic.db");
    std::mem::forget(dir);
    db::open(&path).expect("init failed")
}

fn sample_state() -> serde_json::Value {
    json!({
        "clinic": { "id": "clinic-01", "name": "Baan Sathorn Animal Clinic", "timezone": "Asia/Bangkok", "currency": "THB", "setupComplete": true },
        "owners": [ { "id": "o-1", "name": "Kanya Thongdee", "phone": "081", "email": "k@example.com", "version": 1 } ],
        "patients": [ { "id": "p-1", "ownerId": "o-1", "mrn": "PT-2026-0001", "name": "Moo Daeng", "species": "Dog", "breed": "Thai Ridgeback", "sex": "Male", "birthDate": "2021-03-12", "allergies": [], "medicalAlerts": [], "version": 1 } ],
        "appointments": [
            { "id": "a-1", "patientId": "p-1", "startsAt": "2026-12-08T10:00:00+07:00", "durationMin": 30, "reason": "Check-up", "vetName": "Dr. Pim", "status": "booked", "version": 1 }
        ],
        "visits": [
            { "id": "v-1", "patientId": "p-1", "openedAt": "2026-12-07T09:00:00Z",
              "cc": "Vomiting", "hx": "", "pe": { "weightKg": "12", "tempC": "", "heartRate": "", "respRate": "", "notes": "" },
              "assessment": { "notes": "", "diagnoses": [] }, "tx": { "items": [] }, "rx": { "items": [] }, "plan": { "text": "" }, "version": 1 }
        ],
        "attachments": [],
        "products": [
            { "id": "pr-1", "name": "Amoxicillin 50 mg", "sku": "AMOX-50", "category": "medicine", "type": "medicine", "regulatory": "veterinary_medicine", "unit": "box", "purchasePriceMinor": 12000, "sellingPriceMinor": 18000, "trackBatches": true, "trackExpiry": true, "minimumStock": 5, "version": 1 }
        ],
        "suppliers": [ { "id": "s-1", "name": "Vet Supply Co", "version": 1 } ],
        "purchases": [],
        "batches": [ { "id": "b-1", "productId": "pr-1", "batchNumber": "A001", "expiryDate": "2027-06", "receivedAt": "2026-12-07T10:00:00Z", "unitCostMinor": 10000, "version": 1 } ],
        "stockMovements": [ { "id": "sm-1", "productId": "pr-1", "batchId": "b-1", "type": "purchase_received", "quantityDelta": 100, "occurredAt": "2026-12-07T10:00:00Z", "sourceType": "purchase", "sourceId": "pu-1", "version": 1 } ],
        "dispensings": [],
        "sales": [],
        "refunds": [],
        "audit": []
    })
}

/// fixtures/clinic-document.json is the canonical document the TS
/// isClinicState guard is pinned to as well.
const FIXTURE_STATE: &str = include_str!("../../../../fixtures/clinic-document.json");

#[test]
fn save_accepts_shared_fixture_document() {
    let database = open_temp();
    let fixture: serde_json::Value = serde_json::from_str(FIXTURE_STATE).expect("fixture parses");
    clinic::state_save(&database, &fixture).expect("fixture must save");
    let loaded = clinic::state_load(&database).expect("load");
    assert_eq!(loaded["clinic"]["name"], fixture["clinic"]["name"]);
}

#[test]
fn save_roundtrips_visits_with_sections() {
    let database = open_temp();
    clinic::state_save(&database, &sample_state()).unwrap();
    let loaded = clinic::state_load(&database).unwrap();
    assert_eq!(loaded["visits"].as_array().map(Vec::len), Some(1));
    assert_eq!(loaded["visits"][0]["cc"], "Vomiting");
    assert_eq!(loaded["visits"][0]["pe"]["weightKg"], "12");
}

#[test]
fn save_roundtrips_pharmacy_stock() {
    let database = open_temp();
    clinic::state_save(&database, &sample_state()).unwrap();
    let loaded = clinic::state_load(&database).unwrap();
    assert_eq!(loaded["products"][0]["sku"], "AMOX-50");
    assert_eq!(loaded["batches"][0]["batchNumber"], "A001");
    assert_eq!(loaded["stockMovements"][0]["quantityDelta"], 100);
}

#[test]
fn save_replaces_previous_document() {
    let database = open_temp();
    clinic::state_save(&database, &sample_state()).unwrap();

    let mut next = sample_state();
    next["visits"].as_array_mut().unwrap().clear();
    clinic::state_save(&database, &next).unwrap();

    let loaded = clinic::state_load(&database).unwrap();
    assert_eq!(
        loaded["visits"].as_array().map(Vec::len),
        Some(0),
        "save must replace, not append"
    );
    assert_eq!(loaded["patients"].as_array().map(Vec::len), Some(1));
}

#[test]
fn save_rejects_document_missing_collections() {
    let database = open_temp();
    let err = clinic::state_save(&database, &json!({ "clinic": {}, "patients": [] }));
    assert!(
        err.is_err(),
        "state without core collections must be rejected"
    );
    assert!(
        clinic::state_load(&database).unwrap().is_null(),
        "rejected writes must not persist"
    );
}

#[test]
fn save_rejects_non_array_collection() {
    let database = open_temp();
    let mut bad = sample_state();
    bad["visits"] = json!("nope");
    let err = clinic::state_save(&database, &bad);
    assert!(err.is_err(), "non-array collection must be rejected");
}

#[test]
fn save_rejects_missing_clinic() {
    let database = open_temp();
    let mut bad = sample_state();
    bad.as_object_mut().unwrap().remove("clinic");
    assert!(clinic::state_save(&database, &bad).is_err());
}

#[test]
fn migrations_apply_through_version_6() {
    let database = open_temp();
    let conn = database.conn.lock().unwrap();
    assert_eq!(db::applied_versions(&conn).unwrap(), vec![1, 2, 3, 5, 6]);
}

/// The validator derives its list from the fixture itself, so this pin holds
/// in both directions: every collection the fixture carries must be required
/// (by name), and a document missing one can never save.
#[test]
fn validate_state_requires_every_collection_the_fixture_carries() {
    let fixture: serde_json::Value = serde_json::from_str(FIXTURE_STATE).expect("fixture parses");
    let keys: Vec<String> = fixture
        .as_object()
        .expect("fixture is an object")
        .iter()
        .filter(|(_, collection)| collection.is_array())
        .map(|(key, _)| key.clone())
        .collect();
    assert!(!keys.is_empty(), "the fixture must carry collections");

    for key in keys {
        let mut document = fixture.clone();
        document.as_object_mut().unwrap().remove(&key);
        let error = clinic::validate_state(&document)
            .expect_err("a document missing a collection must be refused");
        assert!(
            error.contains(&key),
            "missing {key} must be named in the refusal: {error}"
        );
    }
}

#[test]
fn migration_6_leaves_only_the_document_store() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("clinic.db");
    let database = db::open(&path).unwrap();
    let conn = database.conn.lock().unwrap();
    let tables: Vec<String> = {
        let mut stmt = conn
            .prepare(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
            )
            .unwrap();
        stmt.query_map([], |row| row.get(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    };
    let mut tables = tables;
    tables.sort();
    assert_eq!(tables, vec!["clinic_state", "schema_migrations"]);
}

#[test]
fn re_run_is_idempotent() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("clinic.db");
    drop(db::open(&path).unwrap());
    let second = db::open(&path).unwrap();
    let conn = second.conn.lock().unwrap();
    assert_eq!(db::applied_versions(&conn).unwrap(), vec![1, 2, 3, 5, 6]);
}

#[test]
fn photo_roundtrip_through_the_store() {
    let dir = tempfile::tempdir().unwrap();
    let store = photos::init(dir.path()).expect("photo store init");
    let key = photos::save(&store, "att-1", "data:image/jpeg;base64,SGVsbG8=").expect("save");
    assert_eq!(key, "att-1.jpg");
    let url = photos::load(&store, &key).expect("load");
    assert!(url.starts_with("data:image/jpeg;base64,"));
    photos::delete(&store, &key).expect("delete");
    assert!(photos::load(&store, &key).is_err());
}
