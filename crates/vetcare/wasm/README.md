# vetcare-wasm — document guards for the web app

Small wasm-bindgen bridge mirroring `vetcare-domain`'s clinic/pharmacy
document guards so the browser build validates with the same rules
the Rust store enforces. The web app still runs its TypeScript
reducer/store; this crate exists so a corrupt or foreign document is
rejected identically on every platform (the collection lists are
pinned to `../../../../contracts/fixtures/` by tests on both sides).
