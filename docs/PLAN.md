# VetCare — P0 validation plan

> Status: **active** · Last updated 2026-12-07 · Supersedes the 2026-10-30
> execution plan (retired; see [`HISTORY.md`](HISTORY.md))

This is the single plan for the current product. It states the goal, what is
in and out of P0, where we are, and what comes next. For how the code is
organised see [`architecture.md`](architecture.md); for the domain language
see [`../CONTEXT.md`](../CONTEXT.md).

## 1. Goal

Prove that a small veterinary clinic will run its day on **free, local-first
software they own** — no account, no server, no subscription — before we sell
anything on top.

The P0 build covers the actual working loop of a clinic:

> register a patient → book an appointment → check the patient in → run the
> clinical encounter → attach photos/documents → find the record again later.

Everything else (inventory, billing, vaccinations, staff accounts, cloud
sync) is a **paid or later layer**, added only when the pilot shows the demand.

### What success looks like (P0 exit criteria)

- A clinic can complete a full day — patients, appointments, encounters,
  photos — with the machine offline and no user account.
- Nothing is lost: every edit is saved continuously, survives an app restart,
  and can be exported from Settings → Data as JSON.
- One codebase ships as desktop (Tauri + SQLite), browser (localStorage +
  IndexedDB) and Android (local-only), fully translated in English and Thai.
- All quality gates are green: `make ci` (typecheck, strict lint, unused-code
  audit, unit/component/page tests, Rust tests, production build).
- **Pilot signal:** one or two real clinics use it for a week of consults and
  would be unhappy to go back to their previous process.

## 2. Scope

### In P0

| Area | What ships |
|---|---|
| **Patients** | Search (name/MRN/owner/phone), registration, profile with Overview / Visit history / Documents & photos, client-side photo downscale + content-hash dedupe |
| **Visits** | One editable encounter per visit: CC, Hx, PE (structured vitals), Assessment (diagnoses), TX, RX, Plan + follow-up; two interchangeable layouts (boxed / sheet); continuous save; review summary; discard |
| **Appointments** | Day/week/month calendar, drag-to-reschedule, drag-to-book, conflict warning with explicit override, waiting queue, walk-ins, status flow (`booked → checked_in → in_consult → completed`, plus `cancelled` / `no_show`) |
| **Settings** | Clinic profile, language and theme, JSON export, local data location |
| **Platform** | Tauri desktop + Android, browser build, EN/TH catalogs, migrations and pinned document fixture |

### Out of P0 (deliberately deferred)

| Layer | Why now | Return when |
|---|---|---|
| Cloud sync / managed hosting | Paid add-on; local must stand alone first | after a pilot proves the core loop |
| Staff accounts / RBAC / PIN | One shared clinic device is enough for P0 | multi-staff demand, or cloud accounts |
| Inventory, billing, receipts | Retired with the old server; not needed to validate records | pilot asks to stop using their current billing tool |
| Vaccinations, reminders, notifications | Real value, but a second workflow | after the encounter loop is validated |
| Reports / dashboards | Derived from records that do not exist yet at volume | pilot data exists |
| Automated backup | Export exists; scheduled backup returns with the cloud tier | cloud tier |
| Multi-branch / multi-tenant | One clinic per device in P0 | first multi-branch customer |

The cloud tier is planned as **Rust + Axum + PostgreSQL** with a
transactional outbox — replacing the retired Go modules, never becoming a
dependency for everyday clinical work.

## 3. Architecture at a glance

`apps/clinic` — React 19 + TypeScript UI → reducer store → transport seam
(`persistence.ts`, `photos.ts`) → Rust `invoke()` + SQLite, or
localStorage/IndexedDB on the web. The clinic document is one JSON blob with
a pinned shape (`fixtures/clinic-document.json`); attachment bytes live beside
it. Full detail: [`architecture.md`](architecture.md),
[`data-model.md`](data-model.md).

## 4. Milestones

| # | Milestone | Outcome | State |
|---|---|---|---|
| M0 | Foundation | Tauri shell, SQLite document store, design tokens, domain language, migrations, test harness | done (Oct 2026) |
| M1 | P0 reset | Deleted the retired Go server/sidecar/landing and out-of-scope views; rewrote the four P0 views; code −84% | done — `5ffbf2d` |
| M2 | Editable records | Removed the draft/finalize lock: encounters stay editable; appointment completion moved to an explicit day-board action | done — `8bdde16` |
| M3 | Design pass | Dark palette, LINE Seed Sans, token-driven foregrounds, patients section layout, encounter A/B layouts | in progress |
| M4 | Pilot hardening | Distribution build, onboarding polish, data import, pilot feedback fixes | next |
| M5 | Cloud add-on | Paid sync/hosting on Rust + Axum + PostgreSQL + outbox | future |

## 5. Next up (ordered)

1. **Settle the encounter layout** — the real encounter page now carries the
   A/B switch (`A · Boxed` / `B · Sheet`). Pick one with the founder, make it
   the default, and decide whether the switch stays as a preference.
2. **Package and sign** — produce installable desktop and Android builds for
   the pilot (signing certificates are not configured yet).
3. **Import a real clinic's history** — patients, owners and visits from
   their current system, plus photos. This is the biggest adoption blocker.
4. **Run the pilot** — one or two clinics, one week, observe the real loop;
   log friction rather than guessing.
5. **Design the cloud add-on** — only after pilot signal; keep the local
   database authoritative.

## 6. Working agreements

- Code, structure and workflow rules: [`../AGENT.md`](../AGENT.md).
- Domain vocabulary: [`../CONTEXT.md`](../CONTEXT.md).
- Decisions: [`decisions/`](decisions/) (governing ADRs kept; retired ones
  removed in the P0 reset).
- How to read the docs: [`README.md`](README.md).
