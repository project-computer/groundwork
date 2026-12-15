# VetCare multi-platform plan

- Status: **Approved and revived 2026-12-15** (user decision after merge: the
  Expo plan ADR-0037–0044 is the direction to implement, adapted to the merged
  `main` layout). Originally produced 2026-12-15 from a read-only
  investigation of this repository. Nothing in this folder changes existing
  code or documents. Decisions marked “Proposed” need your approval before any
  implementation task starts.
- **Implementation status (2026-12-15):** Phase 1 extraction
  (`apps/shared/clinic-core`), Phase 2 mobile scaffold (enroll/read-only
  sync), Phase 3 clinical writes, Phase 4 pharmacy workspace, and the
  mobile-local parts of Phase 5 (local photos, backup export) + Phase 6
  (local reminders, OTA runtime pin) are implemented and pushed on
  `feature/work`. Deferred explicitly: T5.2 pharmacy-in-backup (cross-platform
  format task), T5.3 photo-bytes sync endpoints (server work), and all
  device/EAS runtime verification (needs emulator/device + Expo account).
  Phase 7 decision: native shells per ADR-0036 remain the primary mobile
  direction; the Expo companion runs in parallel until usage data justifies
  revisiting Tauri-Android/native retirement or record-level sync.
- Phase 0 spikes are recorded in [`00-phase0-spike-notes.md`](00-phase0-spike-notes.md).
- Branch at investigation time: `feature/work` (based on `main`, plus the
  earlier microchip-search change and uncommitted working-tree state — none of
  that is modified by this plan).
- **Merge note (2026-12-15):** `main` has since implemented its own
  multi-platform direction (ADR-0034…0036: native apps on a shared Rust core).
  This plan’s ADRs were renumbered to 0037–0044 on merge and are kept as the
  record of the Expo-based proposal from the `feature/work` branch; the
  as-built direction is 0034–0036 unless this plan is explicitly revived.
- **Revival adaptation (2026-12-15, user-approved):** the Expo plan is revived
  on the merged layout. Path mapping: `apps/clinic` → `apps/desktop`;
  `fixtures/` → `apps/core/fixtures/`; shared locales/tokens →
  `apps/shared/`; the TS shared core lives at **`apps/shared/clinic-core/src`**
  (source-only, no root pnpm workspace — Make stays the orchestrator per
  ADR-0038 as renumbered; desktop consumes it via the `@clinic-core/*` path
  alias, mobile via the same alias + Metro `watchFolders`). Phase 1 extraction
  is done (commit `55c3434`); Phase 0 spike verdicts in
  [`00-phase0-spike-notes.md`](00-phase0-spike-notes.md) gate Phase 2.

## Documents

| # | Document | Answers |
|---|---|---|
| 1 | [`01-architecture-assessment.md`](01-architecture-assessment.md) | What actually exists, what the brief assumed wrongly, what is reusable, what blocks mobile |
| 2 | [`02-adr-proposed.md`](02-adr-proposed.md) | Proposed ADRs 0037–0044 (Expo vs WebView/Tauri, packages, sync, state, DB, UI, navigation, native modules) with trade-offs |
| 3 | [`03-folder-structure.md`](03-folder-structure.md) | Target tree: minimal change from today, one new app, at most two shared packages |
| 4 | [`04-dependency-map.md`](04-dependency-map.md) | Mermaid dependency diagram, allowed/forbidden directions, dependency compatibility report |
| 5 | [`05-implementation-roadmap.md`](05-implementation-roadmap.md) | Phases 0–7 with per-task objective, files, dependencies, approach, tests, acceptance criteria, risks |
| 6 | [`06-testing-and-reliability-plan.md`](06-testing-and-reliability-plan.md) | Test layers, failure simulations, measurable release gates, performance budgets |
| 7 | [`07-migration-plan.md`](07-migration-plan.md) | How mobile joins without breaking web/desktop, data-join rules, rollback per phase |

## Decisions that need your approval (summary)

1. **Expo (React Native) for a new staff “companion” app** at `apps/mobile`
   (Android + iOS), native UI, no WebView shell — but the existing Tauri
   Android build and the PWA stay. Whether Tauri Android is later retired is a
   separate, later decision (Proposed ADR-0037, roadmap Phase 7).
2. **No Nx, no big-bang `packages/*`.** Keep GNU Make + path-filtered GitHub
   Actions. Extract at most **two** shared packages, only when mobile becomes
   the second consumer that ADR-0002 requires: `packages/clinic-core`
   (domain + reducers + sync engine) and `packages/design-tokens`
   (Proposed ADR-0038/0039). This supersedes `AGENT.md`’s “never add a root
   workspace” line — that wording change is itself a Phase-1 task needing
   approval.
3. **Mobile joins the existing whole-document sync protocol v1 unchanged**
   (ADR-0032): optimistic `baseVersion`, content-fingerprint idempotency,
   explicit keep-mine/use-theirs conflicts, device tokens. No record-level
   merging in v1 — that decision is revisited only with measured document
   sizes from the clinic trial (Proposed ADR-0042).
4. **Mobile v1 cannot finalize money/stock actions while unsynced** — the
   same `requireSyncAuthority` gate the pharmacy already uses on web/desktop.
   Drafts offline; settle/deduct only when synced (or when sync is off).
5. **Photo bytes do not sync yet** on any platform. Mobile v1 captures photos
   locally and must not imply they reach the clinic PC. Byte sync (content-
   addressed upload to both servers) is its own later phase with its own ADR.

Everything else in these documents follows from those five decisions plus the
repository’s existing invariants (reducer-owned rules, fixture-pinned document
shapes, append-only migrations, EN/TH Lingui).
