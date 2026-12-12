//! Clinic actions applied by the core (ADR-0034 follow-up): intent in,
//! new document out. The native shells send an action instead of
//! hand-building records, so patient registration / appointment booking
//! and lifecycle rules exist exactly once (`vetcare-domain`), and the
//! storage engine applies + saves atomically (see
//! `vetcare_storage::engine::Engine::apply_clinic_action`). Errors are
//! `"<code>: <message>"` strings the FFI layer maps to stable codes.
//!
//! Supported actions (JSON):
//! - `patient.register` {ownerName, ownerPhone, ownerEmail?, ownerAddress?,
//!   patient:{name,species,breed,sex,birthDate,weightKg?,microchip?}, year?}
//!   → `{patientId, ownerId, mrn}` (owner found by phone or created)
//! - `appointment.book` {patientId, startsAt, durationMin?, reason,
//!   vetName, allowClash?} → `{appointmentId}` (`appointment_clash` error)
//! - `appointment.transition` {appointmentId, to} → `{appointmentId, visitId?}`
//! - `appointment.walkIn` {patientId, reason} → `{appointmentId}` (checked_in)
//! - `visit.start` {patientId, appointmentId?} → `{visitId}`

use serde_json::{json, Value};

fn str_field<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn push_audit(
    document: &mut Value,
    now: &str,
    action: &str,
    entity_type: &str,
    entity_id: &str,
    summary: &str,
) {
    let mut events = document["audit"].as_array().cloned().unwrap_or_default();
    events.insert(
        0,
        json!({
            "id": uuid::Uuid::new_v4().to_string(),
            "action": action,
            "entityType": entity_type,
            "entityId": entity_id,
            "summary": summary,
            "occurredAt": now,
            "version": 1,
        }),
    );
    document["audit"] = json!(events);
}

fn year_of(action: &Value, now: &str) -> i32 {
    action
        .get("year")
        .and_then(Value::as_i64)
        .map(|year| year as i32)
        .filter(|year| *year > 0)
        .unwrap_or_else(|| now.get(..4).and_then(|y| y.parse().ok()).unwrap_or(2026))
}

