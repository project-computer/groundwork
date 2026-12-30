use std::collections::HashSet;

use axum::{
    Json, Router,
    extract::State,
    routing::{get, post},
};
use chrono::Utc;
use serde::Deserialize;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    AppState,
    auth::AuthDevice,
    change_log,
    domain::{
        clinical::{Diagnosis, Owner, Patient},
        sync::{
            EntityType, Mutation, OwnerPayload, PatientPayload, PrescriptionPayload, PullQuery,
            PullResponse, PushRequest, PushResponse, PushResult, TreatmentPayload, VisitPayload,
            VisitSectionPayload, apply_visit_section,
        },
        visit::{Visit, VisitAmendment, VisitAttachment, VisitPrescription, VisitTreatment},
    },
    error::AppError,
    validation,
};

use super::extract::{ApiJson, ApiQuery, CurrentDevice};

/// Maximum number of change-log rows read by one pull. Remaining changes are
/// returned on the next pull via the sequence cursor.
const PULL_CHANGE_LIMIT: i64 = 1_000;

/// Upper bound on one push batch. The request body limit already bounds
/// bytes; this also bounds the number of savepoints in the batch transaction.
const MAX_PUSH_MUTATIONS: usize = 200;

/// Static savepoint name reused for each mutation in a push batch: a
/// per-mutation domain rejection rolls back only its own dedup/effect rows
/// while the rest of the batch still commits together. Savepoints are
/// per-transaction and the name is reusable once rolled back and released.
const SAVEPOINT_SQL: &str = "SAVEPOINT push_mutation";
const RELEASE_SAVEPOINT_SQL: &str = "RELEASE SAVEPOINT push_mutation";
const ROLLBACK_TO_SAVEPOINT_SQL: &str = "ROLLBACK TO SAVEPOINT push_mutation";

const OWNER_SQL: &str = "SELECT id, full_name AS name, phone, email, address, updated_at
     FROM clients WHERE clinic_id = $1 AND id = ANY($2)
     ORDER BY updated_at, id";

const PATIENT_SQL: &str = "SELECT id, client_id AS owner_id, mrn, name, species, breed, sex,
            dob AS birth_date, weight_kg::text AS weight_kg, microchip,
            allergies, medical_alerts, diagnoses, updated_at
     FROM patients WHERE clinic_id = $1 AND id = ANY($2)
     ORDER BY updated_at, id";

const VISITS_SQL: &str = "SELECT * FROM visits
     WHERE clinic_id = $1 AND id = ANY($2)
     ORDER BY updated_at, id";

const TREATMENTS_SQL: &str = "SELECT * FROM visit_treatments
     WHERE clinic_id = $1 AND id = ANY($2)
     ORDER BY performed_at, id";

const PRESCRIPTIONS_SQL: &str = "SELECT * FROM visit_prescriptions
     WHERE clinic_id = $1 AND id = ANY($2)
     ORDER BY id";

const ATTACHMENTS_SQL: &str = "SELECT * FROM visit_attachments
     WHERE clinic_id = $1 AND id = ANY($2) AND upload_status = 'uploaded'
     ORDER BY created_at, id";

const AMENDMENTS_SQL: &str = "SELECT * FROM visit_amendments
     WHERE clinic_id = $1 AND id = ANY($2)
     ORDER BY created_at, id";

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/sync/push", post(push))
        .route("/v1/sync/pull", get(pull))
}

