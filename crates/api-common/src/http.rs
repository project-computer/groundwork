//! Cross-cutting HTTP policy shared by every Groundwork API: a strict CORS
//! allowlist, baseline security headers and a request timeout.

use std::time::Duration;

use axum::{
    extract::Request,
    http::{HeaderValue, StatusCode, header},
    middleware::Next,
    response::Response,
};
use tower_http::{
    cors::{AllowOrigin, Any, CorsLayer},
    timeout::TimeoutLayer,
};

/// Parses a comma-separated CORS origin allowlist (`CORS_ALLOWED_ORIGINS`).
///
/// - `raw = None` (variable unset): use `defaults`, the local development UIs.
/// - `raw = Some("")` (set but blank): allow no cross-origin caller, which is
///   what a same-origin production deployment wants.
/// - Every entry must be an `http://` or `https://` origin (a trailing slash
///   is ignored). Anything else is rejected so a typo cannot silently widen
///   who may read API responses from a browser.
pub fn allowed_origins(raw: Option<&str>, defaults: &[&str]) -> Result<Vec<HeaderValue>, String> {
    let entries: Vec<&str> = match raw {
        None => defaults.to_vec(),
        Some(value) => value
            .split(',')
            .map(str::trim)
            .filter(|entry| !entry.is_empty())
            .collect(),
    };
    entries.into_iter().map(parse_origin).collect()
}

fn parse_origin(origin: &str) -> Result<HeaderValue, String> {
    let trimmed = origin.trim().trim_end_matches('/');
    let host = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"));
    let origin_only = host.is_some_and(|rest| {
        !rest.is_empty()
            && !rest.contains('/')
            && !rest.contains('?')
            && !rest.contains('#')
            && !rest.chars().any(char::is_whitespace)
    });
    if !origin_only {
        return Err(format!(
            "invalid CORS origin `{origin}`: expected http://host[:port] or https://host[:port]"
        ));
    }
    HeaderValue::from_str(trimmed).map_err(|_| format!("invalid CORS origin `{origin}`"))
}

/// CORS: only the listed origins may call the API from a browser. No
/// credentials are allowed because the API has no cookie sessions.
pub fn cors_layer(origins: &[HeaderValue]) -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins.to_vec()))
        .allow_methods(Any)
        .allow_headers(Any)
}

/// Request timeout: long enough for a sync batch, short enough that a stuck
/// client or database call cannot hold a connection open forever.
pub fn timeout_layer(timeout: Duration) -> TimeoutLayer {
    TimeoutLayer::with_status_code(StatusCode::REQUEST_TIMEOUT, timeout)
}

/// Adds baseline security headers to every response, including errors and
/// timeouts: no MIME sniffing, no framing, no referrer, never cached.
pub async fn security_headers(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::HeaderName::from_static("permissions-policy"),
        HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
    );
    headers.insert(
        header::STRICT_TRANSPORT_SECURITY,
        HeaderValue::from_static("max-age=31536000; includeSubDomains"),
    );
    response
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use axum::{
        Router,
        body::Body,
        http::{Request, StatusCode, header},
        middleware,
        routing::get,
    };
    use tower::ServiceExt;

    use super::{allowed_origins, cors_layer, security_headers, timeout_layer};

    #[test]
    fn origin_allowlist_uses_defaults_trims_and_validates() {
        let defaults = ["http://127.0.0.1:1421", "http://localhost:1421"];
        let from_defaults = allowed_origins(None, &defaults).expect("defaults are valid origins");
        assert_eq!(from_defaults.len(), 2);

        let parsed = allowed_origins(
            Some(" https://stay.example.com/ , http://localhost:1421 ,, "),
            &defaults,
        )
        .expect("valid origins");
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0], "https://stay.example.com");
        assert_eq!(parsed[1], "http://localhost:1421");

        assert!(
            allowed_origins(Some("   "), &defaults)
                .expect("blank disables cross-origin access")
                .is_empty()
        );
        for invalid in [
            "stay.example.com",
            "ftp://stay.example.com",
            "https://stay.example.com/app",
            "http://",
            "http://host with space",
        ] {
            assert!(
                allowed_origins(Some(invalid), &defaults).is_err(),
                "`{invalid}` must be rejected"
            );
        }
    }

    #[tokio::test]
    async fn cors_allows_listed_origins_only_and_security_headers_are_present() {
        let origins = allowed_origins(Some("https://app.example"), &[]).expect("valid origin");
        let app: Router = Router::new()
            .route("/ping", get(|| async { "ok" }))
            .layer(cors_layer(&origins))
            .layer(middleware::from_fn(security_headers));

        let allowed = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/ping")
                    .header(header::ORIGIN, "https://app.example")
                    .body(Body::empty())
                    .expect("request should build"),
            )
            .await
            .expect("router should respond");
        assert_eq!(allowed.status(), StatusCode::OK);
        assert_eq!(
            allowed
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .and_then(|value| value.to_str().ok()),
            Some("https://app.example")
        );
        assert_eq!(
            allowed
                .headers()
                .get(header::X_CONTENT_TYPE_OPTIONS)
                .and_then(|value| value.to_str().ok()),
            Some("nosniff")
        );
        assert_eq!(
            allowed
                .headers()
                .get(header::X_FRAME_OPTIONS)
                .and_then(|value| value.to_str().ok()),
            Some("DENY")
        );
        assert_eq!(
            allowed
                .headers()
                .get(header::REFERRER_POLICY)
                .and_then(|value| value.to_str().ok()),
            Some("no-referrer")
        );
        assert_eq!(
            allowed
                .headers()
                .get(header::CACHE_CONTROL)
                .and_then(|value| value.to_str().ok()),
            Some("no-store")
        );
        assert_eq!(
            allowed
                .headers()
                .get("permissions-policy")
                .and_then(|value| value.to_str().ok()),
            Some("camera=(), microphone=(), geolocation=()")
        );
        assert_eq!(
            allowed
                .headers()
                .get(header::STRICT_TRANSPORT_SECURITY)
                .and_then(|value| value.to_str().ok()),
            Some("max-age=31536000; includeSubDomains")
        );

        let denied = app
            .oneshot(
                Request::builder()
                    .uri("/ping")
                    .header(header::ORIGIN, "https://evil.example")
                    .body(Body::empty())
                    .expect("request should build"),
            )
            .await
            .expect("router should respond");
        assert_eq!(denied.status(), StatusCode::OK);
        assert!(
            denied
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .is_none(),
            "an unlisted origin must not receive CORS permission"
        );
        assert!(
            denied
                .headers()
                .get(header::X_CONTENT_TYPE_OPTIONS)
                .is_some()
        );
    }

    #[tokio::test]
    async fn slow_handlers_are_cut_off_by_the_timeout_layer() {
        let app: Router = Router::new()
            .route(
                "/slow",
                get(|| async {
                    tokio::time::sleep(Duration::from_millis(80)).await;
                    "late"
                }),
            )
            .layer(timeout_layer(Duration::from_millis(15)));

        let response = app
            .oneshot(
                Request::builder()
                    .uri("/slow")
                    .body(Body::empty())
                    .expect("request should build"),
            )
            .await
            .expect("router should respond");
        assert_eq!(response.status(), StatusCode::REQUEST_TIMEOUT);
    }
}
