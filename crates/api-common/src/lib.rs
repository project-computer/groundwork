//! HTTP plumbing shared by the Groundwork APIs (`vetcare-api` and
//! `groundwork-hotel-api`): the stable JSON error envelope, request
//! extractors, CORS allowlisting, security headers and a request timeout.

pub mod error;
pub mod extract;
pub mod http;
