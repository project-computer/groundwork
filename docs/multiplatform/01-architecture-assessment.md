# 1 — Architecture assessment

Status: findings from read-only investigation, 2026-12-15. File paths are the
evidence; where living docs disagree with code, code wins and the drift is
listed in §7.

## 1.1 Brief assumptions vs repository reality

| Assumed in brief | Reality in repo | Evidence |
|---|---|---|
| Go backend | **No Go at all.** Zero `.go` files. Backends are Rust (Tauri shell, Axum sync server) and TypeScript (Cloudflare Worker). Go was deleted in the P0 reset. | `AGENT.md:7-10`, `docs/HISTORY.md` (server/sidecar deleted, Go LOC 20,863 → 0) |
| PostgreSQL (primary) | Optional alternate store of the Rust sync server only (`SYNC_DATABASE_URL` → `tokio-postgres`). Defaults: SQLite locally and in the sync server, Cloudflare D1 hosted. CI tests Postgres 17 because that store must not rot. | `apps/sync-server/src/main.rs`, `store.rs`, `.github/workflows/ci.yml` rust job |
| pnpm workspace | **Deliberately absent.** pnpm exists only inside `apps/clinic` (single importer lockfile). `apps/cloud` borrows clinic’s `node_modules` via relative paths and has zero deps. Root has no `package.json`; `AGENT.md:114-116` says never add one. | `apps/clinic/pnpm-lock.yaml`, `Makefile:191-194`, `apps/cloud/src/env.ts` |
| Nx | **Absent.** No `nx.json`, no project graph. Orchestration = GNU Make (root) + path-filtered GitHub Actions jobs. | `Makefile`, `.github/workflows/ci.yml` |
| Existing mobile = none | **Two mobile surfaces already exist:** Tauri Android (generated, gitignored `gen/android`, CI debug APK, release APK in `release.yml`) and an installable PWA with custom service worker. No iOS project (icons only). No Expo/React Native anywhere. | `Makefile` android targets, `apps/clinic/pwa.config.ts`, `src/shared/lib/platform/index.ts` |
| Pharmacy in clinic document | **Pharmacy is a separate document + sync tenant** since commit `efef973`. `docs/architecture.md` / `docs/data-model.md` still describe it as inside `clinic_state` — stale (§7). | `src/app/store/pharmacy-store.tsx:61-66`, migration `0007_pharmacy_state.sql` |
| “Hono” Worker | Code is dependency-free hand-rolled fetch routing; ADR-0033 text says Hono. | `apps/cloud/package.json` (“Hono-free”) |

**Consequence:** any plan that starts from “Go + Postgres + Nx + pnpm
workspace” would be planning for a different repository. The plan below keeps
Make/GitHub-Actions orchestration and treats a pnpm workspace as a deliberate,
ADR-gated change (§3, ADR-0035), not a default.

## 1.2 What exists today

### Apps

| App | Stack | Role |
|---|---|---|
| `apps/clinic` | React 19 + TS + Vite 8 + Tailwind v4 + Base UI primitives, Tauri 2 shell (Rust SQLite + photo files), PWA build (IndexedDB) | The product. Five Views: Patients, Visits, Appointments, Pharmacy, Settings (`src/app/store/store.tsx:44`) |
| `apps/cloud` | Cloudflare Worker, zero deps, D1, hand-written types | Hosted tier (ADR-0033): serves the SPA + sync API on one origin. **Not yet deployable as committed** — `wrangler.toml` still has `database_id = "REPLACE_WITH_D1_DATABASE_ID"` |
| `apps/sync-server` | Rust Axum + Tokio, SQLite default / PostgreSQL optional | Self-hosted authoritative sync server. Same HTTP contract as the Worker |

### Data model — two whole documents, never mixed

- **Clinic document** (`ClinicState`, `src/shared/domain/types.ts:178`):
  `clinic` identity + `owners, patients, appointments, visits, attachments,
  audit`. Attachment *metadata* only; bytes beside the document.
- **Pharmacy document** (`PharmacyState`,
  `src/shared/domain/pharmacy-document.ts`): customers (type only, no UI),
  prescriptions, products, suppliers, purchases, batches, stockMovements,
  dispensings, sales, refunds, audit. Synced as its own tenant inside a
  clinic-shaped envelope (`pharmacy-store.tsx:67-95`) so both servers store it
  unchanged.
- Shape has one home per document: `fixtures/clinic-document.json` /
  `fixtures/pharmacy-document.json`. TS guards, Rust `validate_state`, and both
  servers’ validators derive collection lists from these fixtures; tests pin
  them. **Any new collection must land in fixture + `types.ts` + Rust in one
  change or CI fails** (`AGENT.md` rule 6).
