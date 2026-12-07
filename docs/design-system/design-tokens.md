# Design Tokens — target proposal (Phase 1, MR 2)

Source of truth for the migration target: the approved design direction ("muted green, white-first, compact, 4px radii, minimal elevation"). Values below are starting points — tune during primitive migration (Phase 2), but keep names stable.

## Strategy: one canonical palette (aliases fully removed)

The two palettes were merged under the **shadcn semantic names** (`--primary`, `--border`, `--foreground`, …) — what `components/ui/*` already consumes via Tailwind utilities. **Status: the alias layer no longer exists.** As of the Phase 4 rename, every `var(--teal)`-family reference in view CSS and TSX was renamed to its canonical token and the alias definitions were deleted from `base.css`. Canonical names are the only names:

| Old (VetDesk) | Canonical |
|---|---|
| `--teal` / `--teal-dark` | `--primary` / `--primary-hover` |
| `--teal-soft` / `--teal-wash` / `--teal-line` / `--teal-wash-border` | `--accent` / `--border` |
| `--ink` / `--ink-muted` | `--foreground` / `--muted-foreground` |
| `--line` | `--border` |
| `--paper` / `--surface` | `--card` |
| `--canvas` | `--background` |
| `--danger` | `--destructive` |
| `--navy` | *(deleted — had no consumers)* |

Regression gate: `grep -rE -- '--teal|--ink:|--paper|--surface|--canvas|--line:|--danger|--navy' apps/clinic/src` must return nothing.

## Color tokens — light theme

### Canonical (shadcn semantics)

