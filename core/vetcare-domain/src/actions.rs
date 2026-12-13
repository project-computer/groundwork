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

use serde_json::{Value, json};

use crate::{DomainError, DomainResult};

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

// ---------------------------------------------------------------------------
// Typed action schema (Milestone 3): the single contract every shell
// sends. `apply_*_action` parses the incoming JSON into these enums
// first (unknown/mistyped fields fail here with `invalid_request`),
// then runs the legacy Value logic on the re-serialized action. The
// codegen mirrors these shapes for shell DTOs.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", deny_unknown_fields)]
pub enum ClinicAction {
    #[serde(rename = "clinic.create")]
    ClinicCreate {
        id: String,
        name: String,
        #[serde(default)]
        timezone: Option<String>,
    },
    #[serde(rename = "clinic.update")]
    ClinicUpdate { patch: Value },
    #[serde(rename = "patient.register")]
    PatientRegister {
        #[serde(rename = "ownerName", default)]
        owner_name: String,
        #[serde(rename = "ownerPhone", default)]
        owner_phone: String,
        #[serde(rename = "ownerEmail", default)]
        owner_email: Option<String>,
        #[serde(rename = "ownerAddress", default)]
        owner_address: Option<String>,
        patient: PatientInput,
        #[serde(default)]
        year: Option<i32>,
    },
    #[serde(rename = "patient.update")]
    PatientUpdate {
        #[serde(rename = "patientId")]
        patient_id: String,
        patch: Value,
    },
    #[serde(rename = "appointment.book")]
    AppointmentBook {
        #[serde(rename = "patientId")]
        patient_id: String,
        #[serde(rename = "startsAt")]
        starts_at: String,
        #[serde(rename = "durationMin", default)]
        duration_min: Option<i64>,
        #[serde(default)]
        reason: Option<String>,
        #[serde(rename = "vetName", default)]
        vet_name: Option<String>,
        #[serde(rename = "allowClash", default)]
        allow_clash: Option<bool>,
    },
    #[serde(rename = "appointment.transition")]
    AppointmentTransition {
        #[serde(rename = "appointmentId")]
        appointment_id: String,
        to: String,
    },
    #[serde(rename = "appointment.walkIn")]
    AppointmentWalkIn {
        #[serde(rename = "patientId")]
        patient_id: String,
        #[serde(default)]
        reason: Option<String>,
    },
    #[serde(rename = "visit.start")]
    VisitStart {
        #[serde(rename = "patientId")]
        patient_id: String,
        #[serde(rename = "appointmentId", default)]
        appointment_id: Option<String>,
    },
    #[serde(rename = "visit.update")]
    VisitUpdate {
        #[serde(rename = "visitId")]
        visit_id: String,
        patch: Value,
    },
    #[serde(rename = "attachment.add")]
    AttachmentAdd { attachment: Value },
    #[serde(rename = "attachment.remove")]
    AttachmentRemove {
        #[serde(rename = "attachmentId")]
        attachment_id: String,
    },
    #[serde(rename = "import.apply")]
    ImportApply {
        rows: Vec<Value>,
        #[serde(default)]
        source: Option<String>,
        #[serde(default)]
        year: Option<i32>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PatientInput {
    pub name: String,
    #[serde(default)]
    pub species: Option<String>,
    #[serde(default)]
    pub breed: Option<String>,
    #[serde(default)]
    pub sex: Option<String>,
    #[serde(rename = "birthDate", default)]
    pub birth_date: Option<String>,
    #[serde(rename = "weightKg", default)]
    pub weight_kg: Option<String>,
    #[serde(default)]
    pub microchip: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", deny_unknown_fields)]
pub enum PharmacyAction {
    #[serde(rename = "pharmacy.create")]
    PharmacyCreate {
        id: String,
        name: String,
        #[serde(default)]
        timezone: Option<String>,
    },
    #[serde(rename = "pharmacy.update")]
    PharmacyUpdate { patch: Value },
    #[serde(rename = "product.create")]
    ProductCreate { product: ProductInput },
    #[serde(rename = "product.update")]
    ProductUpdate {
        #[serde(rename = "productId")]
        product_id: String,
        patch: Value,
    },
    #[serde(rename = "purchase.receive")]
    PurchaseReceive {
        #[serde(rename = "supplierName", default)]
        supplier_name: Option<String>,
        #[serde(rename = "supplierId", default)]
        supplier_id: Option<String>,
        #[serde(rename = "invoiceNumber", default)]
        invoice_number: Option<String>,
        lines: Vec<PurchaseLineInput>,
    },
    #[serde(rename = "stock.adjust")]
    StockAdjust {
        #[serde(rename = "batchId")]
        batch_id: String,
        delta: f64,
        #[serde(default)]
        reason: Option<String>,
    },
    #[serde(rename = "sale.dispense")]
    SaleDispense {
        #[serde(rename = "productId")]
        product_id: String,
        quantity: f64,
        #[serde(default)]
        kind: Option<String>,
    },
    #[serde(rename = "sale.create")]
    SaleCreate {
        #[serde(default)]
        kind: Option<String>,
        #[serde(rename = "customerId", default)]
        customer_id: Option<String>,
        #[serde(rename = "customerName", default)]
        customer_name: Option<String>,
        #[serde(rename = "prescriptionId", default)]
        prescription_id: Option<String>,
        lines: Vec<SaleLineInput>,
        #[serde(rename = "discountMinor", default)]
        discount_minor: Option<i64>,
        #[serde(default)]
        payment: Option<PaymentInput>,
    },
    #[serde(rename = "sale.pay")]
    SalePay {
        #[serde(rename = "saleId")]
        sale_id: String,
        payment: PaymentInput,
    },
    #[serde(rename = "sale.refund")]
    SaleRefund {
        #[serde(rename = "saleId")]
        sale_id: String,
        #[serde(rename = "amountMinor")]
        amount_minor: i64,
        reason: String,
        #[serde(default)]
        restock: Option<bool>,
    },
    #[serde(rename = "supplier.upsert")]
    SupplierUpsert { supplier: SupplierInput },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProductInput {
    pub name: String,
    #[serde(default)]
    pub sku: Option<String>,
    #[serde(default)]
    pub unit: Option<String>,
    #[serde(rename = "purchasePriceMinor", default)]
    pub purchase_price_minor: Option<i64>,
    #[serde(rename = "sellingPriceMinor", default)]
    pub selling_price_minor: Option<i64>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(rename = "type", default)]
    pub product_type: Option<String>,
    #[serde(default)]
    pub regulatory: Option<String>,
    #[serde(rename = "minimumStock", default)]
    pub minimum_stock: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PurchaseLineInput {
    #[serde(rename = "productId")]
    pub product_id: String,
    #[serde(rename = "batchNumber", default)]
    pub batch_number: Option<String>,
    #[serde(rename = "expiryDate", default)]
    pub expiry_date: Option<String>,
    pub quantity: f64,
    #[serde(rename = "unitCostMinor", default)]
    pub unit_cost_minor: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SaleLineInput {
    #[serde(rename = "productId", default)]
    pub product_id: Option<String>,
    #[serde(rename = "batchId", default)]
    pub batch_id: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    pub quantity: f64,
    #[serde(rename = "unitPriceMinor", default)]
    pub unit_price_minor: Option<i64>,
    #[serde(rename = "sourceType", default)]
    pub source_type: Option<String>,
    #[serde(rename = "sourceId", default)]
    pub source_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PaymentInput {
    pub method: String,
    #[serde(rename = "amountMinor")]
    pub amount_minor: i64,
    #[serde(default)]
    pub reference: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SupplierInput {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub address: Option<String>,
}

const CLINIC_ACTION_TYPES: &[&str] = &[
    "clinic.create",
    "clinic.update",
    "patient.register",
    "patient.update",
    "appointment.book",
    "appointment.transition",
    "appointment.walkIn",
    "visit.start",
    "visit.update",
    "attachment.add",
    "attachment.remove",
    "import.apply",
];

const PHARMACY_ACTION_TYPES: &[&str] = &[
    "pharmacy.create",
    "pharmacy.update",
    "product.create",
    "product.update",
    "purchase.receive",
    "stock.adjust",
    "sale.dispense",
    "sale.create",
    "sale.pay",
    "sale.refund",
    "supplier.upsert",
];

/// Parses + validates a clinic action payload against the typed schema.
pub fn parse_clinic_action(action: &Value) -> DomainResult<ClinicAction> {
    let action_type = str_field(action, "type");
    if !CLINIC_ACTION_TYPES.contains(&action_type) {
        return Err(DomainError::UnknownAction(action_type.to_string()));
    }
    serde_json::from_value::<ClinicAction>(action.clone())
        .map_err(|error| DomainError::InvalidRequest(format!("invalid action payload: {error}")))
}

/// Parses + validates a pharmacy action payload against the typed schema.
pub fn parse_pharmacy_action(action: &Value) -> DomainResult<PharmacyAction> {
    let action_type = str_field(action, "type");
    if !PHARMACY_ACTION_TYPES.contains(&action_type) {
        return Err(DomainError::UnknownAction(action_type.to_string()));
    }
    serde_json::from_value::<PharmacyAction>(action.clone())
        .map_err(|error| DomainError::InvalidRequest(format!("invalid action payload: {error}")))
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
pub fn apply_clinic_action(document: &Value, action: &Value, now: &str) -> DomainResult<Value> {
    if str_field(action, "type") != "clinic.create" {
        crate::validate_clinic_document(document).map_err(DomainError::InvalidDocument)?;
    }
    // Typed boundary: deserialize into the schema enum (unknown/mistyped
    // fields fail here), then run the Value logic on the canonical form.
    let parsed = parse_clinic_action(action)?;
    let action_owned =
        serde_json::to_value(&parsed).map_err(|e| DomainError::Storage(e.to_string()))?;
    let action = &action_owned;
    let mut doc = document.clone();
    let action_type = str_field(action, "type");
    let result: Value = match action_type {
        "patient.register" => {
            let patient_in = action
                .get("patient")
                .ok_or_else(|| DomainError::InvalidRequest("patient is required".to_string()))?;
            let name = str_field(patient_in, "name").trim();
            if name.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "patient.name is required".to_string(),
                ));
            }
            let phone = str_field(action, "ownerPhone").trim();
            if phone.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "ownerPhone is required".to_string(),
                ));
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
                return Err(DomainError::NotFound {
                    entity: "patient".to_string(),
                    id: patient_id.to_string(),
                });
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
                return Err(DomainError::AppointmentClash(format!(
                    "{vet_name} is already booked at {starts_at}"
                )));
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
                return Err(DomainError::NotFound {
                    entity: "appointment".to_string(),
                    id: appointment_id.clone(),
                });
            };
            let from = slot
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            if !crate::can_transition_appointment(&from, &to) {
                return Err(DomainError::InvalidTransition {
                    from: from.clone(),
                    to: to.clone(),
                });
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
                return Err(DomainError::NotFound {
                    entity: "patient".to_string(),
                    id: patient_id.to_string(),
                });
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
                return Err(DomainError::NotFound {
                    entity: "patient".to_string(),
                    id: patient_id.to_string(),
                });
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
        "clinic.create" => {
            let id = str_field(action, "id").trim();
            let name = str_field(action, "name").trim();
            if id.is_empty() || name.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "clinic id and name are required".to_string(),
                ));
            }
            let timezone = str_field(action, "timezone");
            let timezone = if timezone.trim().is_empty() {
                "Asia/Bangkok"
            } else {
                timezone.trim()
            };
            doc = crate::new_clinic_document(id, name, timezone);
            // clinic.create is the onboarding completion action: shells
            // send it when the clinic is named, so setup is complete.
            doc["clinic"]["setupComplete"] = json!(true);
            push_audit(
                &mut doc,
                now,
                "clinic.create",
                "Clinic",
                id,
                &format!("Created clinic {name}."),
            );
            json!({ "clinicId": id })
        }
        "clinic.update" => {
            let patch = action
                .get("patch")
                .ok_or_else(|| DomainError::InvalidRequest("patch is required".to_string()))?;
            let clinic_id = doc["clinic"]["id"].as_str().unwrap_or_default().to_string();
            if let Some(clinic) = doc.get_mut("clinic").and_then(Value::as_object_mut) {
                for key in ["name", "address", "phone", "email", "timezone", "currency"] {
                    if let Some(value) = patch.get(key) {
                        clinic.insert(key.to_string(), value.clone());
                    }
                }
                if let Some(setup) = patch.get("setupComplete").and_then(Value::as_bool) {
                    clinic.insert("setupComplete".to_string(), json!(setup));
                }
            }
            push_audit(
                &mut doc,
                now,
                "clinic.update",
                "Clinic",
                &clinic_id,
                "Updated clinic profile.",
            );
            json!({ "clinicId": clinic_id })
        }
        "patient.update" => {
            let patient_id = str_field(action, "patientId").to_string();
            let patch = action
                .get("patch")
                .ok_or_else(|| DomainError::InvalidRequest("patch is required".to_string()))?;
            let mut patients = doc["patients"].as_array().cloned().unwrap_or_default();
            let Some(slot) = patients
                .iter_mut()
                .find(|p| p.get("id").and_then(Value::as_str) == Some(patient_id.as_str()))
            else {
                return Err(DomainError::NotFound {
                    entity: "patient".to_string(),
                    id: patient_id,
                });
            };
            for key in [
                "name",
                "species",
                "breed",
                "sex",
                "birthDate",
                "weightKg",
                "microchip",
                "allergies",
                "medicalAlerts",
                "ownerId",
            ] {
                if let Some(value) = patch.get(key) {
                    slot[key] = value.clone();
                }
            }
            slot["version"] = json!(slot.get("version").and_then(Value::as_i64).unwrap_or(1) + 1);
            doc["patients"] = json!(patients);
            push_audit(
                &mut doc,
                now,
                "patient.update",
                "Patient",
                &patient_id,
                "Updated patient.",
            );
            json!({ "patientId": patient_id })
        }
        "visit.update" => {
            let visit_id = str_field(action, "visitId").to_string();
            let patch = action
                .get("patch")
                .ok_or_else(|| DomainError::InvalidRequest("patch is required".to_string()))?;
            let mut visits = doc["visits"].as_array().cloned().unwrap_or_default();
            let Some(slot) = visits
                .iter_mut()
                .find(|v| v.get("id").and_then(Value::as_str) == Some(visit_id.as_str()))
            else {
                return Err(DomainError::NotFound {
                    entity: "visit".to_string(),
                    id: visit_id,
                });
            };
            // Sections are replaced wholesale; encounter edits carry no
            // per-keystroke audit (the web store's documented exception).
            for key in ["cc", "hx", "pe", "assessment", "tx", "rx", "plan"] {
                if let Some(value) = patch.get(key) {
                    slot[key] = value.clone();
                }
            }
            slot["version"] = json!(slot.get("version").and_then(Value::as_i64).unwrap_or(1) + 1);
            doc["visits"] = json!(visits);
            json!({ "visitId": visit_id })
        }
        "attachment.add" => {
            let attachment = action
                .get("attachment")
                .ok_or_else(|| DomainError::InvalidRequest("attachment is required".to_string()))?;
            let patient_id = str_field(attachment, "patientId");
            let patient_exists = doc["patients"]
                .as_array()
                .map(|patients| {
                    patients
                        .iter()
                        .any(|p| p.get("id").and_then(Value::as_str) == Some(patient_id))
                })
                .unwrap_or(false);
            if !patient_exists {
                return Err(DomainError::NotFound {
                    entity: "patient".to_string(),
                    id: patient_id.to_string(),
                });
            }
            let attachment_id = str_field(attachment, "id").trim();
            if attachment_id.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "attachment.id is required".to_string(),
                ));
            }
            let content_hash = str_field(attachment, "contentHash");
            let mut attachments = doc["attachments"].as_array().cloned().unwrap_or_default();
            if !content_hash.is_empty()
                && let Some(existing) = attachments.iter().find(|a| {
                    a.get("patientId").and_then(Value::as_str) == Some(patient_id)
                        && a.get("contentHash").and_then(Value::as_str) == Some(content_hash)
                })
            {
                let existing_id = existing["id"].as_str().unwrap_or_default().to_string();
                return Ok(json!({
                    "document": doc,
                    "result": { "attachmentId": existing_id, "deduplicated": true },
                }));
            }
            attachments.push(attachment.clone());
            doc["attachments"] = json!(attachments);
            push_audit(
                &mut doc,
                now,
                "attachment.add",
                "Attachment",
                attachment_id,
                "Attached a file.",
            );
            json!({ "attachmentId": attachment_id })
        }
        "attachment.remove" => {
            let attachment_id = str_field(action, "attachmentId").to_string();
            let mut attachments = doc["attachments"].as_array().cloned().unwrap_or_default();
            let before = attachments.len();
            attachments
                .retain(|a| a.get("id").and_then(Value::as_str) != Some(attachment_id.as_str()));
            if attachments.len() == before {
                return Err(DomainError::NotFound {
                    entity: "attachment".to_string(),
                    id: attachment_id,
                });
            }
            doc["attachments"] = json!(attachments);
            push_audit(
                &mut doc,
                now,
                "attachment.remove",
                "Attachment",
                &attachment_id,
                "Removed attachment.",
            );
            json!({ "attachmentId": attachment_id })
        }
        "import.apply" => {
            let rows = action
                .get("rows")
                .and_then(Value::as_array)
                .ok_or_else(|| DomainError::InvalidRequest("rows is required".to_string()))?;
            let year = year_of(action, now);
            let source = str_field(action, "source");
            let source = if source.trim().is_empty() {
                "a spreadsheet"
            } else {
                source.trim()
            };
            let applied = crate::import::apply_import_rows(&doc, rows, year, source)?;
            doc = applied["document"].clone();
            applied["report"].clone()
        }
        other => return Err(DomainError::UnknownAction(other.to_string())),
    };
    crate::validate_clinic_document(&doc).map_err(DomainError::InvalidDocument)?;
    Ok(json!({ "document": doc, "result": result }))
}

