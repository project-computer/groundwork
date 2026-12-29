# End-to-End Tests (reserved)

## Page tests (Playwright) — minimal by design

Page tests render the app in a real browser (Chromium) against the Vite dev
server. They cover **shell-level wiring only** — the app boots and each nav
item mounts its view. View behavior (forms, tables, search, mutations) is
covered by **component tests** (vitest browser mode), so keep this suite
small: if a test needs more than "goto → click nav → assert heading", it
probably belongs in a component test.

- Config: `apps/web/playwright.config.ts` (starts the dev server on port
  1420 automatically, reuses an already-running one locally)
- Tests: `apps/web/e2e/pages/*.spec.ts`

Run them:

```sh
pnpm --filter @vetcare/web test:pages       # from the repo root
pnpm exec playwright test --ui              # interactive UI mode (in apps/web)
pnpm exec playwright test --headed e2e/pages/clinic-shell.spec.ts  # single file, visible browser
```

Notes:

- Fresh machine? Download the browser once: `pnpm exec playwright install chromium`.
- The app has **no router** — views are switched by clicking sidebar nav
  buttons (state-driven). Tests navigate via `getByRole('button', ...)`.
- Traces for failed runs are kept in `playwright-report/` / `test-results/`
  (gitignored).

Other test layers:

- Unit and component tests: `pnpm --filter @vetcare/web test` (unit) and
  `pnpm --filter @vetcare/web test:ci` (coverage + browser component tests).
