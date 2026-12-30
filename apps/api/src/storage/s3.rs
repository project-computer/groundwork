use std::time::Duration;

use aws_sdk_s3::{
    Client,
    config::{Credentials, Region},
    error::SdkError,
    presigning::PresigningConfig,
};

use crate::{config::Config, error::AppError};

/// Thin wrapper around the S3 client that only exposes presigned uploads.
/// Works against AWS S3, Cloudflare R2 and MinIO (local clinic servers).
#[derive(Clone)]
pub struct S3Storage {
    client: Client,
    bucket: String,
    presign_ttl: Duration,
}

impl S3Storage {
    pub async fn new(config: &Config) -> Self {
        let shared = aws_config::defaults(aws_config::BehaviorVersion::latest())
            .region(Region::new(config.s3_region.clone()))
            .load()
            .await;

        let mut builder = aws_sdk_s3::config::Builder::from(&shared);
        if let Some(endpoint) = &config.s3_endpoint {
            builder = builder.endpoint_url(endpoint).force_path_style(true);
        }
        if let (Some(access_key_id), Some(secret_access_key)) =
            (&config.s3_access_key_id, &config.s3_secret_access_key)
        {
            builder = builder.credentials_provider(Credentials::new(
                access_key_id,
                secret_access_key,
                None,
                None,
                "vetcare-api",
            ));
        }

        Self {
            client: Client::from_conf(builder.build()),
            bucket: config.s3_bucket.clone(),
            presign_ttl: Duration::from_secs(config.s3_presign_ttl_secs),
        }
    }

    pub fn presign_ttl_secs(&self) -> u64 {
        self.presign_ttl.as_secs()
    }

    pub async fn presign_put(&self, key: &str, content_type: &str) -> Result<String, AppError> {
        let presigning = PresigningConfig::expires_in(self.presign_ttl)
            .map_err(|error| AppError::Storage(error.to_string()))?;
        let request = self
            .client
            .put_object()
            .bucket(&self.bucket)
            .key(key)
            .content_type(content_type)
            .presigned(presigning)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        Ok(request.uri().to_string())
    }

    /// Presigned GET URL so device token holders can view uploaded bytes
    /// without exposing the bucket.
    pub async fn presign_get(&self, key: &str) -> Result<String, AppError> {
        let presigning = PresigningConfig::expires_in(self.presign_ttl)
            .map_err(|error| AppError::Storage(error.to_string()))?;
        let request = self
            .client
            .get_object()
            .bucket(&self.bucket)
            .key(key)
            .presigned(presigning)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        Ok(request.uri().to_string())
    }

    /// Returns the stored object's size, or `None` when no object exists for
    /// the key. Used by `media/confirm` to verify an upload before the
    /// attachment becomes visible.
    pub async fn head(&self, key: &str) -> Result<Option<i64>, AppError> {
        match self
            .client
            .head_object()
            .bucket(&self.bucket)
            .key(key)
            .send()
            .await
        {
            Ok(output) => Ok(Some(output.content_length().unwrap_or(0))),
            Err(SdkError::ServiceError(context)) if context.err().is_not_found() => Ok(None),
            Err(error) => Err(AppError::Storage(error.to_string())),
        }
    }
}
