# 5 — Implementation roadmap

Phases are sequential gates: do not start a phase until the previous phase’s
acceptance criteria pass. Estimates are order-of-magnitude for one engineer
already familiar with the repo (S ≤ ½ day, M 1–2 days, L 3–5 days), for
planning only. Every task lists Objective / Files / Dependencies / Approach /
Tests / Acceptance / Risks. **This is a plan: no task here is started without
approval of ADR-0037…0044 (`../decisions/`) — the combined proposal doc
(`02-adr-proposed.md`) was removed once the ADRs were filed individually.**

Global constraints inherited from `AGENT.md` (apply to every task): arrow
functions only; mutations only through reducers; invariants in reducers with
`lastRejection` codes; CONTEXT.md vocabulary (Patient not pet, Visit not
consultation); fixture + types + Rust guards change together; `Trans`/`t`
macros for web strings; `make lint` + relevant tests green before handoff.

---

## Phase 0 — Spikes & decision freeze (no product code merges)

| ID | Objective | Files | Deps | Approach | Tests | Acceptance | Risks |
|---|---|---|---|---|---|---|---|
| T0.1 | Freeze decisions: approve/reject ADR-0037…0044 | `docs/multiplatform/02-…` → split to `docs/decisions/0037…` on approval | — | Review meeting; record outcome in each ADR (accepted/amended) | — | ADRs filed in `docs/decisions/` + index updated, or plan revised | Proceeding on unapproved assumptions |
| T0.2 | Expo tooling spike: Metro + TS strict + Jest/RNTL + EAS build profiles on a throwaway branch | Scratch app outside repo (temp dir) | T0.1 | Smallest Expo app: 2 routes, 1 RNTL test, 1 EAS build (Android) + iOS simulator run if Mac available | RNTL smoke passes; typecheck strict | Report: versions pinned, commands recorded, blockers listed | Jest-expo vs Vitest conventions differ; keep mobile tests Jest-only, `clinic-core` tests Vitest (shared) |
| T0.3 | i18n + Intl spike: Lingui macros under Metro; Hermes `Intl` date/number/plural; TH catalog load | Scratch branch reusing clinic catalogs | T0.2 | Try `@lingui/react` + babel plugin config for Metro; fallback: runtime-only `t` with committed compiled catalogs | TH string renders; plural + date formats checked on device/sim | Go/no-go recorded; if macros fail, fallback design chosen before T2.2 | Lingui macro transform is Vite/Babel-web oriented — main portability unknown |
| T0.4 | Crypto/id spike: UUID + SHA-256 on Hermes (`expo-crypto`?) | Scratch | T0.2 | Generate IDs, fingerprint a fixture document, compare with web FNV/SHA behavior | Known-vector test | Port requirements for `IdPort`/fingerprint written (ADR-0044) | FNV fingerprint parity must be bit-exact for idempotent retries |
| T0.5 | Expo SQLite spike: WAL/durability, migration runner, transaction per upsert; SQLCipher availability check | Scratch | T0.2 | Prototype `clinic_state` table + append-only migration list mirroring `db.rs` discipline | Kill-mid-write test (process death during upsert) | Durability verdict + encryption verdict recorded (encrypt-or-defer ADR input) | SQLCipher may be unavailable/paid — deferring encryption is a stated risk acceptance, not silence |
| T0.6 | Store the customer booking-site mockup decision linkage | `docs/design-system/mockups/booking-site.html` (exists) | — | Note: customer website (separate earlier work) is **out of scope** here; mobile plan must not conflate customer booking with staff companion | — | Scope boundary recorded in Phase-2 brief | Scope creep from adjacent feature |

Gate G0: ADRs accepted + T0.2–T0.5 verdicts written as short spike notes in
`docs/multiplatform/`. Unknowns that remain unknown block their phase, not
the whole plan.

## Phase 1 — Extract shared core (behavior-preserving)

Goal: mobile can consume domain/reducers/sync without touching web behavior.
Rollback at every step = revert extraction commits; apps keep working.