/// Next sale number `SL-<year>-<seq:04>` (max existing sequence + 1).
fn next_sale_number(sales: &[Value], year: i32) -> String {
    let prefix = format!("SL-{year}-");
    let max_seq = sales
        .iter()
        .filter_map(|sale| sale.get("number").and_then(Value::as_str))
        .filter_map(|number| number.strip_prefix(&prefix))
        .filter_map(|tail| tail.parse::<i64>().ok())
        .max()
        .unwrap_or(0);
    format!("SL-{year}-{:04}", max_seq + 1)
}

fn payment_record(payment: &Value, expected_total: Option<i64>, now: &str) -> DomainResult<Value> {
    let method = str_field(payment, "method");
    if !["cash", "bank_transfer", "qr", "card", "other"].contains(&method) {
        return Err(DomainError::InvalidRequest(format!(
            "unknown payment method {method}"
        )));
    }
    let amount = payment
        .get("amountMinor")
        .and_then(Value::as_i64)
        .ok_or_else(|| {
            DomainError::InvalidRequest("payment.amountMinor is required".to_string())
        })?;
    if let Some(total) = expected_total
        && amount != total
    {
        return Err(DomainError::InvalidRequest(
            "payment amount must match the bill total".to_string(),
        ));
    }
    let mut record = json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "method": method,
        "amountMinor": amount,
        "paidAt": now,
        "status": "confirmed",
    });
    if !str_field(payment, "reference").is_empty() {
        record["reference"] = json!(str_field(payment, "reference"));
    }
    Ok(record)
}