| Token | Value | Role |
|---|---|---|
| `--background` | `#F7F8F7` | Page background |
| `--foreground` | `#26332B` | Primary text |
| `--card` / `--popover` | `#FFFFFF` | White surfaces |
| `--primary` | `#55785A` | Muted green brand/primary actions (darkened from #668A6B — 5:1 contrast with white text) |
| `--primary-hover` | `#4A6B50` | Primary hover/pressed (**new token**) |
| `--primary-foreground` | `#FFFFFF` | Text on primary |
| `--secondary` / `--muted` | `#F0F2F0` | Neutral fills |
| `--muted-foreground` | `#69736C` | Secondary text |
| `--faint` | `#9AA29C` | Muted/meta text (**new token**) |
| `--accent` | `#EDF4ED` | Primary-subtle (active nav, selected states) |
| `--accent-foreground` | `#33503A` | Text on accent |
| `--destructive` | `#C46B6B` | Restrained red |
| `--warning` | `#C18B45` | Restrained amber |
| `--warning-foreground` | `#3D2F15` | Text on warning |
| `--border` / `--input` | `#E5E9E5` | Thin neutral separators |
| `--ring` | `#668A6B` | Focus |
| `--chart-1..5` | `#668A6B` `#6D8FA6` `#8B84B8` `#C18B45` `#9AA29C` | Muted categorical set |
| `--sidebar` set | white bg, green accents | See below |
| `--radius` | `0.25rem` (4px) | Base radius |

### Role tokens (keep names, new values — light)

| Token | Value | Note |
|---|---|---|
| `--sidebar-bg` | `#FFFFFF` | White-first chrome |
| `--sidebar-border` | `var(--border)` | |
| `--nav-fg` | `var(--muted-foreground)` | |
| `--nav-active-bg` / `--avatar-bg` | `var(--accent)` | |
| `--nav-badge-bg` | `#DFE9E0` | One step deeper than accent |
| `--topbar-bg` | `rgba(255,255,255,0.85)` | |
| `--thead-bg` | `var(--background)` | |
| `--table-fg` | `var(--muted-foreground)` | |
| `--row-border` | `#EEF1EE` | Lighter than `--border` |
| `--chip-bg` / `--tile-bg` | `var(--card)` | White tiles |
| `--pulse` | `var(--primary)` | |
| `--pulse-ring` | `rgba(102,138,107,0.18)` | |
| `--backdrop` | `rgba(38,51,43,0.4)` | |
| `--shadow` / `--sidebar-shadow` | `none` | Direction: no shadows by default |
| `--overlay-shadow` **(new)** | `0 8px 24px rgba(22,28,24,0.14)` | Modals/popovers only |

### Category accents (charts/status only — never decorative surfaces)

`--amber #C18B45` · `--amber-soft #F6EBDD` · `--violet #8B84B8` · `--violet-soft #EEEDF6` · `--blue #6D8FA6` · `--blue-soft #E7EFF4`

## Dark theme (official direction — applied)

Surface ladder and green identity per the approved dark-mode direction:

| Group | Values |
|---|---|
| Backgrounds | bg `#101310`, card/surface `#171C18`, elevated (popover/secondary) `#1D241E`, sidebar `#131713`, thead `#161B17` |
| Green | primary `#55785A` (same brand green as light), hover `#4A6B50`, pressed `#3F5E45` (`--primary-active`), primary-fg `#FFFFFF`, accent `#203124`, accent-fg `#CFE6D0`, ring `#A5D6A7` (green accents only) |
| Text | fg `#EEF3EE`, muted-fg `#A0AAA1`, faint `#737E75` |
| Structure | border/input `#2A332C`, row-border `#20261F`, nav-badge `#2C4130`, topbar `rgba(16,19,16,0.85)` |
| Status | destructive `#CE8080`, warning `#CFA05F`, amber `#CFA05F`/`#2B2417`, violet `#A49ECB`/`#242238`, blue `#8FB0C4`/`#1A242E` |
| Charts | `#A5D6A7` `#8FB0C4` `#A49ECB` `#CFA05F` `#737E75` |

Button behavior in dark: primary = `#55785A` fill + white text (hover `#4A6B50`, pressed `#3F5E45`); secondary = elevated charcoal `#1D241E` + border; ghost = green text / subtle `#203124` hover (both themes use the accent hover); destructive = restrained red tint. Both themes share `--primary-active` `#3F5E45` so pressed states exist everywhere.

> **Decision change:** the earlier dark direction's bright-green primary (`#A5D6A7` fill, dark text) was retired in favour of the same dark green as light mode (`#55785A`, white text). A mid-migration state left dark `--primary` at `#55785A` while `--primary-hover` stayed `#B8E5BA` — white text on that hover measures 1.4:1 contrast, so the hover state now uses `#4A6B50` (5.9:1) instead. `#A5D6A7` remains only as the dark `--ring`/`--chart-1` accent.

## Typography

**One stack**: LINE Seed Sans TH — Thai + Latin in one family, **self-hosted** in `src/assets/fonts/` (no runtime CDN; the clinic app must render offline). Wired via `@font-face` in `src/index.css`; weight-range descriptors map `font-medium` (500) → Regular and `font-semibold` (600) → Bold, so no synthetic bolding. `--font-mono` is the plain system mono stack. The Google Fonts link was removed from `index.html`; `theme-color` metas updated to the palette.

New size tokens (Tailwind v4 `@theme`):

| Token | Size/line | Maps to direction role |
|---|---|---|
| `--text-page-title` | 18px / 26px | Page title (use with `font-semibold`) |
| `--text-body` | 13px / 19px | Body default; `body { font-size: 13px }` |
| `--text-meta` | 11px / 16px | Supporting text (lower bound) |
| `text-sm` (=14px) | existing | Section title (with `font-semibold`) |
| `text-xs` (=12px) | existing | Table content |

## Shape, spacing, elevation

- `--radius: 0.25rem` → the derived scale yields sm 2.4 / md 3.2 / lg 4 / xl 5.6px — matches "inputs/buttons 3–4px, cards 4px". Pills disappear as `rounded-full` consumers migrate (Phase 2).
- Spacing: Tailwind's default 4px scale is already the target (4/8/12/16/24/32). No new tokens; the rule is *no arbitrary values* (94 today, tracked in `ui-inventory.md`).
- Elevation: `--shadow: none`; only `--overlay-shadow` on modal/popover surfaces. `shadow-panel` consumers silently lose their shadow — intended.

## Deliberately kept (not changed in MR 2)

- The 3-block structure (`:root` / `.dark` / `@media prefers-color-scheme :root:not(.light)`). The media block is the FOUC guard before `theme.ts` runs. Halved 6 → 3 blocks; further collapse needs `light-dark()` (WebView2 ≥ 123, WebKitGTK ≥ 2.44) — revisit when Tauri minimums allow.
- Class hooks (`.stat-*`, `.records-table`, `.modal`), all `@theme` color registrations for alias names, primitive APIs, component dimensions (32px controls / 40px rows are Phase 2).
- Global input padding (`9px 10px` ≈ 33px height) — already compact; height formalization happens on primitives.

## After this MR

- Primitive-level screenshot baselines regenerated (button, input+label, badge, card, tabs, switch — light + dark). Feature-level baselines (receipt-dialog, records-view, settings-view) are **pending**: their suites cannot run while the concurrent auth/notification refactor has `@/lib/vet/seed` and `notification-center` deleted from the tree. Re-run `pnpm -C apps/clinic test:screenshot:update` once the tree is stable and review the diffs.
- Grep gates all pass: zero alias tokens, zero hex fallbacks in view CSS, no `--navy`, no `--font-plex`.