| ID | Objective | Files | Deps | Approach | Tests | Acceptance | Risks |
|---|---|---|---|---|---|---|---|
| T1.1 | Split pure reducers from provider effects in both stores | `apps/clinic/src/app/store/store.tsx`, `pharmacy-store.tsx` → new pure modules beside them | G0 | Move reducer + action types + `commit`/`reject` core to framework-free modules; providers keep debounce/polling/localStorage wiring calling them | Existing store/sync/pharmacy suites unchanged green | `make test-ts` + `make typecheck` green; zero behavior diff in reducer tests | Hidden effect coupling (save timers reading session) — suites are the net |
| T1.2 | Create workspace + `packages/clinic-core` (domain, reducers, sync engine/transport types, ports, guards) | Root `package.json`, `pnpm-workspace.yaml`; `packages/clinic-core/`; clinic imports repointed | T1.1, ADR-0039 | Move code (git history via rename where possible); `apps/clinic/src/shared/domain` re-exports during transition; ports: `PersistencePort`, `PhotoStorePort`, `TokenStorePort`, `ClockPort`, `IdPort`, `FingerprintPort`, `ReachabilityPort` | All existing suites + new port-contract unit tests with in-memory fake adapters | Web + desktop (CI Rust unchanged) green; `clinic-core` has zero forbidden imports (lint rule) | Import churn breaking oxlint layering — keep aliases `@/` working |
| T1.3 | Extract `packages/design-tokens`; generate clinic CSS vars from tokens | `packages/design-tokens/`, `apps/clinic/src/shared/styles/index.css` | T1.2 | Token values single-sourced in TS; CSS `:root`/`.dark` values generated or hand-synced behind a parity test (choose generation if tooling stays dependency-free) | Parity test (tokens == CSS vars); screenshot baselines unchanged (local-only check) | Visual diff = 0 on web; token change requires editing one place | 4,280-line CSS surgery — parity test first, then migrate values in small commits |
| T1.4 | Fix living-doc drift found in assessment (architecture/data-model pharmacy separation, types.ts header, Hono wording, version-skew note) | `docs/architecture.md`, `docs/data-model.md`, ADR-0033 errata note (new ADR only if decision changes — wording fixes can ride the extraction PR with reviewer note) | T1.2 | Update docs to match code in same change as extraction (repo discipline) | Docs review; no code test | Drift list in `01` §1.7 closed or each item explicitly deferred with reason | Churning docs reviewers don’t want — keep edits factual/minimal |
| T1.5 | Migrate `apps/cloud` onto workspace toolchain (no runtime deps added) | `apps/cloud/package.json`, tsconfigs, `Makefile` lint-worker/test-worker | T1.2 | Replace relative-path borrowing with workspace deps (dev-only); Worker bundle stays dependency-free | `make lint-worker test-worker test-sync-e2e-worker` green | Cloud builds/tests with no `../clinic/node_modules` paths | Wrangler bundling must not pull workspace runtime code — verify bundle contents |

Gate G1: `make ci` fully green; no user-visible behavior change; extraction
revertible.

## Phase 2 — Mobile scaffold, read-only sync (no writes)

Goal: a phone can enroll, pull both documents, and browse Patients offline.
Zero mutation paths in mobile UI yet.

