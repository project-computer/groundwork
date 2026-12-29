use std::env;

use axum::http::HeaderValue;
use groundwork_api_common::http::allowed_origins;

/// Vite dev origins of the VetCare web UI; used when `CORS_ALLOWED_ORIGINS` is
/// unset.
pub const DEFAULT_CORS_ORIGINS: &[&str] = &["http://127.0.0.1:1420", "http://localhost:1420"];

/// Runtime configuration, all from the environment.
#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub bind_addr: String,
    pub db_max_connections: u32,
    /// Browser origins allowed to call the API. Empty means same-origin only.
    pub cors_allowed_origins: Vec<HeaderValue>,
    pub s3_bucket: String,
    pub s3_region: String,
    pub s3_endpoint: Option<String>,
    pub s3_access_key_id: Option<String>,
    pub s3_secret_access_key: Option<String>,
    pub s3_presign_ttl_secs: u64,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        // Loopback by default: this API has no authentication yet, so it must
        // not be reachable from the local network unless the operator opts in.
        let bind_addr = env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8787".to_owned());
        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://vetcare:vetcare@localhost:5432/vetcare".to_owned());
        let db_max_connections = env::var("DB_MAX_CONNECTIONS")
            .ok()
            .and_then(|value| value.parse().ok())
            .unwrap_or(10);
        let cors_raw = env::var("CORS_ALLOWED_ORIGINS").ok();
        let cors_allowed_origins = allowed_origins(cors_raw.as_deref(), DEFAULT_CORS_ORIGINS)?;
        let s3_bucket = env::var("S3_BUCKET").unwrap_or_else(|_| "vetcare-media".to_owned());
        let s3_region = env::var("S3_REGION").unwrap_or_else(|_| "us-east-1".to_owned());
        let s3_endpoint = env::var("S3_ENDPOINT")
            .ok()
            .filter(|value| !value.is_empty());
        let s3_access_key_id = env::var("S3_ACCESS_KEY_ID")
            .ok()
            .filter(|value| !value.is_empty());
        let s3_secret_access_key = env::var("S3_SECRET_ACCESS_KEY")
            .ok()
            .filter(|value| !value.is_empty());
        let s3_presign_ttl_secs = env::var("S3_PRESIGN_TTL_SECS")
            .ok()
            .and_then(|value| value.parse().ok())
            .unwrap_or(15 * 60);

        Ok(Self {
            database_url,
            bind_addr,
            db_max_connections,
            cors_allowed_origins,
            s3_bucket,
            s3_region,
            s3_endpoint,
            s3_access_key_id,
            s3_secret_access_key,
            s3_presign_ttl_secs,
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