/// Accepts a batch of idempotent mutations. The whole batch runs in one
/// transaction with one per-clinic advisory lock; each mutation is guarded by
/// a savepoint so a locked Visit or missing target is reported per-mutation
/// (rolling back only that mutation's dedup/effect rows) while the rest of
/// the batch still applies and commits together.
pub(crate) async fn push(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiJson(request): ApiJson<PushRequest>,
) -> Result<Json<PushResponse>, AppError> {
    if request.mutations.len() > MAX_PUSH_MUTATIONS {
        return Err(AppError::validation(format!(
            "a push batch may contain at most {MAX_PUSH_MUTATIONS} mutations"
        )));
    }
    for mutation in &request.mutations {
        validation::non_nil(mutation.mutation_id, "mutation_id")?;
        validation::non_nil(mutation.entity_id, "entity_id")?;
    }
    // Parse and validate every payload before touching the database so a bad
    // mutation fails the whole batch with the existing 422 contract and no
    // partial writes. Duplicate mutations still validate first, as before.
    let mut parsed = Vec::with_capacity(request.mutations.len());
    for mutation in &request.mutations {
        parsed.push(ParsedMutation::from_mutation(mutation)?);
    }

    let mut results = Vec::with_capacity(request.mutations.len());
    if !request.mutations.is_empty() {
        let mut tx = state.db.begin().await?;
        change_log::lock_clinic(tx.as_mut(), device.clinic_id).await?;

        for (mutation, parsed) in request.mutations.iter().zip(parsed) {
            sqlx::query(SAVEPOINT_SQL).execute(tx.as_mut()).await?;
            let result = match apply_mutation(&mut tx, device, mutation, parsed).await {
                Ok(result) => {
                    sqlx::query(RELEASE_SAVEPOINT_SQL)
                        .execute(tx.as_mut())
                        .await?;
                    Ok(result)
                }
                Err(error @ (AppError::VisitLocked | AppError::NotFound)) => {
                    sqlx::query(ROLLBACK_TO_SAVEPOINT_SQL)
                        .execute(tx.as_mut())
                        .await?;
                    sqlx::query(RELEASE_SAVEPOINT_SQL)
                        .execute(tx.as_mut())
                        .await?;
                    push_outcome(mutation, Err(error))
                }
                Err(error) => Err(error),
            };
            results.push(result?);
        }

        tx.commit().await?;
    }

    Ok(Json(PushResponse {
        results,
        server_time: Utc::now(),
    }))
}

#[derive(Debug, sqlx::FromRow)]
struct ChangeRow {
    seq: i64,
    entity_type: String,
    entity_id: Uuid,
}

/// Returns entities changed after the client's sequence cursor, scoped to the
/// caller's clinic. The client stores `cursor` as its next `since`.
pub(crate) async fn pull(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiQuery(query): ApiQuery<PullQuery>,
) -> Result<Json<PullResponse>, AppError> {
    let clinic_id = device.clinic_id;
    let since = query.since.unwrap_or(0).max(0);

    let changes = sqlx::query_as::<_, ChangeRow>(
        "SELECT seq, entity_type, entity_id
         FROM change_log
         WHERE clinic_id = $1 AND seq > $2
         ORDER BY seq ASC
         LIMIT $3",
    )
    .bind(clinic_id)
    .bind(since)
    .bind(PULL_CHANGE_LIMIT)
    .fetch_all(&state.db)
    .await?;

    let cursor = changes.last().map_or(since, |row| row.seq);

    let mut owner_ids = HashSet::new();
    let mut patient_ids = HashSet::new();
    let mut visit_ids = HashSet::new();
    let mut treatment_ids = HashSet::new();
    let mut prescription_ids = HashSet::new();
    let mut attachment_ids = HashSet::new();
    let mut amendment_ids = HashSet::new();
    for change in &changes {
        let target = match change.entity_type.as_str() {
            "client" | "owner" => &mut owner_ids,
            "patient" => &mut patient_ids,
            "visit" => &mut visit_ids,
            "visit_treatment" => &mut treatment_ids,
            "visit_prescription" => &mut prescription_ids,
            "visit_attachment" => &mut attachment_ids,
            "visit_amendment" => &mut amendment_ids,
            _ => continue,
        };
        target.insert(change.entity_id);
    }

    let owners = fetch_by_ids::<Owner>(&state.db, clinic_id, owner_ids, OWNER_SQL).await?;
    let patients = fetch_by_ids::<Patient>(&state.db, clinic_id, patient_ids, PATIENT_SQL).await?;
    let visits = fetch_by_ids::<Visit>(&state.db, clinic_id, visit_ids, VISITS_SQL).await?;
    let treatments =
        fetch_by_ids::<VisitTreatment>(&state.db, clinic_id, treatment_ids, TREATMENTS_SQL).await?;
    let prescriptions = fetch_by_ids::<VisitPrescription>(
        &state.db,
        clinic_id,
        prescription_ids,
        PRESCRIPTIONS_SQL,
    )
    .await?;
    let attachments =
        fetch_by_ids::<VisitAttachment>(&state.db, clinic_id, attachment_ids, ATTACHMENTS_SQL)
            .await?;
    let amendments =
        fetch_by_ids::<VisitAmendment>(&state.db, clinic_id, amendment_ids, AMENDMENTS_SQL).await?;

    Ok(Json(PullResponse {
        server_time: Utc::now(),
        cursor,
        owners,
        patients,
        visits,
        treatments,
        prescriptions,
        attachments,
        amendments,
    }))
}