/// Applies one clinic action to `document`, returning
/// `{document: <new document>, result: {...}}`.
pub fn apply_clinic_action(document: &Value, action: &Value, now: &str) -> Result<Value, String> {
    crate::validate_clinic_document(document)?;
    let mut doc = document.clone();
    let action_type = str_field(action, "type");
    let result: Value = match action_type {
        "patient.register" => {
            let patient_in = action
                .get("patient")
                .ok_or_else(|| "invalid_request: patient is required".to_string())?;
            let name = str_field(patient_in, "name").trim();
            if name.is_empty() {
                return Err("invalid_request: patient.name is required".to_string());
            }
            let phone = str_field(action, "ownerPhone").trim();
            if phone.is_empty() {
                return Err("invalid_request: ownerPhone is required".to_string());
            }
            let owner_name = str_field(action, "ownerName").trim();
            let mut owners = doc["owners"].as_array().cloned().unwrap_or_default();
            let owner_id = match owners
                .iter()
                .find(|owner| owner.get("phone").and_then(Value::as_str) == Some(phone))
            {
                Some(existing) => existing["id"].as_str().unwrap_or_default().to_string(),
                None => {
                    let id = uuid::Uuid::new_v4().to_string();
                    let mut created = json!({
                        "id": id,
                        "name": owner_name,
                        "phone": phone,
                        "version": 1,
                    });
                    if !str_field(action, "ownerEmail").is_empty() {
                        created["email"] = json!(str_field(action, "ownerEmail"));
                    }
                    if !str_field(action, "ownerAddress").is_empty() {
                        created["address"] = json!(str_field(action, "ownerAddress"));
                    }
                    owners.push(created);
                    id
                }
            };
            doc["owners"] = json!(owners);
            let year = year_of(action, now);
            let mut patients = doc["patients"].as_array().cloned().unwrap_or_default();
            let mrn = crate::next_mrn(
                patients
                    .iter()
                    .filter_map(|p| p.get("mrn").and_then(Value::as_str)),
                year,
            );
            let patient_id = uuid::Uuid::new_v4().to_string();
            let mut patient = json!({
                "id": patient_id,
                "ownerId": owner_id,
                "mrn": mrn,
                "name": name,
                "species": str_field(patient_in, "species"),
                "breed": str_field(patient_in, "breed"),
                "sex": str_field(patient_in, "sex"),
                "birthDate": str_field(patient_in, "birthDate"),
                "allergies": [],
                "medicalAlerts": [],
                "version": 1,
            });
            if !str_field(patient_in, "weightKg").is_empty() {
                patient["weightKg"] = json!(str_field(patient_in, "weightKg"));
            }
            if !str_field(patient_in, "microchip").is_empty() {
                patient["microchip"] = json!(str_field(patient_in, "microchip"));
            }
            patients.push(patient);
            doc["patients"] = json!(patients);
            push_audit(
                &mut doc,
                now,
                "patient.create",
                "Patient",
                &patient_id,
                &format!("Registered patient {name} ({mrn})."),
            );
            json!({ "patientId": patient_id, "ownerId": owner_id, "mrn": mrn })
        }
        "appointment.book" => {
            let patient_id = str_field(action, "patientId");
            let exists = doc["patients"]
                .as_array()
                .map(|patients| {
                    patients
                        .iter()
                        .any(|p| p.get("id").and_then(Value::as_str) == Some(patient_id))
                })
                .unwrap_or(false);
            if !exists {
                return Err(format!("not_found: patient {patient_id} does not exist"));
            }
            let starts_at = str_field(action, "startsAt");
            let duration = action
                .get("durationMin")
                .and_then(Value::as_i64)
                .unwrap_or(30);
            let vet_name = str_field(action, "vetName");
            let allow_clash = action
                .get("allowClash")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            if !allow_clash
                && crate::has_appointment_clash(&doc, vet_name, starts_at, duration, None)?
            {
                return Err(format!(
                    "appointment_clash: {vet_name} is already booked at {starts_at}"
                ));
            }
            let appointment_id = uuid::Uuid::new_v4().to_string();
            let mut appointments = doc["appointments"].as_array().cloned().unwrap_or_default();
            appointments.push(json!({
                "id": appointment_id,
                "patientId": patient_id,
                "startsAt": starts_at,
                "durationMin": duration,
                "reason": str_field(action, "reason"),
                "vetName": vet_name,
                "status": "booked",
                "version": 1,
            }));
            doc["appointments"] = json!(appointments);
            push_audit(
                &mut doc,
                now,
                "appointment.book",
                "Appointment",
                &appointment_id,
                "Booked appointment",
            );
            json!({ "appointmentId": appointment_id })
        }
        "appointment.transition" => {
            let appointment_id = str_field(action, "appointmentId").to_string();
            let to = str_field(action, "to").to_string();
            let mut appointments = doc["appointments"].as_array().cloned().unwrap_or_default();
            let Some(slot) = appointments
                .iter_mut()
                .find(|a| a.get("id").and_then(Value::as_str) == Some(appointment_id.as_str()))
            else {
                return Err(format!(
                    "not_found: appointment {appointment_id} does not exist"
                ));
            };
            let from = slot
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            if !crate::can_transition_appointment(&from, &to) {
                return Err(format!(
                    "invalid_transition: cannot move an appointment from {from} to {to}"
                ));
            }
            slot["status"] = json!(to);
            slot["version"] = json!(slot.get("version").and_then(Value::as_i64).unwrap_or(1) + 1);
            let patient_id = slot
                .get("patientId")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            doc["appointments"] = json!(appointments);
            let mut result = json!({ "appointmentId": appointment_id });
            if to == "in_consult" {
                let visit_id = uuid::Uuid::new_v4().to_string();
                let mut visit = crate::blank_visit(&visit_id, &patient_id, now);
                visit["appointmentId"] = json!(appointment_id);
                let mut visits = doc["visits"].as_array().cloned().unwrap_or_default();
                visits.push(visit);
                doc["visits"] = json!(visits);
                result["visitId"] = json!(visit_id);
            }
            push_audit(
                &mut doc,
                now,
                "appointment.status",
                "Appointment",
                &appointment_id,
                &format!("Appointment → {to}"),
            );
            result
        }
        "appointment.walkIn" => {
            let patient_id = str_field(action, "patientId");
            let exists = doc["patients"]
                .as_array()
                .map(|patients| {
                    patients
                        .iter()
                        .any(|p| p.get("id").and_then(Value::as_str) == Some(patient_id))
                })
                .unwrap_or(false);
            if !exists {
                return Err(format!("not_found: patient {patient_id} does not exist"));
            }
            let appointment_id = uuid::Uuid::new_v4().to_string();
            let mut appointments = doc["appointments"].as_array().cloned().unwrap_or_default();
            appointments.push(json!({
                "id": appointment_id,
                "patientId": patient_id,
                "startsAt": now,
                "durationMin": 0,
                "reason": str_field(action, "reason"),
                "vetName": "",
                "status": "checked_in",
                "version": 1,
            }));
            doc["appointments"] = json!(appointments);
            push_audit(
                &mut doc,
                now,
                "appointment.walk_in",
                "Appointment",
                &appointment_id,
                "Walk-in checked in",
            );
            json!({ "appointmentId": appointment_id })
        }
        "visit.start" => {
            let patient_id = str_field(action, "patientId");
            let exists = doc["patients"]
                .as_array()
                .map(|patients| {
                    patients
                        .iter()
                        .any(|p| p.get("id").and_then(Value::as_str) == Some(patient_id))
                })
                .unwrap_or(false);
            if !exists {
                return Err(format!("not_found: patient {patient_id} does not exist"));
            }
            let visit_id = uuid::Uuid::new_v4().to_string();
            let mut visit = crate::blank_visit(&visit_id, patient_id, now);
            let appointment_id = str_field(action, "appointmentId");
            if !appointment_id.is_empty() {
                visit["appointmentId"] = json!(appointment_id);
            }
            let mut visits = doc["visits"].as_array().cloned().unwrap_or_default();
            visits.push(visit);
            doc["visits"] = json!(visits);
            push_audit(
                &mut doc,
                now,
                "visit.start",
                "Visit",
                &visit_id,
                "Started visit",
            );
            json!({ "visitId": visit_id })
        }
        other => return Err(format!("unknown_action: {other}")),
    };
    crate::validate_clinic_document(&doc)?;
    Ok(json!({ "document": doc, "result": result }))
}

