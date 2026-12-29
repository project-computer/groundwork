# VetCare clinic UI (`apps/web`)

The VetCare clinic interface, restored from the pre-migration desktop app:
React 19 + TypeScript + Vite + Tailwind. It runs as a browser PWA and keeps
working offline on the local IndexedDB store (`localStorage` fallback) through
the adapters in `src/shared/api/`.

| Command | Purpose |
|---|---|
| `pnpm --filter @vetcare/web dev` | Vite dev server (http://127.0.0.1:1420) |
| `pnpm --filter @vetcare/web build` | typecheck + production build |
| `pnpm --filter @vetcare/web test` | unit tests (Vitest) |
| `pnpm --filter @vetcare/web test:component` | browser component tests (Playwright Chromium) |
| `pnpm --filter @vetcare/web test:pages` | Playwright page tests |
| `pnpm --filter @vetcare/web lint:unused` | Knip unused files/exports/dependencies |
| `pnpm --filter @vetcare/web i18n:extract` | sync Lingui catalogs |

Features: onboarding, patients, visits, appointments, pharmacy and settings,
in English and Thai. The canonical catalogs, design tokens and fonts live in
[`apps/shared`](../shared) and are consumed from there.

Layout: `src/features/<view>/` per screen, `src/shared/ui/` +
`src/shared/api/` + `src/shared/domain/`, `src/app/` (store and layouts),
`e2e/` Playwright page tests.

The Tauri shell was removed in the Dec 2026 architecture migration; this
workspace runs the web UI directly. The new Rust API (`apps/api`), the Expo
companion (`apps/mobile`) and the shared sync packages (`packages/`) live
alongside it.
