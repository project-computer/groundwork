use sqlx::PgConnection;
use uuid::Uuid;

/// Records an audit event. `details` must never contain raw tokens or
/// secrets. Actor is `operator` for CLI actions and `device` for API actions.
pub async fn record(
    conn: &mut PgConnection,
    clinic_id: Uuid,
    device_id: Option<Uuid>,
    actor: &str,
    event: &str,
    details: serde_json::Value,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO audit_events (clinic_id, device_id, actor, event, details)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(clinic_id)
    .bind(device_id)
    .bind(actor)
    .bind(event)
    .bind(details)
    .execute(conn)
    .await?;
    Ok(())
}
