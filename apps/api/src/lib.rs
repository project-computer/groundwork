pub mod config;
pub mod domain;
pub mod error;
pub mod routes;
pub mod storage;

use axum::Router;
use sqlx::PgPool;
use tower_http::{cors::CorsLayer, trace::TraceLayer};

use storage::s3::S3Storage;

/// Shared state handed to every route.
#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub storage: S3Storage,
}

/// The complete HTTP surface of the API.
pub fn app(state: AppState) -> Router {
    routes::router()
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
