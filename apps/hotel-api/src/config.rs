use std::{env, net::SocketAddr};

use axum::http::HeaderValue;
use groundwork_api_common::http::allowed_origins;

/// Vite dev origins of the hotel UI; used when `CORS_ALLOWED_ORIGINS` is unset.
pub const DEFAULT_CORS_ORIGINS: &[&str] = &["http://127.0.0.1:1421", "http://localhost:1421"];

/// Runtime configuration, all from the environment.
#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub bind_addr: String,
    pub db_max_connections: u32,
    /// Browser origins allowed to call the API. Empty means same-origin only.
    pub cors_allowed_origins: Vec<HeaderValue>,
}

/// True when the bind address only listens on loopback. Host names are not
/// resolved; only `localhost` counts as a loopback host.
pub fn is_loopback_bind(bind_addr: &str) -> bool {
    match bind_addr.parse::<SocketAddr>() {
        Ok(addr) => addr.ip().is_loopback(),
        Err(_) => bind_addr.rsplit_once(':').is_some_and(|(host, _)| {
            host.trim_matches(['[', ']'])
                .eq_ignore_ascii_case("localhost")
        }),
    }
}

/// This API has no authentication yet, so a non-loopback bind is refused
/// unless the operator explicitly opts in (`ALLOW_PUBLIC_BIND=1`) knowing an
/// authenticated proxy must sit in front of it.
pub fn ensure_safe_bind(bind_addr: &str, allow_public_bind: bool) -> Result<(), String> {
    if is_loopback_bind(bind_addr) || allow_public_bind {
        return Ok(());
    }
    Err(format!(
        "invalid configuration: BIND_ADDR {bind_addr} is not loopback and hotel-api has no \
         authentication yet; keep 127.0.0.1 or set ALLOW_PUBLIC_BIND=1 only behind an \
         authenticated proxy"
    ))
}

fn truthy(value: &str) -> bool {
    matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "1" | "true" | "yes"
    )
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        // Loopback by default: this API has no authentication yet, so it must
        // not be reachable from the local network unless the operator opts in.
        let bind_addr = env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8788".to_owned());
        let allow_public_bind = env::var("ALLOW_PUBLIC_BIND")
            .ok()
            .is_some_and(|value| truthy(&value));
        ensure_safe_bind(&bind_addr, allow_public_bind)?;
        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://hotel:hotel@localhost:5432/hotel".to_owned());
        let db_max_connections = env::var("DB_MAX_CONNECTIONS")
            .ok()
            .and_then(|value| value.parse().ok())
            .unwrap_or(10);
        let cors_raw = env::var("CORS_ALLOWED_ORIGINS").ok();
        let cors_allowed_origins = allowed_origins(cors_raw.as_deref(), DEFAULT_CORS_ORIGINS)?;

        Ok(Self {
            database_url,
            bind_addr,
            db_max_connections,
            cors_allowed_origins,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{DEFAULT_CORS_ORIGINS, ensure_safe_bind, is_loopback_bind};
    use groundwork_api_common::http::allowed_origins;

    #[test]
    fn default_origins_are_valid_and_local() {
        let origins = allowed_origins(None, DEFAULT_CORS_ORIGINS).expect("default origins parse");
        assert_eq!(origins.len(), 2);
    }

    #[test]
    fn only_loopback_binds_are_allowed_without_explicit_opt_in() {
        for addr in ["127.0.0.1:8788", "[::1]:8788", "localhost:8788"] {
            assert!(is_loopback_bind(addr), "{addr} should be loopback");
            assert!(ensure_safe_bind(addr, false).is_ok(), "{addr}");
        }
        for addr in [
            "0.0.0.0:8788",
            "[::]:8788",
            "192.168.1.20:8788",
            "hotel.example.com:8788",
        ] {
            assert!(!is_loopback_bind(addr), "{addr} should be public");
            assert!(ensure_safe_bind(addr, false).is_err(), "{addr}");
            assert!(ensure_safe_bind(addr, true).is_ok(), "{addr}");
        }
    }
}
