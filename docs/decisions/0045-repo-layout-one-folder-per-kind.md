# 0045 — Repository layout: one top-level folder per kind of thing

- Status: accepted
- Date: 2026-12-14
- Amends: ADR-0034, ADR-0035 (folder paths only; every decision in them stands)
- Living reference for the layout: `AGENT.md` ("Where code lives")

## Context

ADR-0034/0035 describe the root as `apps/`, `core/`, `shared/`,
`fixtures/`, `tools/`, `server/`, `docs/`. On Dec 14 the layout was
reshuffled three times in under half an hour (`platforms/*` to
`groundwork-*` to `apps/*`, then `core/`, `fixtures/`, `shared/` and
`tools/` swept under `apps/` to shorten the root). That left `apps/`
holding three apps and three things that are not apps; the ADRs,
`docs/platforms.md` and the `repo-structure` skill described a layout
that no longer existed, the CI `fixtures/**` filter pointed at a folder
that was gone, and a search-and-replace during the sweep rewrote
references to the desktop app's own `src/shared/api/` into the
non-existent `apps/shared/api/` — the collision between "shared the
folder" and "shared the app folder" that the name invited.

Two names were also doing one job: `shared/` held the inputs every
platform derives from (tokens, catalogs, fonts) and `fixtures/` held the
document shapes every guard derives from. ADR-0035 already calls
`core/`, `shared/` and `fixtures/` "the contract".

## Decision

A top-level folder is named by the **kind** of thing it holds, nothing
else, and nothing new goes at the root without an ADR.

| Folder | Holds | Rule |
|---|---|---|
| `apps/` | `desktop`, `android`, `ios` | only what ships to a user on its own |
| `crates/` | `vetcare/{domain,storage,ffi,wasm}` | Rust libraries that are linked into shipped builds |
| `server/` | `vetcare-sync` | the one backend (ADR-0034) |
| `contracts/` | `fixtures/`, `design/`, `locales/` | inputs every platform derives from; no code |
| `tools/` | `vetcare-codegen`, `setup-windows.ps1` | build-time only; never ships, never linked |
| `docs/` | plan, living reference, decisions, history | — |

- **Crate names are unchanged** (`vetcare-domain`, `vetcare-storage`,
  `vetcare-ffi`, `vetcare-wasm`); only their folders are
  `crates/vetcare/<name>`. `cargo build -p vetcare-ffi` means what it
  always did, and the Tauri shell's path dependency on `vetcare-storage`
  follows the folder.
- **`contracts/` replaces `shared/` and `fixtures/`.** One home for what
  every platform agrees on: the document-shape fixtures (`include_str!`
  by `vetcare-domain`, read by the storage, server and desktop tests),
  the design tokens, fonts and icons, and the EN/TH catalogs.
  `tools/vetcare-codegen` reads it and writes each app's generated
  files; the web app's Lingui config reads and writes the catalogs there
  directly.
- **`tools/` holds build-time code even when it is a crate.**
  `vetcare-codegen` is a workspace member but is never linked into
  anything that ships, so it is not in `crates/`.

## Consequences

- Path-only change: no behaviour, crate name, wire format or generated
  binding changes. The generated files change only in the path named in
  their headers.
- `apps/desktop` stays one React codebase for web and Tauri desktop
  (ADR-0036), so there is still a single JS package and no root JS
  workspace (ADR-0002's rule, restated in ADR-0034).
- The CI fixture filter is `contracts/fixtures/**` and reaches the web
  job again, whose TS tests pin the fixture's key set.
- Deferred until they have content, each with its trigger:
  - `packages/ui` and a JS workspace: a second React consumer, e.g.
    `apps/web` splitting from `apps/desktop`. The primitives and
    styles in `apps/desktop/src/shared/{ui,styles}` are what moves.
  - `crates/platform` (storage, http and clock traits): a second
    storage implementation, i.e. the web app moving onto the Rust core.
  - `crates/api-types` and an OpenAPI contract: typed sync wire models
    (record-level sync, or a non-Rust HTTP client).
  - A `justfile`: its own decision; the Makefile is the entrypoint.
