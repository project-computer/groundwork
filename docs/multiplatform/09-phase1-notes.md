# 9 — Phase 1 notes: shared-core extraction (G1)

- Date: 2026-12-15
- **Extraction landed.** `packages/clinic-core` (`@groundwork/clinic-core`)
  and `packages/design-tokens` (`@groundwork/design-tokens`) exist in the
  root pnpm workspace (`pnpm-workspace.yaml`, lockfile at the repo root —
  the Phase 1 `AGENT.md` amendment ADR-0039 requires, made in the same
  change). Make remains the orchestrator (ADR-0038): `make lint-ts`,
  `make typecheck` and `make test-ts` now cover desktop + both packages;
  CI installs from the root lockfile. Rollback for the whole phase is
  reverting the extraction commit.

## What moved where (T1.2)

| From (`apps/desktop/src/…`) | To (`packages/clinic-core/src/…`) |
|---|---|
| `shared/domain/{types,pharmacy-document,pharmacy,billing,import}.ts` | `domain/` (same filenames) |
| fixture guards out of `shared/api/persistence.ts` | `domain/guards.ts` (`isClinicState`, `parseClinicState`) |
| pure half of `shared/lib/format.ts` | `lib/format.ts` (Lingui label maps stay desktop-side) |
| `shared/lib/schedule.ts` | `lib/schedule.ts` |
| `app/store/{clinic,pharmacy}-reducer.ts` | `store/` (ports-threaded, see below) |
| `app/store/sync.ts` engine | `sync/engine.ts` as `createRunSync(transport)` |
| wire types out of `shared/api/sync.ts` | `sync/types.ts` |

Every moved desktop path is now a re-export shim, so all existing
`@/shared/…` / `@/app/store/…` imports are unchanged; the providers bind
the web adapters (`app/store/sync.ts` shim passes the fetch transport).
Desktop suites therefore run unmodified against the extracted code.

Ports (ADR-0044) live in `packages/clinic-core/src/ports.ts`:
`ClockPort`/`IdPort` are threaded through both reducers (helpers
`reject`/`commit` and the pharmacy sale helpers take a `ReducerPorts`
param defaulting to the previous web behavior — `Date` +
`crypto.randomUUID` — and providers needed only a `useReducer` wrapper
because React's types reject an optional third reducer arg).
`PersistencePort`, `PhotoStorePort`, `TokenStorePort`, `FingerprintPort`,
`NotifierPort`, `ReachabilityPort` are defined for the Phase 2 adapters.
`createEmptyClinicState` takes an optional id factory (mobile passes
`expo-crypto`'s). Core purity is enforced, not reviewed:
`packages/clinic-core/.oxlintrc.json` bans React/DOM-adjacent platform
imports (`react`, `expo-*`, `@tauri-apps/*`, `node:*`, cross-app paths)
and `make lint-ts` runs it.

New tests: `sync/__tests__/engine.test.ts` drives `createRunSync` against
an in-memory fake transport (push, explicit conflict, fresh-device
adopt) plus fingerprint stability; `domain/__tests__/ports.test.ts`
covers guard backfill/reject and proves the clinic reducer mints ids,
audit ids and rejection timestamps from injected fake ports only.

## T1.3 — design-tokens

`@groundwork/design-tokens` wraps `contracts/design/tokens.json` (the one
source; codegen already derives web CSS + native tokens from it) as typed
TS for future RN consumption: `lightTokens`, merged `darkTokens`, `font`,
`radius`, and `cssVarName` mirroring the codegen's kebab rule
(`chart1 → --chart-1`). The parity test pins every token to the generated
`tokens.generated.css` variables (`:root` and `.dark`), so a token edit is
still a one-file change + `make generate`. Desktop consumes no runtime
import yet (CSS-first, unchanged) — mobile consumes the package in Phase 2.

## T1.4 — doc drift dispositions

- `architecture.md`/`data-model.md`: pharmacy described as its own
  `pharmacy_state` document/tenant with its collections; TS model path
  updated to `packages/clinic-core/…`. **Fixed.**
- `types.ts` header: stale “return later” scope text rewritten (pharmacy,
  billing, scheduling, sync have shipped; RBAC/accounts still absent).
  **Fixed.**
- `BACKEND.md` “Hono + D1 Worker” present tense: rewritten to the current
  state (Worker removed undeployed, Rust `server/` is the sync server;
  §11 already carried the superseded note). ADR-0033 itself is append-only
  history and unchanged. **Fixed.**
- `design-tokens.md`: `--faint`/`--destructive` values corrected to
  tokens.json; intro now names tokens.json + codegen as the source.
  **Fixed.**
- Settings export copy claiming pharmacy stock included: no such copy
  exists in `backup-panel.tsx` today (backup is clinic-only and says so);
  item was already resolved before this phase. **Closed, no change.**
- `APP_VERSION` hand-duplication: lagging `0.6.0` bumped to the current
  release `0.6.4` (Cargo workspace/tauri.conf) with its comment corrected.
  A single cross-language version source remains release-tooling work
  (the bump commit touches ~14 files by design); **deferred with reason**.

## T1.5 — dropped

There is no `apps/cloud` (or any Worker) on `main` to migrate onto the
workspace (see 08 errata). Nothing to do; recorded here so the roadmap
task is not silently skipped.

## G1 gate

- [x] `make lint-ts` (oxlint desktop + clinic-core + design-tokens, knip)
- [x] `make typecheck` (desktop + both packages)
- [x] `make i18n-compile` (catalogs unchanged by the format split)
- [x] `make test-ts` — desktop unit 237 + component 70, clinic-core 7,
      design-tokens 3. Desktop coverage thresholds recalibrated in
      `vitest.config.ts` with the extraction reason recorded (moved,
      well-covered pure code left the desktop root's coverage scope;
      clinic-core suites run in the same target).
- [x] `make build` (tsc + Vite production build of `apps/desktop`)
- [x] No user-visible behavior change: same suites, same shims, adapters
      unchanged on web. No Rust files touched, so Rust suites are
      unaffected by construction (full `make ci` rust/e2e/pages jobs not
      re-run for this TS-only change).
- [x] Extraction revertible as one commit.

Phase 2 (mobile scaffold, read-only sync) may start: its gates are the
device/EAS items deferred in 08 (T0.2 emulator/EAS build, T0.3 Hermes
Intl, T0.5 kill-mid-write/SQLCipher), which need a device or account.
