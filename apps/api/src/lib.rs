pub mod config;
pub mod domain;
pub mod error;
pub mod routes;
pub mod storage;

use axum::{
    Router,
    routing::{get, post},
};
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
    Router::new()
        .route("/health", get(routes::health))
        .route(
            "/v1/patients",
            get(routes::patients::list).post(routes::patients::create),
        )
        .route(
            "/v1/visits",
            get(routes::visits::list).post(routes::visits::create),
        )
        .route("/v1/sync/push", post(routes::sync::push))
        .route("/v1/sync/pull", get(routes::sync::pull))
        .route("/v1/visits/{id}/finalize", post(routes::visits::finalize))
        .route("/v1/visits/{id}/amendments", post(routes::visits::amend))
        .route("/v1/media/presign", post(routes::media::presign))
        .route("/v1/media/confirm", post(routes::media::confirm))
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