/// Pharmacy actions (same intent-in/document-out shape):
/// - `product.create` {product:{name,sku,unit,purchasePriceMinor,
///   sellingPriceMinor,category?,type?,regulatory?,minimumStock?}}
///   → `{productId}`
/// - `purchase.receive` {supplierName?, invoiceNumber?,
///   lines:[{productId,batchNumber,expiryDate?,quantity,unitCostMinor}]}}
///   → `{purchaseId, batchIds}` (supplier found by name or created)
/// - `stock.adjust` {batchId, delta, reason?} → `{movementId}`
///   (refuses to drive a batch below zero)
/// - `sale.dispense` {productId, quantity, kind:"sale"|"dispensing"}
///   → `{sourceId, allocations}` (FEFO via `allocate_fefo`)
pub fn apply_pharmacy_action(document: &Value, action: &Value, now: &str) -> Result<Value, String> {
    crate::validate_pharmacy_document(document)?;
    let mut doc = document.clone();
    let action_type = str_field(action, "type");
    let result: Value = match action_type {
        "product.create" => {
            let product_in = action
                .get("product")
                .ok_or_else(|| "invalid_request: product is required".to_string())?;
            if str_field(product_in, "name").trim().is_empty() {
                return Err("invalid_request: product.name is required".to_string());
            }
            let product_id = uuid::Uuid::new_v4().to_string();
            let category = str_field(product_in, "category");
            let category = if category.is_empty() {
                "general_retail"
            } else {
                category
            };
            let product_type = str_field(product_in, "type");
            let product_type = if product_type.is_empty() {
                "retail"
            } else {
                product_type
            };
            let regulatory = str_field(product_in, "regulatory");
            let regulatory = if regulatory.is_empty() {
                "unclassified"
            } else {
                regulatory
            };
            let mut products = doc["products"].as_array().cloned().unwrap_or_default();
            products.push(json!({
                "id": product_id,
                "name": str_field(product_in, "name").trim(),
                "sku": str_field(product_in, "sku").trim(),
                "category": category,
                "type": product_type,
                "regulatory": regulatory,
                "unit": str_field(product_in, "unit").trim(),
                "purchasePriceMinor": product_in.get("purchasePriceMinor").and_then(Value::as_i64).unwrap_or(0),
                "sellingPriceMinor": product_in.get("sellingPriceMinor").and_then(Value::as_i64).unwrap_or(0),
                "trackBatches": true,
                "trackExpiry": true,
                "minimumStock": product_in.get("minimumStock").and_then(Value::as_i64).unwrap_or(0),
                "version": 1,
            }));
            doc["products"] = json!(products);
            push_audit(
                &mut doc,
                now,
                "product.create",
                "Product",
                &product_id,
                "Added product",
            );
            json!({ "productId": product_id })
        }
        "purchase.receive" => {
            let lines = action
                .get("lines")
                .and_then(Value::as_array)
                .ok_or_else(|| "invalid_request: lines is required".to_string())?;
            if lines.is_empty() {
                return Err("invalid_request: purchase needs at least one line".to_string());
            }
            // Validate products/quantities before mutating anything.
            for line in lines {
                let product_id = str_field(line, "productId");
                let exists = doc["products"]
                    .as_array()
                    .map(|products| {
                        products
                            .iter()
                            .any(|p| p.get("id").and_then(Value::as_str) == Some(product_id))
                    })
                    .unwrap_or(false);
                if !exists {
                    return Err(format!("not_found: product {product_id} does not exist"));
                }
                let quantity = line.get("quantity").and_then(Value::as_f64).unwrap_or(0.0);
                if quantity <= 0.0 {
                    return Err("invalid_request: line quantity must be positive".to_string());
                }
            }
            let supplier_name = str_field(action, "supplierName").trim();
            let supplier_id = if supplier_name.is_empty() {
                str_field(action, "supplierId").to_string()
            } else {
                let mut suppliers = doc["suppliers"].as_array().cloned().unwrap_or_default();
                match suppliers
                    .iter()
                    .find(|s| s.get("name").and_then(Value::as_str) == Some(supplier_name))
                {
                    Some(existing) => existing["id"].as_str().unwrap_or_default().to_string(),
                    None => {
                        let id = uuid::Uuid::new_v4().to_string();
                        suppliers.push(json!({ "id": id, "name": supplier_name, "version": 1 }));
                        doc["suppliers"] = json!(suppliers);
                        id
                    }
                }
            };
            let purchase_id = uuid::Uuid::new_v4().to_string();
            let mut batches = doc["batches"].as_array().cloned().unwrap_or_default();
            let mut movements = doc["stockMovements"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            let mut purchase_lines: Vec<Value> = Vec::new();
            let mut batch_ids: Vec<Value> = Vec::new();
            for line in lines {
                let batch_id = uuid::Uuid::new_v4().to_string();
                let product_id = str_field(line, "productId");
                let quantity = line.get("quantity").and_then(Value::as_f64).unwrap_or(0.0);
                let unit_cost = line
                    .get("unitCostMinor")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                let mut batch = json!({
                    "id": batch_id,
                    "productId": product_id,
                    "batchNumber": str_field(line, "batchNumber").trim(),
                    "receivedAt": now,
                    "unitCostMinor": unit_cost,
                    "purchaseId": purchase_id,
                    "version": 1,
                });
                if !str_field(line, "expiryDate").is_empty() {
                    batch["expiryDate"] = json!(str_field(line, "expiryDate").trim());
                }
                batches.push(batch);
                movements.push(json!({
                    "id": uuid::Uuid::new_v4().to_string(),
                    "productId": product_id,
                    "batchId": batch_id,
                    "type": "purchase_received",
                    "quantityDelta": quantity,
                    "occurredAt": now,
                    "sourceType": "purchase",
                    "sourceId": purchase_id,
                    "version": 1,
                }));
                purchase_lines.push(json!({
                    "productId": product_id,
                    "batchId": batch_id,
                    "quantity": quantity,
                    "unitCostMinor": unit_cost,
                }));
                batch_ids.push(json!(batch_id));
            }
            doc["batches"] = json!(batches);
            doc["stockMovements"] = json!(movements);
            let mut purchases = doc["purchases"].as_array().cloned().unwrap_or_default();
            purchases.push(json!({
                "id": purchase_id,
                "supplierId": supplier_id,
                "invoiceNumber": str_field(action, "invoiceNumber"),
                "receivedAt": now,
                "lines": purchase_lines,
                "version": 1,
            }));
            doc["purchases"] = json!(purchases);
            push_audit(
                &mut doc,
                now,
                "purchase.receive",
                "Purchase",
                &purchase_id,
                "Received stock",
            );
            json!({ "purchaseId": purchase_id, "batchIds": batch_ids })
        }
        "stock.adjust" => {
            let batch_id = str_field(action, "batchId");
            let exists = doc["batches"]
                .as_array()
                .map(|batches| {
                    batches
                        .iter()
                        .any(|b| b.get("id").and_then(Value::as_str) == Some(batch_id))
                })
                .unwrap_or(false);
            if !exists {
                return Err(format!("not_found: batch {batch_id} does not exist"));
            }
            let delta = action
                .get("delta")
                .and_then(Value::as_f64)
                .ok_or_else(|| "invalid_request: delta is required".to_string())?;
            let current = crate::batch_quantity(&doc, batch_id);
            if current + delta < 0.0 {
                let needed = -delta;
                return Err(format!(
                    "insufficient stock for batch {batch_id}: have {current}, need {needed}"
                ));
            }
            let product_id = doc["batches"]
                .as_array()
                .and_then(|batches| {
                    batches
                        .iter()
                        .find(|b| b.get("id").and_then(Value::as_str) == Some(batch_id))
                })
                .and_then(|b| b.get("productId"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let movement_id = uuid::Uuid::new_v4().to_string();
            let mut movements = doc["stockMovements"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            movements.push(json!({
                "id": movement_id,
                "productId": product_id,
                "batchId": batch_id,
                "type": "stock_count",
                "quantityDelta": delta,
                "occurredAt": now,
                "sourceType": "adjustment",
                "sourceId": movement_id,
                "reason": str_field(action, "reason"),
                "version": 1,
            }));
            doc["stockMovements"] = json!(movements);
            push_audit(
                &mut doc,
                now,
                "stock.adjust",
                "Batch",
                batch_id,
                "Adjusted stock",
            );
            json!({ "movementId": movement_id })
        }
        "sale.dispense" => {
            let product_id = str_field(action, "productId");
            let quantity = action
                .get("quantity")
                .and_then(Value::as_f64)
                .ok_or_else(|| "invalid_request: quantity is required".to_string())?;
            if quantity <= 0.0 {
                return Err("invalid_request: quantity must be positive".to_string());
            }
            let (movement_type, source_type) = match str_field(action, "kind") {
                "dispensing" => ("clinical_dispensing", "dispensing"),
                _ => ("retail_sale", "sale"),
            };
            let allocations = crate::allocate_fefo(&doc, product_id, quantity)?;
            let source_id = uuid::Uuid::new_v4().to_string();
            let mut movements = doc["stockMovements"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            for allocation in &allocations {
                movements.push(json!({
                    "id": uuid::Uuid::new_v4().to_string(),
                    "productId": product_id,
                    "batchId": allocation["batchId"],
                    "type": movement_type,
                    "quantityDelta": -allocation["quantity"].as_f64().unwrap_or(0.0),
                    "occurredAt": now,
                    "sourceType": source_type,
                    "sourceId": source_id,
                    "version": 1,
                }));
            }
            doc["stockMovements"] = json!(movements);
            push_audit(
                &mut doc,
                now,
                "stock.dispense",
                "Product",
                product_id,
                "Sold/dispensed stock",
            );
            json!({ "sourceId": source_id, "allocations": allocations })
        }
        other => return Err(format!("unknown_action: {other}")),
    };
    crate::validate_pharmacy_document(&doc)?;
    Ok(json!({ "document": doc, "result": result }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seeded() -> Value {
        let mut doc = crate::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok");
        doc["clinic"]["setupComplete"] = json!(true);
        doc["owners"] = json!([{ "id": "o-1", "name": "Kanya", "phone": "081", "version": 1 }]);
        doc["patients"] = json!([{
            "id": "p-1", "ownerId": "o-1", "mrn": "PT-2026-0007", "name": "Mocha",
            "species": "Dog", "breed": "", "sex": "Male", "birthDate": "",
            "allergies": [], "medicalAlerts": [], "version": 1
        }]);
        doc["appointments"] = json!([{
            "id": "a-1", "patientId": "p-1", "startsAt": "2026-12-08T10:00:00+07:00",
            "durationMin": 30, "reason": "Check-up", "vetName": "Dr. Pim",
            "status": "booked", "version": 1
        }]);
        doc
    }

    const NOW: &str = "2026-12-12T09:00:00.000Z";

    #[test]
    fn patient_register_finds_owner_by_phone_and_sequences_mrn() {
        let out = apply_clinic_action(
            &seeded(),
            &json!({
                "type": "patient.register",
                "ownerName": "Kanya T",
                "ownerPhone": "081",
                "patient": { "name": "Milo", "species": "Cat", "breed": "x", "sex": "Female", "birthDate": "2024-01-01" },
                "year": 2026,
            }),
            NOW,
        )
        .unwrap();
        assert_eq!(out["result"]["ownerId"], "o-1");
        assert_eq!(out["result"]["mrn"], "PT-2026-0008");
        assert_eq!(out["document"]["owners"].as_array().unwrap().len(), 1);
        assert_eq!(out["document"]["patients"].as_array().unwrap().len(), 2);
        let error = apply_clinic_action(
            &seeded(),
            &json!({ "type": "patient.register", "ownerPhone": "082", "patient": { "name": "" } }),
            NOW,
        )
        .unwrap_err();
        assert!(error.starts_with("invalid_request:"), "{error}");
    }

    #[test]
    fn booking_rejects_clash_unless_allowed() {
        let clash = json!({
            "type": "appointment.book", "patientId": "p-1",
            "startsAt": "2026-12-08T10:15:00+07:00", "durationMin": 30,
            "reason": "x", "vetName": "Dr. Pim",
        });
        let error = apply_clinic_action(&seeded(), &clash, NOW).unwrap_err();
        assert!(error.starts_with("appointment_clash:"), "{error}");
        let mut allowed = clash.clone();
        allowed["allowClash"] = json!(true);
        let out = apply_clinic_action(&seeded(), &allowed, NOW).unwrap();
        assert_eq!(out["document"]["appointments"].as_array().unwrap().len(), 2);
        let missing = apply_clinic_action(
            &seeded(),
            &json!({ "type": "appointment.book", "patientId": "nope", "startsAt": "2026-12-08T12:00:00+07:00", "vetName": "Dr. Pim" }),
            NOW,
        )
        .unwrap_err();
        assert!(missing.starts_with("not_found:"), "{missing}");
    }

    #[test]
    fn transitions_are_guarded_and_start_creates_a_visit() {
        let bad = apply_clinic_action(
            &seeded(),
            &json!({ "type": "appointment.transition", "appointmentId": "a-1", "to": "completed" }),
            NOW,
        )
        .unwrap_err();
        assert!(bad.starts_with("invalid_transition:"), "{bad}");

        let checked = apply_clinic_action(
            &seeded(),
            &json!({ "type": "appointment.transition", "appointmentId": "a-1", "to": "checked_in" }),
            NOW,
        )
        .unwrap();
        let started = apply_clinic_action(
            &checked["document"],
            &json!({ "type": "appointment.transition", "appointmentId": "a-1", "to": "in_consult" }),
            NOW,
        )
        .unwrap();
        assert_eq!(
            started["document"]["appointments"][0]["status"],
            "in_consult"
        );
        assert_eq!(started["document"]["visits"].as_array().unwrap().len(), 1);
        assert_eq!(started["document"]["visits"][0]["appointmentId"], "a-1");
        assert!(started["result"]["visitId"].is_string());

        let walkin = apply_clinic_action(
            &seeded(),
            &json!({ "type": "appointment.walkIn", "patientId": "p-1", "reason": "Fever" }),
            NOW,
        )
        .unwrap();
        let last = walkin["document"]["appointments"]
            .as_array()
            .unwrap()
            .last()
            .unwrap();
        assert_eq!(last["status"], "checked_in");
    }
    fn seeded_pharmacy() -> Value {
        let mut doc = crate::new_pharmacy_document("ph-1", "Baan Sathorn Pharmacy", "Asia/Bangkok");
        doc["pharmacy"]["setupComplete"] = json!(true);
        doc
    }

    const PHARMACY_NOW: &str = "2026-12-12T09:00:00.000Z";

    #[test]
    fn pharmacy_receive_dispense_adjust_flow() {
        // Create a product.
        let created = apply_pharmacy_action(
            &seeded_pharmacy(),
            &json!({
                "type": "product.create",
                "product": {
                    "name": "Amoxicillin", "sku": "AMX-250", "unit": "tablet",
                    "purchasePriceMinor": 500, "sellingPriceMinor": 900,
                },
            }),
            PHARMACY_NOW,
        )
        .unwrap();
        let product_id = created["result"]["productId"].as_str().unwrap().to_string();
        let doc = created["document"].clone();
        assert_eq!(doc["products"][0]["category"], "general_retail");

        // Receive two batches (FEFO order: earlier expiry consumed first).
        let received = apply_pharmacy_action(
            &doc,
            &json!({
                "type": "purchase.receive",
                "supplierName": "VetSupply",
                "lines": [
                    { "productId": product_id, "batchNumber": "L2", "expiryDate": "2027-06", "quantity": 10.0, "unitCostMinor": 500 },
                    { "productId": product_id, "batchNumber": "L1", "expiryDate": "2026-08", "quantity": 5.0, "unitCostMinor": 500 },
                ],
            }),
            PHARMACY_NOW,
        )
        .unwrap();
        let doc = received["document"].clone();
        assert_eq!(doc["batches"].as_array().unwrap().len(), 2);
        assert_eq!(doc["suppliers"].as_array().unwrap().len(), 1);
        let early_batch = doc["batches"]
            .as_array()
            .unwrap()
            .iter()
            .find(|b| b["batchNumber"] == "L1")
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string();

        // Dispense 7: 5 from the early batch, 2 from the late one.
        let dispensed = apply_pharmacy_action(
            &doc,
            &json!({
                "type": "sale.dispense", "productId": product_id,
                "quantity": 7.0, "kind": "dispensing",
            }),
            PHARMACY_NOW,
        )
        .unwrap();
        let allocations = dispensed["result"]["allocations"].as_array().unwrap();
        assert_eq!(allocations.len(), 2);
        assert_eq!(allocations[0]["batchId"], early_batch);
        assert_eq!(allocations[0]["quantity"], 5.0);
        let doc = dispensed["document"].clone();
        assert_eq!(crate::batch_quantity(&doc, &early_batch), 0.0);

        // Overselling is refused by the FEFO guard.
        let short = apply_pharmacy_action(
            &doc,
            &json!({
                "type": "sale.dispense", "productId": product_id, "quantity": 99.0,
            }),
            PHARMACY_NOW,
        )
        .unwrap_err();
        assert!(short.starts_with("insufficient stock"), "{short}");

        // Adjusting below zero is refused; a stock-count lift is fine.
        let bad_adjust = apply_pharmacy_action(
            &doc,
            &json!({ "type": "stock.adjust", "batchId": early_batch, "delta": -1.0, "reason": "recount" }),
            PHARMACY_NOW,
        )
        .unwrap_err();
        assert!(bad_adjust.starts_with("insufficient stock"), "{bad_adjust}");
        let adjusted = apply_pharmacy_action(
            &doc,
            &json!({ "type": "stock.adjust", "batchId": early_batch, "delta": 3.0, "reason": "found stock" }),
            PHARMACY_NOW,
        )
        .unwrap();
        assert_eq!(
            crate::batch_quantity(&adjusted["document"], &early_batch),
            3.0
        );
    }
}
