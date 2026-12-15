use std::path::PathBuf;

use vetcare_sync::app;
use vetcare_sync::store::Store;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();
    let token = std::env::var("SYNC_TOKEN")
        .ok()
        .filter(|value| !value.is_empty());
    let address = std::env::var("SYNC_ADDR").unwrap_or_else(|_| "127.0.0.1:8787".into());
    let max_body_bytes = match std::env::var("SYNC_MAX_BODY_BYTES") {
        Ok(raw) if !raw.trim().is_empty() => raw.trim().parse::<usize>().unwrap_or_else(|error| {
            panic!("SYNC_MAX_BODY_BYTES must be a number of bytes: {error}")
        }),
        _ => vetcare_sync::DEFAULT_MAX_BODY_BYTES,
    };

    // Revisions kept per clinic (`SYNC_REVISION_KEEP`, default 50, 0 = all);
    // pruned on every accepted push.
    let revision_keep = vetcare_sync::store::revision_keep_from_env();

    // PostgreSQL when a connection string is given (the shared deployment);
    // SQLite otherwise (the embedded default).
    let store = match std::env::var("SYNC_DATABASE_URL") {
        Ok(url) if !url.trim().is_empty() => {
            Store::open_postgres_with_revision_keep(url.trim(), revision_keep)
                .await
                .expect("open the PostgreSQL sync store")
        }
        _ => {
            let database = std::env::var("SYNC_DB").unwrap_or_else(|_| "sync.db".into());
            Store::open_with_revision_keep(&PathBuf::from(database), revision_keep)
                .expect("open the sync store")
        }
    };

    let router = app(store, token, max_body_bytes);
    let listener = tokio::net::TcpListener::bind(&address)
        .await
        .expect("bind the sync server");
    tracing::info!("sync server listening on {address}");
    axum::serve(listener, router)
        .await
        .expect("run the sync server");
}
