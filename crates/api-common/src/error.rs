use axum::{
    Json,
    extract::rejection::{JsonRejection, PathRejection, QueryRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;

/// Typed domain errors mapped to HTTP statuses and stable machine codes.
///
/// This is the union of the codes both Groundwork APIs use: VetCare's
/// `VISIT_LOCKED` / `STORAGE` and the hotel's `DUPLICATE` /
/// `ROOM_UNAVAILABLE` / `INVALID_TRANSITION`. A given API only ever
/// constructs the variants it documents.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("record not found")]
    NotFound,
    #[error("authentication required")]
    Unauthorized,
    #[error("forbidden")]
    Forbidden,
    #[error("too many requests")]
    RateLimited,
    #[error("service not ready")]
    NotReady,
    #[error("method not allowed")]
    MethodNotAllowed,
    #[error("malformed request: {0}")]
    Parse(String),
    #[error("unsupported media type: {0}")]
    UnsupportedMediaType(String),
    #[error("request payload too large: {0}")]
    PayloadTooLarge(String),
    #[error("visit is finalized; submit an amendment instead of editing it")]
    VisitLocked,
    #[error("invalid request: {0}")]
    Validation(String),
    #[error("duplicate: {0}")]
    Duplicate(String),
    #[error("room unavailable: {0}")]
    RoomUnavailable(String),
    #[error("invalid transition: {0}")]
    InvalidTransition(String),
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("database error: {0}")]
    Database(#[from] sqlx::Error),
    #[error("object storage error: {0}")]
    Storage(String),
    #[error("internal error: {0}")]
    Internal(String),
}

impl AppError {
    pub fn parse(message: impl Into<String>) -> Self {
        Self::Parse(message.into())
    }

    pub fn unsupported_media_type(message: impl Into<String>) -> Self {
        Self::UnsupportedMediaType(message.into())
    }

    pub fn payload_too_large(message: impl Into<String>) -> Self {
        Self::PayloadTooLarge(message.into())
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::Validation(message.into())
    }

    pub fn duplicate(message: impl Into<String>) -> Self {
        Self::Duplicate(message.into())
    }

    pub fn room_unavailable(message: impl Into<String>) -> Self {
        Self::RoomUnavailable(message.into())
    }

    pub fn invalid_transition(message: impl Into<String>) -> Self {
        Self::InvalidTransition(message.into())
    }

    pub fn conflict(message: impl Into<String>) -> Self {
        Self::Conflict(message.into())
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::Internal(message.into())
    }

    /// Turns a unique or foreign-key violation into a client-facing domain
    /// error. Any other database failure stays a server error.
    pub fn from_db(error: sqlx::Error, duplicate: &str, invalid_reference: &str) -> Self {
        if let Some(db_error) = error.as_database_error() {
            if db_error.is_unique_violation() {
                return Self::Duplicate(duplicate.to_owned());
            }
            if db_error.is_foreign_key_violation() {
                return Self::Validation(invalid_reference.to_owned());
            }
        }
        Self::Database(error)
    }

    pub fn from_json_rejection(rejection: JsonRejection) -> Self {
        let status = rejection.status();
        match rejection {
            JsonRejection::JsonDataError(error) => Self::validation(error.body_text()),
            JsonRejection::JsonSyntaxError(error) => Self::parse(error.body_text()),
            JsonRejection::MissingJsonContentType(_) => {
                Self::unsupported_media_type("expected Content-Type: application/json")
            }
            JsonRejection::BytesRejection(error) if status == StatusCode::PAYLOAD_TOO_LARGE => {
                Self::payload_too_large(error.body_text())
            }
            JsonRejection::BytesRejection(error) => Self::parse(error.body_text()),
            other => Self::validation(other.body_text()),
        }
    }

    pub fn from_path_rejection(rejection: PathRejection) -> Self {
        match rejection {
            PathRejection::FailedToDeserializePathParams(error) => {
                Self::validation(error.body_text())
            }
            PathRejection::MissingPathParams(error) => Self::internal(error.body_text()),
            other => Self::validation(other.body_text()),
        }
    }

    pub fn from_query_rejection(rejection: QueryRejection) -> Self {
        match rejection {
            QueryRejection::FailedToDeserializeQueryString(error) => {
                Self::validation(error.body_text())
            }
            other => Self::validation(other.body_text()),
        }
    }

    fn status(&self) -> StatusCode {
        match self {
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::Unauthorized => StatusCode::UNAUTHORIZED,
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::RateLimited => StatusCode::TOO_MANY_REQUESTS,
            Self::NotReady => StatusCode::SERVICE_UNAVAILABLE,
            Self::MethodNotAllowed => StatusCode::METHOD_NOT_ALLOWED,
            Self::Parse(_) => StatusCode::BAD_REQUEST,
            Self::UnsupportedMediaType(_) => StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Self::PayloadTooLarge(_) => StatusCode::PAYLOAD_TOO_LARGE,
            Self::VisitLocked
            | Self::Duplicate(_)
            | Self::RoomUnavailable(_)
            | Self::InvalidTransition(_)
            | Self::Conflict(_) => StatusCode::CONFLICT,
            Self::Validation(_) => StatusCode::UNPROCESSABLE_ENTITY,
            Self::Database(_) | Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
            Self::Storage(_) => StatusCode::BAD_GATEWAY,
        }
    }

    fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "NOT_FOUND",
            Self::Unauthorized => "UNAUTHORIZED",
            Self::Forbidden => "FORBIDDEN",
            Self::RateLimited => "RATE_LIMITED",
            Self::NotReady => "NOT_READY",
            Self::MethodNotAllowed => "METHOD_NOT_ALLOWED",
            Self::Parse(_) => "PARSE",
            Self::UnsupportedMediaType(_) => "UNSUPPORTED_MEDIA_TYPE",
            Self::PayloadTooLarge(_) => "PAYLOAD_TOO_LARGE",
            Self::VisitLocked => "VISIT_LOCKED",
            Self::Validation(_) => "VALIDATION",
            Self::Duplicate(_) => "DUPLICATE",
            Self::RoomUnavailable(_) => "ROOM_UNAVAILABLE",
            Self::InvalidTransition(_) => "INVALID_TRANSITION",
            Self::Conflict(_) => "CONFLICT",
            Self::Database(_) => "DATABASE",
            Self::Storage(_) => "STORAGE",
            Self::Internal(_) => "INTERNAL",
        }
    }

    /// Keeps internal failures in the logs while returning a stable message.
    fn client_message(&self) -> String {
        match self {
            Self::Database(_) => "database request failed".to_owned(),
            Self::Storage(_) => "object storage request failed".to_owned(),
            Self::Internal(_) => "internal server error".to_owned(),
            _ => self.to_string(),
        }
    }

    fn log_server_error(&self) {
        match self {
            Self::Database(error) => tracing::error!(error = %error, "database error"),
            Self::Storage(error) => tracing::error!(error = %error, "object storage error"),
            Self::Internal(error) => tracing::error!(error = %error, "internal error"),
            _ => {}
        }
    }
}

