# 2 — Proposed Architecture Decision Records

Status: **Proposed** (0034–0041). On approval, each section is split into its
own file under `docs/decisions/` with the next free numbers (currently 0034+),
the index in `docs/decisions/README.md` updated in the same change, and the
superseded decision cited. Until then this file is the single record — do not
renumber later; append.

Format follows existing ADRs: Status / Date / Context / Decision /
Alternatives considered / Consequences.

---

## ADR-0034 (proposed) — Mobile platform: Expo companion app, existing shells stay

- Status: proposed · Date: 2026-12-15
- **Context.** Mobile today = Tauri Android WebView (full app) + installable
  PWA. No iOS project. Requirements: touch-first workflows, camera/barcode,
  push/local notifications, secure storage, offline DB, iOS + Android.
- **Decision.** Add `apps/mobile`: an **Expo + React Native** staff companion
  app (Expo Router, Reanimated/Gesture Handler only where a named interaction
  needs them, Expo SQLite/Camera/Image Picker/SecureStore/Notifications).
  Native RN UI; no WebView shell. WebView allowed only for explicitly listed
  web-only surfaces (e.g. printable reports) with a per-surface justification.
  **Tauri desktop, Tauri Android, and the PWA remain supported unchanged**
  during migration. Retiring Tauri Android is a separate later decision
  (roadmap Phase 7 gate) once Expo covers the workflows clinics actually use.
- **Alternatives considered.**
  - *WebView/PWA only:* cheapest, reuses 100% UI — but no real iOS app, weak
    camera/barcode/notification story, desktop patterns (tables, hover,
    1280px assumptions) copied to phones. Rejected as the *only* mobile story.
  - *Tauri mobile for iOS too:* reuses the DOM app on iOS — but inherits the
    same phone-UX limits and Tauri iOS tooling immaturity for this team;
    camera/notifications still need native plugins. Deferred, not chosen.
  - *Fully native (Swift/Kotlin):* best performance, two codebases, zero reuse
    of TS domain/reducers. Rejected on cost for a small team.
  - *Expo (chosen):* one RN codebase for iOS+Android, Managed/Prebuild flow,
    EAS builds, direct reuse of TS domain/reducers/sync. Cost: a second UI
    codebase and Metro/Jest tooling to learn.
- **Consequences.** Three mobile surfaces until the Phase-7 gate — accepted,
  time-boxed, with Tauri Android explicitly “maintenance, no new mobile-only
  features” from Phase 2 on. OTA updates (EAS Update) permitted only within
  the same native runtime; any native module or runtime-version change ships
  through store builds (see §12 of the brief; enforced in roadmap T6.3).

## ADR-0035 (proposed) — Monorepo: keep Make + GitHub Actions; no Nx

- Status: proposed · Date: 2026-12-15. Supersedes the *orchestration* half of
  the “never add a root workspace” rule in `AGENT.md` (see ADR-0036 for the
  package half). Amends no architecture rule.
- **Context.** Repo deliberately has no `nx.json`, no root `package.json`,
  no Cargo workspace. `Makefile` (242 lines) is the cross-language task
  surface; CI is path-filtered jobs keyed to stacks (TS/Rust/Android/Worker/
  sync-e2e). Two Rust crates and a dependency-free Worker already build
  outside any JS task graph.
- **Decision.** **Do not adopt Nx.** Keep Make as root orchestration and
  extend the existing path-filter CI with mobile jobs. Nx’s graph would cover
  only JS packages while Rust, D1/Worker, Tauri Android, and EAS builds —
  the expensive parts — stay outside it, adding a second task system to learn
  and keep honest.
- **Alternatives.** *Nx (rejected):* affected-project caching is real, but CI
  already skips untouched stacks via path filters, and `make ci` mirrors CI
  exactly — a property Nx would put at risk. *Turborepo:* same JS-only limit,
  smaller footprint; unnecessary while Make+CI already works. *Status quo
  (chosen).*
