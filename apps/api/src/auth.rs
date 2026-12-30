use std::{
    collections::HashMap,
    net::IpAddr,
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

/// Hard cap on tracked rate-limit keys. When it is reached the oldest window
/// is evicted for each new key, so memory stays bounded without resetting
/// every other client's allowance (as a whole-map clear would).
const MAX_TRACKED_KEYS: usize = 4096;

/// Fixed-window in-memory limiter keyed by client address. Single-process API
/// containers make in-memory state sufficient; it resets on restart.
#[derive(Debug, Clone)]
pub struct RateLimiter {
    inner: Arc<Mutex<HashMap<String, Window>>>,
    max_requests: u32,
    window: Duration,
    max_keys: usize,
}

#[derive(Debug)]
struct Window {
    started: Instant,
    count: u32,
}

impl RateLimiter {
    pub fn new(max_requests: u32, window: Duration) -> Self {
        Self::with_max_keys(max_requests, window, MAX_TRACKED_KEYS)
    }

    fn with_max_keys(max_requests: u32, window: Duration, max_keys: usize) -> Self {
        Self {
            inner: Arc::new(Mutex::new(HashMap::new())),
            max_requests,
            window,
            max_keys: max_keys.max(1),
        }
    }

    fn with_map<R>(&self, f: impl FnOnce(&mut HashMap<String, Window>, Instant) -> R) -> R {
        let now = Instant::now();
        let mut map = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if map.len() >= 1024.min(self.max_keys) {
            let window = self.window;
            map.retain(|_, entry| now.duration_since(entry.started) < window);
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
        let max_keys = self.max_keys;
        self.with_map(|map, now| {
            if !map.contains_key(key) && map.len() >= max_keys {
                // Evict only the oldest window: a flood of new keys cannot
                // reset the allowance of everyone else.
                if let Some(oldest) = map
                    .iter()
                    .min_by_key(|(_, entry)| entry.started)
                    .map(|(oldest_key, _)| oldest_key.clone())
                {
                    map.remove(&oldest);
                }
            }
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

/// Client address used to key rate limits. It is always the transport peer;
/// edge headers (`CF-Connecting-IP`, then the first `X-Forwarded-For` entry)
/// are honoured only when `trust_proxy` is enabled AND the peer itself is on
/// loopback or a private network (the Tunnel sidecar in Compose). A public
/// caller can never pick its own bucket by sending a header.
pub fn client_ip(headers: &HeaderMap, peer: Option<IpAddr>, trust_proxy: bool) -> String {
    let Some(peer) = peer else {
        return "unknown".to_owned();
    };
    if trust_proxy
        && is_internal_peer(peer)
        && let Some(forwarded) = forwarded_client_ip(headers)
    {
        return forwarded;
    }
    peer.to_canonical().to_string()
}

fn is_internal_peer(peer: IpAddr) -> bool {
    match peer.to_canonical() {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || (v6.segments()[0] & 0xfe00) == 0xfc00
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

/// Edge headers are parsed as addresses only, so a malformed or oversized
/// value cannot become a rate-limit key.
fn forwarded_client_ip(headers: &HeaderMap) -> Option<String> {
    let first_ip = |raw: &str| {
        raw.trim()
            .parse::<IpAddr>()
            .ok()
            .map(|ip| ip.to_canonical().to_string())
    };
    if let Some(cf) = headers
        .get("cf-connecting-ip")
        .and_then(|value| value.to_str().ok())
        .and_then(first_ip)
    {
        return Some(cf);
    }
    let forwarded = headers.get("x-forwarded-for")?.to_str().ok()?;
    forwarded.split(',').next().and_then(first_ip)
}

#[cfg(test)]
mod tests {
    use super::{RateLimiter, client_ip, generate_token, hash_token};
    use axum::http::{HeaderMap, HeaderValue};
    use std::net::IpAddr;
    use std::time::Duration;

    fn ip(raw: &str) -> IpAddr {
        raw.parse().expect("test IP parses")
    }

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
    fn honours_proxy_headers_only_from_internal_peers_when_enabled() {
        let mut headers = HeaderMap::new();
        assert_eq!(client_ip(&headers, None, true), "unknown");
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("203.0.113.5, 10.0.0.1"),
        );
        let loopback = Some(ip("127.0.0.1"));
        let docker_peer = Some(ip("172.18.0.4"));
        let public_peer = Some(ip("203.0.113.9"));
        assert_eq!(client_ip(&headers, loopback, true), "203.0.113.5");
        assert_eq!(client_ip(&headers, loopback, false), "127.0.0.1");
        assert_eq!(
            client_ip(&headers, public_peer, true),
            "203.0.113.9",
            "a public peer cannot pick its own rate-limit key"
        );
        headers.insert("cf-connecting-ip", HeaderValue::from_static("198.51.100.9"));
        assert_eq!(client_ip(&headers, docker_peer, true), "198.51.100.9");
        headers.insert("cf-connecting-ip", HeaderValue::from_static("not-an-ip"));
        assert_eq!(client_ip(&headers, loopback, true), "203.0.113.5");
        headers.insert("x-forwarded-for", HeaderValue::from_static("not-an-ip"));
        assert_eq!(client_ip(&headers, loopback, true), "127.0.0.1");
    }

    #[test]
    fn limiter_evicts_oldest_key_instead_of_resetting_everyone() {
        let limiter = RateLimiter::with_max_keys(1, Duration::from_secs(60), 2);
        assert!(limiter.record("first"));
        std::thread::sleep(Duration::from_millis(2));
        assert!(limiter.record("second"));
        std::thread::sleep(Duration::from_millis(2));
        assert!(!limiter.record("first"), "first is at its allowance");
        assert!(limiter.exceeded("first"));
        assert!(
            limiter.record("third"),
            "a new key evicts the oldest window"
        );
        assert!(
            limiter.exceeded("second"),
            "existing windows keep their count"
        );
        assert!(!limiter.exceeded("first"), "the evicted key starts fresh");
        assert!(limiter.record("first"));
        assert!(limiter.exceeded("third"), "the next-oldest window survives");
    }
}
