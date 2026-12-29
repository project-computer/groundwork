use axum::{
    Json, Router,
    extract::State,
    routing::{get, post},
};
use serde::Deserialize;
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    AppState, change_log,
    domain::visit::{Visit, VisitAmendment, VisitStatus},
    error::AppError,
    validation,
};

use super::extract::{ApiJson, ApiPath, ApiQuery, CurrentDevice};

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
    pub status: Option<VisitStatus>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct FinalizeRequest {
    pub finalized_by: Uuid,
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/visits", get(list).post(create))
        .route("/v1/visits/{id}/finalize", post(finalize))
        .route("/v1/visits/{id}/amendments", post(amend))
}

/// Opens a draft Visit for a Patient in the caller's clinic.
pub(crate) async fn create(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiJson(body): ApiJson<NewVisitRequest>,
) -> Result<Json<Visit>, AppError> {
    let clinic_id = device.clinic_id;
    validation::non_nil(body.patient_id, "patient_id")?;
    validation::non_nil(body.veterinarian_id, "veterinarian_id")?;
    if body.id.is_some_and(|id| id.is_nil()) {
        return Err(AppError::validation("id must not be the nil UUID"));
    }
    let id = body.id.unwrap_or_else(Uuid::new_v4);

    let mut tx = state.db.begin().await?;
    change_log::lock_clinic(tx.as_mut(), clinic_id).await?;

    let patient_exists =
        sqlx::query_scalar::<_, Uuid>("SELECT id FROM patients WHERE id = $1 AND clinic_id = $2")
            .bind(body.patient_id)
            .bind(clinic_id)
            .fetch_optional(tx.as_mut())
            .await?
            .is_some();
    if !patient_exists {
        return Err(AppError::NotFound);
    }

    let inserted = sqlx::query_as::<_, Visit>(
        "INSERT INTO visits (id, clinic_id, patient_id, veterinarian_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING
         RETURNING *",
    )
    .bind(id)
    .bind(clinic_id)
    .bind(body.patient_id)
    .bind(body.veterinarian_id)
    .fetch_optional(tx.as_mut())
    .await?;

    let visit = match inserted {
        Some(visit) => {
            change_log::record(tx.as_mut(), clinic_id, "visit", id, Some(device.device_id)).await?;
            tx.commit().await?;
            visit
        }
        None => {
            drop(tx);
            sqlx::query_as::<_, Visit>("SELECT * FROM visits WHERE id = $1 AND clinic_id = $2")
                .bind(id)
                .bind(clinic_id)
                .fetch_optional(&state.db)
                .await?
                .ok_or(AppError::NotFound)?
        }
    };
    Ok(Json(visit))
}

