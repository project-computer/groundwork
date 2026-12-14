# VetCare — Web (Phase 1, done)

**Stack:** React 19 + TypeScript + Vite, installable PWA.
**Storage:** IndexedDB (clinic + pharmacy documents, attachment bytes),
`fflate` ZIP backup. The Tauri shell and `@tauri-apps/*` deps are removed;
the adapters in `src/shared/api/` are browser-only. The shared Rust core's
document guards are mirrored by `core/vetcare-wasm` for validation; the
store reducers remain TypeScript here (they move to `vetcare-domain` in a
later refactor — the native apps implement their actions over the core
storage API).

Features: onboarding, patients, visits, appointments, pharmacy, settings —
English + Thai (Lingui catalogs in `src/locales/`; `shared/locales/` is
where native phases generate their catalogs from). Theme tokens come from
`shared/design/tokens.json` via `src/shared/styles/index.css`; fonts are
bundled from `shared/design/fonts/`.

Run: `make dev` · Build: `make build` · Tests: `make test-ts`, `make test-pages`, `make test-pwa`.