- **Consequences.** Mobile build/test commands must exist as Make targets
  (`make test-mobile`, `make lint-mobile`, …) and CI jobs mirror them, per
  repo discipline. Revisit only if JS package count makes Make unwieldy.

## ADR-0036 (proposed) — Shared packages: extract two, only at the second consumer

- Status: proposed · Date: 2026-12-15. **Supersedes ADR-0002** under its own
  rule (“Extract a workspace package only when a second consumer exists” —
  mobile is that consumer). ADR-0002’s folder layering remains as the *inside*
  of each package.
- **Context.** ADR-0002 rejected the original `packages/domain` etc. plan for
  one app. Today clinic logic is already well-layered (`shared/domain` pure,
  reducers in `app/store`, seams in `shared/api`) but provider effects are
  fused to reducers, and `apps/cloud` already borrows clinic’s toolchain by
  relative path — a smell that a workspace would fix honestly.
- **Decision.** Create **exactly two** shared packages, extracted in Phase 1
  behind unchanged web/desktop behavior:
  1. `packages/clinic-core` — framework-free TS: domain types + fixture
     guards, extracted pure reducers (clinic + pharmacy), pharmacy/billing/
     schedule/format pure helpers, generic sync engine (`runSync`), sync
     transport types + error codes (the “contracts”). No React, no DOM, no
     `localStorage`, no Tauri, no RN imports. Platform needs (persistence,
     photo bytes, token storage, clock, id generation, fingerprint) enter
     only through injected port interfaces.
  2. `packages/design-tokens` — token *values* as typed TS (light/dark),
     generated/consumed by web CSS variables and the RN theme. Parity test
     pins web values to tokens.
  Introduce root `package.json` + `pnpm-workspace.yaml` **in the same change**
  (this is the `AGENT.md` amendment), keep Make as orchestrator (ADR-0035),
  and migrate `apps/cloud`’s borrowed toolchain onto the workspace without
  adding runtime deps to the Worker.
- **Alternatives.** *11 packages as proposed in the brief (rejected):*
  `validation`, `api-client`, `state`, `sync-core`, `data-access`,
  `application`, `ui-web`, `ui-native` would mostly be one-consumer folders
  with package ceremony — validation today is fixture-pinned guards, not Zod
  (ADR-0006 retired Zod); “state” is the reducer pattern, not a library;
  UI differs per platform by definition. Each may be extracted later **when a
  second consumer appears**, per ADR-0002’s rule. *Relative-path imports
  across apps (rejected):* breaks publish/build boundaries and oxlint layering.
- **Consequences.** One behavior-preserving refactor (Phase 1) with the full
  existing suites as the safety net; rollback = revert the extraction commit
  (apps keep working from internal copies). Package count is a budget:
  adding a third needs its own justification in the roadmap, not momentum.

## ADR-0037 (proposed) — Navigation & app structure (mobile)

- Status: proposed · Date: 2026-12-15
- **Context.** No user accounts exist; “login” is device enrollment (admin
  provisions a device token). Clinic Views are Patients / Visits /
  Appointments / Pharmacy / Settings with modal dialogs on desktop.
- **Decision.** **Expo Router** (file-based) in `apps/mobile/app/`:
  - Root stack with an **enrollment gate** (no token → enroll screen; token in
    SecureStore → app). Not a user login; copy must say “this device”.
  - Bottom tabs mirroring clinic vocabulary: **Today** (appointments +
    waiting queue), **Patients**, **Appointments**, **Pharmacy**,
    **Settings** (sync status, device, backup). Visits live under
    Patient → Visit history → encounter (stack push), not a tab.
  - Modal routes for create/edit flows (new Owner/Patient, encounter capture,
    checkout draft). Deep links: `vetcare://patients/<id>`,
    `vetcare://appointments/<id>` (UUIDs; MRN is search text, not a route key).
  - Error boundaries per tab stack; offline/sync banner is app-level (from
    sync session state, §ADR-0039), pull-to-refresh triggers a sync cycle.
