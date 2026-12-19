use axum::{
    Json,
    extract::{Query, State},
};
use chrono::{DateTime, Utc};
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

/// Accepts a batch of idempotent mutations. Each mutation is applied in its
/// own transaction; a locked Visit is reported per-mutation so the client can
/// offer the amendment dialog without losing the rest of the batch.
pub async fn push(
    State(state): State<AppState>,
    Json(request): Json<PushRequest>,
) -> Result<Json<PushResponse>, AppError> {
    let mut results = Vec::with_capacity(request.mutations.len());
    for mutation in &request.mutations {
        match apply_mutation(&state.db, mutation).await {
            Ok(result) => results.push(result),
            Err(AppError::VisitLocked) => results.push(PushResult::rejected(
                mutation.mutation_id,
                "VISIT_LOCKED",
                "visit is finalized; submit an amendment instead",
            )),
            Err(AppError::NotFound) => results.push(PushResult::rejected(
                mutation.mutation_id,
                "VISIT_NOT_FOUND",
                "the target visit does not exist on this server",
            )),
            Err(error) => return Err(error),
        }
    }
    Ok(Json(PushResponse {
        results,
        server_time: Utc::now(),
    }))
}

/// Returns everything changed after the client's cursor. The client stores
/// `server_time` as its next `since`.
pub async fn pull(
    State(state): State<AppState>,
    Query(query): Query<PullQuery>,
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

enum ParsedMutation {
    Section(VisitSectionPayload),
    Treatment(TreatmentPayload),
    Prescription(PrescriptionPayload),
}

async fn apply_mutation(pool: &PgPool, mutation: &Mutation) -> Result<PushResult, AppError> {
    let parsed = match mutation.entity_type {
        EntityType::VisitSection => {
            ParsedMutation::Section(serde_json::from_value(mutation.payload.clone()).map_err(
                |error| AppError::Validation(format!("invalid visit_section payload: {error}")),
            )?)
        }
        EntityType::VisitTreatment => {
            ParsedMutation::Treatment(serde_json::from_value(mutation.payload.clone()).map_err(
                |error| AppError::Validation(format!("invalid visit_treatment payload: {error}")),
            )?)
        }
        EntityType::VisitPrescription => ParsedMutation::Prescription(
            serde_json::from_value(mutation.payload.clone()).map_err(|error| {
                AppError::Validation(format!("invalid visit_prescription payload: {error}"))
            })?,
        ),
    };

    let visit_id = match &parsed {
        ParsedMutation::Section(_) => mutation.entity_id,
        ParsedMutation::Treatment(payload) => payload.visit_id,
        ParsedMutation::Prescription(payload) => payload.visit_id,
    };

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
            let mut visit = visit;
            let changed = apply_visit_section(&mut visit, &payload, mutation.client_timestamp);
            if changed {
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
                .execute(&mut *tx)
                .await?;
            }
        }
        ParsedMutation::Treatment(payload) => {
            sqlx::query(
                "INSERT INTO visit_treatments
                     (id, visit_id, name, notes, performed_at, deleted_at, updated_at)
                 VALUES ($1, $2, $3, $4, NOW(), CASE WHEN $5 THEN NOW() ELSE NULL END, NOW())
                 ON CONFLICT (id) DO UPDATE
                 SET name = EXCLUDED.name, notes = EXCLUDED.notes,
                     deleted_at = EXCLUDED.deleted_at, updated_at = NOW()
                 WHERE visit_treatments.visit_id = EXCLUDED.visit_id",
            )
            .bind(mutation.entity_id)
            .bind(visit_id)
            .bind(&payload.name)
            .bind(&payload.notes)
            .bind(payload.deleted)
            .execute(&mut *tx)
            .await?;
            touch_visit(&mut tx, visit_id).await?;
        }
        ParsedMutation::Prescription(payload) => {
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
            .bind(mutation.entity_id)
            .bind(visit_id)
            .bind(&payload.medication)
            .bind(&payload.dose)
            .bind(&payload.route)
            .bind(&payload.frequency)
            .bind(&payload.duration)
            .bind(&payload.quantity)
            .bind(&payload.instructions)
            .bind(payload.deleted)
            .execute(&mut *tx)
            .await?;
            touch_visit(&mut tx, visit_id).await?;
        }
    }

    tx.commit().await?;
    Ok(PushResult::applied(mutation.mutation_id))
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
