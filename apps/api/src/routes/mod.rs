pub mod media;
pub mod patients;
pub mod sync;
pub mod visits;

use axum::{Json, extract::State};
use serde::Serialize;

use crate::{AppState, error::AppError};

#[derive(Serialize)]
pub struct Health {
    pub status: &'static str,
}

/// Liveness plus a real database round-trip.
pub async fn health(State(state): State<AppState>) -> Result<Json<Health>, AppError> {
    sqlx::query("SELECT 1").execute(&state.db).await?;
    Ok(Json(Health { status: "ok" }))
}
