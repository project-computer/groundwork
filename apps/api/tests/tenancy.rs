//! End-to-end API tests for multi-tenancy, device authentication and the
//! clinic-scoped sync/media surfaces.
//!
//! These tests require a disposable PostgreSQL database passed via
//! `TEST_DATABASE_URL`. They never fall back to `DATABASE_URL` so a developer's
//! local or production database cannot be modified by running `cargo test`.
//! When `TEST_DATABASE_URL` is unset the tests skip and pass.

use std::{
    collections::{HashMap, HashSet},
    io::{Read, Write},
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request, StatusCode},
};
use serde_json::{Value, json};
use sqlx::{PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;
use uuid::Uuid;

use vetcare_api::{
    AppState, admin,
    auth::{RateLimiters, hash_token},
    config::Config,
    error::AppError,
    storage::s3::S3Storage,
};

const BUCKET: &str = "vetcare-test-bucket";

type Objects = Arc<Mutex<HashMap<String, i64>>>;

struct TestContext {
    pool: PgPool,
    app: Router,
    objects: Objects,
}

struct Device {
    clinic_id: Uuid,
    device_id: Uuid,
    token: String,
}

impl TestContext {
    async fn setup() -> Option<Self> {
        Self::build(2 * 1024 * 1024).await
    }

    async fn build(max_body_bytes: usize) -> Option<Self> {
        let url = match std::env::var("TEST_DATABASE_URL") {
            Ok(value) if !value.trim().is_empty() => value.trim().to_owned(),
            _ => {
                eprintln!("skipping integration test: TEST_DATABASE_URL is not set");
                return None;
            }
        };

        let pool = PgPoolOptions::new()
            .max_connections(5)
            .connect(&url)
            .await
            .expect("connect to TEST_DATABASE_URL");
        admin::migrate(&pool).await.expect("apply migrations");

        let objects: Objects = Arc::new(Mutex::new(HashMap::new()));
        let endpoint = start_fake_s3(Arc::clone(&objects));
        let config = Config {
            app_env: "test".to_owned(),
            database_url: url,
            bind_addr: "127.0.0.1:0".to_owned(),
            db_max_connections: 5,
            cors_allowed_origins: vec![axum::http::HeaderValue::from_static(
                "http://localhost:1420",
            )],
            max_body_bytes,
            trust_proxy_headers: false,
            s3_bucket: BUCKET.to_owned(),
            s3_region: "us-east-1".to_owned(),
            s3_endpoint: Some(endpoint),
            s3_access_key_id: Some("test-key".to_owned()),
            s3_secret_access_key: Some("test-secret".to_owned()),
            s3_presign_ttl_secs: 900,
        };
        let storage = S3Storage::new(&config).await;
        let state = AppState {
            db: pool.clone(),
            storage,
            config,
            rate_limits: Arc::new(RateLimiters::default()),
        };
        let app = vetcare_api::app(state);
        Some(Self { pool, app, objects })
    }

    /// Registers a fake object at its full path in the fake S3 server.
    fn put_object(&self, storage_key: &str, size: i64) {
        self.objects
            .lock()
            .expect("objects lock")
            .insert(format!("/{BUCKET}/{storage_key}"), size);
    }
}

/// Minimal HTTP server that answers `HEAD` requests from the AWS SDK using an
/// in-memory map of object path -> `Content-Length`. No signature validation:
/// the tests only need deterministic object sizes and 404s.
fn start_fake_s3(objects: Objects) -> String {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind fake S3");
    let addr = listener.local_addr().expect("fake S3 address");
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { break };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
            let mut buffer = Vec::new();
            let mut chunk = [0u8; 1024];
            loop {
                match stream.read(&mut chunk) {
                    Ok(0) => break,
                    Ok(read) => {
                        buffer.extend_from_slice(&chunk[..read]);
                        if buffer.windows(4).any(|window| window == b"\r\n\r\n") {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
            if !buffer.windows(4).any(|window| window == b"\r\n\r\n") {
                continue;
            }

            let request = String::from_utf8_lossy(&buffer);
            let target = request
                .lines()
                .next()
                .and_then(|line| line.split_whitespace().nth(1))
                .unwrap_or("");
            let path = target.split('?').next().unwrap_or(target);
            let size = objects.lock().expect("objects lock").get(path).copied();
            let response = match size {
                Some(size) => format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {size}\r\nETag: \"fake\"\r\nConnection: close\r\n\r\n"
                ),
                None => "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    .to_owned(),
            };
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
        }
    });
    format!("http://{addr}")
}

async fn read_json(response: axum::response::Response) -> (StatusCode, Value) {
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("response body should be readable");
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or_else(|error| {
            panic!(
                "response body should be JSON ({error}): {}",
                String::from_utf8_lossy(&bytes)
            )
        })
    };
    (status, body)
}

