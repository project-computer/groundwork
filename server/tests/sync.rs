use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use axum::response::Response;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;
use vetcare_sync::store::Store;
use vetcare_sync::{DEFAULT_MAX_BODY_BYTES, app, document_collections};

/// apps/core/fixtures/clinic-document.json is the canonical document every guard
/// (TS `isClinicState`, Tauri `validate_state`, this server) is pinned to.
const FIXTURE_STATE: &str = include_str!("../../apps/core/fixtures/clinic-document.json");

fn client() -> axum::Router {
    app(
        Store::open_in_memory().expect("store"),
        None,
        DEFAULT_MAX_BODY_BYTES,
    )
}

fn document(clinic_id: &str) -> Value {
    let mut value: Value = serde_json::from_str(FIXTURE_STATE).expect("fixture parses");
    value["clinic"]["id"] = json!(clinic_id);
    value
}

async fn request(
    router: &axum::Router,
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
    router: &axum::Router,
    device_id: &str,
    base_version: i64,
    request_id: &str,
) -> Response<Body> {
    push_with(router, None, "c-1", device_id, base_version, request_id).await
}

async fn push_with(
    router: &axum::Router,
    bearer: Option<&str>,
    clinic_id: &str,
    device_id: &str,
    base_version: i64,
    request_id: &str,
) -> Response<Body> {
    push_document(
        router,
        bearer,
        clinic_id,
        device_id,
        base_version,
        request_id,
        document(clinic_id),
    )
    .await
}

async fn push_document(
    router: &axum::Router,
    bearer: Option<&str>,
    clinic_id: &str,
    device_id: &str,
    base_version: i64,
    request_id: &str,
    doc: Value,
) -> Response<Body> {
    request(
        router,
        "POST",
        "/v1/sync/push",
        Some(json!({
            "clinicId": clinic_id,
            "deviceId": device_id,
            "deviceName": "Front desk",
            "baseVersion": base_version,
            "requestId": request_id,
            "document": doc,
        })),
        bearer,
    )
    .await
}

/// The fixture document renamed, so two pushes carry observably different
/// payloads while both stay valid clinic documents.
fn named_document(clinic_id: &str, name: &str) -> Value {
    let mut doc = document(clinic_id);
    doc["clinic"]["name"] = json!(name);
    doc
}

async fn pull_clinic(router: &axum::Router, bearer: Option<&str>, clinic_id: &str) -> Value {
    json_body(
        request(
            router,
            "GET",
            &format!("/v1/sync/pull?clinicId={clinic_id}&since=0"),
            None,
            bearer,
        )
        .await,
    )
    .await
}

/// A server with an administrator token, so device tokens are actually scoped.
const ADMIN: &str = "admin-token";

fn admin_client() -> axum::Router {
    app(
        Store::open_in_memory().expect("store"),
        Some(ADMIN.into()),
        DEFAULT_MAX_BODY_BYTES,
    )
}

