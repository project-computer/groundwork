pub mod store;

use std::sync::OnceLock;

use axum::extract::{DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{header, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};
use tower_http::cors::CorsLayer;

use store::{hash_token, DeviceAuth, PushOutcome, Store};

/// Default cap on one push's request body. The clinic document is the whole
/// sync unit and grows monotonically (append-only audit, stock ledger), so a
/// default that is comfortable for years of records beats a tight one:
/// without this the request would stop at axum's 2 MiB extractor default and
/// an established clinic would lose sync — and with it, per
/// `requireSyncAuthority`, every stock- and money-changing action. Raise it
/// with `SYNC_MAX_BODY_BYTES`.
pub const DEFAULT_MAX_BODY_BYTES: usize = 64 * 1024 * 1024;

#[derive(Clone)]
pub struct AppState {
    pub store: Store,
    /// Shared administrator token. `None` disables auth for local development
    /// only. Devices authenticate with their own token instead (see
    /// [`store::Store::register_device`]).
    pub admin_token: Option<String>,
}

/// Who is calling: the administrator (or auth disabled) or a registered
/// device. Device calls are confined to the device's own clinic.
#[derive(Clone, Debug)]
pub enum AuthScope {
    Admin,
    Device(DeviceAuth),
}

/// The canonical clinic document. Every guard — TS `isClinicState`, the Tauri
/// `validate_state`, this server — derives its required-collection list from
/// this file's top-level arrays, so a collection can never exist in one
/// language and not the others (AGENT.md rule 6; the fixture is the single
/// source, `clinic` is required separately on every side).
const FIXTURE_DOCUMENT: &str = include_str!("../../../fixtures/clinic-document.json");

/// The fixture's collection keys (its top-level arrays), sorted. Pinned to the
/// fixture itself by `document_collections_are_the_fixture_collections` in
/// tests/sync.rs.
pub fn document_collections() -> &'static [String] {
    static COLLECTIONS: OnceLock<Vec<String>> = OnceLock::new();
    COLLECTIONS.get_or_init(|| fixture_collections(FIXTURE_DOCUMENT))
}

/// Extracts the collection keys from a clinic document: its top-level keys
/// whose value is an array, sorted. Shared by the runtime guard and the pin.
fn fixture_collections(document: &str) -> Vec<String> {
    let value: Value =
        serde_json::from_str(document).expect("fixtures/clinic-document.json must parse");
    let mut keys: Vec<String> = value
        .as_object()
        .expect("fixtures/clinic-document.json must be an object")
        .iter()
        .filter(|(_, collection)| collection.is_array())
        .map(|(key, _)| key.clone())
        .collect();
    keys.sort();
    keys
}

pub fn app(store: Store, admin_token: Option<String>, max_body_bytes: usize) -> Router {
    let state = AppState { store, admin_token };
    let protected = Router::new()
        .route("/v1/sync/push", post(push))
        .route("/v1/sync/pull", get(pull))
        .route("/v1/sync/devices", get(devices).post(register_device))
        .route("/v1/sync/devices/{device_id}/revoke", post(revoke_device))
        .layer(middleware::from_fn_with_state(state.clone(), require_token))
        .layer(DefaultBodyLimit::max(max_body_bytes));

    Router::new()
        .route("/health", get(health))
        .merge(protected)
        .layer(CorsLayer::permissive())
        .with_state(state)
}

/// Resolves the bearer token: the administrator token gets full access, a
/// device token is scoped to its clinic, anything else is refused.
async fn require_token(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Response {
    let Some(admin_token) = state.admin_token.clone() else {
        // Local development only: no token is configured, so nothing is guarded.
        request.extensions_mut().insert(AuthScope::Admin);
        return next.run(request).await;
    };
    let provided = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .map(str::to_string);
    let Some(token) = provided else {
        return unauthorized("A valid device token is required.");
    };
    if token == admin_token {
        request.extensions_mut().insert(AuthScope::Admin);
        return next.run(request).await;
    }
    match state.store.device_by_token(&hash_token(&token)).await {
        Ok(Some(device)) if !device.revoked => {
            request.extensions_mut().insert(AuthScope::Device(device));
            next.run(request).await
        }
        Ok(Some(_)) => (
            StatusCode::FORBIDDEN,
            Json(json!({
                "error": store::DEVICE_REVOKED,
                "message": "This device was revoked by an administrator.",
            })),
        )
            .into_response(),
        Ok(None) => unauthorized("A valid device token is required."),
        Err(error) => internal(error),
    }
}

fn unauthorized(message: &str) -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({ "error": "unauthorized", "message": message })),
    )
        .into_response()
}