- **Alternatives.** *React Navigation by hand:* more boilerplate, same result.
  *Single-screen scroll app:* fails at patient-list scale and deep-linking.
- **Consequences.** Route files own navigation only; all mutations still call
  `clinic-core` use-cases/reducers — routes never write storage directly
  (same rule as web Views).

## ADR-0038 (proposed) — UI strategy: native RN primitives, web stays Base UI

- Status: proposed · Date: 2026-12-15. Extends ADR-0008.
- **Context.** Web primitives are React-DOM + Base UI + Tailwind classes;
  patterns (Modal/DataTable/DatePicker) are DOM-specific. Token *values* are
  shared data.
- **Decision.** Two UI implementations, one token source:
  - Web/desktop: unchanged Base UI primitives + patterns + `index.css`.
  - Mobile: RN primitives in `apps/mobile/src/components/` (`Screen`, `Field`,
    `Sheet`, `ListRow`, `SegmentedControl`, …) styled from
    `packages/design-tokens`; “one shell per shape” applies *within* mobile.
    No attempt to render DOM components on RN, and no RN components in web.
  - Native interactions only with a named job: Gesture Handler swipe actions
    (check-in/complete on Today rows), Reanimated for list-entry/shared
    motion, pull-to-refresh, haptics on destructive/confirm actions, camera +
    barcode scan (SKU/MRN search), bottom sheet for quick actions via RN
    `Modal`-based shell first — a sheet library is added only if the shell
    proves insufficient (avoid-library rule).
- **Alternatives.** *Shared component library rendering both:* no such layer
  exists for Base UI → RN; forcing one would compromise both. *WebView for
  complex screens:* allowed case-by-case (reports/print), never as the shell.
- **Consequences.** Visual parity is token-level (color/type/radius), not
  pixel-level; mobile layouts are designed for touch (44pt targets, thumb
  reach) rather than shrunk desktop tables.

## ADR-0039 (proposed) — Local database & synchronization (mobile joins protocol v1)

- Status: proposed · Date: 2026-12-15. Builds on ADR-0012 (document store),
  ADR-0032 (whole-document sync), ADR-0003 (SQLite), ADR-0031 (ledger).
- **Context.** Mobile needs offline-first storage with zero silent loss for
  medical + money records, multi-device consistency, duplicate-proof retries.
  Both servers already implement whole-document optimistic-concurrency sync
  with device tokens; attachment bytes do not sync; sequences race into
  conflicts by design.
- **Decision.**
  1. **Local persistence mirrors the document model:** Expo SQLite with the
     same tables as desktop (`clinic_state`, `pharmacy_state`, single-row
     JSON, append-only mobile migrations, WAL-equivalent durability settings
     verified by spike). Photo bytes in the app’s files directory
     (Expo FileSystem), metadata in-document with SHA-256 `contentHash`
     (existing dedupe). The document — not per-entity tables — is the
     transaction boundary: one reducer commit = one SQLite upsert.
  2. **Sync protocol v1 unchanged.** Mobile registers as a normal device
     (admin-provisioned token → SecureStore), then speaks the existing
     push/pull/devices contract byte-compatibly to Worker or Rust server.
     `runSync` logic is reused from `clinic-core`; mobile supplies adapters
     (SQLite persistence, SecureStore token/meta, NetInfo-style reachability
     via Expo APIs). Conflict UX (keep mine / use theirs, collection-count
     summary) is reimplemented natively with the same semantics.
  3. **Money/stock finalizing gate reused verbatim:** with sync configured,
     mobile refuses to settle/deduct/refund/dispense/receive unless status is
     `synced`; drafts/held bills allowed offline. With sync off, single-device
     rules apply (as today).
  4. **No silent merges, no last-write-wins** — anywhere. Per-entity policy
     table lives in `01` §1.6 / roadmap Phase 6; future field-level merge for
     non-financial fields requires its own ADR + measured need.
  5. **Photo bytes:** v1 = local capture with explicit “on this device” state;
     bytes-sync (content-addressed upload by hash, both servers, R2/filesystem
     storage) is Phase 5 with its own contract tests. Metadata must not claim
     `storage:'cloud'` until bytes are confirmed uploaded.