async fn send(
    app: &Router,
    method: Method,
    uri: &str,
    token: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(token) = token {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    let body = match body {
        Some(value) => {
            builder = builder.header("content-type", "application/json");
            Body::from(serde_json::to_vec(&value).expect("serialize request body"))
        }
        None => Body::empty(),
    };
    let response = app
        .clone()
        .oneshot(builder.body(body).expect("request should build"))
        .await
        .expect("router should respond");
    read_json(response).await
}

async fn send_raw(
    app: &Router,
    method: Method,
    uri: &str,
    token: Option<&str>,
    content_type: Option<&str>,
    body: &str,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(token) = token {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    if let Some(content_type) = content_type {
        builder = builder.header("content-type", content_type);
    }
    let response = app
        .clone()
        .oneshot(
            builder
                .body(Body::from(body.to_owned()))
                .expect("request should build"),
        )
        .await
        .expect("router should respond");
    read_json(response).await
}

async fn create_clinic(ctx: &TestContext) -> (Uuid, String) {
    let created = admin::create_clinic(&ctx.pool, &format!("Clinic {}", Uuid::new_v4()))
        .await
        .expect("create clinic");
    (created.clinic_id, created.enrolment_token)
}

async fn enrol_device(
    ctx: &TestContext,
    enrolment_token: &str,
    name: &str,
) -> (Uuid, Uuid, String) {
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some(json!({ "enrolment_token": enrolment_token, "device_name": name })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "enrol failed: {body}");
    let clinic_id = Uuid::parse_str(
        body["clinic_id"]
            .as_str()
            .expect("enrol response needs clinic_id"),
    )
    .expect("clinic_id should be a UUID");
    let device_id = Uuid::parse_str(
        body["device_id"]
            .as_str()
            .expect("enrol response needs device_id"),
    )
    .expect("device_id should be a UUID");
    let token = body["device_token"]
        .as_str()
        .expect("enrol response needs device_token")
        .to_owned();
    (clinic_id, device_id, token)
}

async fn clinic_with_device(ctx: &TestContext) -> Device {
    let (clinic_id, enrolment_token) = create_clinic(ctx).await;
    let (returned_clinic_id, device_id, token) =
        enrol_device(ctx, &enrolment_token, "Test device").await;
    assert_eq!(returned_clinic_id, clinic_id);
    Device {
        clinic_id,
        device_id,
        token,
    }
}

async fn create_patient(ctx: &TestContext, token: &str) -> Uuid {
    let patient_id = Uuid::new_v4();
    let client_id = Uuid::new_v4();
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/patients",
        Some(token),
        Some(json!({
            "id": patient_id,
            "client_id": client_id,
            "name": "Mochi",
            "species": "cat",
            "owner": { "full_name": "Somchai", "phone": "0800000000" }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "create patient failed: {body}");
    assert_eq!(body["id"], patient_id.to_string());
    patient_id
}

async fn create_visit(ctx: &TestContext, token: &str, patient_id: Uuid, visit_id: Uuid) {
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/visits",
        Some(token),
        Some(json!({
            "id": visit_id,
            "patient_id": patient_id,
            "veterinarian_id": Uuid::new_v4(),
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "create visit failed: {body}");
    assert_eq!(body["id"], visit_id.to_string());
    assert_eq!(body["status"], "draft");
}

async fn create_patient_and_visit(ctx: &TestContext, token: &str) -> (Uuid, Uuid) {
    let patient_id = create_patient(ctx, token).await;
    let visit_id = Uuid::new_v4();
    create_visit(ctx, token, patient_id, visit_id).await;
    (patient_id, visit_id)
}

fn mutation(
    mutation_id: Uuid,
    entity_type: &str,
    entity_id: Uuid,
    payload: Value,
    client_timestamp: i64,
) -> Value {
    json!({
        "mutation_id": mutation_id,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "payload": payload,
        "client_timestamp": client_timestamp,
    })
}

async fn push(ctx: &TestContext, token: &str, mutations: Vec<Value>) -> (StatusCode, Value) {
    send(
        &ctx.app,
        Method::POST,
        "/v1/sync/push",
        Some(token),
        Some(json!({ "mutations": mutations })),
    )
    .await
}

async fn pull(ctx: &TestContext, token: &str, since: Option<i64>) -> (StatusCode, Value) {
    let uri = match since {
        Some(cursor) => format!("/v1/sync/pull?since={cursor}"),
        None => "/v1/sync/pull".to_owned(),
    };
    send(&ctx.app, Method::GET, &uri, Some(token), None).await
}

fn identifiers(records: &Value) -> HashSet<String> {
    records
        .as_array()
        .expect("collection should be an array")
        .iter()
        .map(|record| {
            record["id"]
                .as_str()
                .expect("record should have an id")
                .to_owned()
        })
        .collect()
}

#[tokio::test]
async fn health_probes_are_public_and_protected_routes_require_a_device() {
    let Some(ctx) = TestContext::setup().await else {
        return;
    };

    let (status, body) = send(&ctx.app, Method::GET, "/healthz", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "ok");

    let (status, body) = send(&ctx.app, Method::GET, "/readyz", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "ok");

    // Unknown and unauthenticated requests never leak a different shape.
    let (status, body) = send(&ctx.app, Method::GET, "/v1/patients", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["code"], "UNAUTHORIZED");

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/patients",
        Some("not-a-real-token"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["code"], "UNAUTHORIZED");

    let (status, body) = send(&ctx.app, Method::GET, "/v1/devices", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["code"], "UNAUTHORIZED");

    // Enrolment is public, so an empty payload reaches validation instead of auth.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some(json!({})),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    let device = clinic_with_device(&ctx).await;

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/unknown",
        Some(&device.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    let (status, body) = send(
        &ctx.app,
        Method::DELETE,
        "/v1/patients",
        Some(&device.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
    assert_eq!(body["code"], "METHOD_NOT_ALLOWED");

    // Request ids are assigned and propagated; CORS only allows configured origins.
    let request = Request::builder()
        .uri("/healthz")
        .header("origin", "http://localhost:1420")
        .body(Body::empty())
        .expect("request should build");
    let response = ctx
        .app
        .clone()
        .oneshot(request)
        .await
        .expect("router should respond");
    assert_eq!(response.status(), StatusCode::OK);
    assert!(
        response.headers().get("x-request-id").is_some(),
        "responses should carry x-request-id"
    );
    assert_eq!(
        response
            .headers()
            .get("access-control-allow-origin")
            .and_then(|value| value.to_str().ok()),
        Some("http://localhost:1420")
    );

    let request = Request::builder()
        .uri("/healthz")
        .header("origin", "https://evil.example.com")
        .body(Body::empty())
        .expect("request should build");
    let response = ctx
        .app
        .clone()
        .oneshot(request)
        .await
        .expect("router should respond");
    assert!(
        response
            .headers()
            .get("access-control-allow-origin")
            .is_none()
    );
}

#[tokio::test]
async fn device_enrolment_listing_rotation_and_revocation() {
    let Some(ctx) = TestContext::setup().await else {
        return;
    };

    // Operators create clinics; names are trimmed and bounded.
    assert!(matches!(
        admin::create_clinic(&ctx.pool, "   ").await,
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        admin::create_clinic(&ctx.pool, &"a".repeat(161)).await,
        Err(AppError::Validation(_))
    ));
    let created = admin::create_clinic(&ctx.pool, "  Clinic A  ")
        .await
        .expect("create clinic");
    let clinic_id = created.clinic_id;
    let enrolment_token = created.enrolment_token;
    assert_eq!(enrolment_token.len(), 64);
    assert!(enrolment_token.chars().all(|c| c.is_ascii_hexdigit()));

    let (name, stored_hash): (String, String) =
        sqlx::query_as("SELECT name, enrolment_token_hash FROM clinics WHERE id = $1")
            .bind(clinic_id)
            .fetch_one(&ctx.pool)
            .await
            .expect("clinic row");
    assert_eq!(name, "Clinic A");
    assert_eq!(stored_hash, hash_token(&enrolment_token));
    assert_ne!(stored_hash, enrolment_token);

    // Bad enrolment attempts fail without revealing whether a clinic exists.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some(json!({ "enrolment_token": "f".repeat(64), "device_name": "Nope" })),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["code"], "UNAUTHORIZED");

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some(json!({ "enrolment_token": enrolment_token, "device_name": "   " })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some(json!({ "enrolment_token": enrolment_token, "device_name": "a".repeat(81) })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    let (returned_clinic_id, device1_id, device1_token) =
        enrol_device(&ctx, &enrolment_token, "  Front desk  ").await;
    assert_eq!(returned_clinic_id, clinic_id);
    assert_eq!(device1_token.len(), 64);
    assert!(device1_token.chars().all(|c| c.is_ascii_hexdigit()));

    let stored_device: (String, String, Option<chrono::DateTime<chrono::Utc>>) = sqlx::query_as(
        "SELECT name, token_hash, revoked_at FROM devices WHERE id = $1 AND clinic_id = $2",
    )
    .bind(device1_id)
    .bind(clinic_id)
    .fetch_one(&ctx.pool)
    .await
    .expect("device row");
    assert_eq!(stored_device.0, "Front desk");
    assert_eq!(stored_device.1, hash_token(&device1_token));
    assert!(stored_device.2.is_none());

    let (_, device2_id, device2_token) = enrol_device(&ctx, &enrolment_token, "Mobile").await;

    // Device listing is clinic-scoped and never includes token hashes.
    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/devices",
        Some(&device1_token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let devices = body.as_array().expect("devices array");
    assert_eq!(devices.len(), 2);
    let listed: HashMap<String, &Value> = devices
        .iter()
        .map(|device| (device["id"].as_str().expect("id").to_owned(), device))
        .collect();
    assert_eq!(listed[&device1_id.to_string()]["name"], "Front desk");
    assert_eq!(listed[&device2_id.to_string()]["name"], "Mobile");
    for device in devices {
        assert!(device.get("revoked_at").is_some());
        assert!(device.get("last_seen_at").is_some());
        assert!(device.get("token_hash").is_none());
    }

    let admin_devices = admin::list_devices(&ctx.pool, clinic_id)
        .await
        .expect("list devices");
    assert_eq!(admin_devices.len(), 2);
    assert!(matches!(
        admin::list_devices(&ctx.pool, Uuid::new_v4()).await,
        Err(AppError::NotFound)
    ));

    // Rotating the enrolment token disables the old one but keeps devices.
    let rotated = admin::rotate_enrolment_token(&ctx.pool, clinic_id)
        .await
        .expect("rotate enrolment token");
    assert_ne!(rotated, enrolment_token);
    assert_eq!(rotated.len(), 64);
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some(json!({ "enrolment_token": enrolment_token, "device_name": "Old token" })),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["code"], "UNAUTHORIZED");

    let (_, device3_id, _device3_token) = enrol_device(&ctx, &rotated, "Tablet").await;
    let (status, _) = send(
        &ctx.app,
        Method::GET,
        "/v1/devices",
        Some(&device1_token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "existing devices survive rotation");
    assert!(matches!(
        admin::rotate_enrolment_token(&ctx.pool, Uuid::new_v4()).await,
        Err(AppError::NotFound)
    ));

    // Revocation is idempotent and immediately blocks the revoked device.
    let (status, body) = send(
        &ctx.app,
        Method::DELETE,
        &format!("/v1/devices/{device2_id}"),
        Some(&device1_token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["id"], device2_id.to_string());
    let first_revoked_at = body["revoked_at"].clone();
    assert!(first_revoked_at.is_string());

    let (status, body) = send(
        &ctx.app,
        Method::DELETE,
        &format!("/v1/devices/{device2_id}"),
        Some(&device1_token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["revoked_at"], first_revoked_at);

    for path in ["/v1/devices", "/v1/patients"] {
        let (status, body) = send(&ctx.app, Method::GET, path, Some(&device2_token), None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert_eq!(body["code"], "UNAUTHORIZED");
    }

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/devices",
        Some(&device1_token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let revoked = body
        .as_array()
        .expect("devices array")
        .iter()
        .find(|device| device["id"] == device2_id.to_string())
        .expect("revoked device is still listed");
    assert_eq!(revoked["revoked_at"], first_revoked_at);
    let active = body
        .as_array()
        .expect("devices array")
        .iter()
        .find(|device| device["id"] == device3_id.to_string())
        .expect("new device is listed");
    assert!(active["revoked_at"].is_null());

    // Another clinic's device cannot be revoked (or even discovered).
    let other = clinic_with_device(&ctx).await;
    let (status, body) = send(
        &ctx.app,
        Method::DELETE,
        &format!("/v1/devices/{}", other.device_id),
        Some(&device1_token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");
    let (status, _) = send(
        &ctx.app,
        Method::GET,
        "/v1/devices",
        Some(&other.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "other clinic's device stays active");

    let (status, body) = send(
        &ctx.app,
        Method::DELETE,
        &format!("/v1/devices/{}", Uuid::new_v4()),
        Some(&device1_token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    // Audit trail captures operator and device actions without raw tokens.
    let audit_rows: Vec<(String, Value)> =
        sqlx::query_as("SELECT event, details FROM audit_events WHERE clinic_id = $1")
            .bind(clinic_id)
            .fetch_all(&ctx.pool)
            .await
            .expect("audit rows");
    let events: HashSet<&str> = audit_rows.iter().map(|(event, _)| event.as_str()).collect();
    for expected in [
        "clinic_created",
        "device_enrolled",
        "enrolment_token_rotated",
        "device_revoked",
    ] {
        assert!(events.contains(expected), "missing audit event {expected}");
    }
    let details = audit_rows
        .iter()
        .map(|(_, details)| details.to_string())
        .collect::<Vec<_>>()
        .join(" ");
    assert!(!details.contains(&enrolment_token));
    assert!(!details.contains(&rotated));
    assert!(!details.contains(&device1_token));
    assert!(!details.contains(&device2_token));
}

#[tokio::test]
async fn clinical_records_are_scoped_to_the_callers_clinic() {
    let Some(ctx) = TestContext::setup().await else {
        return;
    };
    let clinic_a = clinic_with_device(&ctx).await;
    let clinic_b = clinic_with_device(&ctx).await;

    let patient_a = Uuid::new_v4();
    let client_a = Uuid::new_v4();
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/patients",
        Some(&clinic_a.token),
        Some(json!({
            "id": patient_a,
            "client_id": client_a,
            "name": "Mochi",
            "species": "cat",
            "breed": "Scottish fold",
            "owner": { "full_name": "Somchai", "phone": "0800000000", "email": "somchai@example.com" }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "create patient: {body}");
    assert_eq!(body["owner_name"], "Somchai");
    assert_eq!(body["owner_phone"], "0800000000");

    // Required fields stay validated even when authenticated.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/patients",
        Some(&clinic_a.token),
        Some(json!({
            "name": " ",
            "species": "cat",
            "owner": { "full_name": "Somchai", "phone": "0800000000" }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    // Each clinic only sees its own patients.
    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/patients?query=somchai",
        Some(&clinic_a.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(identifiers(&body), HashSet::from([patient_a.to_string()]));

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/patients?query=somchai",
        Some(&clinic_b.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.as_array().expect("patients array").is_empty());

    // Another clinic cannot overwrite clinic A's client/patient by reusing ids.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/patients",
        Some(&clinic_b.token),
        Some(json!({
            "id": patient_a,
            "client_id": client_a,
            "name": "Hijacked",
            "species": "dog",
            "owner": { "full_name": "Mallory", "phone": "000" }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    // Visits are created only for patients in the caller's clinic.
    let visit_a = Uuid::new_v4();
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/visits",
        Some(&clinic_a.token),
        Some(json!({
            "id": visit_a,
            "patient_id": patient_a,
            "veterinarian_id": Uuid::new_v4(),
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "create visit: {body}");
    assert_eq!(body["status"], "draft");

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/visits",
        Some(&clinic_b.token),
        Some(json!({
            "patient_id": patient_a,
            "veterinarian_id": Uuid::new_v4(),
        })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    // Reusing clinic A's visit id from clinic B must not return or overwrite it.
    let patient_b = create_patient(&ctx, &clinic_b.token).await;
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/visits",
        Some(&clinic_b.token),
        Some(json!({
            "id": visit_a,
            "patient_id": patient_b,
            "veterinarian_id": Uuid::new_v4(),
        })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    // Retried creation returns the existing draft.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/visits",
        Some(&clinic_a.token),
        Some(json!({
            "id": visit_a,
            "patient_id": patient_a,
            "veterinarian_id": Uuid::new_v4(),
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["id"], visit_a.to_string());

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/visits",
        Some(&clinic_a.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(identifiers(&body), HashSet::from([visit_a.to_string()]));

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/visits?status=finalized",
        Some(&clinic_a.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.as_array().expect("visits array").is_empty());

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/visits?status=cancelled",
        Some(&clinic_a.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/visits?status=draft",
        Some(&clinic_b.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.as_array().expect("visits array").is_empty());

    // Finalize and amend are clinic-scoped too.
    let finalize_body = json!({ "finalized_by": Uuid::new_v4() });
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/finalize"),
        Some(&clinic_b.token),
        Some(finalize_body.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/finalize"),
        Some(&clinic_a.token),
        Some(finalize_body),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "finalize: {body}");
    assert_eq!(body["status"], "finalized");
    assert!(body["finalized_at"].is_string());

    let amendment = json!({
        "id": Uuid::new_v4(),
        "author_id": Uuid::new_v4(),
        "reason": "corrected dose",
        "content": "2 ml instead of 1 ml",
    });
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/amendments"),
        Some(&clinic_b.token),
        Some(amendment.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/amendments"),
        Some(&clinic_a.token),
        Some(amendment),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "amend: {body}");
    assert_eq!(body["visit_id"], visit_a.to_string());
    assert_eq!(body["reason"], "corrected dose");

    // The clinic still only has its own visit and unrelated ids stay hidden.
    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/visits",
        Some(&clinic_b.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.as_array().expect("visits array").is_empty());

    let counts: (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*) FILTER (WHERE clinic_id = $1), COUNT(*) FILTER (WHERE clinic_id = $2)
         FROM visits",
    )
    .bind(clinic_a.clinic_id)
    .bind(clinic_b.clinic_id)
    .fetch_one(&ctx.pool)
    .await
    .expect("visit counts");
    assert_eq!(counts.0, 1);
    assert_eq!(counts.1, 0);
}

#[tokio::test]
async fn sync_push_pull_dedupe_cursor_locking_and_amendments() {
    let Some(ctx) = TestContext::setup().await else {
        return;
    };
    let clinic_a = clinic_with_device(&ctx).await;
    let clinic_b = clinic_with_device(&ctx).await;

    let (_, visit_a) = create_patient_and_visit(&ctx, &clinic_a.token).await;
    let (_, visit_b) = create_patient_and_visit(&ctx, &clinic_b.token).await;

    // First pull returns everything in the caller's clinic only.
    let (status, body) = pull(&ctx, &clinic_a.token, None).await;
    assert_eq!(status, StatusCode::OK);
    let cursor_a1 = body["cursor"].as_i64().expect("numeric cursor");
    assert!(cursor_a1 > 0);
    assert!(body["server_time"].is_string());
    assert_eq!(
        identifiers(&body["visits"]),
        HashSet::from([visit_a.to_string()])
    );
    assert!(body["treatments"].as_array().expect("array").is_empty());
    assert!(body["prescriptions"].as_array().expect("array").is_empty());
    assert!(body["attachments"].as_array().expect("array").is_empty());
    assert!(body["amendments"].as_array().expect("array").is_empty());

    // Re-pulling with the cursor returns nothing and leaves the cursor stable.
    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor_a1)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], cursor_a1);
    for field in [
        "visits",
        "treatments",
        "prescriptions",
        "attachments",
        "amendments",
    ] {
        assert!(
            body[field].as_array().expect("array").is_empty(),
            "{field} should be empty after cursor"
        );
    }

    let (status, body) = pull(&ctx, &clinic_b.token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        identifiers(&body["visits"]),
        HashSet::from([visit_b.to_string()])
    );

    // Push a section edit, a treatment and a prescription in one batch.
    let section_cc = Uuid::new_v4();
    let section_hx = Uuid::new_v4();
    let treatment_id = Uuid::new_v4();
    let prescription_id = Uuid::new_v4();
    let (status, body) = push(
        &ctx,
        &clinic_a.token,
        vec![
            mutation(
                section_cc,
                "visit_section",
                visit_a,
                json!({ "section": "cc", "cc": "vomiting" }),
                100,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_treatment",
                treatment_id,
                json!({ "visit_id": visit_a, "name": "IV fluids", "notes": "500 ml" }),
                101,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_prescription",
                prescription_id,
                json!({
                    "visit_id": visit_a,
                    "medication": "Amoxicillin",
                    "dose": "250 mg",
                    "route": "PO",
                    "frequency": "BID",
                    "duration": "7 days",
                    "quantity": "14 tablets",
                    "instructions": "with food"
                }),
                102,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "push: {body}");
    assert!(body["server_time"].is_string());
    let results = body["results"].as_array().expect("results array");
    assert_eq!(results.len(), 3);
    for result in results {
        assert_eq!(result["status"], "applied", "result: {result}");
        assert!(result["code"].is_null());
    }

    // Retrying an applied mutation is a duplicate; a new mutation still applies.
    let (status, body) = push(
        &ctx,
        &clinic_a.token,
        vec![
            mutation(
                section_cc,
                "visit_section",
                visit_a,
                json!({ "section": "cc", "cc": "should not overwrite" }),
                50,
            ),
            mutation(
                section_hx,
                "visit_section",
                visit_a,
                json!({ "section": "hx", "hx": "BAR" }),
                103,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "push: {body}");
    let results = body["results"].as_array().expect("results array");
    assert_eq!(results[0]["status"], "duplicate");
    assert_eq!(results[1]["status"], "applied");

    // Deduplication is per clinic: another clinic may reuse the same mutation id.
    let (status, body) = push(
        &ctx,
        &clinic_b.token,
        vec![mutation(
            section_cc,
            "visit_section",
            visit_b,
            json!({ "section": "cc", "cc": "B clinic cough" }),
            100,
        )],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "push: {body}");
    assert_eq!(body["results"][0]["status"], "applied");

    // Cross-clinic targets are rejected per mutation, not applied nor leaked.
    let locked_like_missing = Uuid::new_v4();
    let (status, body) = push(
        &ctx,
        &clinic_b.token,
        vec![
            mutation(
                locked_like_missing,
                "visit_section",
                visit_a,
                json!({ "section": "cc", "cc": "overwrite A" }),
                200,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_treatment",
                treatment_id,
                json!({ "visit_id": visit_b, "name": "Colliding id" }),
                201,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "push: {body}");
    let results = body["results"].as_array().expect("results array");
    for result in results {
        assert_eq!(result["status"], "rejected");
        assert_eq!(result["code"], "VISIT_NOT_FOUND");
    }

    // Pull A sees its own edits with a strictly newer numeric cursor.
    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor_a1)).await;
    assert_eq!(status, StatusCode::OK);
    let cursor_a2 = body["cursor"].as_i64().expect("numeric cursor");
    assert!(cursor_a2 > cursor_a1);
    let visits = body["visits"].as_array().expect("visits array");
    assert_eq!(
        identifiers(&body["visits"]),
        HashSet::from([visit_a.to_string()])
    );
    assert_eq!(visits[0]["cc"], "vomiting");
    assert_eq!(visits[0]["hx"], "BAR");
    assert_eq!(
        identifiers(&body["treatments"]),
        HashSet::from([treatment_id.to_string()])
    );
    assert_eq!(body["treatments"][0]["name"], "IV fluids");
    assert_eq!(
        identifiers(&body["prescriptions"]),
        HashSet::from([prescription_id.to_string()])
    );
    assert_eq!(body["prescriptions"][0]["medication"], "Amoxicillin");
    assert!(body["attachments"].as_array().expect("array").is_empty());
    assert!(body["amendments"].as_array().expect("array").is_empty());

    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor_a2)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], cursor_a2);
    assert!(body["visits"].as_array().expect("array").is_empty());

    // Clinic B only ever sees its own visit and the colliding treatment id
    // remained owned by clinic A.
    let (status, body) = pull(&ctx, &clinic_b.token, None).await;
    assert_eq!(status, StatusCode::OK);
    let visits = body["visits"].as_array().expect("visits array");
    assert_eq!(
        identifiers(&body["visits"]),
        HashSet::from([visit_b.to_string()])
    );
    assert_eq!(visits[0]["cc"], "B clinic cough");
    assert!(body["treatments"].as_array().expect("array").is_empty());
    assert!(body["prescriptions"].as_array().expect("array").is_empty());

    // Amendments require a finalized visit.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/amendments"),
        Some(&clinic_a.token),
        Some(json!({
            "author_id": Uuid::new_v4(),
            "reason": "too early",
            "content": "draft visit",
        })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    // Finalize; repeating it is a no-op with the same timestamp.
    let finalize_body = json!({ "finalized_by": Uuid::new_v4() });
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/finalize"),
        Some(&clinic_a.token),
        Some(finalize_body.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "finalize: {body}");
    assert_eq!(body["status"], "finalized");
    let finalized_at = body["finalized_at"].clone();
    assert!(finalized_at.is_string());

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/finalize"),
        Some(&clinic_a.token),
        Some(finalize_body),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["finalized_at"], finalized_at);

    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor_a2)).await;
    assert_eq!(status, StatusCode::OK);
    let cursor_a3 = body["cursor"].as_i64().expect("numeric cursor");
    assert!(cursor_a3 > cursor_a2);
    assert_eq!(body["visits"][0]["status"], "finalized");

    // Finalized visits reject sync mutations per mutation, with no side effects.
    let locked_section = Uuid::new_v4();
    let locked_treatment = Uuid::new_v4();
    let locked_prescription = Uuid::new_v4();
    let (status, body) = push(
        &ctx,
        &clinic_a.token,
        vec![
            mutation(
                locked_section,
                "visit_section",
                visit_a,
                json!({ "section": "cc", "cc": "edited after lock" }),
                300,
            ),
            mutation(
                locked_treatment,
                "visit_treatment",
                Uuid::new_v4(),
                json!({ "visit_id": visit_a, "name": "Late treatment" }),
                301,
            ),
            mutation(
                locked_prescription,
                "visit_prescription",
                Uuid::new_v4(),
                json!({
                    "visit_id": visit_a,
                    "medication": "Late",
                    "dose": "1",
                    "route": "PO",
                    "frequency": "SID",
                    "duration": "1 day",
                    "quantity": "1"
                }),
                302,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "push: {body}");
    let results = body["results"].as_array().expect("results array");
    assert_eq!(results.len(), 3);
    for result in results {
        assert_eq!(result["status"], "rejected");
        assert_eq!(result["code"], "VISIT_LOCKED");
        assert!(
            result["message"]
                .as_str()
                .expect("message")
                .contains("amendment")
        );
    }

    // Rejected locked mutations roll back completely: no change log, no edits.
    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor_a3)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], cursor_a3);
    assert!(body["visits"].as_array().expect("array").is_empty());
    assert!(body["treatments"].as_array().expect("array").is_empty());
    assert!(body["prescriptions"].as_array().expect("array").is_empty());

    let (cc, status_text): (String, String) =
        sqlx::query_as("SELECT cc, status FROM visits WHERE id = $1")
            .bind(visit_a)
            .fetch_one(&ctx.pool)
            .await
            .expect("visit row");
    assert_eq!(cc, "vomiting");
    assert_eq!(status_text, "finalized");

    // Amendments validate input, are idempotent by client id and only append.
    let amendment_id = Uuid::new_v4();
    for bad in [
        json!({ "id": amendment_id, "author_id": Uuid::new_v4(), "reason": " ", "content": "x" }),
        json!({ "id": amendment_id, "author_id": Uuid::new_v4(), "reason": "x", "content": " " }),
    ] {
        let (status, body) = send(
            &ctx.app,
            Method::POST,
            &format!("/v1/visits/{visit_a}/amendments"),
            Some(&clinic_a.token),
            Some(bad),
        )
        .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["code"], "VALIDATION");
    }

    let amendment = json!({
        "id": amendment_id,
        "author_id": Uuid::new_v4(),
        "reason": "corrected dose",
        "content": "2 ml instead of 1 ml",
    });
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/amendments"),
        Some(&clinic_a.token),
        Some(amendment.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "amend: {body}");
    assert_eq!(body["id"], amendment_id.to_string());
    let created_at = body["created_at"].clone();

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_a}/amendments"),
        Some(&clinic_a.token),
        Some(amendment),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["id"], amendment_id.to_string());
    assert_eq!(body["created_at"], created_at);

    // Amendment arrives on the next pull with its touched visit; B sees nothing.
    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor_a3)).await;
    assert_eq!(status, StatusCode::OK);
    let cursor_a4 = body["cursor"].as_i64().expect("numeric cursor");
    assert!(cursor_a4 > cursor_a3);
    assert_eq!(
        identifiers(&body["amendments"]),
        HashSet::from([amendment_id.to_string()])
    );
    assert_eq!(body["amendments"][0]["reason"], "corrected dose");
    assert_eq!(
        identifiers(&body["visits"]),
        HashSet::from([visit_a.to_string()])
    );

    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor_a4)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], cursor_a4);
    assert!(body["amendments"].as_array().expect("array").is_empty());

    let (status, body) = pull(&ctx, &clinic_b.token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        identifiers(&body["visits"]),
        HashSet::from([visit_b.to_string()])
    );
    assert!(body["amendments"].as_array().expect("array").is_empty());

    // Invalid payloads fail the whole batch with the JSON error envelope.
    let (status, body) = push(
        &ctx,
        &clinic_a.token,
        vec![
            mutation(
                Uuid::new_v4(),
                "visit_section",
                visit_b,
                json!({ "section": "cc", "cc": "other clinic" }),
                1,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_prescription",
                Uuid::new_v4(),
                json!({ "visit_id": visit_a }),
                2,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    let (status, body) = send(
        &ctx.app,
        Method::GET,
        "/v1/sync/pull?since=not-a-number",
        Some(&clinic_a.token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    // Negative cursors clamp to zero rather than erroring.
    let (status, body) = pull(&ctx, &clinic_a.token, Some(-10)).await;
    assert_eq!(status, StatusCode::OK);
    assert!(body["cursor"].as_i64().expect("cursor") >= cursor_a4);
}

#[tokio::test]
async fn sync_push_batch_isolates_per_mutation_rejections_in_one_transaction() {
    let Some(ctx) = TestContext::setup().await else {
        return;
    };
    let device = clinic_with_device(&ctx).await;
    let (_, draft_visit) = create_patient_and_visit(&ctx, &device.token).await;
    let (_, locked_visit) = create_patient_and_visit(&ctx, &device.token).await;

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{locked_visit}/finalize"),
        Some(&device.token),
        Some(json!({ "finalized_by": Uuid::new_v4() })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "finalize: {body}");
    assert_eq!(body["status"], "finalized");

    let (status, body) = pull(&ctx, &device.token, None).await;
    assert_eq!(status, StatusCode::OK);
    let cursor_before = body["cursor"].as_i64().expect("numeric cursor");

    let applied_section = Uuid::new_v4();
    let rejected_section = Uuid::new_v4();
    let applied_treatment = Uuid::new_v4();
    let treatment_id = Uuid::new_v4();
    let batch = vec![
        mutation(
            applied_section,
            "visit_section",
            draft_visit,
            json!({ "section": "cc", "cc": "vomiting" }),
            100,
        ),
        mutation(
            rejected_section,
            "visit_section",
            locked_visit,
            json!({ "section": "cc", "cc": "late edit" }),
            101,
        ),
        mutation(
            applied_treatment,
            "visit_treatment",
            treatment_id,
            json!({ "visit_id": draft_visit, "name": "IV fluids", "notes": "500 ml" }),
            102,
        ),
    ];

    let (status, body) = push(&ctx, &device.token, batch.clone()).await;
    assert_eq!(status, StatusCode::OK, "push: {body}");
    let results = body["results"].as_array().expect("results array");
    assert_eq!(results.len(), 3);
    assert_eq!(results[0]["mutation_id"], applied_section.to_string());
    assert_eq!(results[0]["status"], "applied");
    assert_eq!(results[1]["mutation_id"], rejected_section.to_string());
    assert_eq!(results[1]["status"], "rejected");
    assert_eq!(results[1]["code"], "VISIT_LOCKED");
    assert_eq!(results[2]["mutation_id"], applied_treatment.to_string());
    assert_eq!(results[2]["status"], "applied");

    // Both valid mutations around the rejection persisted; the rejected edit
    // was rolled back to its savepoint and left neither data nor dedup rows.
    let draft_cc: String = sqlx::query_scalar("SELECT cc FROM visits WHERE id = $1")
        .bind(draft_visit)
        .fetch_one(&ctx.pool)
        .await
        .expect("draft visit row");
    assert_eq!(draft_cc, "vomiting");
    let locked_cc: String = sqlx::query_scalar("SELECT cc FROM visits WHERE id = $1")
        .bind(locked_visit)
        .fetch_one(&ctx.pool)
        .await
        .expect("locked visit row");
    assert_eq!(locked_cc, "");
    let treatment_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM visit_treatments WHERE id = $1 AND clinic_id = $2",
    )
    .bind(treatment_id)
    .bind(device.clinic_id)
    .fetch_one(&ctx.pool)
    .await
    .expect("treatment count");
    assert_eq!(treatment_count, 1);

    let mut processed: Vec<Uuid> = sqlx::query_scalar(
        "SELECT mutation_id FROM processed_mutations
         WHERE clinic_id = $1 AND mutation_id = ANY($2)",
    )
    .bind(device.clinic_id)
    .bind(vec![applied_section, rejected_section, applied_treatment])
    .fetch_all(&ctx.pool)
    .await
    .expect("processed mutations");
    processed.sort();
    let mut expected_processed = vec![applied_section, applied_treatment];
    expected_processed.sort();
    assert_eq!(
        processed, expected_processed,
        "only applied mutations stay in processed_mutations"
    );

    let (status, body) = pull(&ctx, &device.token, Some(cursor_before)).await;
    assert_eq!(status, StatusCode::OK);
    let cursor_after = body["cursor"].as_i64().expect("numeric cursor");
    assert!(cursor_after > cursor_before);
    assert_eq!(
        identifiers(&body["visits"]),
        HashSet::from([draft_visit.to_string()]),
        "the locked visit must not receive a change-log row"
    );
    assert_eq!(
        identifiers(&body["treatments"]),
        HashSet::from([treatment_id.to_string()])
    );

    // Retrying the same batch: applied mutations are duplicates, the rejected
    // one is rejected again (it was never recorded as processed), and no new
    // side effects or change-log rows appear.
    let (status, body) = push(&ctx, &device.token, batch).await;
    assert_eq!(status, StatusCode::OK, "retry push: {body}");
    let results = body["results"].as_array().expect("results array");
    assert_eq!(results.len(), 3);
    assert_eq!(results[0]["status"], "duplicate");
    assert_eq!(results[1]["status"], "rejected");
    assert_eq!(results[1]["code"], "VISIT_LOCKED");
    assert_eq!(results[2]["status"], "duplicate");

    let (status, body) = pull(&ctx, &device.token, Some(cursor_after)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], cursor_after);
    assert!(body["visits"].as_array().expect("visits").is_empty());
    assert!(
        body["treatments"]
            .as_array()
            .expect("treatments")
            .is_empty()
    );

    // A validation error anywhere in the batch still returns 422 and now
    // rolls back the whole batch, including earlier valid mutations.
    let unapplied_owner = Uuid::new_v4();
    let unapplied_owner_mutation = Uuid::new_v4();
    let (status, body) = push(
        &ctx,
        &device.token,
        vec![
            mutation(
                unapplied_owner_mutation,
                "owner",
                unapplied_owner,
                json!({ "name": "Somchai", "phone": "0800000000" }),
                200,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_prescription",
                Uuid::new_v4(),
                json!({ "visit_id": draft_visit }),
                201,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");
    let owner_rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM clients WHERE id = $1")
        .bind(unapplied_owner)
        .fetch_one(&ctx.pool)
        .await
        .expect("owner count");
    assert_eq!(owner_rows, 0);
    let owner_processed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM processed_mutations WHERE clinic_id = $1 AND mutation_id = $2",
    )
    .bind(device.clinic_id)
    .bind(unapplied_owner_mutation)
    .fetch_one(&ctx.pool)
    .await
    .expect("owner processed count");
    assert_eq!(owner_processed, 0);
}

#[tokio::test]
async fn change_log_cursor_paginates_in_batches_of_one_thousand() {
    let Some(ctx) = TestContext::setup().await else {
        return;
    };
    let device = clinic_with_device(&ctx).await;

    // Insert 1005 change rows for an entity type the pull payload ignores, so
    // the test exercises pure cursor pagination without response bloat.
    sqlx::query(
        "INSERT INTO change_log (clinic_id, entity_type, entity_id)
         SELECT $1, 'ignored', gen_random_uuid()
         FROM generate_series(1, 1005)",
    )
    .bind(device.clinic_id)
    .execute(&ctx.pool)
    .await
    .expect("insert change rows");

    let seqs: Vec<i64> =
        sqlx::query_scalar("SELECT seq FROM change_log WHERE clinic_id = $1 ORDER BY seq")
            .bind(device.clinic_id)
            .fetch_all(&ctx.pool)
            .await
            .expect("change log seqs");
    assert_eq!(seqs.len(), 1005);

    let (status, body) = pull(&ctx, &device.token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], seqs[999]);
    assert!(body["visits"].as_array().expect("array").is_empty());

    let (status, body) = pull(&ctx, &device.token, Some(seqs[999])).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], seqs[1004]);

    let (status, body) = pull(&ctx, &device.token, Some(seqs[1004])).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], seqs[1004]);
}

#[tokio::test]
async fn media_presign_confirm_scope_and_pending_sweep() {
    let Some(ctx) = TestContext::setup().await else {
        return;
    };
    let clinic_a = clinic_with_device(&ctx).await;
    let clinic_b = clinic_with_device(&ctx).await;
    let (patient_a, visit_a) = create_patient_and_visit(&ctx, &clinic_a.token).await;
    let (patient_b, visit_b) = create_patient_and_visit(&ctx, &clinic_b.token).await;

    let (status, body) = pull(&ctx, &clinic_a.token, None).await;
    assert_eq!(status, StatusCode::OK);
    let mut cursor = body["cursor"].as_i64().expect("cursor");

    let attachment_id = Uuid::new_v4();
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": attachment_id,
            "visit_id": visit_a,
            "patient_id": patient_a,
            "mime_type": "image/webp",
            "byte_size": 1234,
            "caption": "tongue",
            "category": "exam",
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "presign: {body}");
    let storage_key = body["storage_key"]
        .as_str()
        .expect("storage_key")
        .to_owned();
    assert_eq!(
        storage_key,
        format!(
            "clinics/{}/visits/{visit_a}/{attachment_id}.webp",
            clinic_a.clinic_id
        )
    );
    let upload_url = body["upload_url"].as_str().expect("upload_url");
    assert!(upload_url.starts_with("http://127.0.0.1:"), "{upload_url}");
    assert!(upload_url.contains(BUCKET), "{upload_url}");
    assert!(upload_url.contains("X-Amz-Signature="), "{upload_url}");
    assert_eq!(body["expires_in"], 900);

    // Pending rows exist but are never returned by pull and have no verified size.
    let pending: (String, Option<i64>) =
        sqlx::query_as("SELECT upload_status, byte_size FROM visit_attachments WHERE id = $1")
            .bind(attachment_id)
            .fetch_one(&ctx.pool)
            .await
            .expect("attachment row");
    assert_eq!(pending.0, "pending");
    assert!(pending.1.is_none());

    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], cursor);
    assert!(body["attachments"].as_array().expect("array").is_empty());

    // Confirming before the object exists is a conflict and leaves it pending.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/confirm",
        Some(&clinic_a.token),
        Some(json!({ "attachment_id": attachment_id })),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "CONFLICT");
    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["cursor"], cursor);
    assert!(body["attachments"].as_array().expect("array").is_empty());

    // Successful confirm records the HEADed size, not the client's claim.
    ctx.put_object(&storage_key, 4321);
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/confirm",
        Some(&clinic_a.token),
        Some(json!({ "attachment_id": attachment_id })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "confirm: {body}");
    assert_eq!(body["id"], attachment_id.to_string());
    assert_eq!(body["visit_id"], visit_a.to_string());
    assert_eq!(body["patient_id"], patient_a.to_string());
    assert_eq!(body["media_type"], "photo");
    assert_eq!(body["upload_status"], "uploaded");
    assert_eq!(body["byte_size"], 4321);
    assert_eq!(body["storage_key"], storage_key);
    assert_eq!(body["caption"], "tongue");
    assert_eq!(body["category"], "exam");

    // Repeating confirm is idempotent.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/confirm",
        Some(&clinic_a.token),
        Some(json!({ "attachment_id": attachment_id })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["byte_size"], 4321);

    // An uploaded attachment can no longer be re-presigned.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": attachment_id,
            "visit_id": visit_a,
            "patient_id": patient_a,
            "mime_type": "image/webp",
            "byte_size": 1234,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "CONFLICT");

    // Pull now includes the uploaded attachment and the touched visit.
    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor)).await;
    assert_eq!(status, StatusCode::OK);
    cursor = body["cursor"].as_i64().expect("cursor");
    assert_eq!(
        identifiers(&body["attachments"]),
        HashSet::from([attachment_id.to_string()])
    );
    assert_eq!(body["attachments"][0]["upload_status"], "uploaded");
    assert_eq!(body["attachments"][0]["byte_size"], 4321);
    assert_eq!(
        identifiers(&body["visits"]),
        HashSet::from([visit_a.to_string()])
    );

    // Another clinic cannot confirm, presign against, or collide with A's row.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/confirm",
        Some(&clinic_b.token),
        Some(json!({ "attachment_id": attachment_id })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_b.token),
        Some(json!({
            "attachment_id": Uuid::new_v4(),
            "visit_id": visit_a,
            "patient_id": patient_a,
            "mime_type": "image/webp",
            "byte_size": 10,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "NOT_FOUND");

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_b.token),
        Some(json!({
            "attachment_id": attachment_id,
            "visit_id": visit_b,
            "patient_id": patient_b,
            "mime_type": "image/jpeg",
            "byte_size": 10,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "CONFLICT");

    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_b.token),
        Some(json!({
            "attachment_id": Uuid::new_v4(),
            "visit_id": visit_b,
            "patient_id": patient_a,
            "mime_type": "image/jpeg",
            "byte_size": 10,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    // Validation of client-supplied limits and media types.
    for (byte_size, mime_type, expected) in [
        (0_i64, "image/webp", StatusCode::UNPROCESSABLE_ENTITY),
        (
            100 * 1024 * 1024 + 1,
            "image/webp",
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (10, "application/zip", StatusCode::UNPROCESSABLE_ENTITY),
    ] {
        let (status, body) = send(
            &ctx.app,
            Method::POST,
            "/v1/media/presign",
            Some(&clinic_a.token),
            Some(json!({
                "attachment_id": Uuid::new_v4(),
                "visit_id": visit_a,
                "patient_id": patient_a,
                "mime_type": mime_type,
                "byte_size": byte_size,
            })),
        )
        .await;
        assert_eq!(
            status, expected,
            "presign with {byte_size}/{mime_type}: {body}"
        );
        assert_eq!(body["code"], "VALIDATION");
    }

    // Object sizes outside 1..=100 MiB are conflicts and keep the row pending.
    let small_id = Uuid::new_v4();
    let small_key = format!(
        "clinics/{}/visits/{visit_a}/{small_id}.jpg",
        clinic_a.clinic_id
    );
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": small_id,
            "visit_id": visit_a,
            "patient_id": patient_a,
            "mime_type": "image/jpeg",
            "byte_size": 1,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "presign small: {body}");
    assert_eq!(body["storage_key"], small_key);

    for bogus_size in [0_i64, 100 * 1024 * 1024 + 1] {
        ctx.put_object(&small_key, bogus_size);
        let (status, body) = send(
            &ctx.app,
            Method::POST,
            "/v1/media/confirm",
            Some(&clinic_a.token),
            Some(json!({ "attachment_id": small_id })),
        )
        .await;
        assert_eq!(
            status,
            StatusCode::CONFLICT,
            "confirm size {bogus_size}: {body}"
        );
        let state: (String, Option<i64>) =
            sqlx::query_as("SELECT upload_status, byte_size FROM visit_attachments WHERE id = $1")
                .bind(small_id)
                .fetch_one(&ctx.pool)
                .await
                .expect("attachment row");
        assert_eq!(state, ("pending".to_owned(), None));
    }
    ctx.put_object(&small_key, 512);
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/confirm",
        Some(&clinic_a.token),
        Some(json!({ "attachment_id": small_id })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "confirm small: {body}");
    assert_eq!(body["byte_size"], 512);

    // Reusing a pending attachment id for a different visit is a conflict.
    let reuse_id = Uuid::new_v4();
    let (status, _) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": reuse_id,
            "visit_id": visit_a,
            "patient_id": patient_a,
            "mime_type": "audio/m4a",
            "byte_size": 10,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let visit_a2 = Uuid::new_v4();
    create_visit(&ctx, &clinic_a.token, patient_a, visit_a2).await;
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": reuse_id,
            "visit_id": visit_a2,
            "patient_id": patient_a,
            "mime_type": "audio/m4a",
            "byte_size": 10,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "CONFLICT");

    // Drain the cursor past the confirmed small upload before checking pending rows.
    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor)).await;
    assert_eq!(status, StatusCode::OK);
    cursor = body["cursor"].as_i64().expect("cursor");
    assert_eq!(
        identifiers(&body["attachments"]),
        HashSet::from([small_id.to_string()])
    );

    // Pending attachments are filtered out of pull even when a change row exists.
    let pending_id = Uuid::new_v4();
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": pending_id,
            "visit_id": visit_a,
            "patient_id": patient_a,
            "mime_type": "image/png",
            "byte_size": 10,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "presign pending: {body}");
    let pending_key = body["storage_key"]
        .as_str()
        .expect("pending key")
        .to_owned();

    sqlx::query(
        "INSERT INTO change_log (clinic_id, entity_type, entity_id)
         VALUES ($1, 'visit_attachment', $2)",
    )
    .bind(clinic_a.clinic_id)
    .bind(pending_id)
    .execute(&ctx.pool)
    .await
    .expect("insert pending change row");

    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor)).await;
    assert_eq!(status, StatusCode::OK);
    cursor = body["cursor"].as_i64().expect("cursor");
    assert!(body["attachments"].as_array().expect("array").is_empty());

    // Sweep removes only old pending rows and returns their storage keys.
    let fresh_id = Uuid::new_v4();
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": fresh_id,
            "visit_id": visit_a,
            "patient_id": patient_a,
            "mime_type": "image/png",
            "byte_size": 10,
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "presign fresh: {body}");
    let fresh_key = body["storage_key"].as_str().expect("fresh key").to_owned();

    sqlx::query(
        "UPDATE visit_attachments SET updated_at = NOW() - INTERVAL '48 hours' WHERE id = $1",
    )
    .bind(pending_id)
    .execute(&ctx.pool)
    .await
    .expect("backdate pending attachment");

    assert!(matches!(
        admin::sweep_pending_media(&ctx.pool, 0).await,
        Err(AppError::Validation(_))
    ));
    let swept = admin::sweep_pending_media(&ctx.pool, 24)
        .await
        .expect("sweep pending media");
    assert!(swept.contains(&pending_key), "swept keys: {swept:?}");
    assert!(!swept.contains(&fresh_key));
    assert!(!swept.contains(&storage_key));

    let gone: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM visit_attachments WHERE id = $1")
        .bind(pending_id)
        .fetch_one(&ctx.pool)
        .await
        .expect("count pending");
    assert_eq!(gone, 0);
    let kept: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM visit_attachments WHERE id = ANY($1)")
        .bind(vec![fresh_id, small_id, attachment_id])
        .fetch_one(&ctx.pool)
        .await
        .expect("count kept");
    assert_eq!(kept, 3);

    // Clinic B never receives clinic A's attachments.
    let (status, body) = pull(&ctx, &clinic_b.token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(body["attachments"].as_array().expect("array").is_empty());
    let _ = cursor;
}

#[tokio::test]
async fn clinical_core_sync_covers_owners_patients_visits_and_attachments() {
    let Some(ctx) = TestContext::setup().await else {
        return;
    };
    let clinic_a = clinic_with_device(&ctx).await;
    let clinic_b = clinic_with_device(&ctx).await;

    let owner_id = Uuid::new_v4();
    let patient_id = Uuid::new_v4();
    let visit_id = Uuid::new_v4();
    let treatment_id = Uuid::new_v4();
    let prescription_id = Uuid::new_v4();
    let diagnosis_id = Uuid::new_v4().to_string();
    let opened_at = "2026-12-20T09:30:00Z";

    let (status, body) = push(
        &ctx,
        &clinic_a.token,
        vec![
            mutation(
                Uuid::new_v4(),
                "owner",
                owner_id,
                json!({
                    "name": "Somchai",
                    "phone": "0800000000",
                    "email": "somchai@example.com",
                    "address": "128 Charoen Krung Rd, Bangkok"
                }),
                100,
            ),
            mutation(
                Uuid::new_v4(),
                "patient",
                patient_id,
                json!({
                    "owner_id": owner_id,
                    "mrn": "PT-2026-0001",
                    "name": "Mochi",
                    "species": "Cat",
                    "breed": "Scottish fold",
                    "sex": "Female (spayed)",
                    "birth_date": "2024-02-10",
                    "weight_kg": "4.25",
                    "microchip": "985112004567890",
                    "allergies": ["chicken"],
                    "medical_alerts": ["seizures"],
                    "diagnoses": [{ "id": "pdiag-1", "description": "Chronic otitis", "status": "confirmed" }]
                }),
                101,
            ),
            mutation(
                Uuid::new_v4(),
                "visit",
                visit_id,
                json!({ "patient_id": patient_id, "opened_at": opened_at }),
                102,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_section",
                visit_id,
                json!({
                    "section": "assessment",
                    "assessment": "Otitis externa",
                    "diagnoses": [{ "id": diagnosis_id, "description": "Parasitic otitis externa", "status": "provisional" }]
                }),
                103,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_section",
                visit_id,
                json!({ "section": "plan", "plan": "Recheck in 7 days", "follow_up_date": "2026-12-27" }),
                104,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_treatment",
                treatment_id,
                json!({ "visit_id": visit_id, "name": "Ear cleaning", "notes": "both ears" }),
                105,
            ),
            mutation(
                Uuid::new_v4(),
                "visit_prescription",
                prescription_id,
                json!({
                    "visit_id": visit_id,
                    "medication": "Amoxicillin",
                    "dose": "250 mg",
                    "route": "PO",
                    "frequency": "BID",
                    "duration": "7 days",
                    "quantity": "14 tablets",
                    "instructions": "with food"
                }),
                106,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "push clinical core: {body}");
    for result in body["results"].as_array().expect("results") {
        assert_eq!(result["status"], "applied", "result: {result}");
    }

    // Clear the follow-up date with the explicit flag.
    let (status, body) = push(
        &ctx,
        &clinic_a.token,
        vec![mutation(
            Uuid::new_v4(),
            "visit_section",
            visit_id,
            json!({ "section": "plan", "clear_follow_up_date": true }),
            107,
        )],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "clear follow-up: {body}");
    assert_eq!(body["results"][0]["status"], "applied");

    // A full pull returns the aligned clinical core rows to clinic A only.
    let (status, body) = pull(&ctx, &clinic_a.token, None).await;
    assert_eq!(status, StatusCode::OK);
    let cursor = body["cursor"].as_i64().expect("numeric cursor");
    let owners = body["owners"].as_array().expect("owners array");
    let owner = owners
        .iter()
        .find(|owner| owner["id"] == owner_id.to_string())
        .expect("pushed owner is returned");
    assert_eq!(owner["name"], "Somchai");
    assert_eq!(owner["address"], "128 Charoen Krung Rd, Bangkok");

    let patients = body["patients"].as_array().expect("patients array");
    let patient = patients
        .iter()
        .find(|patient| patient["id"] == patient_id.to_string())
        .expect("pushed patient is returned");
    assert_eq!(patient["owner_id"], owner_id.to_string());
    assert_eq!(patient["mrn"], "PT-2026-0001");
    assert_eq!(patient["microchip"], "985112004567890");
    assert_eq!(patient["weight_kg"], "4.25");
    assert_eq!(patient["allergies"], json!(["chicken"]));
    assert_eq!(patient["medical_alerts"], json!(["seizures"]));
    assert_eq!(patient["diagnoses"][0]["description"], "Chronic otitis");

    let visits = body["visits"].as_array().expect("visits array");
    let visit = visits
        .iter()
        .find(|visit| visit["id"] == visit_id.to_string())
        .expect("pushed visit is returned");
    assert_eq!(visit["patient_id"], patient_id.to_string());
    assert_eq!(visit["status"], "draft");
    assert_eq!(visit["opened_at"], opened_at);
    assert_eq!(visit["assessment"], "Otitis externa");
    assert_eq!(
        visit["diagnoses"][0]["description"],
        "Parasitic otitis externa"
    );
    assert!(visit["follow_up_date"].is_null());
    assert_eq!(
        identifiers(&body["treatments"]),
        HashSet::from([treatment_id.to_string()])
    );
    assert_eq!(body["treatments"][0]["name"], "Ear cleaning");
    assert_eq!(
        identifiers(&body["prescriptions"]),
        HashSet::from([prescription_id.to_string()])
    );
    assert!(body["attachments"].as_array().expect("array").is_empty());

    // Another clinic only sees its own clinical core entities.
    let (status, body) = pull(&ctx, &clinic_b.token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        body["owners"]
            .as_array()
            .expect("owners")
            .iter()
            .all(|row| row["id"] != owner_id.to_string())
    );
    assert!(
        body["patients"]
            .as_array()
            .expect("patients")
            .iter()
            .all(|row| row["id"] != patient_id.to_string())
    );
    assert!(body["visits"].as_array().expect("visits").is_empty());
    assert!(
        body["treatments"]
            .as_array()
            .expect("treatments")
            .is_empty()
    );
    assert!(
        body["prescriptions"]
            .as_array()
            .expect("prescriptions")
            .is_empty()
    );

    // Cross-clinic references are rejected per mutation, not applied.
    let (status, body) = push(
        &ctx,
        &clinic_b.token,
        vec![
            mutation(
                Uuid::new_v4(),
                "patient",
                Uuid::new_v4(),
                json!({
                    "owner_id": owner_id,
                    "mrn": "PT-2026-9999",
                    "name": "Hijack",
                    "species": "Dog"
                }),
                200,
            ),
            mutation(
                Uuid::new_v4(),
                "visit",
                Uuid::new_v4(),
                json!({ "patient_id": patient_id }),
                201,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "cross-clinic push: {body}");
    for result in body["results"].as_array().expect("results") {
        assert_eq!(result["status"], "rejected", "result: {result}");
        assert_eq!(result["code"], "NOT_FOUND");
    }

    // Patient-level documents upload without a visit link.
    let attachment_id = Uuid::new_v4();
    let expected_key = format!(
        "clinics/{}/patients/{patient_id}/{attachment_id}.pdf",
        clinic_a.clinic_id
    );
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": attachment_id,
            "patient_id": patient_id,
            "mime_type": "application/pdf",
            "byte_size": 2048,
            "caption": "Lab report",
            "category": "document",
            "content_hash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "presign patient doc: {body}");
    assert_eq!(body["storage_key"], expected_key);

    ctx.put_object(&expected_key, 2048);
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/confirm",
        Some(&clinic_a.token),
        Some(json!({ "attachment_id": attachment_id })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "confirm patient doc: {body}");
    assert!(body["visit_id"].is_null());
    assert_eq!(body["patient_id"], patient_id.to_string());
    assert_eq!(body["media_type"], "document");
    assert_eq!(body["mime_type"], "application/pdf");
    assert_eq!(body["byte_size"], 2048);
    assert_eq!(
        body["content_hash"],
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    );

    let (status, body) = pull(&ctx, &clinic_a.token, Some(cursor)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        identifiers(&body["attachments"]),
        HashSet::from([attachment_id.to_string()])
    );
    assert!(body["attachments"][0]["visit_id"].is_null());
    assert_eq!(body["attachments"][0]["mime_type"], "application/pdf");

    // Unsupported document types still fail validation.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        "/v1/media/presign",
        Some(&clinic_a.token),
        Some(json!({
            "attachment_id": Uuid::new_v4(),
            "patient_id": patient_id,
            "mime_type": "application/zip",
            "byte_size": 10
        })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    // Finalizing locks Visit mutations, including the visit upsert itself.
    let (status, body) = send(
        &ctx.app,
        Method::POST,
        &format!("/v1/visits/{visit_id}/finalize"),
        Some(&clinic_a.token),
        Some(json!({ "finalized_by": Uuid::new_v4() })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "finalize: {body}");
    assert_eq!(body["status"], "finalized");

    let (status, body) = push(
        &ctx,
        &clinic_a.token,
        vec![
            mutation(
                Uuid::new_v4(),
                "visit_section",
                visit_id,
                json!({ "section": "cc", "cc": "late edit" }),
                300,
            ),
            mutation(
                Uuid::new_v4(),
                "visit",
                visit_id,
                json!({ "patient_id": patient_id }),
                301,
            ),
        ],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "locked push: {body}");
    for result in body["results"].as_array().expect("results") {
        assert_eq!(result["status"], "rejected", "result: {result}");
        assert_eq!(result["code"], "VISIT_LOCKED");
    }
}

#[tokio::test]
async fn body_limit_and_error_envelopes() {
    let Some(ctx) = TestContext::build(128).await else {
        return;
    };

    // Oversized bodies are rejected before parsing.
    let oversized = json!({
        "enrolment_token": "a".repeat(64),
        "device_name": "b".repeat(200),
    })
    .to_string();
    assert!(oversized.len() > 128);
    let (status, body) = send_raw(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some("application/json"),
        &oversized,
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(body["code"], "PAYLOAD_TOO_LARGE");
    assert!(body["message"].is_string());

    let (status, body) = send_raw(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some("application/json"),
        "{",
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "PARSE");

    let (status, body) = send_raw(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        None,
        "{}",
    )
    .await;
    assert_eq!(status, StatusCode::UNSUPPORTED_MEDIA_TYPE);
    assert_eq!(body["code"], "UNSUPPORTED_MEDIA_TYPE");

    let (status, body) = send_raw(
        &ctx.app,
        Method::POST,
        "/v1/devices/enrol",
        None,
        Some("application/json"),
        "{}",
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "VALIDATION");

    let (status, body) = send(&ctx.app, Method::GET, "/healthz", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "ok");
}
