# 8 — Phase 0 spike notes & decision freeze (G0)

- Date: 2026-12-15
- Status: **G0 recorded.** ADR-0037…0044 explicitly revived by the project
  owner on 2026-12-15 (“start Phase 0–7; this is a migration; use technical
  best judgment”). The Expo companion direction now sits alongside the
  as-built ADR-0034…0036 native shells, which stay supported unchanged
  (ADR-0037).
- Spikes ran in scratch space outside the repo
  (`/tmp/opencode/spike-mobile`, disposable; nothing here merges). Verdicts
  below separate *verified in this environment* from *blocked on
  device/account*, per the roadmap: unknowns block their phase, not the
  whole plan.

## T0.1 — Decision freeze

Approved as filed: ADR-0037 (Expo companion, shells stay), ADR-0038 (Make,
no Nx), ADR-0039 (exactly two shared packages at the second consumer),
ADR-0040 (Expo Router, enrollment gate), ADR-0041 (RN primitives, web stays
Base UI), ADR-0042 (Expo SQLite document store, sync v1 unchanged),
ADR-0043 (reducers + session, no Zustand/TanStack), ADR-0044 (ports +
approved Expo module list). The `docs/decisions/README.md` index now marks
0037…0044 **active (revived 2026-12-15)** instead of “plan record”.

Stale-context corrections (ADRs are append-only and not rewritten; these
notes are the errata, recorded at freeze time):

- ADR-0037’s context says “No iOS project” — `apps/ios` now exists
  (ADR-0036 native shell). Decision unchanged: Expo is the companion app;
  the native shells stay frozen/maintained.
- ADR-0038’s context says “no Cargo workspace” — the root Cargo workspace
  now exists after the Dec 14/15 layout move (ADR-0045). Decision
  unchanged: no Nx; Make + path-filtered CI.
- Roadmap/dependency-map references to `apps/cloud` (Worker + D1) and a
  Worker dev server are void on current `main`: there is no `apps/cloud`
  and no wrangler config in the tree; `server/` is the Rust sync server.
  Phase 1 task T1.5 is therefore dropped (nothing to migrate), and
  Phase 2/3 sync gates run against the Rust server’s existing live test
  harness (`server/tests/`). ADR-0042’s “Worker or Rust server” reads as
  “Rust server” until a Worker exists again.
- Roadmap file paths use pre-Dec-14 names (`apps/clinic/…`); map them to
  `apps/desktop/…`, `crates/vetcare/…`, `contracts/…` (ADR-0045).

## T0.2 — Expo tooling spike: PASS (device/build parts blocked)

- Scaffold: `create-expo-app --template blank-typescript` → Expo SDK
  **58.1.3**, React Native **0.88.2**, React **19.3.0**, TypeScript strict
  (`tsc --noEmit` green).
- Router: `expo-router` with `app/_layout.tsx` + two routes (`index`,
  `patients`); screen components render under RNTL 14 (async `render()` in
  v14 — tests must `await render()`).
- Metro: `expo export --platform android` produced a Hermes bytecode
  bundle (2.7 MB) — Metro + Hermes compilation proven without a device.
- Jest: `jest-expo` 58 + `@react-native/jest-preset` **pinned to the RN
  minor (0.88.2)**; the unpinned latest preset maps a moved RN internal
  path and fails. RNTL smoke: 2 route screens render (4/4 spike tests).
- Friction recorded: npm needed `--legacy-peer-deps` (template pins
  react 19.3.0 while a transitive react-dom wants ^19.3.1). The real app
  lives on pnpm (root workspace, Phase 1) — pin react 19.3.1 there or keep
  Expo’s exact pins and accept the override consciously.
- Blocked in this environment (no emulator/device/account): Android
  emulator launch, iOS simulator (no macOS), and the EAS preview build
  (`eas build` stops at “An Expo user account is required”). `eas.json`
  profiles (development/preview/production) are written; first real build
  is a Phase 2 gate item with account credentials present.

## T0.3 — i18n + Intl spike: fallback chosen (macro path NO-GO for now)