| ID | Objective | Files | Deps | Approach | Tests | Acceptance | Risks |
|---|---|---|---|---|---|---|---|
| T2.1 | Scaffold `apps/mobile` (Expo Router, strict TS, theme shell) | `apps/mobile/app.json eas.json tsconfig.json`, root layout, tabs skeleton | G0, G1 | Tabs per ADR-0040 (Today/Patients/Appointments/Pharmacy/Settings as placeholders), enrollment gate route, design-token RN theme | RNTL smoke (gate redirects to enroll); typecheck; lint | Android emulator + iOS sim launch; dark/light from tokens | Expo version churn — pin SDK version in spike T0.2 and stay |
| T2.2 | Native primitive set v1 | `apps/mobile/src/components/` | T2.1 | `Screen`, `Field`/`TextInput` wrappers, `ListRow`, `Sheet` (Modal-based), `SegmentedControl`, `EmptyState`, sync banner | RNTL component tests for each | Primitives cover Phase-2 screens; no screen hand-rolls styles | Icon approach decision (see 04 §4.3) lands here |
| T2.3 | Platform adapters: SQLite persistence, SecureStore token/meta, FileSystem photo store shell | `apps/mobile/src/platform/sqlite.ts secure-store.ts files.ts network.ts`, migration runner | T0.5, T2.1 | Implement `clinic-core` ports; migrations append-only list; token/meta never in SQLite | Adapter integration tests on device/simulator (Jest + in-memory SQLite fallback for CI unit layer) | Doc round-trip survives app restart; token only in SecureStore | Expo SQLite async API shapes differ from Rust — port contract tests guard semantics |
| T2.4 | Enrollment + device registration flow | `app/enroll.tsx`, platform token port, sync transport | T2.3 | Admin token entered once (or QR/manual paste — same fields as web sync panel), register device via existing endpoint, store device token in SecureStore; copy says “device”, not user login | Worker/Rust contract tests against dev servers (reuse live harness shape) | Phone appears in server device list; revoke on server → phone shows revoked state, local data intact | Admin token handling on mobile must be write-then-forget (replace with device token immediately, as web does) |
| T2.5 | Read-only pull + Patient browser (list, search incl. microchip partial/full behavior parity, profile read) | `app/(tabs)/patients`, `app/patients/[id].tsx`, `src/features/patients` | T2.3, T2.4 | Mobile store hydrates from SQLite, pulls via `runSync` (discovery/adopt rules ADR-0042), lists with on-device search (name/MRN/owner/phone/microchip — reuse core predicate, incl. full-chip quick-open from web feature) | RNTL flows; core predicate tests shared; sync-live test vs Worker dev server | Offline browse after first pull; empty-phone-first-join adopts server clinic; foreign-clinic refusal matches web | Whole-doc parse cost on low-end Android — measure in T6.4 budget, fixture sizes from 06 |
| T2.6 | EN/TH language toggle (device-local, persisted) | `src/store`, locale wiring from T0.3 verdict | T0.3, T2.1 | Lingui runtime per spike outcome; default from OS locale (`th` prefix → th) matching web `vet.locale` semantics (own key) | Catalog completeness check in CI (same strict compile as web) | Both languages render on all Phase-2 screens; untranslated falls back to EN | T0.3 no-go forces fallback design — gate, don’t improvise |

Gate G2: read-only mobile proven against **both** servers (Worker dev server
+ Rust binary) in CI harness; no write buttons exist.

## Phase 3 — Mobile clinical writes (clinic document)

Goal: staff can do the core workflow on mobile: Today board → check-in →
start encounter → capture Visit → complete. All mutations via `clinic-core`
reducers; sync/conflict behavior identical to web.

