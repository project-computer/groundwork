use axum::{extract::FromRequestParts, http::request::Parts};

pub(crate) use groundwork_api_common::extract::{ApiJson, ApiPath, ApiQuery};

use crate::{auth::AuthDevice, error::AppError};

/// The authenticated device for this request, inserted by the auth middleware.
#[derive(Debug, Clone, Copy)]
pub(crate) struct CurrentDevice(pub(crate) AuthDevice);

impl<S> FromRequestParts<S> for CurrentDevice
where
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        parts
            .extensions
            .get::<AuthDevice>()
            .copied()
            .map(Self)
            .ok_or(AppError::Unauthorized)
    }
}
