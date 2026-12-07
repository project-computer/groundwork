# UI Inventory — Phase 0 audit (design migration baseline)

Date: 2026-12-07 · Scope: `apps/clinic/src` · Method: static inspection of styles, primitives, views, tests. No code changed.

## Headline findings

1. **Two palettes coexist** in `styles/base.css` and nothing bridges them:
   - **shadcn oklch palette** (`--background`, `--primary`, `--border`, `--ring`, `--destructive`, `--sidebar-*`, `--chart-*`) — consumed by `components/ui/*` primitives via Tailwind utilities (`bg-primary`, `text-destructive`, `ring-ring/50`).
   - **Vettera hex palette** (`--teal`, `--ink`, `--line`, `--canvas`, `--nav-*`, `--thead-bg`…) — consumed by `styles/{shell,workspace,schedule,records}.css` and the views. Comment at `base.css:217` says it was "ported from the VetDesk app" and that the "one-palette merge lands with the Tailwind migration of each view".
   - Both are teal/green families but **not the same values**: `--primary` = `oklch(0.52 0.1 182)` vs `--teal` = `#168778`. A `Button` beside a `.stat-card` renders two different greens today.
2. **Every token block is written 3×**: `:root`, `.dark`, and `@media (prefers-color-scheme: dark) { :root:not(.light) }` — for **both** palettes (6 blocks total, `base.css:88–336`). Any palette change is 6 edits; drift between blocks is likely already happening. Consolidation (single source + one system-level duplication mechanism) should be part of Phase 1, not deferred.
3. **`--danger` is referenced but never defined.** `records.css:449`, `records.css:693–697`, `workspace.css:354` use `var(--danger, #b91c1c)` and similar; they silently render the hardcoded fallback (Tailwind red-700) in **both** themes. Several other view-CSS rules reference shadcn names with hex fallbacks (`var(--muted-foreground, #64748b)`, `var(--border, #e2e8f0)` — `records.css:555,654,685,714`). `schedule.css:379` has a literal `color: #fff`.
4. **Two font stacks**:
   - Tailwind `--font-sans`: `ui-sans-serif, system-ui, 'Noto Sans Thai', …` (`base.css:6`) — what the `font-sans` utility emits.
   - Body default: `var(--font-plex-sans)` = IBM Plex Sans + **IBM Plex Sans Thai** (`base.css:90,348`).
   Thai support exists twice with different families; which one wins depends on whether a component applies `font-sans`. Phase 1 must pick one Thai-complete stack.
5. **View styling is global class-based CSS, not Tailwind**: `shell.css` (1040 lines), `records.css` (755), `workspace.css` (412), `schedule.css` (388), `base.css` (420) — ~3000 lines of imperative CSS keyed by class hooks (`.modal-backdrop`, `.table-row`, `.stat-*`) that tests target. Views barely use Tailwind utilities yet. This is the "Tailwind migration of each view" backlog.
6. **Arbitrary Tailwind values: 94 occurrences** across 11 files. Worst: `features/vet/reports/index.tsx` (33), `billing/components/receipt-dialog.tsx` (8), `app/error-boundary.tsx` (3). Note `components/ui/button.tsx` intentionally uses `rounded-[min(var(--radius-md),10px)]` — token-derived, acceptable pattern.
7. **Clean already**: **zero** raw hex colors and **zero** inline `style={{…color/background}}` in non-test TSX. The `bg-teal`/`text-ink` token classes exist as first-class Tailwind colors (`base.css:48–86`), so markup-level discipline is good.

## Reusable component inventory

### Primitives — `components/ui/` (7)

| Component | Status vs. plan P0–P2 | Notes |
|---|---|---|
| `button.tsx` | P0 present | Base UI + cva; sizes xs/sm/default/lg/icon-*; token-based; dark-mode variants |
| `input.tsx` | P0 present | (not inspected line-by-line this pass) |
| `label.tsx` | P0 present | |
| `badge.tsx` | P0 present | 1 arbitrary value |
| `card.tsx` | P0 present | |
| `tabs.tsx` | P0 present | 2 arbitrary values |
| `switch.tsx` | P1 present | 1 arbitrary value |

Missing vs. plan: separator, select, checkbox, dialog (covered by `patterns/modal`), dropdown, popover, tooltip, alert, toast, calendar/date-picker (covered by `patterns/date-picker`).

### Shared patterns — `components/patterns/` (6)