/// Provisions a device as the administrator and returns the one-time token.
async fn register_device(router: &axum::Router, clinic_id: &str, device_id: &str) -> String {
    let response = request(
        router,
        "POST",
        "/v1/sync/devices",
        Some(json!({ "clinicId": clinic_id, "deviceId": device_id, "name": "Front desk" })),
        Some(ADMIN),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    json_body(response).await["token"]
        .as_str()
        .expect("token")
        .to_string()
}

#[tokio::test]
async fn first_push_creates_version_one_and_pulls_it_back() {
    let client = client();
    let response = push(&client, "d-1", 0, "r-1").await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = json_body(response).await;
    assert_eq!(body["version"], 1);
    assert_eq!(body["duplicate"], false);

    let pulled = json_body(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1&since=0",
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(pulled["version"], 1);
    assert_eq!(
        pulled["document"]["clinic"]["name"],
        "Baan Sathorn Animal Clinic"
    );
}

#[tokio::test]
async fn pharmacy_stock_survives_the_round_trip() {
    let client = client();
    let mut doc = document("c-1");
    doc["products"] =
        json!([{ "id": "pr-1", "name": "Amoxicillin 50 mg", "sku": "AMOX-50", "version": 1 }]);
    doc["stockMovements"] = json!([{
        "id": "sm-1", "productId": "pr-1", "batchId": "b-1", "type": "purchase_received",
        "quantityDelta": 100, "occurredAt": "2026-12-07T10:00:00Z", "sourceType": "purchase", "sourceId": "pu-1", "version": 1
    }]);

    let response = request(
        &client,
        "POST",
        "/v1/sync/push",
        Some(json!({ "clinicId": "c-1", "deviceId": "d-1", "baseVersion": 0, "requestId": "r-1", "document": doc })),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);

    let pulled = json_body(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1&since=0",
            None,
            None,
        )
        .await,
    )
    .await;
    let movements = pulled["document"]["stockMovements"]
        .as_array()
        .expect("stockMovements array");
    assert_eq!(movements.len(), 1);
    assert_eq!(movements[0]["quantityDelta"], 100);
    assert_eq!(movements[0]["type"], "purchase_received");
    assert_eq!(pulled["document"]["products"][0]["sku"], "AMOX-50");
    assert_eq!(
        pulled["document"]["patients"].as_array().unwrap().len(),
        0,
        "every collection is carried, not only pharmacy ones"
    );
}

#[tokio::test]
async fn a_device_that_does_not_know_the_clinic_is_told_which_one_the_server_holds() {
    let client = admin_client();

    // An empty server answers with nothing to adopt, not with an error.
    let empty =
        json_body(request(&client, "GET", "/v1/sync/pull?since=0", None, Some(ADMIN)).await).await;
    assert_eq!(empty["version"], 0);
    assert!(empty["document"].is_null());

    push_with(&client, Some(ADMIN), "c-1", "d-1", 0, "r-1").await;

    // A device token already names the clinic, so the device can ask without it.
    let token = register_device(&client, "c-1", "d-9").await;
    let found =
        json_body(request(&client, "GET", "/v1/sync/pull?since=0", None, Some(&token)).await).await;
    assert_eq!(found["clinicId"], "c-1");
    assert_eq!(
        found["document"]["clinic"]["name"],
        "Baan Sathorn Animal Clinic"
    );

    // A device that already has that version is told so, not re-sent the document.
    let current =
        json_body(request(&client, "GET", "/v1/sync/pull?since=1", None, Some(&token)).await).await;
    assert_eq!(current["clinicId"], "c-1");
    assert!(current["document"].is_null());
}

#[tokio::test]
async fn a_device_can_only_reach_its_own_clinic() {
    let client = admin_client();
    push_with(&client, Some(ADMIN), "c-1", "d-1", 0, "r-1").await;
    push_with(&client, Some(ADMIN), "c-2", "d-2", 0, "r-2").await;

    // The administrator names the clinic it wants…
    let named = json_body(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-2&since=0",
            None,
            Some(ADMIN),
        )
        .await,
    )
    .await;
    assert_eq!(named["clinicId"], "c-2");

    // …and without a name, several clinics are refused rather than guessed between.
    let ambiguous = request(&client, "GET", "/v1/sync/pull?since=0", None, Some(ADMIN)).await;
    assert_eq!(ambiguous.status(), StatusCode::CONFLICT);
    assert_eq!(json_body(ambiguous).await["error"], "clinic_ambiguous");

    // …but a device token cannot be pointed at another clinic.
    let token = register_device(&client, "c-1", "d-9").await;
    let mismatch = request(
        &client,
        "GET",
        "/v1/sync/pull?clinicId=c-2&since=0",
        None,
        Some(&token),
    )
    .await;
    assert_eq!(mismatch.status(), StatusCode::FORBIDDEN);
    assert_eq!(json_body(mismatch).await["error"], "device_mismatch");

    let own = json_body(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1&since=0",
            None,
            Some(&token),
        )
        .await,
    )
    .await;
    assert_eq!(own["clinicId"], "c-1");
}

