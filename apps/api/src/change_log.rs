use sqlx::PgConnection;
use uuid::Uuid;

/// Serializes writers per clinic so `change_log.seq` order matches commit
/// order. Called inside the same transaction that writes the data row and its
/// change-log row; the advisory lock is released on commit/rollback.
pub async fn lock_clinic(conn: &mut PgConnection, clinic_id: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(clinic_id.to_string())
        .execute(conn)
        .await?;
    Ok(())
}

/// Appends one change-log row. Must run in the transaction that changed the
/// entity, after [`lock_clinic`].
pub async fn record(
    conn: &mut PgConnection,
    clinic_id: Uuid,
    entity_type: &str,
    entity_id: Uuid,
    device_id: Option<Uuid>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO change_log (clinic_id, entity_type, entity_id, device_id, changed_at)
         VALUES ($1, $2, $3, $4, NOW())",
    )
    .bind(clinic_id)
    .bind(entity_type)
    .bind(entity_id)
    .bind(device_id)
    .execute(conn)
    .await?;
    Ok(())
}