#[derive(Debug, Serialize)]
pub struct ErrorBody {
    pub code: &'static str,
    pub message: String,
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        self.log_server_error();
        let body = ErrorBody {
            code: self.code(),
            message: self.client_message(),
        };
        (self.status(), Json(body)).into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::AppError;
    use axum::{
        body::to_bytes,
        http::StatusCode,
        response::{IntoResponse, Response},
    };
    use serde_json::Value;

    async fn assert_response(error: AppError, status: StatusCode, code: &str, message: &str) {
        let response: Response = error.into_response();
        assert_eq!(response.status(), status);
        let bytes = to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("error body should be readable");
        let body: Value = serde_json::from_slice(&bytes).expect("error body should be JSON");
        assert_eq!(body["code"], code);
        assert_eq!(body["message"], message);
    }

    #[tokio::test]
    async fn maps_client_errors_to_stable_json_codes() {
        assert_response(
            AppError::NotFound,
            StatusCode::NOT_FOUND,
            "NOT_FOUND",
            "record not found",
        )
        .await;
        assert_response(
            AppError::Unauthorized,
            StatusCode::UNAUTHORIZED,
            "UNAUTHORIZED",
            "authentication required",
        )
        .await;
        assert_response(
            AppError::Forbidden,
            StatusCode::FORBIDDEN,
            "FORBIDDEN",
            "forbidden",
        )
        .await;
        assert_response(
            AppError::RateLimited,
            StatusCode::TOO_MANY_REQUESTS,
            "RATE_LIMITED",
            "too many requests",
        )
        .await;
        assert_response(
            AppError::NotReady,
            StatusCode::SERVICE_UNAVAILABLE,
            "NOT_READY",
            "service not ready",
        )
        .await;
        assert_response(
            AppError::MethodNotAllowed,
            StatusCode::METHOD_NOT_ALLOWED,
            "METHOD_NOT_ALLOWED",
            "method not allowed",
        )
        .await;
        assert_response(
            AppError::parse("bad json"),
            StatusCode::BAD_REQUEST,
            "PARSE",
            "malformed request: bad json",
        )
        .await;
        assert_response(
            AppError::unsupported_media_type("json only"),
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "UNSUPPORTED_MEDIA_TYPE",
            "unsupported media type: json only",
        )
        .await;
        assert_response(
            AppError::payload_too_large("too big"),
            StatusCode::PAYLOAD_TOO_LARGE,
            "PAYLOAD_TOO_LARGE",
            "request payload too large: too big",
        )
        .await;
        assert_response(
            AppError::VisitLocked,
            StatusCode::CONFLICT,
            "VISIT_LOCKED",
            "visit is finalized; submit an amendment instead of editing it",
        )
        .await;
        assert_response(
            AppError::validation("missing name"),
            StatusCode::UNPROCESSABLE_ENTITY,
            "VALIDATION",
            "invalid request: missing name",
        )
        .await;
        assert_response(
            AppError::duplicate("room 101 already exists"),
            StatusCode::CONFLICT,
            "DUPLICATE",
            "duplicate: room 101 already exists",
        )
        .await;
        assert_response(
            AppError::room_unavailable("room 101 is already booked"),
            StatusCode::CONFLICT,
            "ROOM_UNAVAILABLE",
            "room unavailable: room 101 is already booked",
        )
        .await;
        assert_response(
            AppError::invalid_transition("occupied is set by check-in"),
            StatusCode::CONFLICT,
            "INVALID_TRANSITION",
            "invalid transition: occupied is set by check-in",
        )
        .await;
        assert_response(
            AppError::conflict("room still has active bookings"),
            StatusCode::CONFLICT,
            "CONFLICT",
            "conflict: room still has active bookings",
        )
        .await;
    }

    #[tokio::test]
    async fn hides_internal_error_details_from_clients() {
        assert_response(
            AppError::Database(sqlx::Error::RowNotFound),
            StatusCode::INTERNAL_SERVER_ERROR,
            "DATABASE",
            "database request failed",
        )
        .await;
        assert_response(
            AppError::Storage("bucket secret".to_owned()),
            StatusCode::BAD_GATEWAY,
            "STORAGE",
            "object storage request failed",
        )
        .await;
        assert_response(
            AppError::internal("sensitive details"),
            StatusCode::INTERNAL_SERVER_ERROR,
            "INTERNAL",
            "internal server error",
        )
        .await;
    }
}