#[tokio::test]
async fn pull_reports_no_change_when_the_device_is_current() {
    let client = client();
    push(&client, "d-1", 0, "r-1").await;
    let pulled = json_body(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1&since=1",
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(pulled["version"], 1);
    assert!(pulled["document"].is_null());
}

#[tokio::test]
async fn retry_of_the_same_request_is_idempotent() {
    let client = client();
    push(&client, "d-1", 0, "r-1").await;
    let retry = push(&client, "d-1", 0, "r-1").await;
    assert_eq!(retry.status(), StatusCode::OK);
    let body = json_body(retry).await;
    assert_eq!(body["version"], 1);
    assert_eq!(body["duplicate"], true);
}

#[tokio::test]
async fn same_device_same_payload_retry_is_a_duplicate() {
    // BUG-11 (the genuine-retry half): same device, same document, same
    // requestId must stay idempotent.
    let client = admin_client();
    let token = register_device(&client, "c-1", "dev-1").await;
    let alpha = named_document("c-1", "Alpha Clinic");

    let first = push_document(
        &client,
        Some(&token),
        "c-1",
        "dev-1",
        0,
        "R1",
        alpha.clone(),
    )
    .await;
    assert_eq!(first.status(), StatusCode::OK);
    let first = json_body(first).await;
    assert_eq!(first["version"], 1);
    assert_eq!(first["duplicate"], false);

    let retry = push_document(&client, Some(&token), "c-1", "dev-1", 0, "R1", alpha).await;
    assert_eq!(retry.status(), StatusCode::OK);
    let retry = json_body(retry).await;
    assert_eq!(retry["version"], 1);
    assert_eq!(retry["duplicate"], true);

    let pulled = pull_clinic(&client, Some(ADMIN), "c-1").await;
    assert_eq!(pulled["version"], 1);
    assert_eq!(pulled["document"]["clinic"]["name"], "Alpha Clinic");
}

#[tokio::test]
async fn a_request_id_reused_by_another_device_is_refused() {
    // BUG-11: dev-2 reusing dev-1's requestId with a different document
    // must be refused loudly, never acknowledged as a stored duplicate.
    let client = admin_client();
    let token1 = register_device(&client, "c-1", "dev-1").await;
    let token2 = register_device(&client, "c-1", "dev-2").await;

    let accepted = push_document(
        &client,
        Some(&token1),
        "c-1",
        "dev-1",
        0,
        "R1",
        named_document("c-1", "Alpha Clinic"),
    )
    .await;
    assert_eq!(accepted.status(), StatusCode::OK);
    assert_eq!(json_body(accepted).await["duplicate"], false);

    // Correct baseVersion, so only the requestId scope can refuse this.
    let refused = push_document(
        &client,
        Some(&token2),
        "c-1",
        "dev-2",
        1,
        "R1",
        named_document("c-1", "Beta Clinic"),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::CONFLICT);
    let refused = json_body(refused).await;
    assert_eq!(refused["error"], "request_id_conflict");
    assert_eq!(refused["version"], 1);

    let pulled = pull_clinic(&client, Some(ADMIN), "c-1").await;
    assert_eq!(pulled["version"], 1);
    assert_eq!(
        pulled["document"]["clinic"]["name"], "Alpha Clinic",
        "the refused push must not change the stored document"
    );
}

#[tokio::test]
async fn same_device_different_payload_reusing_a_request_id_is_refused() {
    // BUG-11: the same device cannot reuse a requestId for a new document.
    let client = admin_client();
    let token = register_device(&client, "c-1", "dev-1").await;

    let accepted = push_document(
        &client,
        Some(&token),
        "c-1",
        "dev-1",
        0,
        "R1",
        named_document("c-1", "Alpha Clinic"),
    )
    .await;
    assert_eq!(accepted.status(), StatusCode::OK);

    let refused = push_document(
        &client,
        Some(&token),
        "c-1",
        "dev-1",
        1,
        "R1",
        named_document("c-1", "Beta Clinic"),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::CONFLICT);
    let refused = json_body(refused).await;
    assert_eq!(refused["error"], "request_id_conflict");
    assert_eq!(refused["version"], 1);

    let pulled = pull_clinic(&client, Some(ADMIN), "c-1").await;
    assert_eq!(pulled["version"], 1);
    assert_eq!(
        pulled["document"]["clinic"]["name"], "Alpha Clinic",
        "the refused push must not change the stored document"
    );
}

#[tokio::test]
async fn revisions_are_pruned_to_the_configured_keep() {
    // BUG-20: with keep = 3, eight accepted pushes leave at most 3
    // revisions, and the current document still pulls whole.
    let store = Store::open_in_memory_with_revision_keep(3).expect("store");
    let client = app(store.clone(), None, DEFAULT_MAX_BODY_BYTES);

    for version in 0..8_i64 {
        let doc = named_document("c-1", &format!("Clinic v{}", version + 1));
        let response = push_document(
            &client,
            None,
            "c-1",
            "d-1",
            version,
            &format!("r-{}", version + 1),
            doc,
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK, "push {version}");
        assert_eq!(json_body(response).await["version"], version + 1);
    }

    let kept = store.revision_count("c-1").await.expect("revision count");
    assert!(
        kept <= 3,
        "revisions must be pruned to the keep limit (got {kept})"
    );
    assert_eq!(kept, 3);

    let pulled = pull_clinic(&client, None, "c-1").await;
    assert_eq!(pulled["version"], 8);
    assert_eq!(
        pulled["document"]["clinic"]["name"], "Clinic v8",
        "pruning must never drop the current version"
    );
}

#[tokio::test]
async fn revision_keep_zero_keeps_every_revision() {
    // BUG-20: SYNC_REVISION_KEEP=0 disables pruning.
    let store = Store::open_in_memory_with_revision_keep(0).expect("store");
    let client = app(store.clone(), None, DEFAULT_MAX_BODY_BYTES);

    for version in 0..4_i64 {
        let response = push_document(
            &client,
            None,
            "c-1",
            "d-1",
            version,
            &format!("r-{}", version + 1),
            named_document("c-1", &format!("Clinic v{}", version + 1)),
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK, "push {version}");
    }

    assert_eq!(
        store.revision_count("c-1").await.expect("revision count"),
        4
    );
}

#[tokio::test]
async fn a_stale_base_version_is_a_conflict_not_a_silent_merge() {
    let client = client();
    push(&client, "d-1", 0, "r-1").await;

    // Device 2 never saw version 1, so its push must be refused.
    let stale = push(&client, "d-2", 0, "r-2").await;
    assert_eq!(stale.status(), StatusCode::CONFLICT);
    let body = json_body(stale).await;
    assert_eq!(body["error"], "version_conflict");
    assert_eq!(body["version"], 1);

    // After pulling, the same device pushes against the current version.
    let fresh = push(&client, "d-2", 1, "r-3").await;
    assert_eq!(fresh.status(), StatusCode::OK);
    assert_eq!(json_body(fresh).await["version"], 2);
}

#[tokio::test]
async fn a_revoked_device_cannot_push_but_keeps_its_history() {
    let client = client();
    push(&client, "d-1", 0, "r-1").await;

    let revoke = request(
        &client,
        "POST",
        "/v1/sync/devices/d-1/revoke",
        Some(json!({ "clinicId": "c-1" })),
        None,
    )
    .await;
    assert_eq!(revoke.status(), StatusCode::OK);

    let refused = push(&client, "d-1", 1, "r-2").await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    assert_eq!(json_body(refused).await["error"], "device_revoked");

    let pulled = json_body(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1&since=0",
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        pulled["version"], 1,
        "revoking must not delete the clinic document"
    );
}

#[tokio::test]
async fn devices_are_listed_and_unknown_ones_cannot_be_revoked() {
    let client = client();
    push(&client, "d-1", 0, "r-1").await;
    push(&client, "d-2", 1, "r-2").await;

    let listed =
        json_body(request(&client, "GET", "/v1/sync/devices?clinicId=c-1", None, None).await).await;
    let devices = listed["devices"].as_array().expect("devices array");
    assert_eq!(devices.len(), 2);
    assert_eq!(devices[0]["deviceId"], "d-1");
    assert_eq!(devices[0]["name"], "Front desk");
    assert_eq!(devices[0]["revoked"], false);

    let missing = request(
        &client,
        "POST",
        "/v1/sync/devices/ghost/revoke",
        Some(json!({ "clinicId": "c-1" })),
        None,
    )
    .await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn documents_are_validated_before_they_are_stored() {
    let client = client();

    let mut missing = document("c-1");
    missing.as_object_mut().unwrap().remove("visits");
    let response = request(
        &client,
        "POST",
        "/v1/sync/push",
        Some(json!({ "clinicId": "c-1", "deviceId": "d-1", "baseVersion": 0, "requestId": "r-1", "document": missing })),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json_body(response).await["error"], "invalid_document");

    let mismatched = request(
        &client,
        "POST",
        "/v1/sync/push",
        Some(json!({ "clinicId": "c-1", "deviceId": "d-1", "baseVersion": 0, "requestId": "r-1", "document": document("other-clinic") })),
        None,
    )
    .await;
    assert_eq!(mismatched.status(), StatusCode::BAD_REQUEST);

    let pulled = json_body(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1&since=0",
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        pulled["version"], 0,
        "rejected pushes must not create a document"
    );
}

#[tokio::test]
async fn the_token_guards_every_sync_route_but_not_health() {
    let client = app(
        Store::open_in_memory().expect("store"),
        Some("secret".into()),
        DEFAULT_MAX_BODY_BYTES,
    );

    assert_eq!(
        request(&client, "GET", "/health", None, None)
            .await
            .status(),
        StatusCode::OK
    );
    assert_eq!(
        request(&client, "GET", "/v1/sync/pull?clinicId=c-1", None, None)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1",
            None,
            Some("wrong")
        )
        .await
        .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1",
            None,
            Some("secret")
        )
        .await
        .status(),
        StatusCode::OK
    );
}

