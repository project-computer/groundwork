# crates/vetcare/ — the shared Rust core

Four crates of the root Rust workspace, each named `vetcare-<folder>`.
Every app (desktop, Android, iOS) and the sync server is a thin shell
over this code; business rules live here exactly once
(ADR-0034/0035/0036).

| Folder | Crate | Role |
|---|---|---|
| `domain/` | `vetcare-domain` | Pure domain logic: document guards derived from `contracts/fixtures/`, typed actions (`patient.register`, `sale.create`, …), read projections (search, day board, pharmacy overview). No I/O. |
| `storage/` | `vetcare-storage` | The on-device store: SQLite clinic + pharmacy documents, photo files, ZIP backup/snapshots, append-only migrations, sync client, and the `Engine` handle everyone calls. |
| `ffi/` | `vetcare-ffi` | UniFFI bridge (`UniEngine`) that generates the Kotlin/Swift bindings Android and iOS use. Version handshake + panic guards at the boundary. |
| `wasm/` | `vetcare-wasm` | wasm-bindgen mirror of the document guards for the web app (collection lists pinned to `contracts/fixtures/` by tests on both sides); the web app still runs its TypeScript reducer/store. |

Dependency direction: `vetcare-domain` ← `vetcare-storage` ←
`vetcare-ffi` / `vetcare-wasm` / `server` / Tauri shell. Apps never
write SQL or documents directly — they send typed actions (native) or
save whole documents through the engine (web/desktop adapters).

`crates/` holds the Rust libraries that ship. Build-time code lives in
`tools/` even when it is a crate (`tools/vetcare-codegen`). A new
`vetcare-*` crate goes here; a new crate group or top-level folder needs
an ADR (ADR-0045).

Run from repo root: `make test-rust` · `make lint-rust` ·
bindings regenerate with `make generate`.
