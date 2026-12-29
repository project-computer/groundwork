use axum::{
    Json, Router,
    extract::State,
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use serde::de::DeserializeOwned;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    AppState,
    domain::{
        sync::{
            EntityType, Mutation, PrescriptionPayload, PullQuery, PullResponse, PushRequest,
            PushResponse, PushResult, TreatmentPayload, VisitSectionPayload, apply_visit_section,
        },
        visit::{Visit, VisitAttachment, VisitPrescription, VisitTreatment},
    },
    error::AppError,
};

use super::extract::{ApiJson, ApiQuery};

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/sync/push", post(push))
        .route("/v1/sync/pull", get(pull))
}

/// Accepts a batch of idempotent mutations. Each mutation is applied in its
/// own transaction; a locked Visit is reported per-mutation so the client can
/// offer the amendment dialog without losing the rest of the batch.
pub(crate) async fn push(
    State(state): State<AppState>,
    ApiJson(request): ApiJson<PushRequest>,
) -> Result<Json<PushResponse>, AppError> {
    let mut results = Vec::with_capacity(request.mutations.len());
    for mutation in &request.mutations {
        results.push(push_outcome(
            mutation,
            apply_mutation(&state.db, mutation).await,
        )?);
    }
    Ok(Json(PushResponse {
        results,
        server_time: Utc::now(),
    }))
}

/// Returns everything changed after the client's cursor. The client stores
/// `server_time` as its next `since`.
pub(crate) async fn pull(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<PullQuery>,
) -> Result<Json<PullResponse>, AppError> {
    let server_time = Utc::now();
    let since = query.since.unwrap_or(DateTime::<Utc>::MIN_UTC);

    let visits = sqlx::query_as::<_, Visit>(
        "SELECT * FROM visits WHERE updated_at > $1 AND updated_at <= $2 ORDER BY updated_at",
    )
    .bind(since)
    .bind(server_time)
    .fetch_all(&state.db)
    .await?;

    let visit_ids: Vec<Uuid> = visits.iter().map(|visit| visit.id).collect();

    let (treatments, prescriptions, attachments) = if visit_ids.is_empty() {
        (Vec::new(), Vec::new(), Vec::new())
    } else {
        let treatments = sqlx::query_as::<_, VisitTreatment>(
            "SELECT * FROM visit_treatments WHERE visit_id = ANY($1) ORDER BY performed_at",
        )
        .bind(&visit_ids)
        .fetch_all(&state.db)
        .await?;
        let prescriptions = sqlx::query_as::<_, VisitPrescription>(
            "SELECT * FROM visit_prescriptions WHERE visit_id = ANY($1) ORDER BY id",
        )
        .bind(&visit_ids)
        .fetch_all(&state.db)
        .await?;
        let attachments = sqlx::query_as::<_, VisitAttachment>(
            "SELECT * FROM visit_attachments WHERE visit_id = ANY($1) ORDER BY created_at",
        )
        .bind(&visit_ids)
        .fetch_all(&state.db)
        .await?;
        (treatments, prescriptions, attachments)
    };

    Ok(Json(PullResponse {
        server_time,
        visits,
        treatments,
        prescriptions,
        attachments,
    }))
}

#[derive(Debug)]
enum ParsedMutation {
    Section(VisitSectionPayload),
    Treatment(TreatmentPayload),
    Prescription(PrescriptionPayload),
}

impl ParsedMutation {
    fn from_mutation(mutation: &Mutation) -> Result<Self, AppError> {
        match mutation.entity_type {
            EntityType::VisitSection => parse_payload(mutation, "visit_section").map(Self::Section),
            EntityType::VisitTreatment => {
                parse_payload(mutation, "visit_treatment").map(Self::Treatment)
            }
            EntityType::VisitPrescription => {
                parse_payload(mutation, "visit_prescription").map(Self::Prescription)
            }
        }
    }

    fn visit_id(&self, mutation: &Mutation) -> Uuid {
        match self {
            Self::Section(_) => mutation.entity_id,
            Self::Treatment(payload) => payload.visit_id,
            Self::Prescription(payload) => payload.visit_id,
        }
    }
}

fn parse_payload<T: DeserializeOwned>(mutation: &Mutation, label: &str) -> Result<T, AppError> {
    serde_json::from_value(mutation.payload.clone())
        .map_err(|error| AppError::validation(format!("invalid {label} payload: {error}")))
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
        Err(AppError::NotFound) => Ok(PushResult::rejected(
            mutation.mutation_id,
            "VISIT_NOT_FOUND",
            "the target visit does not exist on this server",
        )),
        Err(error) => Err(error),
    }
}