| Pattern | Role | Notes |
|---|---|---|
| `modal.tsx` | Dialog shell | owns backdrop/Escape/heading; `closeOnEscape` nesting contract |
| `data-table.tsx` | Table | `records-table`/`table-head`/`empty-state`; per-table grid templates live in stylesheets keyed by className |
| `stat-card.tsx` | Stat tile | tones `teal\|blue\|violet\|amber\|red` (closed union) |
| `fields.tsx` | Form fields | |
| `date-picker.tsx` | P2 calendar | |
| `save-error-banner.tsx` | Error surface | 1 arbitrary value |

**The plan's "shared domain components" layer already exists as `components/patterns/`.** The proposed `components/shared/` directory is redundant — extend patterns/ instead.

### Views — `features/vet/<view>/` (13 + shell)

billing · consultations · dashboard · inventory · owners · records · reports · schedule · settings · setup · shell · staff · workspace

Mapping to the plan's screen order: *patient list/profile* ≈ `owners` (+ `records`), *consultation* ≈ `consultations`, *appointment* ≈ `schedule`, plus `billing`, `reports`, `staff`, `settings`, `setup`, `workspace` not in the original list. Structure matches the repo's `features/vet/<view>/` convention — **no file moves needed**; the plan's `features/patients/`-style layout would violate `REFERENCE.md`.

### Existing screenshot baselines (Vitest browser, `__componentTests__/`)

- `components/ui/button`
- `features/vet/billing/receipt-dialog`
- `features/vet/records/records-view`
- `features/vet/settings/settings-view`

Coverage is 4 components/screens of ~20 relevant surfaces. Mechanism exists (`__screenshots__/` baselines, light+dark via theme classes); Phase 2/4 should add baselines per migrated component before touching it.

## Migration impact assessment

| Workstream | Size | Evidence |
|---|---|---|
| Token consolidation (merge 2 palettes, collapse 6 blocks → 1 source, pick font stack) | ~1 day, `base.css` only | findings 1, 2, 4 |
| Fix undefined `--danger` + hex fallbacks in view CSS | trivial, include in MR 2 | finding 3 |
| Primitive restyle to target look | 7 existing primitives, all already token-based → mostly *retuning values*, not rewriting APIs | finding 1 |
| View CSS → semantic tokens / Tailwind | ~3000 lines class CSS; highest-effort item; per-view, can parallelize | finding 5 |
| Arbitrary-value cleanup | 94 spots, 2 files hold 44% | finding 6 |

## Adjustments to the migration plan (from this audit)

1. **Phase 1's real job is palette *unification*, not token invention.** The Vettera palette is already "clinical green + neutral". Decide against the reference image whether `--primary` absorbs `--teal`'s value or vice versa, then make one palette the source and delete the other — the `base.css:217` comment already commits to this direction.
2. **Collapse the 3× token duplication** in the same MR (single `:root` + `.dark`/system handling; verify the FOUC-prevention role of the media-query block before removing it — it predates JS theme bootstrapping).
3. **Add a `--danger` token** (or map to `--destructive`) so the 3 silent-hex fallbacks resolve correctly in dark mode.
4. **Keep the repo structure** (`features/vet/<view>/`, `components/patterns/`); ignore the plan's §6 structure — it duplicates what exists.
5. **Screenshot baselines before each primitive MR**, not after — existing baselines are the only regression net for the theme flip.
6. **Keep the class hooks** (`.modal-backdrop`, `.table-row`, `.stat-*`) during view migration; query-based tests and stylesheets target them.

## Open questions (resolved 2026-12-07)

- ~~Reference design~~ → resolved: the approved design direction ("muted green, white-first, compact, 4px radii, minimal elevation, IBM Plex Sans Thai") supplies the targets. See `design-tokens.md`.
- ~~`--primary` vs `--teal` naming~~ → resolved: shadcn semantic names are canonical (primitives already consume them); VetDesk-era names are aliases declared once in `:root`, deleted per-view during Phase 4.

## Audit checklist status

- [x] Inspect `base.css` and existing semantic tokens
- [x] Inspect all `components/ui` primitives (+ `components/patterns`)
- [x] Inspect `theme.ts` and dark-mode behavior (3-way theme lock, `.dark`/`.light` classes, FOUC media-query blocks)
- [x] List all application routes and major screens (13 views + shell)
- [x] Identify raw colors and inconsistent spacing (findings 3, 5, 6)
- [x] Identify shared components and duplicate implementations (patterns ≈ plan's shared layer)
- [ ] Capture current screenshots — 4 baselines exist in-repo; a full pass needs a Vitest browser run
- [x] Produce migration impact report (this document)
