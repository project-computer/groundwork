//! Golden cross-platform contract workflow (Milestone 5,
//! `crates/vetcare/storage/tests/contract-tests/workflow.json`): the full clinic journey
//! against the storage engine — actions, projections, backup/restore,
//! and a live sync conflict against a real `vetcare-sync` server.

use serde_json::{Value, json};

use vetcare_storage::engine::Engine;
use vetcare_storage::sync::SyncConfig;

fn clinic_action(engine: &Engine, action: Value) -> Result<Value, vetcare_domain::DomainError> {
    engine.apply_clinic_action(&action)
}

fn pharmacy_action(engine: &Engine, action: Value) -> Result<Value, vetcare_domain::DomainError> {
    engine.apply_pharmacy_action(&action)
}

#[test]
fn golden_workflow_end_to_end() {
    let dir_a = tempfile::tempdir().unwrap();
    let engine_a = Engine::open(dir_a.path()).unwrap();

    // 1. Clinic + patient registration (owner created by phone).
    let created = clinic_action(
        &engine_a,
        json!({
            "type": "clinic.create", "id": "clinic-01",
            "name": "Baan Sathorn Animal Clinic", "timezone": "Asia/Bangkok",
        }),
    )
    .unwrap();
    assert_eq!(created["document"]["clinic"]["id"], "clinic-01");

    let registered = clinic_action(
        &engine_a,
        json!({
            "type": "patient.register",
            "ownerName": "Kanya Thongdee", "ownerPhone": "0812345678",
            "patient": {
                "name": "Mocha", "species": "Dog", "breed": "Thai Ridgeback",
                "sex": "Male", "birthDate": "2021-03-12",
            },
            "year": 2026,
        }),
    )
    .unwrap();
    assert_eq!(registered["result"]["mrn"], "PT-2026-0001");
    let patient_id = registered["result"]["patientId"]
        .as_str()
        .unwrap()
        .to_string();

    let found = engine_a.search_patients("mocha").unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0]["ownerName"], "Kanya Thongdee");

    // 2. Booking, clash rejection, override, lifecycle into a visit.
    let booked = clinic_action(
        &engine_a,
        json!({
            "type": "appointment.book", "patientId": patient_id,
            "startsAt": "2026-12-08T10:00:00+07:00", "durationMin": 30,
            "reason": "Check-up", "vetName": "Dr. Pim",
        }),
    )
    .unwrap();
    let appointment_id = booked["result"]["appointmentId"]
        .as_str()
        .unwrap()
        .to_string();

    let clash = clinic_action(
        &engine_a,
        json!({
            "type": "appointment.book", "patientId": patient_id,
            "startsAt": "2026-12-08T10:15:00+07:00", "durationMin": 30,
            "reason": "Overlap", "vetName": "Dr. Pim",
        }),
    )
    .unwrap_err();
    assert_eq!(clash.code(), "appointment_clash");

    clinic_action(
        &engine_a,
        json!({
            "type": "appointment.book", "patientId": patient_id,
            "startsAt": "2026-12-08T10:15:00+07:00", "durationMin": 30,
            "reason": "Overlap override", "vetName": "Dr. Pim", "allowClash": true,
        }),
    )
    .unwrap();

    clinic_action(
        &engine_a,
        json!({
            "type": "appointment.transition", "appointmentId": appointment_id, "to": "checked_in",
        }),
    )
    .unwrap();
    let started = clinic_action(
        &engine_a,
        json!({
            "type": "appointment.transition", "appointmentId": appointment_id, "to": "in_consult",
        }),
    )
    .unwrap();
    let visit_id = started["result"]["visitId"].as_str().unwrap().to_string();

    clinic_action(
        &engine_a,
        json!({
            "type": "visit.update", "visitId": visit_id,
            "patch": {
                "cc": "Lethargy",
                "pe": { "weightKg": "18.5", "tempC": "38.9", "heartRate": "110", "respRate": "24", "notes": "Bright" },
                "assessment": {
                    "notes": "Monitor",
                    "diagnoses": [{ "id": "d-1", "text": "Gastritis", "status": "provisional" }],
                },
            },
        }),
    )
    .unwrap();

    // Attachment bytes through the store, record through the action.
    let saved_key = engine_a
        .save_photo("att-1", "data:image/jpeg;base64,aGVsbG8=")
        .unwrap();
    clinic_action(
        &engine_a,
        json!({
            "type": "attachment.add",
            "attachment": {
                "id": "att-1", "patientId": patient_id, "kind": "photo",
                "caption": "Teeth", "mime": "image/jpeg", "bytes": 5,
                "storage": "local-file", "storageKey": saved_key,
                "contentHash": "abc123", "createdAt": "2026-12-08T10:20:00+07:00",
            },
        }),
    )
    .unwrap();

    let record = engine_a.patient_medical_record(&patient_id).unwrap();
    assert_eq!(record["visits"].as_array().unwrap().len(), 1);
    assert_eq!(record["visits"][0]["cc"], "Lethargy");
    assert_eq!(record["attachments"].as_array().unwrap().len(), 1);

    // 3. Pharmacy: product, receive (FEFO), dispense, guards.
    pharmacy_action(
        &engine_a,
        json!({
            "type": "pharmacy.create", "id": "ph-1",
            "name": "Baan Sathorn Pharmacy", "timezone": "Asia/Bangkok",
        }),
    )
    .unwrap();
    let product = pharmacy_action(
        &engine_a,
        json!({
            "type": "product.create",
            "product": {
                "name": "Amoxicillin", "sku": "AMX-250", "unit": "tablet",
                "purchasePriceMinor": 500, "sellingPriceMinor": 900,
            },
        }),
    )
    .unwrap();
    let product_id = product["result"]["productId"].as_str().unwrap().to_string();

    let received = pharmacy_action(
        &engine_a,
        json!({
            "type": "purchase.receive", "supplierName": "VetSupply",
            "invoiceNumber": "INV-1",
            "lines": [
                { "productId": product_id, "batchNumber": "L2", "expiryDate": "2027-06", "quantity": 10.0, "unitCostMinor": 500 },
                { "productId": product_id, "batchNumber": "L1", "expiryDate": "2027-01", "quantity": 5.0, "unitCostMinor": 500 },
            ],
        }),
    )
    .unwrap();
    // Purchases carry the totals/line ids the web UI renders.
    assert_eq!(received["document"]["purchases"][0]["totalMinor"], 7500);
    assert!(received["document"]["purchases"][0]["lines"][0]["id"].is_string());
    assert_eq!(received["result"]["batchIds"].as_array().unwrap().len(), 2);
    let early_batch_id = {
        let doc = engine_a.load_pharmacy_document().unwrap().unwrap();
        doc["batches"]
            .as_array()
            .unwrap()
            .iter()
            .find(|b| b["batchNumber"] == "L1")
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string()
    };

    let dispensed = pharmacy_action(
        &engine_a,
        json!({
            "type": "sale.dispense", "productId": product_id,
            "quantity": 7.0, "kind": "dispensing",
        }),
    )
    .unwrap();
    let allocations = dispensed["result"]["allocations"].as_array().unwrap();
    assert_eq!(allocations[0]["batchId"], early_batch_id);
    assert_eq!(allocations[0]["quantity"], 5.0);

    let oversell = pharmacy_action(
        &engine_a,
        json!({ "type": "sale.dispense", "productId": product_id, "quantity": 99.0 }),
    )
    .unwrap_err();
    assert_eq!(oversell.code(), "insufficient_stock");

    let bad_adjust = pharmacy_action(
        &engine_a,
        json!({ "type": "stock.adjust", "batchId": early_batch_id, "delta": -1.0, "reason": "recount" }),
    )
    .unwrap_err();
    assert_eq!(bad_adjust.code(), "insufficient_stock");

    let overview = engine_a.pharmacy_overview().unwrap();
    assert_eq!(overview[0]["stock"], 8.0);
    assert_eq!(overview[0]["lowStock"], false);

    // 4. Backup from A restores into a fresh engine B.
    let clinic_doc = engine_a.load_clinic_document().unwrap().unwrap();
    let backup_path = dir_a.path().join("backup.zip");
    engine_a.backup_create(&clinic_doc, &backup_path).unwrap();

    let dir_b = tempfile::tempdir().unwrap();
    let engine_b = Engine::open(dir_b.path()).unwrap();
    engine_b.backup_restore(&backup_path).unwrap();
    let restored = engine_b.search_patients("").unwrap();
    assert_eq!(restored.len(), 1);
    assert_eq!(restored[0]["mrn"], "PT-2026-0001");
    // The backup also carried A's pharmacy document (stock and sales history).
    let restored_pharmacy = engine_b.load_pharmacy_document().unwrap().unwrap();
    assert_eq!(restored_pharmacy["products"][0]["sku"], "AMX-250");
    assert_eq!(restored_pharmacy["batches"].as_array().unwrap().len(), 2);
    assert_eq!(engine_b.pharmacy_overview().unwrap()[0]["stock"], 8.0);

    // 5. Sync against a real spawned server: push, pull, diverge, conflict, force.
    let server_dir = tempfile::tempdir().unwrap();
    let base_url = spawn_sync_server(server_dir.path());

    let config_a = SyncConfig {
        base_url: base_url.clone(),
        token: "contract-token".to_string(),
        clinic_id: "clinic-01".to_string(),
        device_id: "dev-a".to_string(),
        device_name: "Contract A".to_string(),
    };
    engine_a.sync_configure(config_a.clone()).unwrap();
    engine_a.sync_register().unwrap();
    let pushed = engine_a.sync_push().unwrap();
    assert_eq!(pushed["version"], 1);

    let config_b = SyncConfig {
        device_id: "dev-b".to_string(),
        ..config_a.clone()
    };
    engine_b.sync_configure(config_b).unwrap();
    let pulled = engine_b.sync_pull(false).unwrap();
    assert_eq!(pulled["applied"], true);
    assert_eq!(pulled["version"], 1);

    // A moves ahead; B diverges locally; B's pull must conflict.
    clinic_action(
        &engine_a,
        json!({
            "type": "patient.register",
            "ownerName": "Somchai", "ownerPhone": "082",
            "patient": { "name": "Milo", "species": "Cat", "breed": "", "sex": "Female", "birthDate": "" },
            "year": 2026,
        }),
    )
    .unwrap();
    engine_a.sync_push().unwrap();

    clinic_action(
        &engine_b,
        json!({
            "type": "patient.register",
            "ownerName": "LocalOnly", "ownerPhone": "083",
            "patient": { "name": "LocalPet", "species": "Dog", "breed": "", "sex": "Male", "birthDate": "" },
            "year": 2026,
        }),
    )
    .unwrap();
    let conflict = engine_b.sync_pull(false).unwrap_err();
    assert_eq!(conflict.code(), "sync_conflict", "{conflict}");

    let forced = engine_b.sync_pull(true).unwrap();
    assert_eq!(forced["applied"], true);
    let after = engine_b.search_patients("").unwrap();
    let names: Vec<&str> = after.iter().filter_map(|p| p["name"].as_str()).collect();
    assert!(
        names.contains(&"Milo"),
        "forced pull carries the remote patient: {names:?}"
    );
    assert!(
        !names.contains(&"LocalPet"),
        "forced pull discards the diverged local edit: {names:?}"
    );
}