/// Validates + prices sale lines, optionally allocating FEFO stock.
/// Returns (expanded lines, stock movements, subtotalMinor).
fn prepare_sale_lines(
    doc: &Value,
    lines_in: &[Value],
    kind: &str,
    sale_id: &str,
    now: &str,
    allocate: bool,
) -> DomainResult<(Vec<Value>, Vec<Value>, i64)> {
    let mut lines: Vec<Value> = Vec::new();
    let mut movements: Vec<Value> = Vec::new();
    let mut subtotal: i64 = 0;
    for line_in in lines_in {
        let quantity = line_in
            .get("quantity")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        if !quantity.is_finite() || quantity <= 0.0 {
            return Err(DomainError::InvalidRequest(
                "every line needs a quantity above zero".to_string(),
            ));
        }
        let unit_price = line_in
            .get("unitPriceMinor")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        if unit_price < 0 {
            return Err(DomainError::InvalidRequest(
                "a price cannot be negative".to_string(),
            ));
        }
        let product_id = str_field(line_in, "productId");
        let product = if product_id.is_empty() {
            None
        } else {
            doc["products"]
                .as_array()
                .and_then(|products| {
                    products
                        .iter()
                        .find(|p| p.get("id").and_then(Value::as_str) == Some(product_id))
                })
                .cloned()
        };
        if !product_id.is_empty() && product.is_none() {
            return Err(DomainError::NotFound {
                entity: "product".to_string(),
                id: product_id.to_string(),
            });
        }
        let mut description = str_field(line_in, "description").trim().to_string();
        if description.is_empty() {
            description = product
                .as_ref()
                .map(|p| str_field(p, "name").to_string())
                .unwrap_or_default();
        }
        if description.is_empty() {
            return Err(DomainError::InvalidRequest(
                "every line needs a description".to_string(),
            ));
        }
        subtotal += (quantity * unit_price as f64).round() as i64;
        let base_line = |batch_id: Option<String>, qty: f64| {
            let mut line = json!({
                "id": uuid::Uuid::new_v4().to_string(),
                "description": description.clone(),
                "quantity": qty,
                "unitPriceMinor": unit_price,
            });
            if !product_id.is_empty() {
                line["productId"] = json!(product_id);
            }
            if let Some(batch_id) = batch_id {
                line["batchId"] = json!(batch_id);
            } else if let Some(existing) = line_in.get("batchId") {
                line["batchId"] = existing.clone();
            }
            if let Some(source_type) = line_in.get("sourceType") {
                line["sourceType"] = source_type.clone();
            }
            if let Some(source_id) = line_in.get("sourceId") {
                line["sourceId"] = source_id.clone();
            }
            line
        };
        if allocate && !product_id.is_empty() {
            let allocations = crate::allocate_fefo(doc, product_id, quantity)?;
            for allocation in &allocations {
                let taken = allocation["quantity"].as_f64().unwrap_or(0.0);
                let batch_id = allocation["batchId"].as_str().unwrap_or("").to_string();
                lines.push(base_line(Some(batch_id.clone()), taken));
                movements.push(json!({
                    "id": uuid::Uuid::new_v4().to_string(),
                    "productId": product_id,
                    "batchId": batch_id,
                    "type": if kind == "clinical" { "clinical_dispensing" } else { "retail_sale" },
                    "quantityDelta": -taken,
                    "occurredAt": now,
                    "sourceType": "sale",
                    "sourceId": sale_id,
                    "version": 1,
                }));
            }
        } else {
            lines.push(base_line(None, quantity));
        }
    }
    Ok((lines, movements, subtotal))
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
pub fn apply_pharmacy_action(document: &Value, action: &Value, now: &str) -> DomainResult<Value> {
    if str_field(action, "type") != "pharmacy.create" {
        crate::validate_pharmacy_document(document).map_err(DomainError::InvalidDocument)?;
    }
    let parsed = parse_pharmacy_action(action)?;
    let action_owned =
        serde_json::to_value(&parsed).map_err(|e| DomainError::Storage(e.to_string()))?;
    let action = &action_owned;
    let mut doc = document.clone();
    let action_type = str_field(action, "type");
    let result: Value = match action_type {
        "product.create" => {
            let product_in = action
                .get("product")
                .ok_or_else(|| DomainError::InvalidRequest("product is required".to_string()))?;
            if str_field(product_in, "name").trim().is_empty() {
                return Err(DomainError::InvalidRequest(
                    "product.name is required".to_string(),
                ));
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
                .ok_or_else(|| DomainError::InvalidRequest("lines is required".to_string()))?;
            if lines.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "purchase needs at least one line".to_string(),
                ));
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
                    return Err(DomainError::NotFound {
                        entity: "product".to_string(),
                        id: product_id.to_string(),
                    });
                }
                let quantity = line.get("quantity").and_then(Value::as_f64).unwrap_or(0.0);
                if quantity <= 0.0 {
                    return Err(DomainError::InvalidRequest(
                        "line quantity must be positive".to_string(),
                    ));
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
                return Err(DomainError::NotFound {
                    entity: "batch".to_string(),
                    id: batch_id.to_string(),
                });
            }
            let delta = action
                .get("delta")
                .and_then(Value::as_f64)
                .ok_or_else(|| DomainError::InvalidRequest("delta is required".to_string()))?;
            let current = crate::batch_quantity(&doc, batch_id);
            if current + delta < 0.0 {
                let needed = -delta;
                return Err(DomainError::InsufficientStock(format!(
                    "batch {batch_id}: have {current}, need {needed}"
                )));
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
                .ok_or_else(|| DomainError::InvalidRequest("quantity is required".to_string()))?;
            if quantity <= 0.0 {
                return Err(DomainError::InvalidRequest(
                    "quantity must be positive".to_string(),
                ));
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
        "pharmacy.create" => {
            let id = str_field(action, "id").trim();
            let name = str_field(action, "name").trim();
            if id.is_empty() || name.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "pharmacy id and name are required".to_string(),
                ));
            }
            let timezone = str_field(action, "timezone");
            let timezone = if timezone.trim().is_empty() {
                "Asia/Bangkok"
            } else {
                timezone.trim()
            };
            doc = crate::new_pharmacy_document(id, name, timezone);
            doc["pharmacy"]["setupComplete"] = json!(true);
            push_audit(
                &mut doc,
                now,
                "pharmacy.create",
                "Pharmacy",
                id,
                &format!("Created pharmacy {name}."),
            );
            json!({ "pharmacyId": id })
        }
        "pharmacy.update" => {
            let patch = action
                .get("patch")
                .ok_or_else(|| DomainError::InvalidRequest("patch is required".to_string()))?;
            let pharmacy_id = doc["pharmacy"]["id"]
                .as_str()
                .unwrap_or_default()
                .to_string();
            if let Some(pharmacy) = doc.get_mut("pharmacy").and_then(Value::as_object_mut) {
                for key in ["name", "address", "phone", "email", "timezone", "currency"] {
                    if let Some(value) = patch.get(key) {
                        pharmacy.insert(key.to_string(), value.clone());
                    }
                }
                if let Some(setup) = patch.get("setupComplete").and_then(Value::as_bool) {
                    pharmacy.insert("setupComplete".to_string(), json!(setup));
                }
            }
            push_audit(
                &mut doc,
                now,
                "pharmacy.update",
                "Pharmacy",
                &pharmacy_id,
                "Updated pharmacy profile.",
            );
            json!({ "pharmacyId": pharmacy_id })
        }
        "product.update" => {
            let product_id = str_field(action, "productId").to_string();
            let patch = action
                .get("patch")
                .ok_or_else(|| DomainError::InvalidRequest("patch is required".to_string()))?;
            let mut products = doc["products"].as_array().cloned().unwrap_or_default();
            let Some(slot) = products
                .iter_mut()
                .find(|p| p.get("id").and_then(Value::as_str) == Some(product_id.as_str()))
            else {
                return Err(DomainError::NotFound {
                    entity: "product".to_string(),
                    id: product_id,
                });
            };
            if let Some(object) = patch.as_object() {
                for (key, value) in object {
                    if key != "id" && key != "version" {
                        slot[key] = value.clone();
                    }
                }
            }
            slot["version"] = json!(slot.get("version").and_then(Value::as_i64).unwrap_or(1) + 1);
            doc["products"] = json!(products);
            push_audit(
                &mut doc,
                now,
                "product.update",
                "Product",
                &product_id,
                "Updated product.",
            );
            json!({ "productId": product_id })
        }
        "supplier.upsert" => {
            let supplier_in = action
                .get("supplier")
                .ok_or_else(|| DomainError::InvalidRequest("supplier is required".to_string()))?;
            let name = str_field(supplier_in, "name").trim();
            if name.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "supplier.name is required".to_string(),
                ));
            }
            let given_id = str_field(supplier_in, "id").trim();
            let mut suppliers = doc["suppliers"].as_array().cloned().unwrap_or_default();
            let existing = suppliers.iter_mut().find(|s| {
                (!given_id.is_empty() && s.get("id").and_then(Value::as_str) == Some(given_id))
                    || s.get("name").and_then(Value::as_str) == Some(name)
            });
            let supplier_id = match existing {
                Some(slot) => {
                    for key in ["name", "phone", "email", "address"] {
                        if let Some(value) = supplier_in.get(key) {
                            slot[key] = value.clone();
                        }
                    }
                    slot["version"] =
                        json!(slot.get("version").and_then(Value::as_i64).unwrap_or(1) + 1);
                    slot["id"].as_str().unwrap_or_default().to_string()
                }
                None => {
                    let id = if given_id.is_empty() {
                        uuid::Uuid::new_v4().to_string()
                    } else {
                        given_id.to_string()
                    };
                    let mut created = json!({ "id": id, "name": name, "version": 1 });
                    for key in ["phone", "email", "address"] {
                        if let Some(value) = supplier_in.get(key) {
                            created[key] = value.clone();
                        }
                    }
                    suppliers.push(created);
                    id
                }
            };
            doc["suppliers"] = json!(suppliers);
            push_audit(
                &mut doc,
                now,
                "supplier.upsert",
                "Supplier",
                &supplier_id,
                "Saved supplier.",
            );
            json!({ "supplierId": supplier_id })
        }
        "sale.create" => {
            let kind_raw = str_field(action, "kind");
            let kind = if kind_raw.is_empty() {
                "retail"
            } else {
                kind_raw
            };
            if kind != "retail" && kind != "clinical" {
                return Err(DomainError::InvalidRequest(format!(
                    "unknown sale kind {kind}"
                )));
            }
            let lines_in = action
                .get("lines")
                .and_then(Value::as_array)
                .ok_or_else(|| DomainError::InvalidRequest("lines is required".to_string()))?;
            if lines_in.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "add at least one item to the sale".to_string(),
                ));
            }
            let sale_id = uuid::Uuid::new_v4().to_string();
            let with_payment = action.get("payment").is_some();
            let (lines, movements, subtotal) =
                prepare_sale_lines(&doc, lines_in, kind, &sale_id, now, with_payment)?;
            let discount = action
                .get("discountMinor")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            if discount < 0 || discount > subtotal {
                return Err(DomainError::InvalidRequest(
                    "the discount must be between zero and the subtotal".to_string(),
                ));
            }
            let total = subtotal - discount;
            let currency = doc["pharmacy"]["currency"]
                .as_str()
                .unwrap_or("THB")
                .to_string();
            let year: i32 = now.get(..4).and_then(|y| y.parse().ok()).unwrap_or(2026);
            let number = next_sale_number(doc["sales"].as_array().map_or(&[], Vec::as_slice), year);
            let (status, payments, closed_at): (&str, Vec<Value>, Option<Value>) = if with_payment {
                let payment = payment_record(action.get("payment").unwrap(), Some(total), now)?;
                ("paid", vec![payment], Some(json!(now)))
            } else {
                ("open", vec![], None)
            };
            let mut sale = json!({
                "id": sale_id,
                "number": number,
                "kind": kind,
                "lines": lines,
                "discountMinor": discount,
                "totalMinor": total,
                "status": status,
                "payments": payments,
                "createdAt": now,
                "version": 1,
            });
            if !str_field(action, "customerId").is_empty() {
                sale["customerId"] = json!(str_field(action, "customerId"));
            }
            if !str_field(action, "customerName").trim().is_empty() {
                sale["customerName"] = json!(str_field(action, "customerName").trim());
            }
            if !str_field(action, "prescriptionId").is_empty() {
                sale["prescriptionId"] = json!(str_field(action, "prescriptionId"));
            }
            if let Some(closed) = closed_at {
                sale["closedAt"] = closed;
            }
            let mut sales = doc["sales"].as_array().cloned().unwrap_or_default();
            sales.insert(0, sale);
            doc["sales"] = json!(sales);
            if with_payment {
                let mut all_movements = movements;
                let mut existing = doc["stockMovements"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default();
                all_movements.append(&mut existing);
                doc["stockMovements"] = json!(all_movements);
                push_audit(
                    &mut doc,
                    now,
                    "sale.complete",
                    "Sale",
                    &sale_id,
                    &format!(
                        "Completed sale {number} ({kind}) for {} {currency}.",
                        total as f64 / 100.0
                    ),
                );
            } else {
                push_audit(
                    &mut doc,
                    now,
                    "sale.hold",
                    "Sale",
                    &sale_id,
                    &format!("Held bill {number}."),
                );
            }
            json!({ "saleId": sale_id, "number": number, "status": status, "totalMinor": total })
        }
        "sale.pay" => {
            let sale_id = str_field(action, "saleId").to_string();
            let mut sales = doc["sales"].as_array().cloned().unwrap_or_default();
            let Some(slot) = sales
                .iter_mut()
                .find(|s| s.get("id").and_then(Value::as_str) == Some(sale_id.as_str()))
            else {
                return Err(DomainError::NotFound {
                    entity: "sale".to_string(),
                    id: sale_id,
                });
            };
            if slot.get("status").and_then(Value::as_str) != Some("open") {
                return Err(DomainError::InvalidRequest(
                    "only an open bill can be settled; a paid sale is corrected with a refund"
                        .to_string(),
                ));
            }
            let kind = slot
                .get("kind")
                .and_then(Value::as_str)
                .unwrap_or("retail")
                .to_string();
            let total = slot.get("totalMinor").and_then(Value::as_i64).unwrap_or(0);
            let number = slot
                .get("number")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let currency = doc["pharmacy"]["currency"]
                .as_str()
                .unwrap_or("THB")
                .to_string();
            let held_lines: Vec<Value> = slot["lines"].as_array().cloned().unwrap_or_default();
            let payment_in = action
                .get("payment")
                .ok_or_else(|| DomainError::InvalidRequest("payment is required".to_string()))?
                .clone();
            let (lines, movements, _subtotal) =
                prepare_sale_lines(&doc, &held_lines, &kind, &sale_id, now, true)?;
            let payment = payment_record(&payment_in, Some(total), now)?;
            slot["lines"] = json!(lines);
            slot["status"] = json!("paid");
            slot["payments"] = json!([payment]);
            slot["closedAt"] = json!(now);
            slot["version"] = json!(slot.get("version").and_then(Value::as_i64).unwrap_or(1) + 1);
            doc["sales"] = json!(sales);
            let mut all_movements = movements;
            let mut existing = doc["stockMovements"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            all_movements.append(&mut existing);
            doc["stockMovements"] = json!(all_movements);
            push_audit(
                &mut doc,
                now,
                "sale.settle",
                "Sale",
                &sale_id,
                &format!(
                    "Settled bill {number} for {} {currency}.",
                    total as f64 / 100.0
                ),
            );
            json!({ "saleId": sale_id, "number": number, "status": "paid" })
        }
        "sale.refund" => {
            let sale_id = str_field(action, "saleId").to_string();
            let amount = action
                .get("amountMinor")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let reason = str_field(action, "reason").trim().to_string();
            let restock = action
                .get("restock")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let currency = doc["pharmacy"]["currency"]
                .as_str()
                .unwrap_or("THB")
                .to_string();
            let sales = doc["sales"].as_array().cloned().unwrap_or_default();
            let Some(sale) = sales
                .iter()
                .find(|s| s.get("id").and_then(Value::as_str) == Some(sale_id.as_str()))
                .cloned()
            else {
                return Err(DomainError::NotFound {
                    entity: "sale".to_string(),
                    id: sale_id,
                });
            };
            if sale.get("status").and_then(Value::as_str) != Some("paid") {
                return Err(DomainError::InvalidRequest(
                    "only a paid sale can be refunded".to_string(),
                ));
            }
            if reason.is_empty() {
                return Err(DomainError::InvalidRequest(
                    "give a reason for the refund".to_string(),
                ));
            }
            let total = sale.get("totalMinor").and_then(Value::as_i64).unwrap_or(0);
            let already: i64 = doc["refunds"]
                .as_array()
                .map(|refunds| {
                    refunds
                        .iter()
                        .filter(|r| {
                            r.get("saleId").and_then(Value::as_str) == Some(sale_id.as_str())
                        })
                        .filter_map(|r| r.get("amountMinor").and_then(Value::as_i64))
                        .sum()
                })
                .unwrap_or(0);
            let remaining = total - already;
            if amount <= 0 || amount > remaining {
                return Err(DomainError::InvalidRequest(format!(
                    "refund must be between 0 and {} {currency}",
                    remaining as f64 / 100.0
                )));
            }
            let full = amount == remaining;
            if restock && (!full || already > 0) {
                return Err(DomainError::InvalidRequest(
                    "stock can only be returned once, with a single full refund of the sale"
                        .to_string(),
                ));
            }
            let number = sale
                .get("number")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let refund_id = uuid::Uuid::new_v4().to_string();
            let refund = json!({
                "id": refund_id,
                "saleId": sale_id,
                "amountMinor": amount,
                "reason": reason,
                "restocked": restock,
                "refundedAt": now,
                "version": 1,
            });
            let mut refunds = doc["refunds"].as_array().cloned().unwrap_or_default();
            refunds.insert(0, refund);
            doc["refunds"] = json!(refunds);
            if restock {
                let mut movements = doc["stockMovements"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default();
                if let Some(lines) = sale["lines"].as_array() {
                    for line in lines {
                        let batch_id = str_field(line, "batchId");
                        let product_id = str_field(line, "productId");
                        if batch_id.is_empty() || product_id.is_empty() {
                            continue;
                        }
                        movements.push(json!({
                            "id": uuid::Uuid::new_v4().to_string(),
                            "productId": product_id,
                            "batchId": batch_id,
                            "type": "customer_return",
                            "quantityDelta": line.get("quantity").cloned().unwrap_or(json!(0)),
                            "occurredAt": now,
                            "sourceType": "refund",
                            "sourceId": refund_id,
                            "reason": reason,
                            "version": 1,
                        }));
                    }
                }
                doc["stockMovements"] = json!(movements);
            }
            push_audit(
                &mut doc,
                now,
                "sale.refund",
                "Sale",
                &sale_id,
                &format!(
                    "Refunded {} {currency} on {number}{}: {reason}",
                    amount as f64 / 100.0,
                    if restock {
                        " and returned the stock"
                    } else {
                        ""
                    }
                ),
            );
            json!({ "refundId": refund_id, "saleId": sale_id })
        }
        other => return Err(DomainError::UnknownAction(other.to_string())),
    };
    crate::validate_pharmacy_document(&doc).map_err(DomainError::InvalidDocument)?;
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
        assert_eq!(error.code(), "invalid_request", "{error}");
    }

    #[test]
    fn booking_rejects_clash_unless_allowed() {
        let clash = json!({
            "type": "appointment.book", "patientId": "p-1",
            "startsAt": "2026-12-08T10:15:00+07:00", "durationMin": 30,
            "reason": "x", "vetName": "Dr. Pim",
        });
        let error = apply_clinic_action(&seeded(), &clash, NOW).unwrap_err();
        assert_eq!(error.code(), "appointment_clash", "{error}");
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
        assert_eq!(missing.code(), "not_found", "{missing}");
    }

    #[test]
    fn transitions_are_guarded_and_start_creates_a_visit() {
        let bad = apply_clinic_action(
            &seeded(),
            &json!({ "type": "appointment.transition", "appointmentId": "a-1", "to": "completed" }),
            NOW,
        )
        .unwrap_err();
        assert_eq!(bad.code(), "invalid_transition", "{bad}");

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
        assert_eq!(short.code(), "insufficient_stock", "{short}");

        // Adjusting below zero is refused; a stock-count lift is fine.
        let bad_adjust = apply_pharmacy_action(
            &doc,
            &json!({ "type": "stock.adjust", "batchId": early_batch, "delta": -1.0, "reason": "recount" }),
            PHARMACY_NOW,
        )
        .unwrap_err();
        assert_eq!(bad_adjust.code(), "insufficient_stock", "{bad_adjust}");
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