| ID | Objective | Files | Deps | Approach | Tests | Acceptance | Risks |
|---|---|---|---|---|---|---|---|
| T3.1 | Owner/Patient create + edit (reducer actions; MRN minting rules inherited) | `app/patients/new.tsx`, profile edit | T2.5 | Forms over core use-cases; rejection codes surfaced via banner (ADR-0015 parity) | RNTL form flows; reducer tests already in core | Create offline → persists → syncs; duplicate microchip edit rules match web | Concurrent MRN collision surfaces as doc conflict (accepted, §1.6.3) — UI copy must explain, not hide |
| T3.2 | Today: appointments + waiting queue + walk-in + check-in/status + haptics | `app/(tabs)/index.tsx`, `app/(tabs)/appointments`, swipe actions | T2.2, T3.1 | Day board from core schedule helpers; swipe = Gesture Handler actions (check-in, start, complete); clash = warning sheet (ADR-0013, never block) | RNTL + gesture-action tests; schedule tests shared | Walk-in offline works; conflict warning parity with web | Gesture vs scroll conflicts — test on real-ish lists (06 fixtures) |
| T3.3 | Encounter capture: CC/Hx/PE/Assessment/TX/RX/Plan editors, autosave, discard | `app/visits/[id]/encounter.tsx`, section components | T3.2 | `visitPatch` semantics incl. no-audit-per-keystroke exception; debounced SQLite save + `pagehide`-equivalent flush on background; discard returns linked appointment to queue (core rule) | Kill-app-mid-edit reliability test (06 R-2); RNTL section flows | Typed text survives kill + restart; discard parity | Background-flush timing on iOS — design save-on-change debounce ≤ web’s 400ms behavior class |
| T3.4 | Barcode scan → patient lookup (MRN/label) | `src/platform/camera.ts`, search screen action | T2.5 | Expo Camera barcode mode; scanned value feeds same search predicate (full-value quick-open) | Manual device test script + unit test for value routing | Scan opens correct patient; denied-permission path degrades to typing | Camera permission UX varies Android/iOS — keep manual entry always available |
| T3.5 | Sync write path + conflict UX parity (keep mine/use theirs, counts summary, Try again) + restore-marks-dirty fix | Mobile store sync wiring; web/desktop parity fix for restore-dirty (small, tested) | T3.1–T3.3 | Reuse `runSync`; native conflict sheet mirrors web banner semantics; fix noted bug on all platforms in same phase with regression tests | Live e2e: two clients (mobile-simulated core client + web client) conflict both ways (06 S-4) | Conflict never loses data silently; resolution recorded; restored doc pushes correctly | Conflict UX is the trust center — copy review required |

Gate G3: core clinical workflow end-to-end offline→sync→conflict on both
servers; reliability tests R-1…R-4 (06) green.

## Phase 4 — Mobile pharmacy (drafts first, finalizing gated)

Goal: inventory visibility + POS drafts on mobile; stock/money finalizing
only under the existing sync-authority gate.

| ID | Objective | Files | Deps | Approach | Tests | Acceptance | Risks |
|---|---|---|---|---|---|---|---|
| T4.1 | Pharmacy read: products/batches/expiry, stock levels (derived), search by name/SKU/barcode | `app/(tabs)/pharmacy`, product screens | T2.5 (pharmacy tenant pull) | Separate pharmacy store instance (own SQLite doc, own device registration — mirror web’s separate keys/tenant) | Ledger derivation tests shared from core | Offline stock view matches web for same doc version | Two tenants/two tokens on one phone — enrollment UI must keep them straight (mirror web) |
| T4.2 | POS draft flow: cart, hold bills, prescription-required guard, discounts | `app/pharmacy/checkout` | T4.1 | `prepareSale` core logic reused; held = open Sale, allocates nothing | RNTL cart flows; core sale tests | Drafts persist offline across restart; payment entry blocked per gate below | FEFO allocation must be core-only (no RN reimplementation) |
| T4.3 | Finalizing gate: settle/refund/dispense/receive refused unless synced (or sync off) | Mobile store + core gate reuse | T4.2 | Port `requireSyncAuthority` semantics; UI explains “connect/sync to finish sale” with last-synced time | Gate matrix tests (06 §S-7): offline/conflict/revoked/never-synced | No stock/money finalizes unsynced when sync configured — test-proven | Staff friction if server flaky — honest status UI is the mitigation, not gate removal |
| T4.4 | Receive stock + adjustments (reason-required) on mobile | Purchasing/adjust screens | T4.3 | Core actions; invoice-uniqueness + batch-expiry conflicts surface as rejections | Core tests shared; RNTL flow | Duplicate invoice/lot-expiry conflicts match web codes | Weighted-average cost recompute is core — don’t fork |

Gate G4: pharmacy money/stock safety proven by gate matrix + duplicate-
payment/dispense simulations (06 R-5).

## Phase 5 — Attachments & backup on mobile

