use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::AppError;

/// 32 random bytes rendered as 64 lowercase hex characters.
pub const TOKEN_BYTES: usize = 32;
pub const MIN_ENROLMENT_TOKEN_LEN: usize = 32;
pub const MAX_DEVICE_NAME_LEN: usize = 80;

/// The authenticated device attached to a request by the auth middleware.
#[derive(Debug, Clone, Copy)]
pub struct AuthDevice {
    pub device_id: Uuid,
    pub clinic_id: Uuid,
}

/// Creates a fresh high-entropy token. Only its SHA-256 hash is stored.
pub fn generate_token() -> Result<String, AppError> {
    let mut bytes = [0u8; TOKEN_BYTES];
    getrandom::fill(&mut bytes)
        .map_err(|error| AppError::internal(format!("random generator failed: {error}")))?;
    Ok(hex::encode(bytes))
}

/// Hashes a bearer/enrolment token for storage and lookup.
pub fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

/// Fixed-window in-memory limiter keyed by client address. Single-process API
/// containers make in-memory state sufficient; it resets on restart.
#[derive(Debug, Clone)]
pub struct RateLimiter {
    inner: Arc<Mutex<HashMap<String, Window>>>,
    max_requests: u32,
    window: Duration,
}

#[derive(Debug)]
struct Window {
    started: Instant,
    count: u32,
}

impl RateLimiter {
    pub fn new(max_requests: u32, window: Duration) -> Self {
        Self {
            inner: Arc::new(Mutex::new(HashMap::new())),
            max_requests,
            window,
        }
    }

    fn with_map<R>(&self, f: impl FnOnce(&mut HashMap<String, Window>, Instant) -> R) -> R {
        let now = Instant::now();
        let mut map = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if map.len() > 1024 {
            let window = self.window;
            map.retain(|_, entry| now.duration_since(entry.started) < window);
            // Bound memory if a flood of distinct keys fills the window;
            // resetting only relaxes limits under extreme key-cardinality
            // pressure instead of letting the map grow without limit.
            if map.len() > 4096 {
                map.clear();
            }
        }
        f(&mut map, now)
    }

    /// True once the key has consumed its whole allowance for the window.
    pub fn exceeded(&self, key: &str) -> bool {
        let window = self.window;
        self.with_map(|map, now| {
            map.get(key).is_some_and(|entry| {
                now.duration_since(entry.started) < window && entry.count >= self.max_requests
            })
        })
    }

    /// Consumes one request and returns whether it is within the allowance.
    pub fn record(&self, key: &str) -> bool {
        let window = self.window;
        self.with_map(|map, now| {
            let entry = match map.get_mut(key) {
                Some(entry) if now.duration_since(entry.started) < window => entry,
                _ => {
                    map.insert(
                        key.to_owned(),
                        Window {
                            started: now,
                            count: 0,
                        },
                    );
                    map.get_mut(key).expect("entry was just inserted")
                }
            };
            entry.count = entry.count.saturating_add(1);
            entry.count <= self.max_requests
        })
    }

    /// Checks and consumes one request.
    pub fn allow(&self, key: &str) -> bool {
        !self.exceeded(key) && self.record(key)
    }
}

/// Limits applied at the API edge. Enrolment is limited per client address;
/// failed authentication attempts are limited separately so one bad client
/// cannot brute-force tokens.
#[derive(Debug, Clone)]
pub struct RateLimiters {
    pub enrolment: RateLimiter,
    pub auth_failure: RateLimiter,
}

impl Default for RateLimiters {
    fn default() -> Self {
        Self {
            enrolment: RateLimiter::new(10, Duration::from_secs(10 * 60)),
            auth_failure: RateLimiter::new(30, Duration::from_secs(5 * 60)),
        }
    }
}

/// Best-effort client address from proxy headers, falling back to a shared
/// key when the proxy is absent.
pub fn client_ip(headers: &HeaderMap) -> String {
    let header_value = |name: &str| {
        headers
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::trim)
            .filter(|value| !value.is_empty())
    };
    if let Some(cf) = header_value("cf-connecting-ip") {
        return cf.to_owned();
    }
    if let Some(forwarded) = header_value("x-forwarded-for")
        && let Some(first) = forwarded.split(',').next().map(str::trim)
        && !first.is_empty()
    {
        return first.to_owned();
    }
    "unknown".to_owned()
}

#[cfg(test)]
mod tests {
    use super::{RateLimiter, client_ip, generate_token, hash_token};
    use axum::http::{HeaderMap, HeaderValue};
    use std::time::Duration;

    #[test]
    fn tokens_are_high_entropy_and_hash_deterministically() {
        let first = generate_token().expect("token should generate");
        let second = generate_token().expect("token should generate");
        assert_eq!(first.len(), 64);
        assert_ne!(first, second);
        assert!(first.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(hash_token(&first), hash_token(&first));
        assert_eq!(hash_token(&first).len(), 64);
        assert_ne!(hash_token(&first), hash_token(&second));
    }

    #[test]
    fn limiter_window_blocks_after_allowance_and_recovers() {
        let limiter = RateLimiter::new(2, Duration::from_millis(20));
        assert!(limiter.allow("ip-a"));
        assert!(limiter.allow("ip-a"));
        assert!(!limiter.allow("ip-a"));
        assert!(!limiter.allow("ip-a"));
        assert!(limiter.allow("ip-b"), "limits are keyed per address");
        std::thread::sleep(Duration::from_millis(30));
        assert!(limiter.allow("ip-a"));
    }

    #[test]
    fn failure_tracking_only_counts_recorded_failures() {
        let limiter = RateLimiter::new(1, Duration::from_secs(60));
        assert!(!limiter.exceeded("ip"));
        assert!(limiter.record("ip"));
        assert!(limiter.exceeded("ip"));
        assert!(!limiter.record("ip"));
    }

    #[test]
    fn reads_client_address_from_cloudflare_then_forwarded_for() {
        let mut headers = HeaderMap::new();
        assert_eq!(client_ip(&headers), "unknown");
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("203.0.113.5, 10.0.0.1"),
        );
        assert_eq!(client_ip(&headers), "203.0.113.5");
        headers.insert("cf-connecting-ip", HeaderValue::from_static("198.51.100.9"));
        assert_eq!(client_ip(&headers), "198.51.100.9");
    }
}
