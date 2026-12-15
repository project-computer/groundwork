# AGENT.md — repo standard for agents (and humans)

You are working in the VetCare repo: a local-first veterinary clinic
management app (`apps/desktop` — React + TypeScript UI, also hosted
by the Tauri desktop shell per ADR-0036; storage lives in the shared
core, `crates/vetcare/storage`). The scope is the P0 validation build:
**Patients, Visits (clinical encounter), Appointments, Settings**.
Polyglot: TypeScript + Rust, orchestrated by GNU make at the root. The Go
sidecar/server modules were retired in the scope reset. Tauri desktop
(web UI) + native Android/iOS UIs on the shared Rust core + the one
Rust sync server (`server/`) are the ADR-0036 hybrid direction (core
contract per ADR-0034/0035; native desktop shells deleted Dec 14) — see
`docs/platforms.md`; the undeployed
Cloudflare Worker port (ADR-0033) was removed.

Read this file before writing code. Where a rule points to a canonical
source, the source wins — this file must not drift from it.

## Non-negotiables

1. **Use the domain vocabulary** from `CONTEXT.md` — `Patient` (never pet),
   `Owner` (never client), `Visit` (never appointment/consultation),
   `Appointment`, `Attachment`, `MRN`, … in code, comments, tests, docs, and
   commit messages. Synonyms are bugs.
2. **All functions are arrow function expressions** assigned to `const` —
   never `function` declarations or `export default`. Named exports, parens
   on every parameter, expression body when it fits on one line. React
   components are arrows with explicit prop types, no `React.FC`. Full rules:
   `.agents/skills/code-standard/SKILL.md`. When you touch a file, convert
   every violation in it in the same change (no half-migrated files, no two
   eras of style).
3. **Layering is one-directional**: UI (`src/features/**`, `src/shared/ui/**`,
   `src/app/layouts/**`) → `src/app/store/store.tsx` →
   `src/shared/api/persistence.ts` (+ `photos.ts`) → adapters (Rust
   `invoke()`, localStorage/IndexedDB). UI never imports `@tauri-apps/*`,
   `persistence`, `photos`, or `platform`; the store never imports
   transports. Enforced by `no-restricted-imports` in `.oxlintrc.json` —
   don't work around it.
4. **All mutations go through the store reducer.** No component writes state,
   SQL, or files directly. A `commit` writes the record and its audit event
   in one state transition — never split those. (Encounter section edits are
   the documented exception: no per-keystroke audit entries.)
5. **Invariants live in the reducer, not the UI.** New business rules
   (MRN sequencing, appointment transitions) go in the reducer; disabled
   buttons are presentation only. When the reducer refuses
   an action it records `session.lastRejection` with a stable `code`
   (ADR-0015) — never add a silent-return guard.
6. **Single-source fixture — one list, derived everywhere.** The clinic
   document shape has one home: `contracts/fixtures/clinic-document.json`. Its
   top-level arrays are the collection list: the Rust guards (`validate_state`
   and the sync server) derive it from the fixture at compile time via
   `include_str!`, and `CLINIC_STATE_COLLECTIONS` in `types.ts` is pinned to
   the fixture's exact key set by a test. A collection added to the fixture
   and `types.ts` is picked up by every guard; one missing anywhere fails CI.
7. **Migrations are append-only.** Never rewrite an applied migration; add a
   new `00NN_*.sql` under `crates/vetcare/storage/migrations/` and register it
   in the `MIGRATIONS` list in `crates/vetcare/storage/src/db.rs`. Update the
   migration history in `docs/architecture.md` and `docs/data-model.md`.
8. **One shell per UI shape.** Dialogs, tables, and panels go through
   `src/shared/ui/patterns/` (`Modal`, `DataTable`, `Field`/`Panel`/`Pill`) —
   no one-off wrappers, no hand-rolled modal/table markup. Keep the existing
   class hooks (`.modal-backdrop`, `.table-row`, `.pill`) — stylesheets and
   tests target them. Feature styles live in `src/shared/styles/index.css`
   against its token variables; never redefine tokens there.
9. **i18n**: English source strings live inside `<Trans>`/`t` macros; run
   `make i18n-extract`, then fill `msgstr` in `contracts/locales/th.po`.
   Untranslated Thai falls back to English. Never hardcode user-facing
   strings outside a macro.
