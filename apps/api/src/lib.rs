pub mod config;
pub mod domain;
pub mod error;
pub mod routes;
pub mod storage;

use std::time::Duration;

use axum::{Router, http::HeaderValue, middleware};
use groundwork_api_common::http::{cors_layer, security_headers, timeout_layer};
use sqlx::PgPool;
use tower_http::trace::TraceLayer;

use storage::s3::S3Storage;

/// Upper bound on any single request, including database and storage work.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

/// Shared state handed to every route.
#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub storage: S3Storage,
    /// Browser origins allowed to call the API (from `CORS_ALLOWED_ORIGINS`).
    pub cors_allowed_origins: Vec<HeaderValue>,
}

/// The complete HTTP surface of the API.
pub fn app(state: AppState) -> Router {
    routes::router()
        .layer(cors_layer(&state.cors_allowed_origins))
        .layer(timeout_layer(REQUEST_TIMEOUT))
        .layer(middleware::from_fn(security_headers))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
