# History — the move to P0

> Frozen record. Do not update to match later code. The plan that governs
> current work is [`PLAN.md`](PLAN.md).

This file replaces the old execution plan, feature plans, issue backlog and
release-gap reports. It keeps only what led to the current P0 build: why the
scope was cut, what was removed, and what the reset changed in the product.

## Timeline

| Date | Commit | What happened |
|---|---|---|
| 2026-10-16 | — | Foundation: Tauri 2 local-first shell, SQLite behind Rust commands, hand-rolled migrations, design tokens, domain language, test harness (`decisions/0001`–`0008`). |
| 2026-10-25 → 11-21 | — | The product grew beyond the core loop: Go sidecar and REST server, staff PIN/RBAC, inventory, billing, vaccinations, reminders, reports, dashboards, cloud-sync plans, reliability audits. |
| 2026-12-07 | `9a54fd9` | Snapshot of all in-flight work before the scope reset (safety net). |
| 2026-12-07 | `5ffbf2d` | **P0 reset.** Deleted `server/`, `apps/sidecar/`, `apps/landing/`, `compose.yaml`, the out-of-scope views and libraries, and the Go toolchain from the build. Rewrote Patients, Visits, Appointments and Settings on the document store. |
| 2026-12-07 | `8bdde16` | **Editable records.** Removed the draft/finalize lock: visits stay editable, corrections happen in place; the day board gained an explicit **Complete** action for appointments. |
| 2026-12-07 | `747e6a2` | **Encounter A/B layouts.** The real encounter page renders as boxed panels (A) or one inline sheet (B), switchable per device — replacing the standalone demo prototype. |
| 2026-12-07 | — | **Docs pruning.** Removed the retired execution plan, feature plans, agent scaffolding, issue series, reliability report and release-gap list; deleted retired ADRs; rewrote this history, the plan and the docs map. |

## What the reset removed

| Removed | Why |
|---|---|
| `server/` (Go + Fiber + PostgreSQL + Docker Compose) | A second product to maintain; cloud is a future paid layer, not a dependency |
| `apps/sidecar/` (Go local REST sidecar) | The Rust document store already owned local persistence; the sidecar duplicated it |
| `apps/landing/` | Not part of the product loop |
| Dashboard, inventory, billing, reports, staff, workspace, session, records, owners, consultations, setup views | Outside P0; each returns as a validated layer |
| `lib/rest`, `lib/backend`, `lib/backup`, `lib/case-transfer`, `lib/catalog`, `lib/report`, `lib/seed`, `lib/selectors`, `lib/sync`, `lib/worklist`, `lib/auth` | Supported the retired server/sidecar or out-of-scope features |
| Staff directory and RBAC | The veterinarian is a free-text name on appointments in P0 |
| The draft/finalize visit state | Locked records forced an amendment flow nobody needed; completion belongs to the appointment |

Approximate size before and after (non-test TypeScript/Go/Rust):

| Layer | Before | After |
|---|---|---|
| TypeScript / TSX | 12,870 | 5,261 |
| Go | 20,863 | 0 |
| Rust | 935 | 372 |
| **Total** | **34,668** | **5,633 (−84%)** |

## What the reset kept on purpose

- **Appointments stayed.** The calendar, conflict policy, waiting queue and
  walk-ins were a large investment and are part of the clinic's daily loop.
- **The local-first architecture stayed.** Tauri + Rust + SQLite, the pinned
  clinic document, append-only migrations, and the transport seams.
- **The domain vocabulary stayed** (`Patient`, `Owner`, `Visit`,
  `Appointment`, `Attachment`), with the retired terms reserved for later
  layers in [`../CONTEXT.md`](../CONTEXT.md).

## Documentation pruning (2026-12-07)

Removed: `docs/PLAN.md` (old Go/Postgres execution plan, replaced by the
current [`PLAN.md`](PLAN.md)), `docs/plans/`, `docs/agents/`, `docs/issues/`,
`docs/RELEASE-READINESS.md`, `docs/testing/reliability-gap-report.md`, the
standalone encounter prototype, and ADRs describing retired systems
(0006, 0009–0011, 0014, 0017–0025).

Kept: the governing decisions (`decisions/README.md`), architecture, data
model, design tokens, and this history.