#[test]
fn concurrent_registrations_all_land() {
    // BUG-02 regression: 8 threads share one engine and register distinct
    // patients at once. The serialized load→apply→save cycle must keep
    // all 8, with distinct MRNs — never last-save-wins.
    use std::collections::HashSet;
    use std::sync::{Arc, Barrier};

    let dir = tempfile::tempdir().unwrap();
    let engine = Arc::new(Engine::open(dir.path()).unwrap());
    clinic_action(
        &engine,
        json!({
            "type": "clinic.create", "id": "clinic-01",
            "name": "Baan Sathorn Animal Clinic", "timezone": "Asia/Bangkok",
        }),
    )
    .unwrap();

    let barrier = Arc::new(Barrier::new(8));
    let mut handles = Vec::new();
    for index in 0..8 {
        let engine = Arc::clone(&engine);
        let barrier = Arc::clone(&barrier);
        handles.push(std::thread::spawn(move || {
            barrier.wait();
            clinic_action(
                &engine,
                json!({
                    "type": "patient.register",
                    "ownerName": format!("Owner {index}"),
                    "ownerPhone": format!("080000000{index}"),
                    "patient": {
                        "name": format!("Pet {index}"), "species": "Dog",
                        "breed": "", "sex": "Male", "birthDate": "",
                    },
                    "year": 2026,
                }),
            )
        }));
    }
    let mut mrns = HashSet::new();
    for handle in handles {
        let registered = handle.join().unwrap().unwrap();
        let mrn = registered["result"]["mrn"].as_str().unwrap().to_string();
        assert!(mrns.insert(mrn.clone()), "duplicate MRN {mrn}");
    }
    assert_eq!(mrns.len(), 8);
    let document = engine.load_clinic_document().unwrap().unwrap();
    assert_eq!(document["patients"].as_array().unwrap().len(), 8);
    let stored: HashSet<&str> = document["patients"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|patient| patient["mrn"].as_str())
        .collect();
    assert_eq!(stored.len(), 8);
}

fn spawn_sync_server(db_dir: &std::path::Path) -> String {
    let store =
        vetcare_sync::store::Store::open(&db_dir.join("contract-sync.db")).expect("store opens");
    let app = vetcare_sync::app(store, Some("contract-token".to_string()), 64 * 1024 * 1024);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("runtime");
    let (tx, rx) = std::sync::mpsc::channel();
    // The server thread outlives the test; the test process exit stops it.
    std::thread::spawn(move || {
        runtime.block_on(async move {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let _ = tx.send(port);
            axum::serve(listener, app).await.unwrap();
        });
    });
    let port = rx.recv().expect("server port");
    format!("http://127.0.0.1:{port}")
}
