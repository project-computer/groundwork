//! Request extractors come from `groundwork-api-common`; re-exported here so
//! route modules keep importing them from `super::extract`.
pub(crate) use groundwork_api_common::extract::{ApiJson, ApiPath, ApiQuery};