async fn fetch_by_ids<T>(
    pool: &PgPool,
    clinic_id: Uuid,
    ids: HashSet<Uuid>,
    sql: &'static str,
) -> Result<Vec<T>, AppError>
where
    T: for<'r> sqlx::FromRow<'r, sqlx::postgres::PgRow> + Send + Unpin,
{
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let ids: Vec<Uuid> = ids.into_iter().collect();
    Ok(sqlx::query_as::<_, T>(sql)
        .bind(clinic_id)
        .bind(&ids)
        .fetch_all(pool)
        .await?)
}

#[derive(Debug)]
enum ParsedMutation {
    Owner(OwnerPayload),
    Patient(PatientPayload),
    Visit(VisitPayload),
    Section(VisitSectionPayload),
    Treatment(TreatmentPayload),
    Prescription(PrescriptionPayload),
}

impl ParsedMutation {
    fn from_mutation(mutation: &Mutation) -> Result<Self, AppError> {
        match mutation.entity_type {
            EntityType::Owner => {
                let payload: OwnerPayload = parse_payload(mutation, "owner")?;
                validate_owner(&payload)?;
                Ok(Self::Owner(payload))
            }
            EntityType::Patient => {
                let payload: PatientPayload = parse_payload(mutation, "patient")?;
                validate_patient(&payload)?;
                Ok(Self::Patient(payload))
            }
            EntityType::Visit => {
                let payload: VisitPayload = parse_payload(mutation, "visit")?;
                validation::non_nil(payload.patient_id, "patient_id")?;
                Ok(Self::Visit(payload))
            }
            EntityType::VisitSection => {
                let payload = parse_payload(mutation, "visit_section")?;
                validation::visit_section(&payload)?;
                Ok(Self::Section(payload))
            }
            EntityType::VisitTreatment => {
                let payload: TreatmentPayload = parse_payload(mutation, "visit_treatment")?;
                validate_treatment(&payload)?;
                Ok(Self::Treatment(payload))
            }
            EntityType::VisitPrescription => {
                let payload: PrescriptionPayload = parse_payload(mutation, "visit_prescription")?;
                validate_prescription(&payload)?;
                Ok(Self::Prescription(payload))
            }
        }
    }
}

fn parse_payload<'de, T: Deserialize<'de>>(
    mutation: &'de Mutation,
    label: &str,
) -> Result<T, AppError> {
    T::deserialize(&mutation.payload)
        .map_err(|error| AppError::validation(format!("invalid {label} payload: {error}")))
}

fn validate_owner(payload: &OwnerPayload) -> Result<(), AppError> {
    if payload.name.trim().is_empty() || payload.phone.trim().is_empty() {
        return Err(AppError::validation(
            "an owner needs a non-empty name and phone",
        ));
    }
    validation::bounded_text(
        payload.name.trim(),
        "owner name",
        validation::MAX_SHORT_TEXT,
    )?;
    validation::bounded_text(payload.phone.trim(), "owner phone", 60)?;
    validation::optional_text(payload.email.as_deref(), "owner email", 254)?;
    validation::optional_text(payload.address.as_deref(), "owner address", 500)?;
    Ok(())
}

pub(crate) struct PatientFields<'a> {
    pub name: &'a str,
    pub species: &'a str,
    pub mrn: &'a str,
    pub breed: &'a str,
    pub sex: &'a str,
    pub weight_kg: Option<&'a str>,
    pub microchip: Option<&'a str>,
    pub allergies: &'a [String],
    pub medical_alerts: &'a [String],
    pub diagnoses: &'a [Diagnosis],
}

pub(crate) fn validate_patient_fields(fields: &PatientFields<'_>) -> Result<(), AppError> {
    validation::required_text(fields.name, "patient name", validation::MAX_SHORT_TEXT)?;
    validation::required_text(fields.species, "species", 60)?;
    validation::bounded_text(fields.breed, "breed", 100)?;
    validation::bounded_text(fields.sex, "sex", 40)?;
    validation::bounded_text(fields.mrn, "mrn", 64)?;
    validation::optional_text(fields.microchip, "microchip", 64)?;
    validation::text_list(fields.allergies, "allergies", validation::MAX_LIST_ITEMS)?;
    validation::text_list(
        fields.medical_alerts,
        "medical_alerts",
        validation::MAX_LIST_ITEMS,
    )?;
    validation::diagnoses(fields.diagnoses)?;
    if let Some(weight) = fields.weight_kg
        && !weight.trim().is_empty()
    {
        let parsed = weight.trim().parse::<f64>().map_err(|_| {
            AppError::validation(format!("weight_kg must be a number, got {weight:?}"))
        })?;
        if !parsed.is_finite() || !(0.0..=9999.99).contains(&parsed) {
            return Err(AppError::validation(
                "weight_kg must be between 0 and 9999.99",
            ));
        }
    }
    Ok(())
}

