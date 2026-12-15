# Phase 0 spike notes (T0.1–T0.5)

Date: 2026-12-15 · Executor: OpenCode session on the `feature/work` branch
Environment: Windows 11, Node 26, pnpm 12 / npm — **no Android SDK/emulator,
no Xcode, no Expo account**. Anything needing a device or a store build is
marked NOT VERIFIED below; “GO” means the pipeline/API checks passed here.
Spike app lives OUTSIDE the repo at
`%LOCALAPPDATA%\Temp\opencode\vetcare-expo-spike` (throwaway, SDK 58).

## T0.1 Decision freeze — DONE (prior commits)

ADR-0037…0044 filed in `docs/decisions/` (renumbered on merge with `main`,
which owns 0034–0036). User approved reviving this Expo plan on 2026-12-15.

## T0.2 Expo tooling — GO (device/EAS items pending)

- Template: `blank-typescript` (SDK 58): expo ~58.1.3, react-native 0.88.2,
  react 19.3.0, typescript ~6.0.3, tsconfig strict via `expo/tsconfig.base`.
  `tsc --noEmit` clean.
- Jest: `jest-expo` ~58.0.16 + `@testing-library/react-native` ^14.1.1.
  Findings for the real app:
  - RNTL v14 `render()` is **async** (`await render(...)`); use the returned
    queries — the global `screen` was not populated in this setup.
  - Expo’s tsconfig restricts ambient types: import test globals from
    `@jest/globals` instead of relying on `@types/jest` globals.
- Metro: `expo export --platform android` succeeds (.hbc bundle, 596 modules
  before Lingui, ~1.6 MB after).
- EAS: `eas.json` profiles (development/preview/production) drafted in the
  spike. **NOT VERIFIED:** no EAS build run (needs Expo account/credentials);
  iOS simulator build impossible on Windows (needs macOS/Xcode).
- Router/Reanimated/Gesture Handler are not in the blank template — they
  arrive with the Phase 2 scaffold (router template) and must be re-checked
  there, including the Reanimated Babel plugin ordering vs Lingui macro.

## T0.3 Lingui + Intl — GO for the Babel/Metro pipeline; Hermes pending

Versions aligned with the desktop app: `@lingui/*@6.13.0`.

- `babel-preset-expo` does **not** apply the Lingui macro automatically.
  Required: `plugins: ['@lingui/babel-plugin-lingui-macro']` in
  `babel.config.js` (verified: without it, `@lingui/react/macro` falls
  through to the `babel-plugin-macros` shim and fails).
- Lingui 6.13 ships **ESM-only** builds (`@lingui/react`, `@lingui/core`,
  `@messageformat/*`). Jest needs both:
  `transform: { "^.+\\.mjs$": "babel-jest" }` (the RN preset transform
  regex excludes `.mjs`) and `transformIgnorePatterns` allowlisting
  `@lingui` and `@messageformat`. Exact patterns are in the spike’s
  `package.json` — copy them into `apps/mobile` verbatim.
- Catalog flow identical to desktop works under Metro/Babel: PO catalogs +
  `lingui compile --strict` (es namespace: `export const messages`), TH
  lazy values, `fallbackLocales th→en`.
- Verified in Jest (Node ICU): Thai translation renders through the macro;
  `Intl.DateTimeFormat('th-TH')` gives Buddhist-era year (2026 → 2569);
  `Intl.NumberFormat('th-TH')` grouping works.
- **NOT VERIFIED:** Hermes’ Intl implementation on a real device/emulator
  (plural rules, Buddhist calendar, number formats). This becomes a
  Phase 2 device-checklist item — do not assume Node results transfer.

## T0.4 Crypto / IDs — GO on API surface; runtime pending

- `expo-crypto` ~58.0.9 types provide everything the ports need:
  `randomUUID(): string` (sync, v4), `getRandomBytes/getRandomBytesAsync`,
  `digestStringAsync(CryptoDigestAlgorithm.SHA256, data, options)`.
- The Jest mock does **not** implement real values (mock `randomUUID()`
  fails the v4 regex) — runtime verification requires a device/emulator and
  is a Phase 2 (T2.3) acceptance item. Fingerprint work (protocol
  idempotency) should use `digestStringAsync` SHA-256 hex output behind the
  fingerprint port, compared bit-for-bit with the web implementation in a
  shared core test.

## T0.5 Expo SQLite — GO on API surface; durability/encryption pending

