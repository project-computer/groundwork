//! The shared JSON error envelope lives in `groundwork-api-common`; this
//! re-export keeps `crate::error::AppError` as the API's error type.
pub use groundwork_api_common::error::{AppError, ErrorBody};
