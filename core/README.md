# core/ — the shared Rust brain

One Rust workspace with four crates. Every app (desktop, Android, iOS,
web validation, sync server) is a thin shell over this code; business
rules live here exactly once (ADR-0034/0035/0036).

| Crate | Role |
|---|---|
| `vetcare-domain/` | Pure domain logic: document guards derived from `../fixtures/`, typed actions (`patient.register`, `sale.create`, …), read projections (search, day board, pharmacy overview). No I/O. |
| `vetcare-storage/` | The on-device store: SQLite clinic + pharmacy documents, photo files, ZIP backup/snapshots, append-only migrations, sync client, and the `Engine` handle everyone calls. |
| `vetcare-ffi/` | UniFFI bridge (`UniEngine`) that generates the Kotlin/Swift bindings Android and iOS use. Version handshake + panic guards at the boundary. |
| `vetcare-wasm/` | wasm-bindgen mirror of the document guards for the web app. |

Dependency direction: `vetcare-domain` ← `vetcare-storage` ←
`vetcare-ffi` / `vetcare-wasm` / `server` / Tauri shell. Apps never
write SQL or documents directly — they send typed actions (native) or
save whole documents through the engine (web/desktop adapters).

Run from repo root: `make test-rust` · `make lint-rust` ·
bindings regenerate with `make generate`.