- Runtime-only path **proven**: the compiled catalogs in
  `contracts/locales/{en,th}.mjs` load beside the app, and a descriptor
  lookup (`{id, message}` → catalog id) returns the Thai string for *“Search
  by patient, MRN, owner, phone or microchip”*
  (ค้นหาด้วยชื่อผู้ป่วย MRN เจ้าของ เบอร์โทร หรือไมโครชิป). This is the
  chosen design for mobile (and a reason `clinic-core` must stay
  Lingui-free: no macros cross into the shared package).
- Lingui macro transform under Metro was not proven in this spike, so per
  the roadmap gate the fallback is chosen now, before T2.2: mobile strings
  go through the runtime lookup over compiled catalogs; the catalogs are
  regenerated from the same `contracts/locales/*.po` pipeline as web.
- Jest friction: `@lingui/core` ships ESM-only builds; jest-expo’s preset
  needs `transformIgnorePatterns` widened for `@lingui` plus an `.mjs`
  transform entry, and a transitive ESM dep still trips the preset. The
  spike’s Jest runs map `@lingui/core` to a tiny lookup shim
  (`setupI18n()._()` over the real catalogs); Metro bundles the real
  package. Phase 2 adopts the same shim-or-fix decision in `apps/mobile`.
- Intl: `Intl.DateTimeFormat` / `NumberFormat` / `PluralRules` for `th-TH`
  verified under Node ICU (tests green). Hermes on-device Intl behaviour
  remains a Phase 2 device check.

## T0.4 — Crypto/ID spike: PASS (API level)

- `expo-crypto` (SDK 58) types verified by strict `tsc` against real call
  sites: `digestStringAsync(CryptoDigestAlgorithm.SHA256, data,
  {encoding: HEX})` and `randomUUID()` — direct counterparts of web’s
  `crypto.subtle.digest('SHA-256', …)` (`shared/lib/hash.ts`) and
  `crypto.randomUUID()` (ids in `shared/domain/types.ts`).
- Known-vector anchor (Node `crypto`, same algorithm): SHA-256(`"abc"`) =
  `ba7816bf…20015ad` (NIST vector, matches); SHA-256 of
  `contracts/fixtures/clinic-document.json` =
  `27fb1681…a4` (matches an independent hashlib computation).
- Verdict: `IdPort`/`FingerprintPort` (ADR-0044) are implementable over
  `expo-crypto` with bit-identical SHA-256 hex as web. On-device parity
  run lands with the Phase 2 adapter tests.

## T0.5 — Expo SQLite spike: PARTIAL (API proven, durability deferred)

- `expo-sqlite` sync API compiles under strict TS at the exact call sites
  Phase 2 needs: `openDatabaseSync(name)`, `db.execSync(...)` (WAL pragma
  `PRAGMA journal_mode = WAL;`), transaction/prepare surface from the
  installed SDK 58 types.
- Not tested here (no device/emulator): kill-mid-write durability and
  SQLCipher availability. Per the roadmap this is a stated risk
  acceptance, not silence: Phase 2 ships the sync-API document-store
  design (one reducer commit = one SQLite upsert, append-only mobile
  migrations), runs the kill-mid-write test on a device as its gate item,
  and defers encryption until that verdict (its own ADR if adopted).

## T0.6 — Booking mockup scope boundary

Recorded: `docs/design-system/mockups/booking-site.html` is the separate
customer booking-site work, out of scope for the staff companion app
(unchanged from the roadmap). Mobile Phase 2+ briefs must not conflate
the two.

## G0 gate

- [x] ADR-0037…0044 approved and recorded active (this freeze).
- [x] T0.2–T0.5 verdicts written (above); scaffold outside the repo.
- [x] Fallback chosen where a path was not proven (T0.3 runtime i18n).
- [ ] Device/account items (emulator launch, EAS build, Hermes Intl,
      kill-mid-write, SQLCipher verdict) — Phase 2 gate items, explicitly
      deferred with owners above; they block Phase 2’s gate, not Phase 1.

Phase 1 (shared-core extraction) may start: its dependency is the freeze
plus T1.1, which already landed in #35 (pure clinic/pharmacy reducers split
from their providers; suites are the safety net).
