use chrono::{Duration, Utc};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    audit,
    auth::{generate_token, hash_token},
    error::AppError,
    routes::auth::DeviceSummary,
};

const MAX_CLINIC_NAME_LEN: usize = 160;

/// A clinic created by the operator, with its one-time enrolment token.
#[derive(Debug)]
pub struct CreatedClinic {
    pub clinic_id: Uuid,
    pub enrolment_token: String,
}

/// Applies pending SQL migrations. Production deployments run this as an
/// explicit operator step before a new API container starts.
pub async fn migrate(pool: &PgPool) -> Result<(), AppError> {
    sqlx::migrate!("./migrations")
        .run(pool)
        .await
        .map_err(|error| AppError::internal(format!("migration failed: {error}")))?;
    Ok(())
}

/// Creates a clinic and issues its enrolment token. Only the token hash is
/// stored; the caller must print the returned token once and discard it.
pub async fn create_clinic(pool: &PgPool, name: &str) -> Result<CreatedClinic, AppError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_CLINIC_NAME_LEN {
        return Err(AppError::validation(format!(
            "clinic name must be between 1 and {MAX_CLINIC_NAME_LEN} characters"
        )));
    }

    let clinic_id = Uuid::new_v4();
    let enrolment_token = generate_token()?;

    let mut tx = pool.begin().await?;
    sqlx::query(
        "INSERT INTO clinics (id, name, enrolment_token_hash)
         VALUES ($1, $2, $3)",
    )
    .bind(clinic_id)
    .bind(name)
    .bind(hash_token(&enrolment_token))
    .execute(&mut *tx)
    .await?;
    audit::record(
        &mut tx,
        clinic_id,
        None,
        "operator",
        "clinic_created",
        json!({ "name": name }),
    )
    .await?;
    tx.commit().await?;

    Ok(CreatedClinic {
        clinic_id,
        enrolment_token,
    })
}

/// Replaces a clinic's enrolment token, disabling the old one. Already
/// enrolled devices keep working.
pub async fn rotate_enrolment_token(pool: &PgPool, clinic_id: Uuid) -> Result<String, AppError> {
    let enrolment_token = generate_token()?;
    let mut tx = pool.begin().await?;
    let updated = sqlx::query(
        "UPDATE clinics
         SET enrolment_token_hash = $2, enrolment_rotated_at = NOW(), updated_at = NOW()
         WHERE id = $1",
    )
    .bind(clinic_id)
    .bind(hash_token(&enrolment_token))
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    audit::record(
        &mut tx,
        clinic_id,
        None,
        "operator",
        "enrolment_token_rotated",
        json!({}),
    )
    .await?;
    tx.commit().await?;
    Ok(enrolment_token)
}

/// Lists a clinic's enrolled devices without token hashes.
pub async fn list_devices(pool: &PgPool, clinic_id: Uuid) -> Result<Vec<DeviceSummary>, AppError> {
    let exists = sqlx::query_scalar::<_, Uuid>("SELECT id FROM clinics WHERE id = $1")
        .bind(clinic_id)
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)?;
    let devices = sqlx::query_as::<_, DeviceSummary>(
        "SELECT id, name, enrolled_at, last_seen_at, revoked_at
         FROM devices WHERE clinic_id = $1 ORDER BY enrolled_at DESC",
    )
    .bind(exists)
    .fetch_all(pool)
    .await?;
    Ok(devices)
}

/// Deletes pending attachment rows older than `older_than_hours` and returns
/// their storage keys so the operator can remove the matching objects.
pub async fn sweep_pending_media(
    pool: &PgPool,
    older_than_hours: i64,
) -> Result<Vec<String>, AppError> {
    if older_than_hours <= 0 {
        return Err(AppError::validation(
            "older_than_hours must be a positive integer",
        ));
    }
    let cutoff = Utc::now() - Duration::hours(older_than_hours);
    let keys = sqlx::query_scalar::<_, String>(
        "DELETE FROM visit_attachments
         WHERE upload_status = 'pending' AND updated_at < $1
         RETURNING storage_key",
    )
    .bind(cutoff)
    .fetch_all(pool)
    .await?;
    Ok(keys)
}

#[cfg(test)]
mod tests {
    use super::sweep_pending_media;
    use crate::error::AppError;

    #[tokio::test]
    async fn sweep_rejects_non_positive_windows() {
        // Validation happens before the pool is touched.
        let pool = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://invalid:invalid@127.0.0.1:1/invalid")
            .expect("lazy pool should build");
        assert!(matches!(
            sweep_pending_media(&pool, 0).await,
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            sweep_pending_media(&pool, -1).await,
            Err(AppError::Validation(_))
        ));
    }
}