fn validate_patient(payload: &PatientPayload) -> Result<(), AppError> {
    if payload.name.trim().is_empty() || payload.species.trim().is_empty() {
        return Err(AppError::validation(
            "a patient needs a non-empty name and species",
        ));
    }
    validation::non_nil(payload.owner_id, "owner_id")?;
    validate_patient_fields(&PatientFields {
        name: &payload.name,
        species: &payload.species,
        mrn: &payload.mrn,
        breed: &payload.breed,
        sex: &payload.sex,
        weight_kg: payload.weight_kg.as_deref(),
        microchip: payload.microchip.as_deref(),
        allergies: &payload.allergies,
        medical_alerts: &payload.medical_alerts,
        diagnoses: &payload.diagnoses,
    })
}

fn validate_treatment(payload: &TreatmentPayload) -> Result<(), AppError> {
    validation::non_nil(payload.visit_id, "visit_id")?;
    validation::bounded_text(&payload.name, "treatment name", validation::MAX_SHORT_TEXT)?;
    validation::bounded_text(
        &payload.notes,
        "treatment notes",
        validation::MAX_MEDIUM_TEXT,
    )?;
    Ok(())
}

fn validate_prescription(payload: &PrescriptionPayload) -> Result<(), AppError> {
    validation::non_nil(payload.visit_id, "visit_id")?;
    for (label, value) in [
        ("medication", payload.medication.as_str()),
        ("dose", payload.dose.as_str()),
        ("route", payload.route.as_str()),
        ("frequency", payload.frequency.as_str()),
        ("duration", payload.duration.as_str()),
        ("quantity", payload.quantity.as_str()),
    ] {
        validation::bounded_text(value, label, validation::MAX_SHORT_TEXT)?;
    }
    validation::bounded_text(
        &payload.instructions,
        "instructions",
        validation::MAX_MEDIUM_TEXT,
    )?;
    Ok(())
}

fn push_outcome(
    mutation: &Mutation,
    outcome: Result<PushResult, AppError>,
) -> Result<PushResult, AppError> {
    match outcome {
        Ok(result) => Ok(result),
        Err(AppError::VisitLocked) => Ok(PushResult::rejected(
            mutation.mutation_id,
            "VISIT_LOCKED",
            "visit is finalized; submit an amendment instead",
        )),
        Err(AppError::NotFound) => {
            let (code, message) = match mutation.entity_type {
                EntityType::VisitSection
                | EntityType::VisitTreatment
                | EntityType::VisitPrescription => (
                    "VISIT_NOT_FOUND",
                    "the target visit does not exist on this server",
                ),
                EntityType::Owner => (
                    "NOT_FOUND",
                    "the target owner does not exist on this server",
                ),
                EntityType::Patient => (
                    "NOT_FOUND",
                    "the target patient or its owner does not exist on this server",
                ),
                EntityType::Visit => (
                    "NOT_FOUND",
                    "the target visit or its patient does not exist on this server",
                ),
            };
            Ok(PushResult::rejected(mutation.mutation_id, code, message))
        }
        Err(error) => Err(error),
    }
}

