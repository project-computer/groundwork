# 0034 — Native apps per platform on one shared Rust core; one Rust sync server

- Status: accepted
- Date: 2026-12-12
- Supersedes: ADR-0033 (Cloudflare Workers cloud tier)
- Amends: ADR-0001 (Tauri 2 local-first app), ADR-0002 (single app, no packages)

## Context

ADR-0033 put a second, TypeScript implementation of the sync contract on
Cloudflare Workers + D1 (`apps/cloud`) beside the Rust server
(`apps/sync-server`). It was never deployed (no D1 database was ever
created), D1's 2 MB row limit bounds the whole-document sync unit, and
two implementations of one protocol drift. The clinic's real need is
one backend it fully controls.

Separately, the product decision is now **a native application per
platform** — web, Android, iOS, Windows, Linux, macOS — instead of one
web UI in platform shells. The domain rules (MRN sequencing, appointment
transitions and clash policy, the pharmacy FEFO stock ledger, billing,
import, backup, whole-document sync) are platform-independent and too
expensive — and too risky — to re-implement six times with drift.

## Decision

- **One shared Rust core** (`core/`), workspace at the repo root:
  - `vetcare-domain` — pure domain: document guards derived from
    `fixtures/*.json`, pure rules ported from the TypeScript app.
  - `vetcare-storage` — the on-device store: SQLite document + photo
    files + ZIP backup/snapshots + append-only migrations. Moved
    verbatim from the Tauri shell; same database, same app-data
    directory (`com.vetclinic.desktop`), so existing installs migrate
    in place.
  - `vetcare-ffi` — the C-ABI bridge native shells call (Android/JNI,
    iOS & macOS XCFramework, Windows P/Invoke); platform phases extend
    it and generate idiomatic bindings (UniFFI or wrappers).
  - `vetcare-wasm` — the wasm-bindgen bridge for the web app.
- **Fully native UI per platform** under `platforms/<os>/`, using the
  mainstream stack per OS: web React+Vite PWA, Android Kotlin+Jetpack
  Compose, iOS Swift+SwiftUI, Windows C#+WinUI 3, Linux Rust+GTK4/
  libadwaita (links the core directly), macOS Swift+SwiftUI/AppKit.
  All six ship the same features, theme (`shared/design/tokens.json`),
  and EN/TH strings (`shared/locales/`).
- **One Rust backend** (`server/`, Axum over SQLite or PostgreSQL —
  moved from `apps/sync-server`). The Cloudflare Worker port
  (`apps/cloud`) is deleted: undeployed, duplicated, and capped by D1.
  The sync HTTP contract (ADR-0032) is unchanged.
- `apps/clinic` (Tauri shell + React UI) is **legacy transitional**:
  it keeps shipping web/desktop/Android until Phase 1 (web) and
  Phase 5 (Linux) replace their shells, then it is deleted. It already
  depends on `core/vetcare-storage` by path; there is one storage
  implementation from Phase 0 on.
- This amends ADR-0001/0002: Tauri remains the transitional shell, but
  the end state is native shells on the shared core, not one web UI.
  ADR-0002's "no workspace packages" is superseded by the root Cargo
  workspace; the no-root-`package.json` rule is unchanged.

## Consequences

- Business rules have exactly one home; the reducer/invariant port to
  `vetcare-domain` is the long pole and gates the platform UIs.
- The FFI surface is a maintained API: version handshake first,
  additive-only changes after a platform ships.
- iOS/macOS/Windows code is authored here but only compiles on those
  OSes (or CI runners); web/Android/Linux/core/server build locally.
- Hosted deployment, if wanted again, is the Rust `server/` binary
  (optionally also serving the static web build) — no second
  implementation to keep in sync.