- **Alternatives.** *Normalized RN schema + record-level sync (rejected for
  v1):* a second data model + merge rules for every collection, contradicting
  ADR-0032’s “a quantity merge is exactly what must never happen”; revisit only
  if trial measurements (document size/growth) demand it. *WatermelonDB/RxDB/
  PowerSync-style engines (rejected now):* powerful, but they imply the
  record-level model above; adding one before the measured need is premature.
- **Consequences.** Mobile inherits whole-document cost + conflict UX — accepted
  for v1 correctness. Known inherited flaws are documented, not hidden:
  last-request-only idempotency, sequence collisions surfacing as conflicts,
  restore-must-mark-dirty fixed in the mobile implementation (and filed for
  web/desktop parity).

## ADR-0040 (proposed) — State management: reducers + sync session, no new libraries

- Status: proposed · Date: 2026-12-15
- **Context.** Web state = two reducer stores (data + ephemeral session) with
  debounced persistence and a sync engine. There is no server-state fetch
  layer to cache: the document *is* the state, synced whole.
- **Decision.** Mobile uses the **same split**: `clinic-core` reducers own
  data + invariants; a mobile store provider owns session state (sync status,
  enrollment, navigation-adjacent UI state) with `useReducer`/context as on
  web. **No Zustand, no TanStack Query in v1** — there is no HTTP query
  surface for them to manage, and adding both would duplicate the document
  store. Server state (when it later exists: device lists are the only remote
  reads) stays session state fetched through the sync transport.
- **Alternatives.** *Zustand everywhere:* fine library, wrong problem — the
  reducer+audit commit semantics (ADR-0015) are the product’s safety core and
  must stay identical across platforms. *TanStack Query:* solves fetch caching
  VetCare doesn’t have.
- **Consequences.** One mental model across platforms; tests for reducers run
  once in `clinic-core` for all consumers.

## ADR-0041 (proposed) — Native modules & platform adapters boundary

- Status: proposed · Date: 2026-12-15
- **Context.** Brief lists Expo Camera/Image Picker, SecureStore,
  Notifications, SQLite; plus Reanimated/Gesture Handler, Haptics, barcode
  scanning, background sync. iOS background execution is best-effort by OS
  design.
- **Decision.** Platform capabilities sit behind **port interfaces in
  `clinic-core`** (`PersistencePort`, `PhotoStorePort`, `TokenStorePort`,
  `ClockPort`, `IdPort`, `NotifierPort`, `ReachabilityPort`), implemented per
  platform: Tauri/Rust (existing), IndexedDB (existing), Expo (new:
  SQLite, FileSystem, SecureStore, Notifications, Camera, Haptics, network).
  Approved Expo modules for v1: `expo-router`, `expo-sqlite`,
  `expo-secure-store`, `expo-camera`, `expo-image-picker`,
  `expo-notifications`, `expo-file-system`, `expo-haptics`, `expo-linking`,
  plus `react-native-reanimated` + `react-native-gesture-handler` (Expo
  Router peer requirements) used only for the named interactions in
  ADR-0038. **Background sync = opportunistic** (foreground, `online` events,
  OS-permitted background fetch attempt); correctness never depends on it —
  foreground pull on open is the guarantee. Push notifications (APNs/FCM via
  a server registry) are Phase 6; v1 notifications are **local** (appointment
  reminders, sync-conflict alerts) scheduled on-device.
- **Alternatives.** *Direct native imports in feature code:* violates the
  existing oxlint-enforced layering; rejected. *Background-fetch-dependent
  sync:* unreliable on iOS; rejected as a correctness dependency.
- **Consequences.** Every new native dependency needs a named workflow in the
  roadmap task that introduces it; EAS/OTA runtime pinning (ADR-0034) applies
  to all of them.