async fn apply_mutation(
    tx: &mut Transaction<'_, Postgres>,
    device: AuthDevice,
    mutation: &Mutation,
    parsed: ParsedMutation,
) -> Result<PushResult, AppError> {
    let clinic_id = device.clinic_id;
    let device_id = Some(device.device_id);

    // The deduplication log is written in the same transaction as the effect:
    // a retry of an applied mutation is a no-op, and a rolled-back mutation can
    // be retried safely. Deduplication is per clinic.
    let fresh = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO processed_mutations (clinic_id, mutation_id) VALUES ($1, $2)
         ON CONFLICT (clinic_id, mutation_id) DO NOTHING
         RETURNING mutation_id",
    )
    .bind(clinic_id)
    .bind(mutation.mutation_id)
    .fetch_optional(tx.as_mut())
    .await?;

    if fresh.is_none() {
        return Ok(PushResult::duplicate(mutation.mutation_id));
    }

    match parsed {
        ParsedMutation::Owner(payload) => {
            apply_owner(tx, clinic_id, mutation.entity_id, &payload, device_id).await?;
        }
        ParsedMutation::Patient(payload) => {
            apply_patient(tx, clinic_id, mutation.entity_id, &payload, device_id).await?;
        }
        ParsedMutation::Visit(payload) => {
            apply_visit_mutation(tx, clinic_id, mutation.entity_id, &payload, device_id).await?;
        }
        ParsedMutation::Section(payload) => {
            let visit = locked_visit(tx, clinic_id, mutation.entity_id).await?;
            apply_section(
                tx,
                clinic_id,
                visit,
                &payload,
                mutation.client_timestamp,
                device_id,
            )
            .await?;
        }
        ParsedMutation::Treatment(payload) => {
            let visit = locked_visit(tx, clinic_id, payload.visit_id).await?;
            apply_treatment(tx, clinic_id, visit.id, mutation.entity_id, &payload).await?;
            touch_visit(tx, clinic_id, visit.id, device_id).await?;
            change_log::record(
                tx.as_mut(),
                clinic_id,
                "visit_treatment",
                mutation.entity_id,
                device_id,
            )
            .await?;
        }
        ParsedMutation::Prescription(payload) => {
            let visit = locked_visit(tx, clinic_id, payload.visit_id).await?;
            apply_prescription(tx, clinic_id, visit.id, mutation.entity_id, &payload).await?;
            touch_visit(tx, clinic_id, visit.id, device_id).await?;
            change_log::record(
                tx.as_mut(),
                clinic_id,
                "visit_prescription",
                mutation.entity_id,
                device_id,
            )
            .await?;
        }
    }

    Ok(PushResult::applied(mutation.mutation_id))
}

/// Locks a Draft Visit for a child-field mutation. Finalized visits are
/// rejected with `VisitLocked` and missing/cross-clinic ids with `NotFound`.
async fn locked_visit(
    tx: &mut Transaction<'_, Postgres>,
    clinic_id: Uuid,
    visit_id: Uuid,
) -> Result<Visit, AppError> {
    let visit = sqlx::query_as::<_, Visit>(
        "SELECT * FROM visits WHERE id = $1 AND clinic_id = $2 FOR UPDATE",
    )
    .bind(visit_id)
    .bind(clinic_id)
    .fetch_optional(tx.as_mut())
    .await?
    .ok_or(AppError::NotFound)?;
    if visit.status.is_locked() {
        return Err(AppError::VisitLocked);
    }
    Ok(visit)
}

async fn apply_owner(
    tx: &mut Transaction<'_, Postgres>,
    clinic_id: Uuid,
    owner_id: Uuid,
    payload: &OwnerPayload,
    device_id: Option<Uuid>,
) -> Result<(), AppError> {
    let updated = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO clients (id, clinic_id, full_name, phone, email, address, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (id) DO UPDATE
         SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone,
             email = EXCLUDED.email, address = EXCLUDED.address, updated_at = NOW()
         WHERE clients.clinic_id = EXCLUDED.clinic_id
         RETURNING id",
    )
    .bind(owner_id)
    .bind(clinic_id)
    .bind(payload.name.trim())
    .bind(payload.phone.trim())
    .bind(&payload.email)
    .bind(&payload.address)
    .fetch_optional(tx.as_mut())
    .await?;
    if updated.is_none() {
        return Err(AppError::NotFound);
    }
    change_log::record(tx.as_mut(), clinic_id, "client", owner_id, device_id).await?;
    Ok(())
}