async fn register(
    router: &axum::Router,
    bearer: Option<&str>,
    clinic_id: &str,
    device_id: &str,
) -> Response<Body> {
    request(
        router,
        "POST",
        "/v1/sync/devices",
        Some(json!({ "clinicId": clinic_id, "deviceId": device_id, "name": "Front desk" })),
        bearer,
    )
    .await
}

async fn registered_token(router: &axum::Router, clinic_id: &str, device_id: &str) -> String {
    let response = register(router, Some("admin-secret"), clinic_id, device_id).await;
    assert_eq!(response.status(), StatusCode::OK);
    json_body(response).await["token"]
        .as_str()
        .expect("registration returns a token")
        .to_string()
}

#[tokio::test]
async fn a_device_token_is_scoped_to_its_device_and_clinic() {
    let client = app(
        Store::open_in_memory().expect("store"),
        Some("admin-secret".into()),
        DEFAULT_MAX_BODY_BYTES,
    );

    // Provisioning needs the administrator token.
    let refused = register(&client, Some("wrong"), "c-1", "d-1").await;
    assert_eq!(refused.status(), StatusCode::UNAUTHORIZED);

    let token = registered_token(&client, "c-1", "d-1").await;

    // The device may push as itself...
    let accepted = push_with(&client, Some(&token), "c-1", "d-1", 0, "r-1").await;
    assert_eq!(accepted.status(), StatusCode::OK);

    // ...but not claim another device or clinic.
    let other_device = push_with(&client, Some(&token), "c-1", "d-2", 1, "r-2").await;
    assert_eq!(other_device.status(), StatusCode::FORBIDDEN);
    assert_eq!(json_body(other_device).await["error"], "device_mismatch");
    let other_clinic = push_with(&client, Some(&token), "c-2", "d-1", 1, "r-3").await;
    assert_eq!(other_clinic.status(), StatusCode::FORBIDDEN);

    // Pull is confined to the device's clinic too.
    let pulled = request(
        &client,
        "GET",
        "/v1/sync/pull?clinicId=c-1&since=0",
        None,
        Some(&token),
    )
    .await;
    assert_eq!(pulled.status(), StatusCode::OK);
    let wrong = request(
        &client,
        "GET",
        "/v1/sync/pull?clinicId=c-2&since=0",
        None,
        Some(&token),
    )
    .await;
    assert_eq!(wrong.status(), StatusCode::FORBIDDEN);

    // A device cannot mint tokens for other devices.
    let mint = register(&client, Some(&token), "c-1", "d-2").await;
    assert_eq!(mint.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn a_device_token_names_its_clinic_when_the_client_does_not() {
    let client = app(
        Store::open_in_memory().expect("store"),
        Some("admin-secret".into()),
        DEFAULT_MAX_BODY_BYTES,
    );
    let token = registered_token(&client, "c-1", "d-1").await;
    push_with(&client, Some(&token), "c-1", "d-1", 0, "r-1").await;

    let discovered = request(&client, "GET", "/v1/sync/pull?since=0", None, Some(&token)).await;
    assert_eq!(discovered.status(), StatusCode::OK);
    let body = json_body(discovered).await;
    assert_eq!(body["clinicId"], "c-1");
    assert_eq!(body["version"], 1);
}

#[tokio::test]
async fn revoking_a_device_stops_its_token() {
    let client = app(
        Store::open_in_memory().expect("store"),
        Some("admin-secret".into()),
        DEFAULT_MAX_BODY_BYTES,
    );
    let token = registered_token(&client, "c-1", "d-1").await;

    let revoke = request(
        &client,
        "POST",
        "/v1/sync/devices/d-1/revoke",
        Some(json!({ "clinicId": "c-1" })),
        Some("admin-secret"),
    )
    .await;
    assert_eq!(revoke.status(), StatusCode::OK);

    let refused = push_with(&client, Some(&token), "c-1", "d-1", 0, "r-1").await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    assert_eq!(json_body(refused).await["error"], "device_revoked");
}

#[tokio::test]
async fn registering_again_rotates_the_token() {
    let client = app(
        Store::open_in_memory().expect("store"),
        Some("admin-secret".into()),
        DEFAULT_MAX_BODY_BYTES,
    );
    let first = registered_token(&client, "c-1", "d-1").await;
    let second = registered_token(&client, "c-1", "d-1").await;
    assert_ne!(first, second);

    let old = push_with(&client, Some(&first), "c-1", "d-1", 0, "r-1").await;
    assert_eq!(old.status(), StatusCode::UNAUTHORIZED);
    let new = push_with(&client, Some(&second), "c-1", "d-1", 0, "r-2").await;
    assert_eq!(new.status(), StatusCode::OK);
}

#[tokio::test]
async fn a_push_over_the_old_two_mib_default_is_accepted() {
    // The document is the whole sync unit and grows monotonically (append-only
    // audit, stock ledger). Axum's extractor default caps a request body at
    // 2 MiB — a clinic crossing that line would lose sync, and with it every
    // stock- or money-changing action (`requireSyncAuthority`). This is the
    // regression test for that ceiling: the body here is well over it.
    let client = client();
    let mut doc = document("c-1");
    let event = json!({
        "id": "1efb1e58-2a58-4c61-a1e6-3d51f404b1c1",
        "action": "visit.start",
        "entityType": "visit",
        "entityId": "7b41f9d0-0a52-4f8e-9cb3-2f40a5b48a20",
        "summary": "Opened a visit for Moo Daeng (from the appointment) — a typical audit summary of about ninety characters.",
        "occurredAt": "2026-12-08T10:00:00.000Z",
    });
    doc["audit"] = Value::Array(vec![event; 14_000]);
    let bytes = doc.to_string().len();
    assert!(
        bytes > 2 * 1024 * 1024,
        "the document must cross 2 MiB (got {bytes} bytes)"
    );

    let response = request(
        &client,
        "POST",
        "/v1/sync/push",
        Some(json!({ "clinicId": "c-1", "deviceId": "d-1", "baseVersion": 0, "requestId": "r-big", "document": doc })),
        None,
    )
    .await;
    assert_eq!(
        response.status(),
        StatusCode::OK,
        "a document over 2 MiB must sync"
    );
    assert_eq!(json_body(response).await["version"], 1);

    // And the big document pulls back whole.
    let pulled = json_body(
        request(
            &client,
            "GET",
            "/v1/sync/pull?clinicId=c-1&since=0",
            None,
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        pulled["document"]["audit"].as_array().map(Vec::len),
        Some(14_000)
    );
}

#[test]
fn document_collections_are_the_fixture_collections() {
    // The guard derives its list from the fixture (see `document_collections`);
    // this pin keeps the derivation honest: the list must be exactly the
    // fixture's top-level arrays, so a collection added to the fixture and
    // types.ts cannot be missed by this server, and one removed cannot linger.
    let fixture: Value = serde_json::from_str(FIXTURE_STATE).expect("fixture parses");
    let mut from_fixture: Vec<String> = fixture
        .as_object()
        .expect("fixture is an object")
        .iter()
        .filter(|(_, collection)| collection.is_array())
        .map(|(key, _)| key.clone())
        .collect();
    from_fixture.sort();

    let derived = document_collections();
    assert_eq!(derived, from_fixture.as_slice());
    assert!(derived.contains(&"audit".to_string()));
}
