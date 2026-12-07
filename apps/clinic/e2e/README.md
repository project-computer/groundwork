# End-to-End Tests (reserved)

## Page tests (Playwright) — minimal by design

Page tests render the app in a real browser (Chromium) against the Vite dev
server. They cover **shell-level wiring only** — the app boots and each nav
item mounts its view. View behavior (forms, tables, search, mutations) is
covered by **component tests** (vitest browser mode), so keep this suite
small: if a test needs more than "goto → click nav → assert heading", it
probably belongs in a component test.


- Config: `apps/clinic/playwright.config.ts` (starts the dev server on port
  1420 automatically, reuses an already-running one locally)
- Tests: `apps/clinic/e2e/pages/*.spec.ts`

Run them:

```sh
make test-pages                # from repo root
pnpm test:pages                # or from apps/clinic
pnpm exec playwright test --ui   # interactive UI mode
pnpm exec playwright test --headed e2e/pages/clinic-shell.spec.ts  # single file, visible browser
```

Notes:

- Fresh machine? Download the browser once: `pnpm exec playwright install chromium`.
- The app has **no router** — views are switched by clicking sidebar nav
  buttons (state-driven). Tests navigate via `getByRole('button', ...)`.
- Traces for failed runs are kept in `playwright-report/` / `test-results/`
  (gitignored).
- Full Tauri E2E (restart persistence, photo round-trip) remains Phase 2+.

Intended Tauri E2E workflow test (Phase 2):

1. Register an owner and patient.
2. Book an appointment.
3. Check in and start the visit from the queue.
4. Fill CC/Hx/PE/Assessment, add one TX and one RX, write the plan.
5. Attach a photo.
6. Review the encounter (a read-only summary), then correct one section.
7. Mark the appointment complete from the day board.
8. Close and restart the application.
9. Verify the visit (with the correction), the completed appointment and
   the photo remain.

Unit/integration layers that already exist:

- `src/lib/vet/__tests__/*.test.ts` and `<view>/__tests__/*.component.test.tsx`
  — run with `pnpm -C apps/clinic test`.
- `src-tauri/tests/*.rs` — run with
  `cargo test --manifest-path apps/clinic/src-tauri/Cargo.toml`.