async fn apply_patient(
    tx: &mut Transaction<'_, Postgres>,
    clinic_id: Uuid,
    patient_id: Uuid,
    payload: &PatientPayload,
    device_id: Option<Uuid>,
) -> Result<(), AppError> {
    let owner_exists =
        sqlx::query_scalar::<_, Uuid>("SELECT id FROM clients WHERE id = $1 AND clinic_id = $2")
            .bind(payload.owner_id)
            .bind(clinic_id)
            .fetch_optional(tx.as_mut())
            .await?
            .is_some();
    if !owner_exists {
        return Err(AppError::NotFound);
    }

    let allergies = serde_json::to_value(&payload.allergies)
        .map_err(|error| AppError::validation(format!("invalid allergies: {error}")))?;
    let medical_alerts = serde_json::to_value(&payload.medical_alerts)
        .map_err(|error| AppError::validation(format!("invalid medical_alerts: {error}")))?;
    let diagnoses = serde_json::to_value(&payload.diagnoses)
        .map_err(|error| AppError::validation(format!("invalid diagnoses: {error}")))?;
    let weight = payload
        .weight_kg
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());

    let updated = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO patients
             (id, clinic_id, client_id, mrn, name, species, breed, sex, dob, weight_kg,
              microchip, allergies, medical_alerts, diagnoses, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
                 NULLIF($10, '')::numeric(6, 2), $11, $12, $13, $14, NOW())
         ON CONFLICT (id) DO UPDATE
         SET client_id = EXCLUDED.client_id, mrn = EXCLUDED.mrn, name = EXCLUDED.name,
             species = EXCLUDED.species, breed = EXCLUDED.breed, sex = EXCLUDED.sex,
             dob = EXCLUDED.dob, weight_kg = EXCLUDED.weight_kg,
             microchip = EXCLUDED.microchip, allergies = EXCLUDED.allergies,
             medical_alerts = EXCLUDED.medical_alerts, diagnoses = EXCLUDED.diagnoses,
             updated_at = NOW()
         WHERE patients.clinic_id = EXCLUDED.clinic_id
         RETURNING id",
    )
    .bind(patient_id)
    .bind(clinic_id)
    .bind(payload.owner_id)
    .bind(payload.mrn.trim())
    .bind(payload.name.trim())
    .bind(payload.species.trim())
    .bind(payload.breed.trim())
    .bind(payload.sex.trim())
    .bind(payload.birth_date)
    .bind(weight)
    .bind(payload.microchip.as_deref().map(str::trim))
    .bind(&allergies)
    .bind(&medical_alerts)
    .bind(&diagnoses)
    .fetch_optional(tx.as_mut())
    .await?;
    if updated.is_none() {
        return Err(AppError::NotFound);
    }
    change_log::record(tx.as_mut(), clinic_id, "patient", patient_id, device_id).await?;
    Ok(())
}

async fn apply_visit_mutation(
    tx: &mut Transaction<'_, Postgres>,
    clinic_id: Uuid,
    visit_id: Uuid,
    payload: &VisitPayload,
    device_id: Option<Uuid>,
) -> Result<(), AppError> {
    let patient_exists =
        sqlx::query_scalar::<_, Uuid>("SELECT id FROM patients WHERE id = $1 AND clinic_id = $2")
            .bind(payload.patient_id)
            .bind(clinic_id)
            .fetch_optional(tx.as_mut())
            .await?
            .is_some();
    if !patient_exists {
        return Err(AppError::NotFound);
    }

    let existing = sqlx::query_scalar::<_, crate::domain::visit::VisitStatus>(
        "SELECT status FROM visits WHERE id = $1 AND clinic_id = $2 FOR UPDATE",
    )
    .bind(visit_id)
    .bind(clinic_id)
    .fetch_optional(tx.as_mut())
    .await?;

    match existing {
        Some(status) if status.is_locked() => return Err(AppError::VisitLocked),
        Some(_) => {
            sqlx::query(
                "UPDATE visits
                 SET opened_at = COALESCE($3, opened_at), updated_at = NOW()
                 WHERE id = $1 AND clinic_id = $2",
            )
            .bind(visit_id)
            .bind(clinic_id)
            .bind(payload.opened_at)
            .execute(tx.as_mut())
            .await?;
        }
        None => {
            let inserted = sqlx::query_scalar::<_, Uuid>(
                "INSERT INTO visits (id, clinic_id, patient_id, veterinarian_id, opened_at)
                 VALUES ($1, $2, $3, $4, COALESCE($5, NOW()))
                 ON CONFLICT (id) DO NOTHING
                 RETURNING id",
            )
            .bind(visit_id)
            .bind(clinic_id)
            .bind(payload.patient_id)
            .bind(device_id.unwrap_or_else(Uuid::nil))
            .bind(payload.opened_at)
            .fetch_optional(tx.as_mut())
            .await?;
            if inserted.is_none() {
                return Err(AppError::NotFound);
            }
        }
    }
    change_log::record(tx.as_mut(), clinic_id, "visit", visit_id, device_id).await?;
    Ok(())
}

async fn apply_section(
    tx: &mut Transaction<'_, Postgres>,
    clinic_id: Uuid,
    mut visit: Visit,
    payload: &VisitSectionPayload,
    client_timestamp: i64,
    device_id: Option<Uuid>,
) -> Result<(), AppError> {
    if apply_visit_section(&mut visit, payload, client_timestamp) {
        sqlx::query(
            "UPDATE visits
             SET cc = $2, hx = $3, pe_vitals = $4, pe_notes = $5, assessment = $6,
                 diagnoses = $7, plan = $8, follow_up_date = $9, field_versions = $10,
                 version = version + 1, updated_at = NOW()
             WHERE id = $1 AND clinic_id = $11",
        )
        .bind(visit.id)
        .bind(&visit.cc)
        .bind(&visit.hx)
        .bind(&visit.pe_vitals)
        .bind(&visit.pe_notes)
        .bind(&visit.assessment)
        .bind(&visit.diagnoses)
        .bind(&visit.plan)
        .bind(visit.follow_up_date)
        .bind(&visit.field_versions)
        .bind(clinic_id)
        .execute(&mut **tx)
        .await?;
        change_log::record(tx, clinic_id, "visit", visit.id, device_id).await?;
    }
    Ok(())
}

