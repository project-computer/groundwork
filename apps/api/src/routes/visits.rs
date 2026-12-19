use axum::{
    Json,
    extract::{Path, Query, State},
};
use serde::Deserialize;
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    AppState,
    domain::visit::{Visit, VisitAmendment, VisitStatus},
    error::AppError,
};

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct NewVisitRequest {
    /// Client-generated id keeps a retried creation idempotent.
    #[serde(default)]
    #[ts(optional)]
    pub id: Option<Uuid>,
    pub patient_id: Uuid,
    pub veterinarian_id: Uuid,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VisitQuery {
    pub status: Option<String>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct FinalizeRequest {
    pub finalized_by: Uuid,
}

/// Opens a draft Visit for a Patient.
pub async fn create(
    State(state): State<AppState>,
    Json(body): Json<NewVisitRequest>,
) -> Result<Json<Visit>, AppError> {
    let id = body.id.unwrap_or_else(Uuid::new_v4);
    let inserted = sqlx::query_as::<_, Visit>(
        "INSERT INTO visits (id, patient_id, veterinarian_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (id) DO NOTHING
         RETURNING *",
    )
    .bind(id)
    .bind(body.patient_id)
    .bind(body.veterinarian_id)
    .fetch_optional(&state.db)
    .await?;

    let visit = match inserted {
        Some(visit) => visit,
        None => {
            sqlx::query_as::<_, Visit>("SELECT * FROM visits WHERE id = $1")
                .bind(id)
                .fetch_one(&state.db)
                .await?
        }
    };
    Ok(Json(visit))
}

/// Lists Visits, newest first; `?status=draft` is the mobile floor view.
pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<VisitQuery>,
) -> Result<Json<Vec<Visit>>, AppError> {
    let rows = match query.status.as_deref() {
        Some("draft") => {
            sqlx::query_as::<_, Visit>(
                "SELECT * FROM visits WHERE status = 'draft' ORDER BY updated_at DESC LIMIT 100",
            )
            .fetch_all(&state.db)
            .await?
        }
        Some("finalized") => sqlx::query_as::<_, Visit>(
            "SELECT * FROM visits WHERE status = 'finalized' ORDER BY updated_at DESC LIMIT 100",
        )
        .fetch_all(&state.db)
        .await?,
        _ => {
            sqlx::query_as::<_, Visit>("SELECT * FROM visits ORDER BY updated_at DESC LIMIT 100")
                .fetch_all(&state.db)
                .await?
        }
    };
    Ok(Json(rows))
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct AmendmentRequest {
    /// Client-generated id makes a retried amendment idempotent.
    #[serde(default)]
    #[ts(optional)]
    pub id: Option<Uuid>,
    pub author_id: Uuid,
    pub reason: String,
    pub content: String,
}

/// Draft -> Finalized. Repeating the call on a finalized Visit is a no-op
/// that returns the current record.
pub async fn finalize(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(body): Json<FinalizeRequest>,
) -> Result<Json<Visit>, AppError> {
    let updated = sqlx::query_as::<_, Visit>(
        "UPDATE visits
         SET status = 'finalized', finalized_at = NOW(), finalized_by = $2,
             version = version + 1, updated_at = NOW()
         WHERE id = $1 AND status = 'draft'
         RETURNING *",
    )
    .bind(id)
    .bind(body.finalized_by)
    .fetch_optional(&state.db)
    .await?;

    if let Some(visit) = updated {
        return Ok(Json(visit));
    }

    let existing = sqlx::query_as::<_, Visit>("SELECT * FROM visits WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(existing))
}

/// Append-only amendment after finalization. A finalized Visit is never
/// edited in place.
pub async fn amend(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(body): Json<AmendmentRequest>,
) -> Result<Json<VisitAmendment>, AppError> {
    if body.reason.trim().is_empty() || body.content.trim().is_empty() {
        return Err(AppError::Validation(
            "an amendment needs both a reason and content".to_owned(),
        ));
    }

    let status = sqlx::query_scalar::<_, VisitStatus>("SELECT status FROM visits WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(AppError::NotFound)?;

    if status != VisitStatus::Finalized {
        return Err(AppError::Validation(
            "the visit must be finalized before it can be amended".to_owned(),
        ));
    }

    let amendment_id = body.id.unwrap_or_else(Uuid::new_v4);
    let inserted = sqlx::query_as::<_, VisitAmendment>(
        "INSERT INTO visit_amendments (id, visit_id, author_id, reason, content, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (id) DO NOTHING
         RETURNING *",
    )
    .bind(amendment_id)
    .bind(id)
    .bind(body.author_id)
    .bind(body.reason.trim())
    .bind(body.content.trim())
    .fetch_optional(&state.db)
    .await?;

    let amendment = match inserted {
        Some(amendment) => amendment,
        None => {
            sqlx::query_as::<_, VisitAmendment>("SELECT * FROM visit_amendments WHERE id = $1")
                .bind(amendment_id)
                .fetch_one(&state.db)
                .await?
        }
    };

    sqlx::query("UPDATE visits SET updated_at = NOW() WHERE id = $1")
        .bind(id)
        .execute(&state.db)
        .await?;

    Ok(Json(amendment))
}
