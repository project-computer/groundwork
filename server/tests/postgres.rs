//! The same HTTP protocol against the PostgreSQL store.
//!
//! Skipped unless `TEST_DATABASE_URL` points at a disposable database (CI
//! provides one; locally, for example:
//! `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres cargo test`).
//! Tests share the database, so every test uses its own clinic id.

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use axum::response::Response;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;
use vetcare_sync::store::Store;
use vetcare_sync::{DEFAULT_MAX_BODY_BYTES, app};

const FIXTURE_STATE: &str = include_str!("../../apps/core/fixtures/clinic-document.json");
const ADMIN: &str = "admin-token";

fn database_url() -> Option<String> {
    std::env::var("TEST_DATABASE_URL")
        .ok()
        .filter(|url| !url.trim().is_empty())
}

async fn client() -> Option<Router> {
    let url = database_url()?;
    Some(app(
        Store::open_postgres(&url).await.expect("postgres store"),
        None,
        DEFAULT_MAX_BODY_BYTES,
    ))
}

async fn admin_client() -> Option<Router> {
    let url = database_url()?;
    Some(app(
        Store::open_postgres(&url).await.expect("postgres store"),
        Some(ADMIN.into()),
        DEFAULT_MAX_BODY_BYTES,
    ))
}

fn clinic_id() -> String {
    format!("c-{}", Uuid::new_v4())
}

fn document(clinic_id: &str) -> Value {
    let mut value: Value = serde_json::from_str(FIXTURE_STATE).expect("fixture parses");
    value["clinic"]["id"] = json!(clinic_id);
    value
}

async fn request(
    router: &Router,
    method: &str,
    uri: &str,
    body: Option<Value>,
    bearer: Option<&str>,
) -> Response<Body> {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(token) = bearer {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    let request = match body {
        Some(value) => builder
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(value.to_string()))
            .unwrap(),
        None => builder.body(Body::empty()).unwrap(),
    };
    router.clone().oneshot(request).await.unwrap()
}

