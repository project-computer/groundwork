# Documentation map

Four kinds of documents live here. Check which one you are reading before
acting on it.

| Kind | Lives in | Rule |
|---|---|---|
| **Plan** | [`PLAN.md`](PLAN.md) | The single active plan: goal, P0 scope, progress, next steps. Update it when the plan changes. |
| **Living reference** | [`RUN.md`](RUN.md), [`architecture.md`](architecture.md), [`data-model.md`](data-model.md), [`platforms.md`](platforms.md), [`multiplatform/`](multiplatform/), [`design-system/`](design-system/), [`../CONTEXT.md`](../CONTEXT.md), [`../AGENT.md`](../AGENT.md) | Describe the system **as it is**. Update them in the same change as the code. |
| **Decisions** | [`decisions/`](decisions/) | Technical choices that still bind the code. Append new numbers; never renumber; cite the number. |
| **History** | [`HISTORY.md`](HISTORY.md) | Frozen record of the move to P0. Never update it to match later code. |

## Read in this order

1. [`../CONTEXT.md`](../CONTEXT.md) — the domain language. Use these words in
   code, tests, docs and commits.
2. [`PLAN.md`](PLAN.md) — what we are building and why, what is in and out of
   P0, and what comes next. The cloud backend future is §5 of the
   same file.
3. [`../AGENT.md`](../AGENT.md) — how to work in the repo (if you are an agent
   or a new contributor).
4. [`architecture.md`](architecture.md) — how the app is wired (UI → store →
   persistence → SQLite / localStorage), with one change traced end to end.
5. [`data-model.md`](data-model.md) — the clinic document shape and the
   storage tables.
6. [`decisions/`](decisions/) — the rationale behind the choices that still
   hold.
7. [`HISTORY.md`](HISTORY.md) — why the scope was cut and what was removed
   (read only if you need the context of the reset).

## Decisions index

The ADR series was pruned in the P0 reset: decisions describing retired
systems (Go sidecar, REST server, staff PIN, inventory, vaccines, backups,
multi-tenancy, weight history) were removed. The surviving numbers are
historical identifiers and are **not** renumbered — see
[`decisions/README.md`](decisions/README.md).

## Where things live

One top-level folder per kind of thing (ADR-0045); the full table and
the placement rule are in [`../AGENT.md`](../AGENT.md).

| Path | Contents |
|---|---|
| `apps/desktop` | The web app: React UI, Tauri shell (`src-tauri/`), tests |
| `apps/mobile` | Mobile app for Android + iOS: Expo/React Native on the TS core (ADR-0046) |
| `apps/android`, `apps/ios` | Frozen former native mobile apps, retired after the Expo parity + pilot gates |
| `packages/` | Shared TS packages: `clinic-core`, `design-tokens` |
| `crates/vetcare/` | Rust core: `domain`, `storage`, `ffi`, `wasm` |
| `server/` | The one sync server |
| `contracts/` | What every platform agrees on: `fixtures/` (document shapes), `design/`, `locales/` |
| `tools/` | Build-time only: `vetcare-codegen`, `setup-windows.ps1` |
| `docs/` | Plan, history, architecture, data model, decisions, design system |
| `.agents/skills/` | Repo-specific agent skills (structure, code style, tests) |
