# VetCare — Desktop & Web (`apps/desktop`)

One React app, two hosts (ADR-0036):

| Host | Run | Storage adapter |
|---|---|---|
| Browser PWA | `make dev` → http://127.0.0.1:1420 | IndexedDB (`src/shared/api/`, localStorage fallback) |
| Tauri desktop | `make tauri` (dev) / `make tauri-build` (release) | Rust engine via Tauri commands (`src-tauri/`) |

**Stack:** React 19 + TypeScript + Vite; Tauri 2 shell in `src-tauri/`
(thin commands over `crates/vetcare/storage`: clinic/pharmacy document,
photos, missing-file check, DB status). The adapters in
`src/shared/api/` branch on `isTauriRuntime()` — UI and store never
know which host they're in. The store reducers are TypeScript here;
the native mobile apps implement the same actions over the core API.

Features: onboarding, patients, visits, appointments, pharmacy,
settings — English + Thai (Lingui; canonical catalogs in
`../../contracts/locales/`, see `../../contracts/README.md`). Theme tokens
in `../../contracts/design/tokens.json` via
`src/shared/styles/index.css`; fonts bundled from
`../../contracts/design/fonts/`.

Layout: `src/features/<view>/` per screen, `src/shared/ui/` +
`src/shared/api/` + `src/shared/domain/`, `src/app/` (store/layouts),
`e2e/` Playwright page tests, `src-tauri/` desktop shell (own
lockfile, not a root-workspace member).

Run: `make dev` · `make tauri` · Build: `make build` ·
Tests: `make test-ts`, `make test-pages`, `make test-pwa`.
Side-by-side with the mobile apps: `docs/platforms.md` (§ Parity).
Known issue: Tauri *release* mode renders blank on Linux
WebKitGTK 2.54 (upstream wry issue; dev mode works) — see
`docs/RUN.md`.