- `expo-sqlite` ~58.0.19: compile-checked snippet using
  `openDatabaseSync`, `execSync('PRAGMA journal_mode = WAL')`,
  `withTransactionSync`, `runSync`, `getFirstSync`, `closeSync` — the exact
  shape the persistence adapter needs. `tsc` clean.
- SQLCipher: the expo-sqlite vendor tree includes SQLCipher sources, but
  enabling encryption is a **native build variation, not a JS/config
  toggle** in the managed workflow. Verdict: do not promise at-rest
  encryption in v1; record as accepted risk or revisit with a prebuild/
  custom-build decision before handling real clinic data on phones.
- **NOT VERIFIED:** on-device WAL durability, kill-mid-write behavior,
  migration runner under process death (needs Android emulator/device).

## Gate G0 verdict

**GO to Phase 1** (workspace + `clinic-core` extraction, adapted to the
merged `main` layout: `apps/desktop`, `apps/core`, `apps/shared`), with
these carried into Phase 2 acceptance criteria so they cannot be forgotten:

1. Hermes Intl th-TH date/number/plural on a real device/emulator.
2. expo-crypto `randomUUID`/SHA-256 runtime output vs known vectors.
3. Expo SQLite WAL + kill-mid-write durability + migration recovery drill.
4. One EAS preview build + one iOS simulator build (needs accounts/Mac).
5. Router/Reanimated/Gesture Handler + Lingui macro plugin ordering under
   Metro with the router template.

Also carried: plan-doc path adaptation (`apps/clinic` → `apps/desktop`,
`fixtures/` → `apps/core` equivalents, Make targets on merged `main`) is
the first documentation task before T1.2 code moves.

## Phase 2 scaffold verification (2026-12-15, `feature/work`)

`apps/mobile` scaffolded from the spike (Expo Router tabs: Today, Patients
(+ `[id]` profile), Appointments, Pharmacy read-only summary, Settings;
enroll screen with admin-token device registration; SecureStore
bookkeeping; Expo SQLite whole-document persistence; fetch transport
implementing the clinic-core `SyncTransport` port; mobile store wiring the
core clinic reducer + `runSync` with stale-edit settlement).

Verified on this Windows machine (no emulator/device):

- `tsc --noEmit` clean (strict), Jest 3 suites / 9 tests pass
  (transport contract mapping, patient filter/microchip, PatientRow render).
- `expo export --platform android` succeeds with Router + clinic-core +
  Lingui macro + worklets plugin (`.hbc` bundle).
- Install requires `npm install --legacy-peer-deps` (react 19.3.0 pin vs
  transitive react-dom peer patch; also pulls the peers legacy mode skips:
  `jest@^30`, `@react-native/jest-preset`, `test-renderer`,
  `react-native-worklets`, `expo-linking` are now direct deps).

Still NOT VERIFIED (unchanged from Gate G0 list): Hermes Intl/crypto/SQLite
runtime on a device, EAS preview build, iOS simulator build. Phase 3
(clinical writes) should start only after a device/emulator pass or with
those items explicitly accepted as carried risk.

## Phases 3–6 verification (2026-12-15)

Implemented on `feature/work` and verified locally (tsc + Jest + Metro
Android export; no device/emulator available):

- Phase 3 clinical writes: register Patient/Owner, Today check-in/start/
  complete/cancel/no-show, encounter editor (CC/Hx/PE vitals/Assessment/
  TX/RX lines/Plan + discard), barcode MRN/microchip scan, sync-conflict
  banner with collection diffs — all mutations via clinic-core reducers.
- Phase 4 pharmacy: separate store/tenant (envelope adapter round-trip
  tested), product search + derived stock, held-bill drafts offline,
  cash settle/cancel through the reducer gate (`requireSyncAuthority`).
- Phase 5 mobile-local: camera/library capture into document attachments
  with byte-exact SHA-256 `contentHash` (pure-TS SHA-256, standard test
  vectors pass); `vetcare-backup` v1 ZIP export (manifest hash-verified in
  tests) + share sheet. Deferred: T5.2 pharmacy in backup (format change
  across desktop/Rust/mobile) and T5.3 photo-bytes sync endpoints.
- Phase 6: local 1-hour appointment reminders (permission-gated, no-op
  until granted), `runtimeVersion: appVersion` OTA pin, EAS profiles.
  Performance budgets and store submission remain device/account work.
- Totals at this point: desktop unit 237 + component 70 pass (post-merge),
  mobile Jest 18 pass, both typechecks/lints clean, Metro Android export
  succeeds for desktop web build and mobile bundle.