async fn apply_treatment(
    tx: &mut Transaction<'_, Postgres>,
    clinic_id: Uuid,
    visit_id: Uuid,
    treatment_id: Uuid,
    payload: &TreatmentPayload,
) -> Result<(), AppError> {
    let result = sqlx::query(
        "INSERT INTO visit_treatments
             (id, clinic_id, visit_id, name, notes, performed_at, deleted_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), CASE WHEN $6 THEN NOW() ELSE NULL END, NOW())
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, notes = EXCLUDED.notes,
             deleted_at = EXCLUDED.deleted_at, updated_at = NOW()
         WHERE visit_treatments.clinic_id = EXCLUDED.clinic_id
           AND visit_treatments.visit_id = EXCLUDED.visit_id",
    )
    .bind(treatment_id)
    .bind(clinic_id)
    .bind(visit_id)
    .bind(&payload.name)
    .bind(&payload.notes)
    .bind(payload.deleted)
    .execute(&mut **tx)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

async fn apply_prescription(
    tx: &mut Transaction<'_, Postgres>,
    clinic_id: Uuid,
    visit_id: Uuid,
    prescription_id: Uuid,
    payload: &PrescriptionPayload,
) -> Result<(), AppError> {
    let result = sqlx::query(
        "INSERT INTO visit_prescriptions
             (id, clinic_id, visit_id, medication, dose, route, frequency, duration,
              quantity, instructions, deleted_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                 CASE WHEN $11 THEN NOW() ELSE NULL END, NOW())
         ON CONFLICT (id) DO UPDATE
         SET medication = EXCLUDED.medication, dose = EXCLUDED.dose,
             route = EXCLUDED.route, frequency = EXCLUDED.frequency,
             duration = EXCLUDED.duration, quantity = EXCLUDED.quantity,
             instructions = EXCLUDED.instructions, deleted_at = EXCLUDED.deleted_at,
             updated_at = NOW()
         WHERE visit_prescriptions.clinic_id = EXCLUDED.clinic_id
           AND visit_prescriptions.visit_id = EXCLUDED.visit_id",
    )
    .bind(prescription_id)
    .bind(clinic_id)
    .bind(visit_id)
    .bind(&payload.medication)
    .bind(&payload.dose)
    .bind(&payload.route)
    .bind(&payload.frequency)
    .bind(&payload.duration)
    .bind(&payload.quantity)
    .bind(&payload.instructions)
    .bind(payload.deleted)
    .execute(&mut **tx)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Marks the Visit as changed and appends a change-log row so other devices
/// receive it (with its changed children) on the next pull.
async fn touch_visit(
    tx: &mut Transaction<'_, Postgres>,
    clinic_id: Uuid,
    visit_id: Uuid,
    device_id: Option<Uuid>,
) -> Result<(), AppError> {
    sqlx::query("UPDATE visits SET updated_at = NOW() WHERE id = $1 AND clinic_id = $2")
        .bind(visit_id)
        .bind(clinic_id)
        .execute(&mut **tx)
        .await?;
    change_log::record(tx, clinic_id, "visit", visit_id, device_id).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{ParsedMutation, push_outcome};
    use crate::{
        domain::sync::{EntityType, Mutation, MutationStatus, PushResult, VisitSection},
        error::AppError,
    };
    use serde_json::{Value, json};
    use uuid::Uuid;

    fn mutation(entity_type: EntityType, entity_id: Uuid, payload: Value) -> Mutation {
        Mutation {
            mutation_id: Uuid::from_u128(100),
            entity_type,
            entity_id,
            payload,
            client_timestamp: 1,
        }
    }

    #[test]
    fn parses_typed_mutation_payloads() {
        let visit_id = Uuid::from_u128(10);
        let section_mutation = mutation(
            EntityType::VisitSection,
            visit_id,
            json!({"section": "cc", "cc": "vomiting"}),
        );
        let parsed =
            ParsedMutation::from_mutation(&section_mutation).expect("valid visit_section payload");
        match parsed {
            ParsedMutation::Section(payload) => {
                assert_eq!(payload.section, VisitSection::Cc);
                assert_eq!(payload.cc.as_deref(), Some("vomiting"));
            }
            other => panic!("expected a visit section, got {other:?}"),
        }

        let treatment_mutation = mutation(
            EntityType::VisitTreatment,
            Uuid::from_u128(11),
            json!({"visit_id": visit_id, "name": "IV fluids"}),
        );
        assert!(matches!(
            ParsedMutation::from_mutation(&treatment_mutation),
            Ok(ParsedMutation::Treatment(_))
        ));

        let prescription_mutation = mutation(
            EntityType::VisitPrescription,
            Uuid::from_u128(12),
            json!({
                "visit_id": visit_id,
                "medication": "Amoxicillin",
                "dose": "250 mg",
                "route": "PO",
                "frequency": "BID",
                "duration": "7 days",
                "quantity": "14 tablets"
            }),
        );
        assert!(matches!(
            ParsedMutation::from_mutation(&prescription_mutation),
            Ok(ParsedMutation::Prescription(_))
        ));

        let owner_mutation = mutation(
            EntityType::Owner,
            Uuid::from_u128(13),
            json!({"name": "Somchai", "phone": "0800000000", "address": "Bangkok"}),
        );
        assert!(matches!(
            ParsedMutation::from_mutation(&owner_mutation),
            Ok(ParsedMutation::Owner(_))
        ));

        let patient_mutation = mutation(
            EntityType::Patient,
            Uuid::from_u128(14),
            json!({
                "owner_id": Uuid::from_u128(13),
                "mrn": "PT-2026-0001",
                "name": "Mochi",
                "species": "Cat",
                "allergies": ["chicken"],
                "medical_alerts": [],
                "diagnoses": []
            }),
        );
        assert!(matches!(
            ParsedMutation::from_mutation(&patient_mutation),
            Ok(ParsedMutation::Patient(_))
        ));

        let visit_mutation = mutation(
            EntityType::Visit,
            visit_id,
            json!({"patient_id": Uuid::from_u128(14)}),
        );
        assert!(matches!(
            ParsedMutation::from_mutation(&visit_mutation),
            Ok(ParsedMutation::Visit(_))
        ));
    }

    #[test]
    fn invalid_payloads_name_the_operation() {
        let invalid = mutation(
            EntityType::VisitPrescription,
            Uuid::from_u128(11),
            json!({"visit_id": Uuid::nil()}),
        );
        let error = ParsedMutation::from_mutation(&invalid)
            .expect_err("missing prescription fields should fail");
        assert!(
            error
                .to_string()
                .starts_with("invalid request: invalid visit_prescription payload:")
        );

        let invalid_weight = mutation(
            EntityType::Patient,
            Uuid::from_u128(14),
            json!({
                "owner_id": Uuid::from_u128(13),
                "mrn": "PT-2026-0001",
                "name": "Mochi",
                "species": "Cat",
                "weight_kg": "heavy"
            }),
        );
        assert!(ParsedMutation::from_mutation(&invalid_weight).is_err());
    }

    #[test]
    fn reports_locked_and_missing_visits_per_mutation() {
        let request = mutation(EntityType::VisitSection, Uuid::nil(), json!({}));

        let applied = push_outcome(&request, Ok(PushResult::applied(request.mutation_id)))
            .expect("applied results pass through");
        assert_eq!(applied.status, MutationStatus::Applied);

        let locked = push_outcome(&request, Err(AppError::VisitLocked))
            .expect("locked visits become per-mutation rejections");
        assert_eq!(locked.mutation_id, request.mutation_id);
        assert_eq!(locked.status, MutationStatus::Rejected);
        assert_eq!(locked.code.as_deref(), Some("VISIT_LOCKED"));

        let missing = push_outcome(&request, Err(AppError::NotFound))
            .expect("missing visits become per-mutation rejections");
        assert_eq!(missing.status, MutationStatus::Rejected);
        assert_eq!(missing.code.as_deref(), Some("VISIT_NOT_FOUND"));

        let missing_owner = push_outcome(
            &mutation(EntityType::Owner, Uuid::nil(), json!({})),
            Err(AppError::NotFound),
        )
        .expect("missing owners are rejected per mutation");
        assert_eq!(missing_owner.code.as_deref(), Some("NOT_FOUND"));

        assert!(
            push_outcome(&request, Err(AppError::validation("bad payload"))).is_err(),
            "validation errors should fail the batch"
        );
    }
}