10. **Tests go through the interface and live in the reserved spots:**

    | Area | Location |
    |---|---|
    | Pure logic | beside the module: `src/shared/**/__tests__/*.test.ts`, `src/app/store/__tests__/*.test.ts` |
    | Components | `<feature or component>/__tests__/*.component.test.tsx` |
    | Visual | `<folder>/__componentTests__/*.screenshot.test.tsx` |
    | Pages | `apps/desktop/e2e/pages/` (Playwright) |
    | Rust | beside the crate: `crates/vetcare/storage/tests/`, `server/tests/`, inline `#[cfg(test)]` modules |

    Prefer the real reducer and real adapters; mock only what leaves the
    process. Many mocks = wrong seam.

## Where code lives

One top-level folder per kind of thing (ADR-0045). `apps/` holds only
what ships to a user; nothing new goes at the root, and nothing that
does not ship goes in `apps/`, without an ADR.

| Path | Purpose |
|---|---|
| `apps/desktop` | Web app — React PWA, also hosted by the Tauri shell (`src-tauri/`) |
| `apps/android`, `apps/ios` | Native mobile UIs on the Rust core |
| `crates/vetcare/` | Shared Rust core: `domain`, `storage`, `ffi`, `wasm` (crates `vetcare-<name>`) |
| `server/` | The one Rust sync server (Axum) |
| `contracts/` | What every platform agrees on, no code: `fixtures/` (document shapes), `design/` (tokens, fonts, icons), `locales/` (EN/TH catalogs) |
| `tools/` | Build-time only: `vetcare-codegen`, `setup-windows.ps1` |
| `docs` | Plan, history, architecture, data model, ADRs, design system |

New frontend Views live in `apps/desktop/src/features/<view>/` — one folder
per View, `index.tsx` exports only the View, parts in `<view>/components/`
(or sibling files like `profile.tsx`). Shared code lives under
`src/shared/` (`ui/`, `api/`, `lib/`, `domain/`, `styles/`); app composition
and the store under `src/app/`. Never import a sibling View's internals; go
through its public barrel. Full folder map and placement rules:
`.agents/skills/repo-structure/` (SKILL.md + REFERENCE.md).

## Commands — `make` is the entrypoint

`make help` lists everything. The ones that matter day to day:

```bash
make install    # pnpm install (root workspace)
make dev        # Vite dev server (browser, IndexedDB adapter)
make tauri      # Tauri desktop shell (ADR-0036 — lands with the src-tauri restore)
make lint       # every linter (TS + Rust)
make fmt        # rustfmt
make test       # TS + Rust suites
make test-pages # Playwright page tests
make i18n-extract / i18n-compile
make ci         # all local checks in sequence (CI runs the same make targets as parallel per-stack jobs)
```

- JS workspaces: the root `pnpm-workspace.yaml` covers `apps/desktop` and
  `packages/*` (ADR-0039 — exactly two shared packages: `clinic-core`,
  `design-tokens`); the lockfile lives at the root. Day-to-day commands run
  inside a package (`pnpm -C apps/desktop …`), but Make remains the only
  root task surface and CI calls make targets (ADR-0038).
- Before declaring work done: `make lint` and the relevant `make test-*` must
  pass. Store/model-scale changes: run `make ci`.

## Docs discipline

- `CONTEXT.md` is the domain language; keep it current when concepts change.
- `docs/decisions/` is the **single, append-only** ADR series. New decisions
  append a new number; never edit or renumber old ADRs. Cite the
  `decisions/` number.
- `docs/PLAN.md` is the one active plan; `docs/HISTORY.md` is frozen and is
  **never** updated to match later code. Living docs (`architecture.md`,
  `data-model.md`) change with the code. The full rule set is in
  `docs/README.md`.

## Commits

Conventional commits with a scope: `type(scope): summary` — types in use:
`feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `build`. Scope is an
area, not a ticket: `clinic`, `i18n`, `visits`, `ui`. Example:
`fix(i18n): load the compiled English catalog — prod rendered raw message ids`.

## Skills

Read the matching skill before its kind of work:

| Skill | When |
|---|---|
| `pick-up-issue` | Claiming a board issue: Todo → worktree → PR → CI watch |
| `pick-up-issue` | Claiming a board issue (Todo) and delivering it: worktree → PR → CI |
| `repo-structure` | Adding/moving files, migrations, store, persistence |
| `code-standard` | Writing/reviewing any TS/JS |
| `component-testing` | Component or screenshot tests in `apps/desktop` |
| `add-page-test` | Playwright page tests |
| `deploy-poc` | Cloudflare Pages PoC deploys |
| `web-design-guidelines` | UI review |
