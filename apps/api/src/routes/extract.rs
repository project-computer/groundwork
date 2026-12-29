use axum::{
    Json,
    extract::{FromRequest, FromRequestParts, Path, Query, Request},
    http::request::Parts,
};
use serde::de::DeserializeOwned;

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

/// `Json<T>` with the API's stable JSON error envelope.
#[derive(Debug)]
pub(crate) struct ApiJson<T>(pub(crate) T);

impl<T, S> FromRequest<S> for ApiJson<T>
where
    T: DeserializeOwned + Send,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        Json::<T>::from_request(req, state)
            .await
            .map(|Json(value)| Self(value))
            .map_err(AppError::from_json_rejection)
    }
}

/// `Path<T>` with the API's stable JSON error envelope.
#[derive(Debug)]
pub(crate) struct ApiPath<T>(pub(crate) T);

impl<T, S> FromRequestParts<S> for ApiPath<T>
where
    T: DeserializeOwned + Send,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        Path::<T>::from_request_parts(parts, state)
            .await
            .map(|Path(value)| Self(value))
            .map_err(AppError::from_path_rejection)
    }
}

/// `Query<T>` with the API's stable JSON error envelope.
#[derive(Debug)]
pub(crate) struct ApiQuery<T>(pub(crate) T);

impl<T, S> FromRequestParts<S> for ApiQuery<T>
where
    T: DeserializeOwned + Send,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        Query::<T>::from_request_parts(parts, state)
            .await
            .map(|Query(value)| Self(value))
            .map_err(AppError::from_query_rejection)
    }
}

#[cfg(test)]
mod tests {
    use super::{ApiJson, ApiPath, ApiQuery};
    use axum::{
        Router,
        body::{Body, to_bytes},
        extract::{DefaultBodyLimit, FromRequest, Request},
        http::{StatusCode, header},
        response::{IntoResponse, Response},
        routing::get,
    };
    use serde::Deserialize;
    use serde_json::Value;
    use tower::ServiceExt;
    use uuid::Uuid;

    #[derive(Debug, Deserialize)]
    struct Payload {
        value: i32,
    }

    async fn json_body(response: Response) -> (StatusCode, Value) {
        let status = response.status();
        let bytes = to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("response body should be readable");
        let body = serde_json::from_slice(&bytes).expect("response body should be JSON");
        (status, body)
    }

    #[tokio::test]
    async fn api_json_accepts_valid_payload() {
        let request = Request::builder()
            .method("POST")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"value":7}"#))
            .expect("request should build");

        let ApiJson(payload) = ApiJson::<Payload>::from_request(request, &())
            .await
            .expect("valid JSON should extract");

        assert_eq!(payload.value, 7);
    }

    #[tokio::test]
    async fn api_json_maps_rejections_to_json_errors() {
        let malformed = Request::builder()
            .method("POST")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{"))
            .expect("request should build");
        let rejection = ApiJson::<Payload>::from_request(malformed, &())
            .await
            .expect_err("malformed JSON should fail");
        let (status, body) = json_body(rejection.into_response()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["code"], "PARSE");

        let invalid_shape = Request::builder()
            .method("POST")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"value":"not-a-number"}"#))
            .expect("request should build");
        let rejection = ApiJson::<Payload>::from_request(invalid_shape, &())
            .await
            .expect_err("invalid schema should fail");
        let (status, body) = json_body(rejection.into_response()).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["code"], "VALIDATION");

        let missing_content_type = Request::builder()
            .method("POST")
            .body(Body::from(r#"{"value":7}"#))
            .expect("request should build");
        let rejection = ApiJson::<Payload>::from_request(missing_content_type, &())
            .await
            .expect_err("missing content type should fail");
        let (status, body) = json_body(rejection.into_response()).await;
        assert_eq!(status, StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(body["code"], "UNSUPPORTED_MEDIA_TYPE");
    }

    #[tokio::test]
    async fn api_json_maps_body_limit_to_payload_too_large() {
        let app: Router = Router::new()
            .route(
                "/payload",
                axum::routing::post(|ApiJson(payload): ApiJson<Payload>| async move {
                    payload.value.to_string()
                }),
            )
            .layer(DefaultBodyLimit::max(8));

        let response = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/payload")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"value":123456}"#))
                    .expect("request should build"),
            )
            .await
            .expect("router should respond");

        let (status, body) = json_body(response).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(body["code"], "PAYLOAD_TOO_LARGE");
    }

    #[tokio::test]
    async fn api_query_maps_invalid_query_to_validation_error() {
        #[derive(Debug, Deserialize)]
        struct Filters {
            limit: Option<u32>,
        }

        async fn list_items(ApiQuery(query): ApiQuery<Filters>) -> String {
            query.limit.unwrap_or_default().to_string()
        }

        let app: Router = Router::new().route("/items", get(list_items));
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/items?limit=not-a-number")
                    .body(Body::empty())
                    .expect("request should build"),
            )
            .await
            .expect("router should respond");

        let (status, body) = json_body(response).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["code"], "VALIDATION");
    }

    #[tokio::test]
    async fn api_path_maps_invalid_path_param_to_validation_error() {
        async fn get_item(ApiPath(id): ApiPath<Uuid>) -> String {
            id.to_string()
        }

        let app: Router = Router::new().route("/items/{id}", get(get_item));
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/items/not-a-uuid")
                    .body(Body::empty())
                    .expect("request should build"),
            )
            .await
            .expect("router should respond");

        let (status, body) = json_body(response).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["code"], "VALIDATION");
    }
}
