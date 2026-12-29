use std::env;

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

impl Config {
    pub fn from_env() -> Result<Self, String> {
        // Loopback by default: this API has no authentication yet, so it must
        // not be reachable from the local network unless the operator opts in.
        let bind_addr = env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8788".to_owned());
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
    use super::DEFAULT_CORS_ORIGINS;
    use groundwork_api_common::http::allowed_origins;

    #[test]
    fn default_origins_are_valid_and_local() {
        let origins = allowed_origins(None, DEFAULT_CORS_ORIGINS).expect("default origins parse");
        assert_eq!(origins.len(), 2);
    }
}