| ID | Objective | Files | Deps | Approach | Tests | Acceptance | Risks |
|---|---|---|---|---|---|---|---|
| T5.1 | Photo capture/attach (camera + picker), downscale, content-hash dedupe, local gallery | `src/platform/camera.ts files.ts`, FilesPanel-equivalent screen | T3.3 | Reuse metadata shape + validation; bytes via FileSystem port; UI states “on this device” until T5.3 | Dedupe + orphan-byte tests; size-limit parity (5 MiB web rule → core) | Capture offline; duplicate photo rejected with code; no orphan growth path (store bytes only after validation — fix web’s store-then-dispatch ordering in core for mobile) | Storage growth on phones — downscale parity + status surfacing |
| T5.2 | **Cross-platform safety:** add pharmacy document to backup/restore/snapshots (web+desktop+mobile) | `shared/api/backup.ts`, Rust `backup.rs`, settings UI | — (independent of mobile; do before/with T5.1) | Extend backup v1 container (new entry kinds, version-gated inspect) or v2 format with backward-compatible restore; snapshots include pharmacy | Backup fixture round-trips both docs; truncated/tampered refusal tests | Pharmacy survives device loss via file alone | Format change is delicate — restore-old-backup compatibility tests mandatory |
| T5.3 | Attachment **bytes sync** design + implementation (both servers) | New endpoints both servers; Worker storage (R2 decision), Rust filesystem; client upload queue in core | ADR addendum required before coding | Content-addressed by `contentHash`: `PUT/GET /v1/attachments/<hash>` (auth scoped like sync), resumable-ish chunking only if measured needed; metadata `storage:'cloud'` set only after confirmed upload; download on pull-missing | Contract tests both servers (extend live harness); kill-mid-upload resume-by-retry test | Photo taken on phone visible on clinic PC after sync, and vice versa; duplicate upload = no-op | Biggest new-protocol risk in plan — spike storage/cost on Worker first (T5.3a spike inside task) |
| T5.4 | Mobile backup/restore (clinic + pharmacy after T5.2) via share sheet/file picker | Platform files adapter, Settings → Data | T5.2 | Same verified-before-replace rules as web (hashes, guard, rollback copy where platform allows); restore marks sync-dirty (T3.5 fix) | Round-trip vs desktop-produced fixture | Phone backup restores on desktop and vice versa (clinic doc + photos; pharmacy per T5.2) | Android scoped-storage/share flows differ — device-test matrix required |

Gate G5: bytes-sync contract green on both servers; backup compatibility
matrix green. If T5.3 spike fails (cost/limits), ship T5.1/T5.4 with honest
“device-local photos” labeling and defer bytes sync — never fake it.

## Phase 6 — Notifications, hardening, release plumbing

| ID | Objective | Files | Deps | Approach | Tests | Acceptance | Risks |
|---|---|---|---|---|---|---|---|
| T6.1 | Local notifications: appointment reminder (1h before, from synced doc), sync-conflict alert | `src/platform/notifications.ts` | T3.2 | `expo-notifications` local triggers scheduled from store state; cancel/reschedule on change; permission-ask at first scheduling | Scheduling unit tests; manual device script | Reminder fires with correct patient/time after data change | OS kills scheduled notifications if app data wiped — acceptable, local-only promise |
| T6.2 | Background sync opportunistic pass | Mobile store, network port | T2.4 | Foreground + reachability + OS background fetch best-effort (ADR-0044); no correctness claims | Airplane-mode toggle script (06 R-1) | Sync completes on foreground return 100%; background success measured, not promised | iOS limits — already designed around |
| T6.3 | EAS builds + OTA policy + versioning | `eas.json`, release docs, CI jobs | T2.1 | Channels: development/preview/production; OTA only same `runtimeVersion`; native changes → store builds; version source: mobile reads workspace version at build, no hand-skew (fix §1.2 skew for mobile at least) | Dry-run builds; OTA compat check in CI (runtime mismatch refuses) | Preview build installs on test devices; OTA JS-only update proven | Expo OTA + sync contract changes must ship together — release checklist item |
| T6.4 | Performance pass vs budgets (06 §5) | Fixture generator (1k/10k patients), profiling tasks | T3.5 | Release-build measurements on mid Android + representative iPhone; optimize list virtualization/search/doc-parse if over budget | Benchmark script + recorded results (no invented numbers — publish measured) | Budgets in 06 met or explicitly re-baselined with reasons | Whole-doc parse on huge docs may force Phase-7 record-sync discussion early |
| T6.5 | Security hardening review: token lifecycle, device revoke UX, local-encryption verdict application, PDPA checklist for hosted tier | Settings/device screens, docs | T0.5 | Apply T0.5 verdict; revoke = wipe token + optional local wipe with confirm; audit trail untouched by design | Revoke/lockout script; review checklist sign-off | Lost-phone drill: revoke → phone data unreachable via sync; local-encryption decision recorded either way | No token expiry exists — record as accepted risk + future ADR, don’t bolt on half-auth |

