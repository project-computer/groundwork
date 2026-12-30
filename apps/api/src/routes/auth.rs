use std::net::SocketAddr;

use axum::{
    Json, Router,
    extract::{ConnectInfo, Extension, Request, State},
    http::{HeaderMap, header},
    middleware::Next,
    response::Response,
    routing::{delete, get},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    AppState, audit,
    auth::{AuthDevice, MAX_DEVICE_NAME_LEN, client_ip, generate_token, hash_token},
    error::AppError,
};

use super::extract::{ApiJson, ApiPath, CurrentDevice};

#[derive(Debug, Deserialize)]
pub(crate) struct EnrolRequest {
    pub enrolment_token: String,
    pub device_name: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct EnrolResponse {
    pub device_id: Uuid,
    pub clinic_id: Uuid,
    pub device_token: String,
}

#[derive(Debug, Clone, Serialize, FromRow)]
pub struct DeviceSummary {
    pub id: Uuid,
    pub name: String,
    pub enrolled_at: DateTime<Utc>,
    pub last_seen_at: DateTime<Utc>,
    pub revoked_at: Option<DateTime<Utc>>,
}

#[derive(Debug, FromRow)]
struct AuthenticatedDevice {
    id: Uuid,
    clinic_id: Uuid,
}

/// Device management routes; all require authentication.
pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/devices", get(list_devices))
        .route("/v1/devices/{id}", delete(revoke_device))
}

/// Exchanges a clinic enrolment token for a device token. The token is
/// returned once and only its hash is stored.
pub(crate) async fn enrol(
    State(state): State<AppState>,
    headers: HeaderMap,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    ApiJson(body): ApiJson<EnrolRequest>,
) -> Result<Json<EnrolResponse>, AppError> {
    let peer_ip = peer.map(|Extension(ConnectInfo(addr))| addr.ip());
    let ip = client_ip(&headers, peer_ip, state.config.trust_proxy_headers);
    if !state.rate_limits.enrolment.allow(&ip) {
        return Err(AppError::RateLimited);
    }

    let name = body.device_name.trim();
    if name.is_empty() || name.chars().count() > MAX_DEVICE_NAME_LEN {
        return Err(AppError::validation(format!(
            "device_name must be between 1 and {MAX_DEVICE_NAME_LEN} characters"
        )));
    }

    let enrolment_token = body.enrolment_token.trim();
    if enrolment_token.is_empty() || enrolment_token.len() > 256 {
        return Err(AppError::Unauthorized);
    }

    let clinic_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM clinics
         WHERE enrolment_token_hash = $1 AND enrolment_token_hash <> ''",
    )
    .bind(hash_token(enrolment_token))
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError::Unauthorized)?;

    let device_id = Uuid::new_v4();
    let device_token = generate_token()?;

    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO devices (id, clinic_id, name, token_hash) VALUES ($1, $2, $3, $4)")
        .bind(device_id)
        .bind(clinic_id)
        .bind(name)
        .bind(hash_token(&device_token))
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut tx,
        clinic_id,
        Some(device_id),
        "device",
        "device_enrolled",
        json!({ "device_id": device_id, "device_name": name }),
    )
    .await?;
    tx.commit().await?;

    tracing::info!(%clinic_id, %device_id, "device enrolled");
    Ok(Json(EnrolResponse {
        device_id,
        clinic_id,
        device_token,
    }))
}

async fn list_devices(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
) -> Result<Json<Vec<DeviceSummary>>, AppError> {
    let rows = sqlx::query_as::<_, DeviceSummary>(
        "SELECT id, name, enrolled_at, last_seen_at, revoked_at
         FROM devices WHERE clinic_id = $1 ORDER BY enrolled_at DESC",
    )
    .bind(device.clinic_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

/// Revokes a device in the caller's clinic. Repeating the call is a no-op;
/// another clinic's device is reported as not found.
async fn revoke_device(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<DeviceSummary>, AppError> {
    let mut tx = state.db.begin().await?;
    let revoked = sqlx::query_as::<_, DeviceSummary>(
        "UPDATE devices
         SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE id = $1 AND clinic_id = $2
         RETURNING id, name, enrolled_at, last_seen_at, revoked_at",
    )
    .bind(id)
    .bind(device.clinic_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError::NotFound)?;

    audit::record(
        &mut tx,
        device.clinic_id,
        Some(device.device_id),
        "device",
        "device_revoked",
        json!({ "target_device_id": id }),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(revoked))
}

/// Resolves `Authorization: Bearer <token>` to an active device and attaches
/// it to request extensions. Failed attempts are rate-limited per client
/// address.
pub(crate) async fn require_device(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Result<Response, AppError> {
    let peer_ip = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(addr)| addr.ip());
    let ip = client_ip(request.headers(), peer_ip, state.config.trust_proxy_headers);
    if state.rate_limits.auth_failure.exceeded(&ip) {
        return Err(AppError::RateLimited);
    }

    let token = bearer_token(request.headers());
    let Some(token) = token else {
        state.rate_limits.auth_failure.record(&ip);
        return Err(AppError::Unauthorized);
    };

    let device = sqlx::query_as::<_, AuthenticatedDevice>(
        "UPDATE devices SET last_seen_at = NOW()
         WHERE token_hash = $1 AND revoked_at IS NULL
         RETURNING id, clinic_id",
    )
    .bind(hash_token(token))
    .fetch_optional(&state.db)
    .await?;

    let Some(device) = device else {
        state.rate_limits.auth_failure.record(&ip);
        return Err(AppError::Unauthorized);
    };

    request.extensions_mut().insert(AuthDevice {
        device_id: device.id,
        clinic_id: device.clinic_id,
    });
    Ok(next.run(request).await)
}

fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let (scheme, token) = value.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("Bearer") {
        return None;
    }
    let token = token.trim();
    (!token.is_empty()).then_some(token)
}

#[cfg(test)]
mod tests {
    use super::bearer_token;
    use axum::http::{HeaderMap, HeaderValue, header};

    #[test]
    fn parses_bearer_tokens_case_insensitively() {
        let mut headers = HeaderMap::new();
        assert_eq!(bearer_token(&headers), None);
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer abc"),
        );
        assert_eq!(bearer_token(&headers), Some("abc"));
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("bearer   def  "),
        );
        assert_eq!(bearer_token(&headers), Some("def"));
        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Basic abc"));
        assert_eq!(bearer_token(&headers), None);
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer    "),
        );
        assert_eq!(bearer_token(&headers), None);
    }
}
