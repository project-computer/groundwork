pub mod admin;
pub mod audit;
pub mod auth;
pub mod change_log;
pub mod config;
pub mod domain;
pub mod error;
pub mod routes;
pub mod storage;
pub mod validation;

use std::{sync::Arc, time::Duration};

use axum::{Router, http::HeaderName, middleware};
use groundwork_api_common::http::{cors_layer, security_headers, timeout_layer};
use sqlx::PgPool;
use tower_http::{
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    trace::TraceLayer,
};

use auth::RateLimiters;
use config::Config;
use storage::s3::S3Storage;

/// Upper bound on any single request, including database and storage work.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

/// Shared state handed to every route.
#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub storage: S3Storage,
    pub config: Config,
    pub rate_limits: Arc<RateLimiters>,
}

/// The complete HTTP surface of the API.
pub fn app(state: AppState) -> Router {
    let request_id_header = HeaderName::from_static("x-request-id");
    routes::router(state.clone())
        .layer(cors_layer(&state.config.cors_allowed_origins))
        .layer(timeout_layer(REQUEST_TIMEOUT))
        .layer(middleware::from_fn(security_headers))
        .layer(
            TraceLayer::new_for_http().make_span_with(|request: &axum::http::Request<_>| {
                let request_id = request
                    .extensions()
                    .get::<tower_http::request_id::RequestId>()
                    .and_then(|id| id.header_value().to_str().ok())
                    .unwrap_or("");
                tracing::info_span!(
                    "http",
                    request_id = %request_id,
                    method = %request.method(),
                    path = %request.uri().path()
                )
            }),
        )
        .layer(PropagateRequestIdLayer::new(request_id_header.clone()))
        .layer(SetRequestIdLayer::new(request_id_header, MakeRequestUuid))
}
