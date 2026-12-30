pub(crate) mod extract;

pub mod auth;
pub mod media;
pub mod patients;
pub mod sync;
pub mod visits;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    middleware,
    routing::{get, post},
};
use serde::Serialize;

use crate::{AppState, error::AppError};

#[derive(Serialize)]
pub struct Health {
    pub status: &'static str,
}

/// Liveness plus a real database round-trip (kept for existing callers).
pub async fn health(State(state): State<AppState>) -> Result<Json<Health>, AppError> {
    sqlx::query("SELECT 1").execute(&state.db).await?;
    Ok(Json(Health { status: "ok" }))
}

/// Liveness: the process is up. No dependencies are touched.
pub async fn healthz() -> Json<Health> {
    Json(Health { status: "ok" })
}

/// Readiness: PostgreSQL must answer a real round-trip.
pub async fn readyz(State(state): State<AppState>) -> Result<Json<Health>, AppError> {
    sqlx::query("SELECT 1")
        .execute(&state.db)
        .await
        .map_err(|error| {
            tracing::warn!(error = %error, "readiness check failed");
            AppError::NotReady
        })?;
    Ok(Json(Health { status: "ok" }))
}

/// Composes the API surface from the route modules. Only device enrolment and
/// the health probes are reachable without a device bearer token.
pub(crate) fn router(state: AppState) -> Router {
    let protected = Router::new()
        .merge(patients::routes())
        .merge(visits::routes())
        .merge(sync::routes())
        .merge(media::routes())
        .merge(auth::routes())
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            auth::require_device,
        ));

    Router::new()
        .route("/health", get(health))
        .route("/healthz", get(healthz))
        .route("/readyz", get(readyz))
        .route("/v1/devices/enrol", post(auth::enrol))
        .merge(protected)
        .fallback(not_found)
        .method_not_allowed_fallback(method_not_allowed)
        .layer(DefaultBodyLimit::max(state.config.max_body_bytes))
        .with_state(state)
}

async fn not_found() -> AppError {
    AppError::NotFound
}

async fn method_not_allowed() -> AppError {
    AppError::MethodNotAllowed
}

#[cfg(test)]
mod tests {
    use super::{method_not_allowed, not_found};
    use axum::{
        Router,
        body::{Body, to_bytes},
        http::{Request, StatusCode},
        routing::get,
    };
    use serde_json::Value;
    use tower::ServiceExt;

    async fn json_body(response: axum::response::Response) -> Value {
        let bytes = to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("response body should be readable");
        serde_json::from_slice(&bytes).expect("response body should be JSON")
    }

    #[tokio::test]
    async fn unknown_routes_return_json_not_found() {
        let app: Router = Router::new()
            .fallback(not_found)
            .method_not_allowed_fallback(method_not_allowed);

        let response = app
            .oneshot(
                Request::builder()
                    .uri("/missing")
                    .body(Body::empty())
                    .expect("request should build"),
            )
            .await
            .expect("router should respond");

        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert_eq!(json_body(response).await["code"], "NOT_FOUND");
    }

    #[tokio::test]
    async fn wrong_method_returns_json_method_not_allowed() {
        let app: Router = Router::new()
            .route("/only-get", get(|| async { "ok" }))
            .fallback(not_found)
            .method_not_allowed_fallback(method_not_allowed);

        let response = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/only-get")
                    .body(Body::empty())
                    .expect("request should build"),
            )
            .await
            .expect("router should respond");

        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(json_body(response).await["code"], "METHOD_NOT_ALLOWED");
    }
}
