use std::env;

use axum::http::HeaderValue;
use groundwork_api_common::http::allowed_origins;

const DEFAULT_DATABASE_URL: &str = "postgres://vetcare:vetcare@localhost:5432/vetcare";
const DEFAULT_S3_BUCKET: &str = "vetcare-media";
/// Vite dev origins of the VetCare web UI; used when `CORS_ALLOWED_ORIGINS` is
/// unset in a non-production environment.
pub const DEFAULT_CORS_ORIGINS: &[&str] = &["http://127.0.0.1:1420", "http://localhost:1420"];
const DEFAULT_MAX_BODY_BYTES: usize = 2 * 1024 * 1024;

/// Runtime configuration, all from the environment.
#[derive(Clone, Debug)]
pub struct Config {
    pub app_env: String,
    pub database_url: String,
    pub bind_addr: String,
    pub db_max_connections: u32,
    /// Browser origins allowed to call the API. Empty means same-origin only.
    pub cors_allowed_origins: Vec<HeaderValue>,
    pub max_body_bytes: usize,
    /// Honour edge proxy headers (CF-Connecting-IP / X-Forwarded-For) for
    /// client-address rate limiting. Only safe when a trusted proxy is the
    /// sole ingress and the socket peer is on a loopback/private network.
    pub trust_proxy_headers: bool,
    pub s3_bucket: String,
    pub s3_region: String,
    pub s3_endpoint: Option<String>,
    pub s3_access_key_id: Option<String>,
    pub s3_secret_access_key: Option<String>,
    pub s3_presign_ttl_secs: u64,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        Self::from_lookup(|key| env::var(key).ok())
    }

    /// Builds configuration from an arbitrary key lookup so production rules
    /// can be unit-tested without mutating the process environment.
    pub fn from_lookup<F>(lookup: F) -> Result<Self, String>
    where
        F: Fn(&str) -> Option<String>,
    {
        let get = |key: &str| {
            lookup(key)
                .map(|value| value.trim().to_owned())
                .filter(|value| !value.is_empty())
        };

        let app_env = get("APP_ENV").unwrap_or_else(|| "development".to_owned());
        let is_production = app_env == "production" || app_env == "staging";
        let invalid = |message: String| format!("invalid configuration: {message}");

        let database_url = match get("DATABASE_URL") {
            Some(value) => value,
            None if is_production => {
                return Err(invalid(format!("DATABASE_URL is required in {app_env}")));
            }
            None => DEFAULT_DATABASE_URL.to_owned(),
        };

        // Loopback by default: the API is only reachable from the local
        // machine unless a deployment explicitly sets BIND_ADDR (the cloud
        // Compose environment sets 0.0.0.0:8787 inside its container network).
        let bind_addr = get("BIND_ADDR").unwrap_or_else(|| "127.0.0.1:8787".to_owned());

        let db_max_connections = match get("DB_MAX_CONNECTIONS") {
            Some(value) => value
                .parse()
                .ok()
                .filter(|value: &u32| *value > 0)
                .ok_or_else(|| invalid("DB_MAX_CONNECTIONS must be a positive integer".into()))?,
            None => 10,
        };

        // Keep the raw value so an explicitly blank CORS_ALLOWED_ORIGINS can be
        // told apart from an unset one: blank disables cross-origin callers in
        // development, while staging/production must name their origins.
        let cors_raw = lookup("CORS_ALLOWED_ORIGINS");
        if is_production && cors_raw.as_deref().map(str::trim).unwrap_or("").is_empty() {
            return Err(invalid(format!(
                "CORS_ALLOWED_ORIGINS is required in {app_env}"
            )));
        }
        let cors_allowed_origins =
            allowed_origins(cors_raw.as_deref(), DEFAULT_CORS_ORIGINS).map_err(invalid)?;

        let max_body_bytes = match get("MAX_BODY_BYTES") {
            Some(value) => value
                .parse()
                .ok()
                .filter(|value: &usize| *value > 0)
                .ok_or_else(|| invalid("MAX_BODY_BYTES must be a positive integer".into()))?,
            None => DEFAULT_MAX_BODY_BYTES,
        };

        // Edge headers (CF-Connecting-IP / X-Forwarded-For) are only honoured
        // when the operator confirms an edge proxy reaches the API and the
        // transport peer itself is on loopback or a private network.
        let trust_proxy_headers = get("TRUST_PROXY_HEADERS").is_some_and(|value| {
            matches!(value.to_ascii_lowercase().as_str(), "1" | "true" | "yes")
        });

        let s3_bucket = match get("S3_BUCKET") {
            Some(value) => value,
            None if is_production => {
                return Err(invalid(format!("S3_BUCKET is required in {app_env}")));
            }
            None => DEFAULT_S3_BUCKET.to_owned(),
        };
        let s3_region = get("S3_REGION").unwrap_or_else(|| "us-east-1".to_owned());
        let s3_endpoint = get("S3_ENDPOINT");
        let s3_access_key_id = get("S3_ACCESS_KEY_ID");
        let s3_secret_access_key = get("S3_SECRET_ACCESS_KEY");
        if is_production && (s3_access_key_id.is_none() || s3_secret_access_key.is_none()) {
            return Err(invalid(format!(
                "S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required in {app_env}"
            )));
        }
        let s3_presign_ttl_secs = match get("S3_PRESIGN_TTL_SECS") {
            Some(value) => value
                .parse()
                .ok()
                .filter(|value: &u64| *value > 0)
                .ok_or_else(|| invalid("S3_PRESIGN_TTL_SECS must be a positive integer".into()))?,
            None => 15 * 60,
        };

        Ok(Self {
            app_env,
            database_url,
            bind_addr,
            db_max_connections,
            cors_allowed_origins,
            max_body_bytes,
            trust_proxy_headers,
            s3_bucket,
            s3_region,
            s3_endpoint,
            s3_access_key_id,
            s3_secret_access_key,
            s3_presign_ttl_secs,
        })
    }

    pub fn is_production(&self) -> bool {
        self.app_env == "production" || self.app_env == "staging"
    }
}

