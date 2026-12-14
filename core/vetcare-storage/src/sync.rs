//! Whole-document sync client (ADR-0032): the same `/v1/sync/*` HTTP
//! contract the TypeScript client (`groundwork-desktop`) and `server/` speak,
//! so every native shell syncs identically. The document is the sync
//! unit — never a partial merge; a stale `baseVersion` is a visible
//! conflict the caller surfaces, exactly as the web app does.

use serde_json::{Value, json};

/// Connection settings for one sync server (stored per device by the shell,
/// mirroring the web app's localStorage config).
#[derive(Clone, Debug)]
pub struct SyncConfig {
    pub base_url: String,
    pub token: String,
    pub clinic_id: String,
    pub device_id: String,
    pub device_name: String,
}

impl SyncConfig {
    fn url(&self, path: &str) -> String {
        format!("{}/{path}", self.base_url.trim_end_matches('/'))
    }

    fn authed(&self, request: ureq::Request) -> ureq::Request {
        request.set("Authorization", &format!("Bearer {}", self.token))
    }
}

/// A sync failure with a stable machine code (the server's `error`
/// field) plus the version it reported, when the body carried one.
#[derive(Clone, Debug)]
pub struct SyncError {
    pub code: String,
    pub message: String,
    pub version: Option<i64>,
}

pub type SyncResult<T> = Result<T, SyncError>;

fn parse_typed(response: ureq::Response) -> SyncResult<Value> {
    let status = response.status();
    let body = response.into_string().map_err(|e| SyncError {
        code: "sync_error".to_string(),
        message: format!("sync response unreadable: {e}"),
        version: None,
    })?;
    let value: Value = serde_json::from_str(&body).unwrap_or_else(|_| json!({ "raw": body }));
    if (200..300).contains(&status) {
        return Ok(value);
    }
    Err(SyncError {
        code: value
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("sync_error")
            .to_string(),
        message: value
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("sync failed")
            .to_string(),
        version: value.get("version").and_then(Value::as_i64),
    })
}

fn send_typed(request: ureq::Request, body: Option<Value>) -> SyncResult<Value> {
    let result = match body {
        Some(body) => request.send_json(body),
        None => request.call(),
    };
    match result {
        Ok(response) => parse_typed(response),
        Err(ureq::Error::Status(_, response)) => parse_typed(response),
        Err(error) => Err(SyncError {
            code: "network_error".to_string(),
            message: format!("sync request failed: {error}"),
            version: None,
        }),
    }
}

fn display(error: SyncError) -> String {
    format!("{}: {}", error.code, error.message)
}

/// `POST /v1/sync/push` — uploads the whole document at `base_version`.
/// An idempotent `request_id` makes a retry safe (the server deduplicates).
pub fn push_typed(
    config: &SyncConfig,
    base_version: i64,
    request_id: &str,
    document: &Value,
) -> SyncResult<Value> {
    let body = json!({
        "clinicId": config.clinic_id,
        "deviceId": config.device_id,
        "deviceName": config.device_name,
        "baseVersion": base_version,
        "requestId": request_id,
        "document": document,
    });
    send_typed(
        config.authed(ureq::post(&config.url("v1/sync/push"))),
        Some(body),
    )
}

pub fn push(
    config: &SyncConfig,
    base_version: i64,
    request_id: &str,
    document: &Value,
) -> Result<Value, String> {
    push_typed(config, base_version, request_id, document).map_err(display)
}

/// `GET /v1/sync/pull?clinicId=&since=` — the server's document at or
/// after `since` (0 = the authoritative copy, whatever its version).
pub fn pull_typed(config: &SyncConfig, since: i64) -> SyncResult<Value> {
    let url = format!(
        "{}?clinicId={}&since={}",
        config.url("v1/sync/pull"),
        url_escape(&config.clinic_id),
        since
    );
    send_typed(config.authed(ureq::get(&url)), None)
}

pub fn pull(config: &SyncConfig, since: i64) -> Result<Value, String> {
    pull_typed(config, since).map_err(display)
}

/// `POST /v1/sync/devices` — registers this device (administrator token).
pub fn register_typed(config: &SyncConfig) -> SyncResult<Value> {
    let body = json!({
        "clinicId": config.clinic_id,
        "deviceId": config.device_id,
        "name": config.device_name,
    });
    send_typed(
        config.authed(ureq::post(&config.url("v1/sync/devices"))),
        Some(body),
    )
}

pub fn register_device(config: &SyncConfig) -> Result<Value, String> {
    register_typed(config).map_err(display)
}

/// `GET /v1/sync/devices?clinicId=` — the clinic's registered devices.
pub fn list_typed(config: &SyncConfig) -> SyncResult<Value> {
    let url = format!(
        "{}?clinicId={}",
        config.url("v1/sync/devices"),
        url_escape(&config.clinic_id)
    );
    send_typed(config.authed(ureq::get(&url)), None)
}

pub fn list_devices(config: &SyncConfig) -> Result<Value, String> {
    list_typed(config).map_err(display)
}

/// `POST /v1/sync/devices/:deviceId/revoke` — administrator revokes a device.
pub fn revoke_typed(config: &SyncConfig, device_id: &str) -> SyncResult<Value> {
    let body = json!({ "clinicId": config.clinic_id });
    let url = config.url(&format!("v1/sync/devices/{device_id}/revoke"));
    send_typed(config.authed(ureq::post(&url)), Some(body))
}

pub fn revoke_device(config: &SyncConfig, device_id: &str) -> Result<Value, String> {
    revoke_typed(config, device_id).map_err(display)
}

fn url_escape(value: &str) -> String {
    // Clinic/device ids are UUID-shaped in practice; escape the characters
    // that would break a query string and pass everything else through.
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urls_join_without_double_slashes() {
        let config = SyncConfig {
            base_url: "http://127.0.0.1:8799/".to_string(),
            token: "t".to_string(),
            clinic_id: "clinic 1".to_string(),
            device_id: "dev-1".to_string(),
            device_name: "Front desk".to_string(),
        };
        assert_eq!(
            config.url("v1/sync/pull"),
            "http://127.0.0.1:8799/v1/sync/pull"
        );
        assert_eq!(url_escape("clinic 1"), "clinic%201");
    }
}
