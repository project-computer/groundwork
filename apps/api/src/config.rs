use std::env;

/// Runtime configuration, all from the environment.
#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub bind_addr: String,
    pub db_max_connections: u32,
    pub s3_bucket: String,
    pub s3_region: String,
    pub s3_endpoint: Option<String>,
    pub s3_access_key_id: Option<String>,
    pub s3_secret_access_key: Option<String>,
    pub s3_presign_ttl_secs: u64,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://vetcare:vetcare@localhost:5432/vetcare".to_owned());
        let bind_addr = env::var("BIND_ADDR").unwrap_or_else(|_| "0.0.0.0:8787".to_owned());
        let db_max_connections = env::var("DB_MAX_CONNECTIONS")
            .ok()
            .and_then(|value| value.parse().ok())
            .unwrap_or(10);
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
            s3_bucket,
            s3_region,
            s3_endpoint,
            s3_access_key_id,
            s3_secret_access_key,
            s3_presign_ttl_secs,
        })
    }
}