async fn apply_mutation(pool: &PgPool, mutation: &Mutation) -> Result<PushResult, AppError> {
    let parsed = ParsedMutation::from_mutation(mutation)?;
    let visit_id = parsed.visit_id(mutation);

    let mut tx = pool.begin().await?;

    // The deduplication log is written in the same transaction as the effect:
    // a retry of an applied mutation is a no-op, and a rolled-back mutation can
    // be retried safely.
    let fresh = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO processed_mutations (mutation_id) VALUES ($1)
         ON CONFLICT (mutation_id) DO NOTHING
         RETURNING mutation_id",
    )
    .bind(mutation.mutation_id)
    .fetch_optional(&mut *tx)
    .await?;

    if fresh.is_none() {
        tx.commit().await?;
        return Ok(PushResult::duplicate(mutation.mutation_id));
    }

    let visit = sqlx::query_as::<_, Visit>("SELECT * FROM visits WHERE id = $1 FOR UPDATE")
        .bind(visit_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(AppError::NotFound)?;

    if visit.status.is_locked() {
        return Err(AppError::VisitLocked);
    }

    match parsed {
        ParsedMutation::Section(payload) => {
            apply_section(&mut tx, visit, &payload, mutation.client_timestamp).await?;
        }
        ParsedMutation::Treatment(payload) => {
            apply_treatment(&mut tx, visit_id, mutation.entity_id, &payload).await?;
            touch_visit(&mut tx, visit_id).await?;
        }
        ParsedMutation::Prescription(payload) => {
            apply_prescription(&mut tx, visit_id, mutation.entity_id, &payload).await?;
            touch_visit(&mut tx, visit_id).await?;
        }
    }

    tx.commit().await?;
    Ok(PushResult::applied(mutation.mutation_id))
}

async fn apply_section(
    tx: &mut Transaction<'_, Postgres>,
    mut visit: Visit,
    payload: &VisitSectionPayload,
    client_timestamp: i64,
) -> Result<(), AppError> {
    if apply_visit_section(&mut visit, payload, client_timestamp) {
        sqlx::query(
            "UPDATE visits
             SET cc = $2, hx = $3, pe_vitals = $4, pe_notes = $5, assessment = $6,
                 plan = $7, follow_up_date = $8, field_versions = $9,
                 version = version + 1, updated_at = NOW()
             WHERE id = $1",
        )
        .bind(visit.id)
        .bind(&visit.cc)
        .bind(&visit.hx)
        .bind(&visit.pe_vitals)
        .bind(&visit.pe_notes)
        .bind(&visit.assessment)
        .bind(&visit.plan)
        .bind(visit.follow_up_date)
        .bind(&visit.field_versions)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

async fn apply_treatment(
    tx: &mut Transaction<'_, Postgres>,
    visit_id: Uuid,
    treatment_id: Uuid,
    payload: &TreatmentPayload,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO visit_treatments
             (id, visit_id, name, notes, performed_at, deleted_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), CASE WHEN $5 THEN NOW() ELSE NULL END, NOW())
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, notes = EXCLUDED.notes,
             deleted_at = EXCLUDED.deleted_at, updated_at = NOW()
         WHERE visit_treatments.visit_id = EXCLUDED.visit_id",
    )
    .bind(treatment_id)
    .bind(visit_id)
    .bind(&payload.name)
    .bind(&payload.notes)
    .bind(payload.deleted)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

async fn apply_prescription(
    tx: &mut Transaction<'_, Postgres>,
    visit_id: Uuid,
    prescription_id: Uuid,
    payload: &PrescriptionPayload,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO visit_prescriptions
             (id, visit_id, medication, dose, route, frequency, duration, quantity,
              instructions, deleted_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
                 CASE WHEN $10 THEN NOW() ELSE NULL END, NOW())
         ON CONFLICT (id) DO UPDATE
         SET medication = EXCLUDED.medication, dose = EXCLUDED.dose,
             route = EXCLUDED.route, frequency = EXCLUDED.frequency,
             duration = EXCLUDED.duration, quantity = EXCLUDED.quantity,
             instructions = EXCLUDED.instructions, deleted_at = EXCLUDED.deleted_at,
             updated_at = NOW()
         WHERE visit_prescriptions.visit_id = EXCLUDED.visit_id",
    )
    .bind(prescription_id)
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
    Ok(())
}

/// Marks the Visit as changed so `GET /v1/sync/pull` returns it (with all of
/// its child rows) to other devices.
async fn touch_visit(tx: &mut Transaction<'_, Postgres>, visit_id: Uuid) -> Result<(), AppError> {
    sqlx::query("UPDATE visits SET updated_at = NOW() WHERE id = $1")
        .bind(visit_id)
        .execute(&mut **tx)
        .await?;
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
        assert_eq!(parsed.visit_id(&section_mutation), visit_id);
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

        assert!(
            push_outcome(&request, Err(AppError::validation("bad payload"))).is_err(),
            "validation errors should fail the batch"
        );
    }
}