fn internal(error: String) -> Response {
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({ "error": "internal", "message": error })),
    )
        .into_response()
}

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok" }))
}

/// Structural guard mirroring `isClinicState` (TS) and `validate_state` (Rust
/// shell): the document must be the clinic's, and every collection is an array.
pub fn validate_document(document: &Value, clinic_id: &str) -> Result<(), String> {
    let object = document
        .as_object()
        .ok_or_else(|| "document must be a JSON object".to_string())?;
    let clinic = object
        .get("clinic")
        .ok_or_else(|| "document.clinic is required".to_string())?;
    let id = clinic
        .get("id")
        .and_then(Value::as_str)
        .ok_or_else(|| "document.clinic.id is required".to_string())?;
    if id != clinic_id {
        return Err("document.clinic.id does not match clinicId".to_string());
    }
    for key in document_collections() {
        let value = object
            .get(key)
            .ok_or_else(|| format!("document.{key} is required"))?;
        if !value.is_array() {
            return Err(format!("document.{key} must be an array"));
        }
    }
    Ok(())
}

type ApiError = (StatusCode, Json<Value>);

fn api_error(status: StatusCode, code: &str, message: &str) -> ApiError {
    (status, Json(json!({ "error": code, "message": message })))
}

fn internal_error(error: String) -> ApiError {
    api_error(StatusCode::INTERNAL_SERVER_ERROR, "internal", &error)
}