- Local stores: SQLite single-row JSON (`clinic_state`, `pharmacy_state`,
  WAL + `synchronous=FULL`, migrations 0001–0007 append-only, corrupt DB moved
  aside never deleted) on Tauri; IndexedDB on web (one-time localStorage
  migration). No normalized tables survive.

### State & business rules

- **One-directional layering**, enforced by oxlint `no-restricted-imports`:
  UI → `src/app/store/*` (reducer) → `src/shared/api/*` seams → platform
  adapters. UI never imports Tauri/persistence/platform; store never imports
  transports.
- **All mutations go through the reducer.** `commit()` writes record + audit
  event + `syncDirty` in one transition. Refusals return
  `session.lastRejection` with a stable code (ADR-0015), never a silent guard.
  Invariants live in the reducer: MRN sequencing (max-per-year + 1), visit
  lifecycle, appointment start/discard rules, attachment content-hash dedupe,
  pharmacy ledger rules (stock = Σ movements, FEFO allocation, expiry by
  month, exact-payment, single-billing, full-refund-restock-only).
- **Pharmacy money/stock finalizing is already gated:**
  `requireSyncAuthority()` refuses `saleSettle`, `saleRefund`,
  `dispensePrescription`, `purchaseReceive`, `stockAdjust` when sync is
  configured but not `synced`. Drafts (held bills) work offline. This gate is
  the template mobile must reuse verbatim (ADR-0039).
- Encounter edits (`visitPatch`) are the documented exception: no per-keystroke
  audit, but version bump + dirty marking still happen.
- No user accounts, passwords, sessions, staff directory, or RBAC anywhere.
  `vetName` / `prescriberName` are free text. The only credential is the
  **sync-device token** (admin `SYNC_TOKEN` provisions device tokens, stored
  hashed server-side, scoped to clinic+device, revocable). Tokens live in
  plaintext `localStorage` on web/desktop today.

### Sync (ADR-0032, implemented twice + client)

- Whole-document push/pull: `POST /v1/sync/push`, `GET /v1/sync/pull`,
  device register/list/revoke. Byte-compatible between Worker (D1, chunked
  under 2 MB rows, 32 MiB cap, revisions trimmed to 50) and Rust server
  (SQLite/Postgres, 64 MiB cap, revisions **untrimmed** — divergence, §7).
- Optimistic concurrency: push succeeds iff `baseVersion` equals the server
  version last seen; otherwise `409 version_conflict` → explicit user choice
  (keep this device / use the other device). **Nothing is ever merged.**
- Idempotent retries: `requestId` = FNV-1a fingerprint of the document
  content. Server dedupes only the **last** requestId per tenant and checks it
  *before* `baseVersion`. Correct-but-conflicting after interleaved pushes;
  client ignores the `duplicate` flag. Known limitation, carried into §5.
- Device bookkeeping (deviceId, serverVersion, dirty) lives outside the
  document in `localStorage`; corrupt meta mints a fresh deviceId.
- **Attachment bytes never sync.** A pulled `local-file`/`local-idb`
  attachment renders missing on a device without the bytes. `storage:'cloud'`
  exists but is never populated by sync. Backup ZIP is the only byte transfer.

### UI, tokens, i18n

- Primitives (`src/shared/ui/`): 8 shadcn-style files; 6 use Base UI
  (`@base-ui/react`) — button, input, select, tabs, switch, badge. Card/label
  are plain elements. **Modal, DataTable, DatePicker are hand-rolled DOM**
  (focus traps, `createPortal(document.body)`, `getBoundingClientRect`).
- Styles: one 4,280-line `src/shared/styles/index.css`; Tailwind v4 CSS-first
  (`@theme inline` maps `var(--…)` tokens to utilities). Token *values* are
  canonical shadcn names + role tokens, light/dark. CSS is the source of truth;
  `docs/design-system/design-tokens.md` has drifted slightly.
- Icons `@solar-icons/react`; font LINE Seed Sans TH self-hosted woff2.
- i18n: Lingui 6, EN source + TH catalogs (844 msgids each), compiled `mjs`
  committed, lazy-loaded TH. Macros require the Vite/Babel transform — on
  React Native this needs a spike (Metro + lingui babel plugin), it is not
  drop-in (roadmap T0.3).
- Responsive CSS breakpoints at ≤900/600/380px, safe-area insets, coarse-pointer
  input sizing — the same DOM already serves phone browsers/PWA/Tauri Android.