/// Lists Visits in the caller's clinic, newest first; `?status=draft` is the
/// mobile floor view.
pub(crate) async fn list(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiQuery(query): ApiQuery<VisitQuery>,
) -> Result<Json<Vec<Visit>>, AppError> {
    let rows = match query.status {
        Some(status) => {
            sqlx::query_as::<_, Visit>(
                "SELECT * FROM visits
                 WHERE clinic_id = $1 AND status = $2
                 ORDER BY updated_at DESC LIMIT 100",
            )
            .bind(device.clinic_id)
            .bind(status)
            .fetch_all(&state.db)
            .await?
        }
        None => {
            sqlx::query_as::<_, Visit>(
                "SELECT * FROM visits
                 WHERE clinic_id = $1
                 ORDER BY updated_at DESC LIMIT 100",
            )
            .bind(device.clinic_id)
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
pub(crate) async fn finalize(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<FinalizeRequest>,
) -> Result<Json<Visit>, AppError> {
    let clinic_id = device.clinic_id;
    validation::non_nil(body.finalized_by, "finalized_by")?;

    let mut tx = state.db.begin().await?;
    change_log::lock_clinic(tx.as_mut(), clinic_id).await?;

    let updated = sqlx::query_as::<_, Visit>(
        "UPDATE visits
         SET status = 'finalized', finalized_at = NOW(), finalized_by = $2,
             version = version + 1, updated_at = NOW()
         WHERE id = $1 AND clinic_id = $3 AND status = 'draft'
         RETURNING *",
    )
    .bind(id)
    .bind(body.finalized_by)
    .bind(clinic_id)
    .fetch_optional(tx.as_mut())
    .await?;

    if let Some(visit) = updated {
        change_log::record(tx.as_mut(), clinic_id, "visit", id, Some(device.device_id)).await?;
        tx.commit().await?;
        return Ok(Json(visit));
    }

    drop(tx);
    let existing =
        sqlx::query_as::<_, Visit>("SELECT * FROM visits WHERE id = $1 AND clinic_id = $2")
            .bind(id)
            .bind(clinic_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(AppError::NotFound)?;
    Ok(Json(existing))
}

/// Append-only amendment after finalization. A finalized Visit is never
/// edited in place.
pub(crate) async fn amend(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<AmendmentRequest>,
) -> Result<Json<VisitAmendment>, AppError> {
    validate_amendment(&body)?;
    let clinic_id = device.clinic_id;

    let mut tx = state.db.begin().await?;
    change_log::lock_clinic(tx.as_mut(), clinic_id).await?;

    let status = sqlx::query_scalar::<_, VisitStatus>(
        "SELECT status FROM visits WHERE id = $1 AND clinic_id = $2 FOR UPDATE",
    )
    .bind(id)
    .bind(clinic_id)
    .fetch_optional(tx.as_mut())
    .await?
    .ok_or(AppError::NotFound)?;

    if status != VisitStatus::Finalized {
        return Err(AppError::validation(
            "the visit must be finalized before it can be amended",
        ));
    }

    let amendment_id = body.id.unwrap_or_else(Uuid::new_v4);
    let inserted = sqlx::query_as::<_, VisitAmendment>(
        "INSERT INTO visit_amendments
             (id, clinic_id, visit_id, author_id, reason, content, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (id) DO NOTHING
         RETURNING *",
    )
    .bind(amendment_id)
    .bind(clinic_id)
    .bind(id)
    .bind(body.author_id)
    .bind(body.reason.trim())
    .bind(body.content.trim())
    .fetch_optional(tx.as_mut())
    .await?;

    let amendment = match inserted {
        Some(amendment) => {
            let device_id = Some(device.device_id);
            sqlx::query("UPDATE visits SET updated_at = NOW() WHERE id = $1 AND clinic_id = $2")
                .bind(id)
                .bind(clinic_id)
                .execute(tx.as_mut())
                .await?;
            change_log::record(
                tx.as_mut(),
                clinic_id,
                "visit_amendment",
                amendment_id,
                device_id,
            )
            .await?;
            change_log::record(tx.as_mut(), clinic_id, "visit", id, device_id).await?;
            tx.commit().await?;
            amendment
        }
        None => {
            drop(tx);
            sqlx::query_as::<_, VisitAmendment>(
                "SELECT * FROM visit_amendments WHERE id = $1 AND clinic_id = $2",
            )
            .bind(amendment_id)
            .bind(clinic_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(AppError::NotFound)?
        }
    };

    Ok(Json(amendment))
}

fn validate_amendment(body: &AmendmentRequest) -> Result<(), AppError> {
    if body.reason.trim().is_empty() || body.content.trim().is_empty() {
        return Err(AppError::validation(
            "an amendment needs both a reason and content",
        ));
    }
    validation::non_nil(body.author_id, "author_id")?;
    if body.id.is_some_and(|id| id.is_nil()) {
        return Err(AppError::validation("id must not be the nil UUID"));
    }
    validation::bounded_text(body.reason.trim(), "reason", validation::MAX_SHORT_TEXT)?;
    validation::bounded_text(body.content.trim(), "content", validation::MAX_LONG_TEXT)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{AmendmentRequest, VisitQuery, VisitStatus, validate_amendment};
    use uuid::Uuid;

    fn amendment(reason: &str, content: &str) -> AmendmentRequest {
        AmendmentRequest {
            id: None,
            author_id: Uuid::from_u128(1),
            reason: reason.to_owned(),
            content: content.to_owned(),
        }
    }

    #[test]
    fn amendment_needs_reason_and_content() {
        assert!(validate_amendment(&amendment(" ", "content")).is_err());
        assert!(validate_amendment(&amendment("reason", " ")).is_err());
        assert!(validate_amendment(&amendment("corrected dose", "2 ml")).is_ok());
    }

    #[test]
    fn visit_query_accepts_known_statuses_only() {
        let draft: VisitQuery =
            serde_json::from_str(r#"{"status":"draft"}"#).expect("draft is a known Visit status");
        assert_eq!(draft.status, Some(VisitStatus::Draft));

        let finalized: VisitQuery = serde_json::from_str(r#"{"status":"finalized"}"#)
            .expect("finalized is a known Visit status");
        assert_eq!(finalized.status, Some(VisitStatus::Finalized));

        assert!(
            serde_json::from_str::<VisitQuery>(r#"{"status":"cancelled"}"#).is_err(),
            "unknown statuses should be rejected instead of listing every Visit"
        );
    }
}
