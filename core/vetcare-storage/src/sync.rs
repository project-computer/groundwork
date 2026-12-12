//! Whole-document sync client (ADR-0032): the same `/v1/sync/*` HTTP
//! contract the TypeScript client (`platforms/web`) and `server/` speak,
//! so every native shell syncs identically. The document is the sync
//! unit — never a partial merge; a stale `baseVersion` is a visible
//! conflict the caller surfaces, exactly as the web app does.

use serde_json::{json, Value};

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

fn parse_response(response: ureq::Response) -> Result<Value, String> {
    let status = response.status();
    let body = response
        .into_string()
        .map_err(|e| format!("sync response unreadable: {e}"))?;
    let value: Value = serde_json::from_str(&body).unwrap_or_else(|_| json!({ "raw": body }));
    if (200..300).contains(&status) {
        return Ok(value);
    }
    let code = value
        .get("error")
        .and_then(Value::as_str)
        .unwrap_or("sync_error");
    let message = value
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or("sync failed");
    Err(format!("{code}: {message}"))
}

fn send(request: ureq::Request, body: Option<Value>) -> Result<Value, String> {
    let result = match body {
        Some(body) => request.send_json(body),
        None => request.call(),
    };
    match result {
        Ok(response) => parse_response(response),
        Err(ureq::Error::Status(_, response)) => parse_response(response),
        Err(error) => Err(format!("sync request failed: {error}")),
    }
}

/// `POST /v1/sync/push` — uploads the whole document at `base_version`.
/// An idempotent `request_id` makes a retry safe (the server deduplicates).
pub fn push(
    config: &SyncConfig,
    base_version: i64,
    request_id: &str,
    document: &Value,
) -> Result<Value, String> {
    let body = json!({
        "clinicId": config.clinic_id,
        "deviceId": config.device_id,
        "deviceName": config.device_name,
        "baseVersion": base_version,
        "requestId": request_id,
        "document": document,
    });
    send(
        config.authed(ureq::post(&config.url("v1/sync/push"))),
        Some(body),
    )
}

/// `GET /v1/sync/pull?clinicId=&since=` — the server's document at or
/// after `since` (0 = the authoritative copy, whatever its version).
pub fn pull(config: &SyncConfig, since: i64) -> Result<Value, String> {
    let url = format!(
        "{}?clinicId={}&since={}",
        config.url("v1/sync/pull"),
        url_escape(&config.clinic_id),
        since
    );
    send(config.authed(ureq::get(&url)), None)
}

/// `POST /v1/sync/devices` — registers this device (administrator token).
pub fn register_device(config: &SyncConfig) -> Result<Value, String> {
    let body = json!({
        "clinicId": config.clinic_id,
        "deviceId": config.device_id,
        "name": config.device_name,
    });
    send(
        config.authed(ureq::post(&config.url("v1/sync/devices"))),
        Some(body),
    )
}

/// `GET /v1/sync/devices?clinicId=` — the clinic's registered devices.
pub fn list_devices(config: &SyncConfig) -> Result<Value, String> {
    let url = format!(
        "{}?clinicId={}",
        config.url("v1/sync/devices"),
        url_escape(&config.clinic_id)
    );
    send(config.authed(ureq::get(&url)), None)
}

/// `POST /v1/sync/devices/:deviceId/revoke` — administrator revokes a device.
pub fn revoke_device(config: &SyncConfig, device_id: &str) -> Result<Value, String> {
    let body = json!({ "clinicId": config.clinic_id });
    let url = config.url(&format!("v1/sync/devices/{device_id}/revoke"));
    send(config.authed(ureq::post(&url)), Some(body))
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