### Tests & CI today

- TypeScript: Vitest **unit** (jsdom) + **browser** (real Chromium) projects;
  17 component tests, 7 screenshot files (16 baselines, **local-only**,
  pixel-exact to dev-machine fonts, excluded from CI); coverage thresholds are
  floors just under current (45/31/28/47).
- Playwright page tests + PWA offline e2e (Desktop Chrome only; **no mobile
  device emulation anywhere**).
- Rust: `cargo test` both crates; Postgres store tests run only with
  `TEST_DATABASE_URL` (CI provides Postgres 17 service).
- Live sync e2e: the clinic’s real sync client against a real Rust server
  (`make test-sync-e2e`) and against the Worker dev server
  (`make test-sync-e2e-worker`) — the drift-catcher between the two server
  implementations. **This harness is the model for mobile sync tests.**
- CI: path-filtered jobs (TS checks/build/test/pages, sync-e2e, worker, Rust,
  Android debug APK). `pull_request` triggers deliberately off. Screenshot
  tests excluded. No deploy automation for Worker/sync-server.
- Release: `release.yml` builds unsigned desktop bundles for 6 targets +
  aarch64 Android APK on `v*` tags. Version fields are **skewed by hand**:
  `package.json` 0.0.0 (inert), `tauri.conf.json` + Cargo 0.3.0,
  `CHANGELOG.txt` 0.3.1, cloud/sync-server 0.1.0.

## 1.3 Reusable for mobile (with evidence)

| Asset | Reuse verdict |
|---|---|
| Domain types + fixture guards (`shared/domain/`, `fixtures/`) | **Reuse.** Pure TS, no DOM/Tauri imports (oxlint-enforced). The multiplatform core. |
| Reducers + invariants (`store.tsx`, `pharmacy-store.tsx` reducer halves) | **Reuse after extraction.** Provider effects (debounce, localStorage meta, polling) must be split from pure reducers first. |
| Pharmacy ledger math (`domain/pharmacy.ts`, `billing.ts`) | **Reuse.** Pure functions (`stockLedger`, FEFO `allocateFromLedger`), already shared between reducer and POS screen. |
| Schedule/layout (`shared/lib/schedule.ts`), format helpers | **Reuse,** after a DOM-dependency audit per helper (dates/`Intl` are fine on Hermes with polyfill checks — spike). |
| Sync engine (`app/store/sync.ts` generic `runSync`) | **Reuse.** Already generic over a `SyncAdapter<T>`; clinic + pharmacy (envelope) are two adapters today, mobile is a third. |
| Sync transport (`shared/api/sync.ts`) | **Reuse with injection.** `fetch` is portable; token source and device-meta storage must become injected ports (SecureStore/SQLite on mobile). |
| Token *values* (`index.css` `:root`/`.dark`, `design-tokens.md`) | **Reuse as data.** Values port; CSS implementation does not. |
| i18n catalogs (PO + compiled mjs) | **Reuse catalogs;** runtime/transform on Metro needs spike T0.3. |
| Backup format (`vetcare-backup` v1) | **Reuse format later;** adapters (Rust zip / fflate) need RN equivalents. Note: backup covers clinic doc only (§7). |
| Servers (Worker + Rust) | **Reuse unchanged for v1.** Mobile is a third client of protocol v1. |

## 1.4 Not reusable — must be rewritten or replaced on mobile

| Asset | Why not |
|---|---|
| Base UI primitives, `Modal`, `DataTable`, `DatePicker`, all feature Views | React-DOM only (`createPortal(document.body)`, focus traps, CSS grid templates). Native UI is new code per ADR-0008’s “one shell per shape” intent, re-expressed in RN primitives. |
| `index.css` (4,280 lines) | Web CSS (container queries, `100dvh`, unlayered cascade tricks). Only token values carry over. |
| Persistence adapters (`persistence.ts`, `photos.ts`, `backup.ts` Tauri/IDB branches) | `invoke()`/IndexedDB specific. Mobile needs Expo SQLite + FileSystem adapters behind the same interfaces. |
| PWA/service-worker/tab-lease/theme modules | Browser-shell concepts; RN equivalents are Expo Notifications, SecureStore, system color scheme. |
| Lingui Vite plugin wiring | Build-time macro transform differs under Metro (spike). |
| Tauri Android project (`gen/android`) | Generated, gitignored, WebView-based. Kept for transition, **not** the Expo app. |

## 1.5 Platform-specific dependency inventory (summary)