#[cfg(test)]
mod tests {
    use super::Config;
    use axum::http::HeaderValue;
    use std::collections::HashMap;

    fn config(pairs: &[(&str, &str)]) -> Result<Config, String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()))
            .collect();
        Config::from_lookup(|key| map.get(key).cloned())
    }

    fn production() -> Vec<(&'static str, &'static str)> {
        vec![
            ("APP_ENV", "production"),
            ("DATABASE_URL", "postgres://user:pass@db:5432/vetcare"),
            ("CORS_ALLOWED_ORIGINS", "https://clinic.example.com"),
            ("S3_BUCKET", "vetcare-prod-media"),
            ("S3_ACCESS_KEY_ID", "key"),
            ("S3_SECRET_ACCESS_KEY", "secret"),
        ]
    }

    #[test]
    fn development_defaults_work_without_environment() {
        let config = config(&[]).expect("development defaults should be valid");
        assert!(!config.is_production());
        assert!(config.database_url.contains("localhost"));
        assert_eq!(config.bind_addr, "127.0.0.1:8787");
        assert_eq!(config.cors_allowed_origins.len(), 2);
        assert!(
            config
                .cors_allowed_origins
                .contains(&HeaderValue::from_static("http://127.0.0.1:1420"))
        );
        assert_eq!(config.max_body_bytes, 2 * 1024 * 1024);
        assert!(!config.trust_proxy_headers);
    }

    #[test]
    fn proxy_headers_are_only_trusted_when_explicitly_enabled() {
        assert!(
            config(&[("TRUST_PROXY_HEADERS", "true")])
                .expect("flag parses")
                .trust_proxy_headers
        );
        assert!(
            !config(&[("TRUST_PROXY_HEADERS", "0")])
                .expect("flag parses")
                .trust_proxy_headers
        );
    }

    #[test]
    fn blank_cors_disables_cross_origin_dev_but_is_rejected_in_production() {
        let dev = config(&[("CORS_ALLOWED_ORIGINS", "   ")]).expect("blank CORS is allowed in dev");
        assert!(dev.cors_allowed_origins.is_empty());

        let mut pairs = production();
        pairs.retain(|(key, _)| *key != "CORS_ALLOWED_ORIGINS");
        pairs.push(("CORS_ALLOWED_ORIGINS", "   "));
        assert!(config(&pairs).unwrap_err().contains("CORS_ALLOWED_ORIGINS"));
    }

    #[test]
    fn production_requires_explicit_database_origins_and_media() {
        let valid = config(&production()).expect("complete production config should pass");
        assert!(valid.is_production());

        let mut pairs = production();
        pairs.retain(|(key, _)| *key != "DATABASE_URL");
        assert!(config(&pairs).unwrap_err().contains("DATABASE_URL"));

        let mut pairs = production();
        pairs.retain(|(key, _)| *key != "CORS_ALLOWED_ORIGINS");
        assert!(config(&pairs).unwrap_err().contains("CORS_ALLOWED_ORIGINS"));

        let mut pairs = production();
        pairs.retain(|(key, _)| *key != "CORS_ALLOWED_ORIGINS");
        pairs.push(("CORS_ALLOWED_ORIGINS", "*"));
        assert!(config(&pairs).unwrap_err().contains("invalid CORS origin"));

        let mut pairs = production();
        pairs.retain(|(key, _)| *key != "S3_BUCKET");
        assert!(config(&pairs).unwrap_err().contains("S3_BUCKET"));

        let mut pairs = production();
        pairs.retain(|(key, _)| *key != "S3_SECRET_ACCESS_KEY");
        assert!(config(&pairs).unwrap_err().contains("S3_ACCESS_KEY_ID"));
    }

    #[test]
    fn rejects_wildcard_cors_and_bad_limits_in_any_environment() {
        assert!(config(&[("CORS_ALLOWED_ORIGINS", "*")]).is_err());
        assert!(config(&[("CORS_ALLOWED_ORIGINS", "not-an-origin")]).is_err());
        assert!(config(&[("MAX_BODY_BYTES", "0")]).is_err());
        assert!(config(&[("DB_MAX_CONNECTIONS", "nope")]).is_err());
    }
}
