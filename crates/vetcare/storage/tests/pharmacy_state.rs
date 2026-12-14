use serde_json::json;
use vetcare_storage::{db, pharmacy};

fn open_temp() -> db::Db {
    let dir = tempfile::tempdir().expect("failed to create temp dir");
    let path = dir.path().join("clinic.db");
    std::mem::forget(dir);
    db::open(&path).expect("init failed")
}

/// contracts/fixtures/pharmacy-document.json is the canonical pharmacy document the TS
/// isPharmacyState guard is pinned to as well.
const FIXTURE_STATE: &str = include_str!("../../../../contracts/fixtures/pharmacy-document.json");

#[test]
fn save_accepts_shared_fixture_document() {
    let database = open_temp();
    let fixture: serde_json::Value = serde_json::from_str(FIXTURE_STATE).expect("fixture parses");
    pharmacy::state_save(&database, &fixture).expect("fixture must save");
    let loaded = pharmacy::state_load(&database).expect("load");
    assert_eq!(loaded["pharmacy"]["name"], fixture["pharmacy"]["name"]);
}

#[test]
fn the_two_documents_are_stored_independently() {
    let database = open_temp();
    let pharmacy_document: serde_json::Value =
        serde_json::from_str(FIXTURE_STATE).expect("fixture parses");
    let clinic_document: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../contracts/fixtures/clinic-document.json"
    ))
    .expect("fixture parses");

    pharmacy::state_save(&database, &pharmacy_document).unwrap();
    vetcare_storage::clinic::state_save(&database, &clinic_document).unwrap();

    // Writing the clinic never touches the pharmacy, and the other way round.
    assert_eq!(
        pharmacy::state_load(&database).unwrap()["pharmacy"]["id"],
        "pharmacy-01"
    );
    assert_eq!(
        vetcare_storage::clinic::state_load(&database).unwrap()["clinic"]["id"],
        "clinic-01"
    );

    let mut changed = pharmacy_document.clone();
    changed["products"] =
        json!([{ "id": "pr-1", "name": "Amoxicillin", "sku": "AMOX-50", "version": 1 }]);
    pharmacy::state_save(&database, &changed).unwrap();
    assert_eq!(
        vetcare_storage::clinic::state_load(&database).unwrap()["clinic"]["id"],
        "clinic-01"
    );
    assert_eq!(
        pharmacy::state_load(&database).unwrap()["products"][0]["sku"],
        "AMOX-50"
    );
}

#[test]
fn save_roundtrips_stock_and_sales() {
    let database = open_temp();
    let mut document: serde_json::Value = serde_json::from_str(FIXTURE_STATE).unwrap();
    document["products"] =
        json!([{ "id": "pr-1", "name": "Amoxicillin 50 mg", "sku": "AMOX-50", "version": 1 }]);
    document["batches"] = json!([{ "id": "b-1", "productId": "pr-1", "batchNumber": "A001", "expiryDate": "2027-06", "receivedAt": "2026-12-08T10:00:00Z", "unitCostMinor": 10000, "version": 1 }]);
    document["stockMovements"] = json!([{ "id": "sm-1", "productId": "pr-1", "batchId": "b-1", "type": "purchase_received", "quantityDelta": 100, "occurredAt": "2026-12-08T10:00:00Z", "sourceType": "purchase", "sourceId": "pu-1", "version": 1 }]);
    document["sales"] = json!([{ "id": "s-1", "number": "SL-2026-0001", "kind": "retail", "lines": [], "discountMinor": 0, "totalMinor": 0, "status": "paid", "payments": [], "createdAt": "2026-12-08T10:00:00Z", "version": 1 }]);

    pharmacy::state_save(&database, &document).unwrap();
    let loaded = pharmacy::state_load(&database).unwrap();
    assert_eq!(loaded["stockMovements"][0]["quantityDelta"], 100);
    assert_eq!(loaded["sales"][0]["number"], "SL-2026-0001");
}

#[test]
fn save_rejects_a_document_missing_a_collection() {
    let database = open_temp();
    let mut document: serde_json::Value = serde_json::from_str(FIXTURE_STATE).unwrap();
    document.as_object_mut().unwrap().remove("stockMovements");
    assert!(pharmacy::state_save(&database, &document).is_err());
    assert!(pharmacy::state_load(&database).unwrap().is_null());
}

#[test]
fn save_rejects_non_array_collection_and_missing_identity() {
    let database = open_temp();
    let mut document: serde_json::Value = serde_json::from_str(FIXTURE_STATE).unwrap();
    document["sales"] = json!("nope");
    assert!(pharmacy::state_save(&database, &document).is_err());

    let mut document: serde_json::Value = serde_json::from_str(FIXTURE_STATE).unwrap();
    document.as_object_mut().unwrap().remove("pharmacy");
    assert!(pharmacy::state_save(&database, &document).is_err());
}

#[test]
fn every_fixture_collection_is_required() {
    let database = open_temp();
    let fixture: serde_json::Value = serde_json::from_str(FIXTURE_STATE).unwrap();
    for key in pharmacy::collections() {
        let mut document = fixture.clone();
        document.as_object_mut().unwrap().remove(key);
        assert!(
            pharmacy::state_save(&database, &document).is_err(),
            "state.{key} must be required"
        );
    }
}