fn device_mismatch() -> ApiError {
    api_error(
        StatusCode::FORBIDDEN,
        "device_mismatch",
        "This device token belongs to another device or clinic.",
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PushBody {
    clinic_id: String,
    device_id: String,
    device_name: Option<String>,
    base_version: i64,
    request_id: String,
    document: Value,
}

async fn push(
    State(state): State<AppState>,
    Extension(scope): Extension<AuthScope>,
    Json(body): Json<PushBody>,
) -> Result<Json<Value>, ApiError> {
    if body.clinic_id.trim().is_empty() {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "clinic_required",
            "clinicId is required.",
        ));
    }
    if body.device_id.trim().is_empty() {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "device_required",
            "deviceId is required.",
        ));
    }
    if body.request_id.trim().is_empty() {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "request_required",
            "requestId is required.",
        ));
    }
    if let AuthScope::Device(device) = &scope {
        if body.clinic_id != device.clinic_id || body.device_id != device.device_id {
            return Err(device_mismatch());
        }
    }
    validate_document(&body.document, &body.clinic_id)
        .map_err(|message| api_error(StatusCode::BAD_REQUEST, "invalid_document", &message))?;

    let device_name = body.device_name.unwrap_or_else(|| body.device_id.clone());
    match state
        .store
        .push(
            &body.clinic_id,
            &body.device_id,
            &device_name,
            body.base_version,
            &body.request_id,
            &body.document,
        )
        .await
        .map_err(internal_error)?
    {
        PushOutcome::Accepted { version, duplicate } => {
            Ok(Json(json!({ "version": version, "duplicate": duplicate })))
        }
        PushOutcome::Conflict { version } => Err((
            StatusCode::CONFLICT,
            Json(json!({
                "error": "version_conflict",
                "version": version,
                "message": format!("The server is at version {version}; pull before pushing again."),
            })),
        )),
        PushOutcome::DeviceRevoked => Err(api_error(
            StatusCode::FORBIDDEN,
            store::DEVICE_REVOKED,
            "This device was revoked by an administrator.",
        )),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PullQuery {
    clinic_id: Option<String>,
    since: Option<i64>,
}

async fn pull(
    State(state): State<AppState>,
    Extension(scope): Extension<AuthScope>,
    Query(query): Query<PullQuery>,
) -> Result<Json<Value>, ApiError> {
    let clinic_id = match &scope {
        AuthScope::Device(device) => match query.clinic_id.as_deref() {
            Some(id) if id != device.clinic_id => return Err(device_mismatch()),
            // A device token already names the clinic, so a device that does
            // not know the clinic id yet can still ask for its document.
            _ => Some(device.clinic_id.clone()),
        },
        AuthScope::Admin => query.clinic_id,
    };
    let since = query.since.unwrap_or(0);
    let result = match &clinic_id {
        Some(id) => state.store.pull(id, since).await,
        None => state.store.pull_any(since).await,
    }
    .map_err(|error| {
        if error == store::CLINIC_AMBIGUOUS {
            api_error(
                StatusCode::CONFLICT,
                store::CLINIC_AMBIGUOUS,
                "The server holds several clinics; name one with clinicId.",
            )
        } else {
            internal_error(error)
        }
    })?;
    Ok(Json(json!({
        "clinicId": result.clinic_id,
        "version": result.version,
        "document": result.document,
        "updatedAt": result.updated_at,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClinicQuery {
    clinic_id: String,
}

async fn devices(
    State(state): State<AppState>,
    Extension(scope): Extension<AuthScope>,
    Query(query): Query<ClinicQuery>,
) -> Result<Json<Value>, ApiError> {
    let clinic_id = match &scope {
        AuthScope::Device(device) => {
            if query.clinic_id != device.clinic_id {
                return Err(device_mismatch());
            }
            device.clinic_id.clone()
        }
        AuthScope::Admin => query.clinic_id,
    };
    let devices = state
        .store
        .devices(&clinic_id)
        .await
        .map_err(internal_error)?;
    Ok(Json(json!({ "devices": devices })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RevokeBody {
    clinic_id: String,
}

async fn revoke_device(
    State(state): State<AppState>,
    Extension(scope): Extension<AuthScope>,
    Path(device_id): Path<String>,
    Json(body): Json<RevokeBody>,
) -> Result<Json<Value>, ApiError> {
    if let AuthScope::Device(device) = &scope {
        if body.clinic_id != device.clinic_id {
            return Err(device_mismatch());
        }
    }
    if !state
        .store
        .revoke_device(&body.clinic_id, &device_id)
        .await
        .map_err(internal_error)?
    {
        return Err(api_error(
            StatusCode::NOT_FOUND,
            "device_not_found",
            "No such device for this clinic.",
        ));
    }
    Ok(Json(json!({ "revoked": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterBody {
    clinic_id: String,
    device_id: String,
    name: Option<String>,
}

/// Creates a device and returns its token once. Only the administrator (the
/// holder of the server token) can provision devices.
async fn register_device(
    State(state): State<AppState>,
    Extension(scope): Extension<AuthScope>,
    Json(body): Json<RegisterBody>,
) -> Result<Json<Value>, ApiError> {
    if matches!(scope, AuthScope::Device(_)) {
        return Err(api_error(
            StatusCode::FORBIDDEN,
            "admin_required",
            "Only the administrator token can register devices.",
        ));
    }
    if body.clinic_id.trim().is_empty() {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "clinic_required",
            "clinicId is required.",
        ));
    }
    if body.device_id.trim().is_empty() {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "device_required",
            "deviceId is required.",
        ));
    }
    let name = body.name.unwrap_or_else(|| body.device_id.clone());
    match state
        .store
        .register_device(&body.clinic_id, &body.device_id, &name)
        .await
    {
        Ok(registration) => Ok(Json(json!(registration))),
        Err(error) if error == store::DEVICE_REVOKED => Err(api_error(
            StatusCode::FORBIDDEN,
            store::DEVICE_REVOKED,
            "This device was revoked by an administrator.",
        )),
        Err(error) => Err(internal_error(error)),
    }
}