Full table in [`04-dependency-map.md`](04-dependency-map.md) §3. Headlines:
platform-free = domain, reducers (post-extraction), ledger/billing math,
schedule, sync engine. Browser-only = everything in `shared/ui`, styles,
PWA/theme/tab-lease, IndexedDB adapters. Tauri-only = `invoke()` adapters +
all of `src-tauri`. Mobile-only (new) = Expo SQLite, SecureStore, Camera,
Notifications, FileSystem, NetInfo-equivalent, Haptics.

## 1.6 Limitations & risks that shape the plan

1. **Whole-document cost is O(doc) forever** — every save rewrites the JSON;
   every push sends it all; audit + stock ledgers are append-only; server cap
   64 MiB (Rust) / 32 MiB (Worker). Fine at trial scale (BACKEND B3 measures),
   but it is *the* scaling ceiling and the reason record-level sync stays a
   measured, later decision — not a v1 rewrite.
2. **Photo bytes don’t sync** (§1.2) — mobile photo capture needs an honest
   lifecycle (local-first, upload phase later) or staff will expect photos on
   the clinic PC that never arrive.
3. **Sequence numbers race across devices safely only via conflict:**
   MRN/sale numbers are local max+1. Two offline devices mint the same number;
   whole-document conflict surfaces it, but resolution drops one side’s edits.
   Mobile must inherit this behavior consciously (never silently renumber).
4. **Pharmacy has no backup/restore/snapshot** — sync is its only off-device
   copy. If a clinic never enables sync, pharmacy data lives on one device.
   Fixing this is a cross-platform safety task (roadmap T5.2), independent of
   mobile.
5. **Restore doesn’t mark the document sync-dirty** — a restored older backup
   forks locally until next edit. Mobile restore must not copy this bug.
6. **Idempotency is last-request-only + FNV fingerprint** — interleaved pushes
   turn a retry into a conflict (safe, noisy). Protocol hardening (SHA-256
   fingerprint, remembering N requestIds) is a both-servers contract change,
   Phase 6 candidate, never mobile-only.
7. **Tokens in plaintext `localStorage`** on web/desktop; mobile must use
   SecureStore from day one. No token expiry/rotation exists anywhere — gap
   recorded for a future ADR, not solved silently here.
8. **Local DBs are unencrypted** (SQLite/IndexedDB). Medical data at rest on a
   lost phone is a real risk; SQLCipher-on-Expo is a spike question (T0.5),
   not an assumption.
9. **Three mobile surfaces exist if Expo ships:** Tauri Android WebView, PWA,
   Expo. Without a retirement decision this becomes permanent maintenance
   (Phase 7 gate).
10. **Worker not deployable as committed** (placeholder D1 id) and **ADR/doc
    drift** (§7) — hosted mobile sync depends on finishing `make cloud-init`
    + `SYNC_TOKEN` secret, which is an ops task, not code.

## 1.7 Documentation drift found (fix as tasks, not silently)

- `docs/architecture.md:84-88` + `docs/data-model.md:10-16`: pharmacy still
  described inside `clinic_state`. Code: separate `pharmacy_state` (0007).
- `types.ts:2-6` header comment: says inventory/billing/scheduling “return
  later” — they have shipped; only RBAC/accounts are absent.
- ADR-0033 / `BACKEND.md`: “Hono” vs dependency-free Worker code.
- `design-tokens.md`: a few values stale vs `index.css` (`--faint`,
  `--destructive`); CSS is source of truth.
- Settings export copy claims pharmacy stock included; export is clinic-only.
- Version skew (§1.2): no single version source; `backup.ts` hand-duplicates
  `APP_VERSION='0.3.0'`.

These become explicit tasks in the roadmap (T1.4, living-doc updates with the
extraction change, per repo discipline) — this plan does not edit them now.

## 1.8 Uncertainty explicitly carried forward

- Real clinic document sizes/growth rates (trial B3 not yet run) — decides
  record-level sync timing. **Unknown.**
- Whether trial clinics want >1 device, and which (phone companion vs second
  full workstation) — decides Tauri-Android retirement. **Unknown.**
- Lingui-on-Metro + Hermes `Intl` completeness — spike T0.3, **unknown until run**.
- SQLCipher availability/performance under Expo SQLite — spike T0.5.
- Background sync limits (iOS background fetch is best-effort) — mobile sync
  is foreground-plus-trigger design; OS behavior assumed worst-case.
- Cloudflare D1 limits at real document sizes (2 MB rows chunked; daily write
  quotas) — the ADR-0033 spike is still open.
- PDPA applicability once owner data leaves the clinic device (`BACKEND.md`
  §7.2) — legal check before hosted sign-ups, unchanged by this plan.
