//! VetCare local storage (ADR-0034): the SQLite document store, attachment
//! files, and the ZIP backup/snapshot container — moved here verbatim from
//! the Tauri shell (`apps/desktop/src-tauri/src/`, which now depends on this
//! crate) so every native platform opens the same on-device store without
//! Tauri. The store is one JSON document in SQLite (ADR-0012); attachment
//! bytes live beside it in `photos/`.

/// Store crate version — shells compare this (via their bridge's version
/// handshake) before calling, so a mismatched binary fails loudly.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub mod backup;
pub mod clinic;
pub mod db;
pub mod engine;
pub mod pharmacy;
pub mod photos;
pub mod sync;