async fn json_body(response: Response<Body>) -> Value {
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

async fn push(
    router: &Router,
    clinic: &str,
    device: &str,
    base_version: i64,
    request_id: &str,
    bearer: Option<&str>,
) -> Response<Body> {
    push_document(
        router,
        clinic,
        device,
        base_version,
        request_id,
        bearer,
        document(clinic),
    )
    .await
}

async fn push_document(
    router: &Router,
    clinic: &str,
    device: &str,
    base_version: i64,
    request_id: &str,
    bearer: Option<&str>,
    doc: Value,
) -> Response<Body> {
    request(
        router,
        "POST",
        "/v1/sync/push",
        Some(json!({
            "clinicId": clinic,
            "deviceId": device,
            "deviceName": "Front desk",
            "baseVersion": base_version,
            "requestId": request_id,
            "document": doc,
        })),
        bearer,
    )
    .await
}

/// The fixture document renamed, so pushes carry observably different
/// payloads while staying valid clinic documents.
fn named_document(clinic: &str, name: &str) -> Value {
    let mut doc = document(clinic);
    doc["clinic"]["name"] = json!(name);
    doc
}

#[tokio::test]
async fn the_document_round_trips_through_postgres() {
    let Some(client) = client().await else {
        return;
    };
    let clinic = clinic_id();
    let response = push(&client, &clinic, "d-1", 0, "r-1", None).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json_body(response).await["version"], 1);

    let pulled = json_body(
        request(
            &client,
            "GET",
            &format!("/v1/sync/pull?clinicId={clinic}&since=0"),
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(pulled["version"], 1);
    assert_eq!(pulled["clinicId"], clinic);
    assert_eq!(pulled["document"]["clinic"]["id"], clinic);

    let current = json_body(
        request(
            &client,
            "GET",
            &format!("/v1/sync/pull?clinicId={clinic}&since=1"),
            None,
            None,
        )
        .await,
    )
    .await;
    assert!(
        current["document"].is_null(),
        "a current device is not re-sent the document"
    );
}

#[tokio::test]
async fn a_stale_push_conflicts_and_a_retry_is_idempotent() {
    let Some(client) = client().await else {
        return;
    };
    let clinic = clinic_id();
    assert_eq!(
        push(&client, &clinic, "d-1", 0, "r-1", None).await.status(),
        StatusCode::OK
    );

    let retry = push(&client, &clinic, "d-1", 0, "r-1", None).await;
    assert_eq!(retry.status(), StatusCode::OK);
    let retry_body = json_body(retry).await;
    assert_eq!(retry_body["version"], 1);
    assert_eq!(retry_body["duplicate"], true);

    let stale = push(&client, &clinic, "d-2", 0, "r-2", None).await;
    assert_eq!(stale.status(), StatusCode::CONFLICT);
    assert_eq!(json_body(stale).await["version"], 1);

    let fresh = push(&client, &clinic, "d-2", 1, "r-3", None).await;
    assert_eq!(fresh.status(), StatusCode::OK);
    assert_eq!(json_body(fresh).await["version"], 2);
}

#[tokio::test]
async fn a_device_token_is_scoped_and_revocation_stops_it() {
    let Some(client) = admin_client().await else {
        return;
    };
    let clinic = clinic_id();
    let registered = request(
        &client,
        "POST",
        "/v1/sync/devices",
        Some(json!({ "clinicId": clinic, "deviceId": "d-1", "name": "Front desk" })),
        Some(ADMIN),
    )
    .await;
    assert_eq!(registered.status(), StatusCode::OK);
    let token = json_body(registered).await["token"]
        .as_str()
        .expect("token")
        .to_string();

    let accepted = push(&client, &clinic, "d-1", 0, "r-1", Some(&token)).await;
    assert_eq!(accepted.status(), StatusCode::OK);

    let mismatch = push(&client, &clinic, "d-2", 1, "r-2", Some(&token)).await;
    assert_eq!(mismatch.status(), StatusCode::FORBIDDEN);
    assert_eq!(json_body(mismatch).await["error"], "device_mismatch");

    let revoke = request(
        &client,
        "POST",
        "/v1/sync/devices/d-1/revoke",
        Some(json!({ "clinicId": clinic })),
        Some(ADMIN),
    )
    .await;
    assert_eq!(revoke.status(), StatusCode::OK);

    let refused = push(&client, &clinic, "d-1", 1, "r-3", Some(&token)).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    assert_eq!(json_body(refused).await["error"], "device_revoked");
}

#[tokio::test]
async fn a_request_id_reused_for_a_different_push_is_refused() {
    // BUG-11 on PostgreSQL: another device (or the same device with a
    // different document) reusing an accepted requestId is refused, while
    // an identical retry stays a duplicate.
    let Some(client) = client().await else {
        return;
    };
    let clinic = clinic_id();

    let accepted = push_document(
        &client,
        &clinic,
        "dev-1",
        0,
        "R1",
        None,
        named_document(&clinic, "Alpha Clinic"),
    )
    .await;
    assert_eq!(accepted.status(), StatusCode::OK);

    let retry = push_document(
        &client,
        &clinic,
        "dev-1",
        0,
        "R1",
        None,
        named_document(&clinic, "Alpha Clinic"),
    )
    .await;
    assert_eq!(retry.status(), StatusCode::OK);
    assert_eq!(json_body(retry).await["duplicate"], true);

    let refused = push_document(
        &client,
        &clinic,
        "dev-2",
        1,
        "R1",
        None,
        named_document(&clinic, "Beta Clinic"),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::CONFLICT);
    assert_eq!(json_body(refused).await["error"], "request_id_conflict");

    let pulled = json_body(
        request(
            &client,
            "GET",
            &format!("/v1/sync/pull?clinicId={clinic}&since=0"),
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(pulled["version"], 1);
    assert_eq!(pulled["document"]["clinic"]["name"], "Alpha Clinic");
}

#[tokio::test]
async fn revisions_are_pruned_to_the_configured_keep() {
    // BUG-20 on PostgreSQL: keep = 3, eight pushes leave 3 revisions and
    // the latest document still pulls whole.
    let Some(url) = database_url() else {
        return;
    };
    let store = Store::open_postgres_with_revision_keep(&url, 3)
        .await
        .expect("postgres store");
    let client = app(store.clone(), None, DEFAULT_MAX_BODY_BYTES);
    let clinic = clinic_id();

    for version in 0..8_i64 {
        let response = push_document(
            &client,
            &clinic,
            "d-1",
            version,
            &format!("r-{}", version + 1),
            None,
            named_document(&clinic, &format!("Clinic v{}", version + 1)),
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK, "push {version}");
    }

    assert_eq!(
        store.revision_count(&clinic).await.expect("revision count"),
        3
    );

    let pulled = json_body(
        request(
            &client,
            "GET",
            &format!("/v1/sync/pull?clinicId={clinic}&since=0"),
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(pulled["version"], 8);
    assert_eq!(pulled["document"]["clinic"]["name"], "Clinic v8");
}