Gate G6: release candidate for store submission (internal track first).

## Phase 7 — Re-evaluate (decisions, not automatic work)

| ID | Objective | Approach | Trigger |
|---|---|---|---|
| T7.1 | Retire or keep Tauri Android? | Compare real usage (which mobile surface clinics open) + maintenance cost; ADR either way. Default: keep until Expo proven as daily driver ≥1 trial clinic-week | Trial feedback |
| T7.2 | Record-level sync v2? | Only if measured doc sizes/growth (B3 data) breach budgets: design per-record clocks/tombstones/merge rules per entity (financial entities stay optimistic-concurrency), both-servers contract v2, migration path for existing docs | Measurements, not vibes |
| T7.3 | Remote push (APNs/FCM registry on servers) | Only if local notifications + foreground sync prove insufficient for reminders/conflict alerts clinics actually miss | Field evidence |
| T7.4 | User accounts/RBAC | Reserved vocabulary (`StaffUser`) returns only with cloud-tier trial success (PLAN.md), with new ADR; device tokens remain the machine credential underneath | Product gate, unchanged |

## Sequencing summary

```text
Phase 0 spikes ──► Phase 1 extraction ──► Phase 2 read-only mobile
   └─► (T5.2 pharmacy backup can slot beside Phase 3–4, before Phase 5)
Phase 3 clinical writes ──► Phase 4 pharmacy ──► Phase 5 photos/backup
Phase 6 hardening/release ──► Phase 7 re-evaluation gates
```

Existing web/desktop ship throughout: every phase ends with `make ci` green
and no behavior change to them except the deliberate, test-pinned fixes
(T3.5 restore-dirty, T5.2 pharmacy backup, T5.1 byte-ordering in core).

## Appendix — new mobile dependencies (from former `04-dependency-map.md`)

| Package | Introduced in | Named job |
|---|---|---|
| `expo`, `expo-router` | T2.1 | App runtime + file navigation (ADR-0040) |
| `react-native-reanimated`, `react-native-gesture-handler` | T2.1 | Router peers; only for ADR-0041 interactions |
| `expo-sqlite` | T2.3 | Document persistence port (ADR-0042) |
| `expo-secure-store` | T2.3 | Device-token port (never SQLite/plaintext) |
| `expo-file-system` | T2.3 | Photo bytes port |
| `expo-camera` | T3.4 (scan) / T5.1 (capture) | Barcode SKU/MRN scan; visit photos |
| `expo-image-picker` | T5.1 | Photo/document attach from library |
| `expo-notifications` | T6.1 | Local reminders (appointment 1h, sync conflict) |
| `expo-haptics` | T3.2 | Confirm/destructive feedback on Today board |
| `expo-linking`, `expo-constants` | T2.1 | Deep links, runtime version pinning |
| `expo-crypto` (if spike requires) | T0.4 | UUID/SHA-256 ports on Hermes |

No other native dependencies in v1. Anything else needs a roadmap-task
justification (ADR-0044) — in particular no bottom-sheet, database-engine, or
state/query libraries (ADR-0043).
