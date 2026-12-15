# 10 — Phase 2 notes: mobile scaffold, read-only sync (G2)

- Date: 2026-12-15
- **Code complete; device gate items pending** (see G2 below). `apps/mobile`
  is a real Expo Router app (SDK 58) on the Phase 1 core: enrollment gate,
  tab shell, read-only Today/Patients/Appointments, Settings with sync and
  EN/TH, and every platform capability behind `src/platform/` ports. No
  write actions exist anywhere in the app (G2's “no write buttons” holds).

## Toolchain decisions (checked against current Expo docs, Dec 2026)

- **No `babel.config.js`.** The SDK 58 default template ships none, and
  both Metro export and Jest pass without one in this app (verified:
  `expo export --platform android` bundles to Hermes bytecode). Expo's
  Metro transformer bundles `babel-preset-expo` internally; a project
  Babel config returns only when a plugin needs it (Reanimated worklets
  in Phase 3 will reintroduce one, deliberately).
- **Jest 30 + jest-expo 58 + RNTL 14**, per Expo's current unit-testing
  guide (“In SDK 58 and later, jest-expo requires Jest 30”). The Phase 0
  spike ran Jest 29 under npm `--legacy-peer-deps`; the app pins
  `jest@^30.5.2`, `@types/jest@^30`, `@react-native/jest-preset@0.88.2`
  (matching the RN minor — the unpinned preset breaks), `test-renderer`
  (RNTL 14's peer; the deprecated `react-test-renderer` is not used).
  RNTL 14 `render()` is async — tests `await render(...)`.
- **Monorepo Metro**: `metro.config.js` watches the workspace root.
  Hierarchical lookup stays **on** (pnpm's isolated store resolves
  transitives like `whatwg-fetch` from sibling `.pnpm` dirs);
  `@expo/metro-runtime` is a direct dep (Metro resolves it from the
  project root under pnpm). `@parcel/watcher` builds are approved in
  `pnpm-workspace.yaml` (`allowBuilds`) so frozen installs pass — its
  script no-ops when a prebuilt binary exists.
- Known upstream friction, documented not forced: `pnpm peers check`
  reports `@react-native/community-cli-plugin@0.88.2` wanting
  `@react-native/metro-config@0.88.2` while 0.89.0 is installed via
  `@expo/metro-config`. Metro export and Jest both pass; the CLI plugin
  is unused under Expo CLI, and pinning 0.88.2 risks breaking Expo's
  Metro config. Revisit at SDK upgrades.
- Icons: `@expo/vector-icons` (Ionicons) for tab/primitive glyphs — the
  T2.2 delegation in 04 §4.3 resolved to the Expo-maintained set
  (`@solar-icons/react` is web-only). Reachability uses
  `@react-native-community/netinfo`, the T2.3 `network.ts` adapter
  (ADR-0042's “NetInfo-style reachability”). No other deps beyond the
  ADR-0044 approved list were added; Reanimated/Gesture Handler wait for
  their Phase 3 named jobs.

## What landed, per task

- **T2.1 Scaffold**: Expo Router file routes (`app/_layout` enrollment
  gate, `app/enroll`, `app/(tabs)/{index,patients,appointments,pharmacy,settings}`,
  `patients/[id]` stack), strict TS, `eas.json` profiles, design-token RN
  theme (`src/components/theme.ts`, literal colors only — web `var(--x)`
  aliases fall back to their base token). Bundle ids `com.vetclinic.mobile`.
- **T2.2 Primitives** (`src/components/`): `Screen` (scroll or FlatList
  mode), `Field`, `ListRow`, `Sheet` (Modal-based), `SegmentedControl`,
  `EmptyState`, `SyncBanner` — RNTL tests cover each. Native modules are
  lint-banned outside `src/platform/` (mobile `.oxlintrc.json` overrides
  for routes/features/components/store/lib), mirroring web layering.
- **T2.3 Adapters** (`src/platform/`): `sqlite.ts` (clinic_state
  single-row document, WAL, append-only `MOBILE_MIGRATIONS` runner,
  loads through the core fixture guard), `secure-store.ts`
  (TokenStorePort), `files.ts` (PhotoStorePort shell for Phase 5:
  content-hash dedupe, base64 bridge in pure `base64.ts`), `transport.ts`
  (fetch SyncTransport + enrollment registration, desktop-identical
  status mapping, AbortController timeout), `reachability.ts`,
  `reducer-ports.ts` (expo-crypto ids), `composition.ts` (device wiring).
  Pure-TS `sha256.ts` (Hermes has no `crypto.subtle`; expo-crypto hashes
  text, not bytes) with FIPS vectors. Jest layer uses `memory.ts`
  in-memory ports per the roadmap fallback. On-device durability proof
  remains a device gate item (T0.5).
- **T2.4 Enrollment**: `MobileStoreProvider.enroll()` — deviceId minted
  once and persisted with sync meta; admin token trades for a device
  token via `POST /v1/sync/devices`, then only the device token is
  stored (write-then-forget, ADR-0042). Gate copy says “this device”.
- **T2.5 Read-only pull + patients**: provider hydrates from SQLite,
  pulls on open (engine `dirty=false`), persists adopted documents;
  `searchPatients` ports the web predicate exactly (name/MRN/microchip/
  owner substring + full-chip quick-open) with tests; profile shows
  demographics + visit history read-only. Today/Appointments lists are
  read-only tabs.
- **T2.6 EN/TH**: runtime lookup over compiled `contracts/locales`
  catalogs (spike fallback), device-default from `Intl` locale,
  persisted device-locally in the token store; Settings segmented
  toggle. Limitation: mobile-only strings not yet in the web catalog
  fall back to English in Thai until a mobile-string extraction path
  exists (web extract only scans `apps/desktop/src`).

## G2 gate

- [x] No write buttons/paths in mobile UI (grep-verifiable; provider
      dispatches only hydrate/session/sync actions).
- [x] Transport contract proven in Jest (push/pull/register status
      mapping matches desktop, incl. 401-correctable vs 403-revoked);
      engine pull/push/conflict proven against a fake transport (Phase 1).
- [x] Metro Android export bundles the real app (Hermes bytecode).
- [ ] **Pending device/account:** emulator/simulator launch, first pull
      against a live Rust server from a device build, EAS build
      (`eas.json` profiles written; blocked on Expo account per 08),
      Hermes Intl check, SQLite kill-mid-write + SQLCipher verdict
      (T0.5). The Worker half of the original gate is void (08 errata:
      no Worker exists); the Rust server is the sync target.

## CI

New `mobile` path-filter + job in `.github/workflows/ci.yml` running
`make lint-mobile`, `make typecheck-mobile`, `make test-mobile`
(ADR-0038); the aggregates also include mobile, so `make ci` covers it
locally. The `web` filter gained `packages/**` + root lockfile/workspace
paths since its make targets now lint/typecheck/test the packages.
