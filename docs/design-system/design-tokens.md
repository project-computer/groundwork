# Design Tokens — target proposal (Phase 1, MR 2)

Source of truth for the migration target: the approved design direction ("muted green, white-first, compact, 4px radii, minimal elevation"). Values below are starting points — tune during primitive migration (Phase 2), but keep names stable.

## Strategy: one canonical palette + aliases

The two existing palettes merge under the **shadcn semantic names** (`--primary`, `--border`, `--foreground`, …) because that is what `components/ui/*` already consumes via Tailwind utilities. The VetDesk-era names (`--teal`, `--ink`, `--line`, `--paper`, `--surface`, `--canvas`, `--teal-*`) become **aliases**:

```css
--teal: var(--primary);
--ink: var(--foreground);
/* etc. */
```

- Aliases are declared **once in `:root`**; `var()` indirection resolves per theme, so `.dark` re-declares canonical values only. Maintenance drops from 6 value blocks to 3 (root / `.dark` / system-media FOUC copy).
- View CSS and `@theme inline` keep working unchanged — views migrate to canonical names opportunistically (Phase 4), each alias deleted when its last consumer converts.
- `--navy` is defined but referenced nowhere → deleted.
- `--danger` (used in `records.css`, `workspace.css` with silent hex fallbacks) becomes a real alias of `--destructive`, fixing dark mode.

## Color tokens — light theme

### Canonical (shadcn semantics)

| Token | Value | Role |
|---|---|---|
| `--background` | `#F7F8F7` | Page background |
| `--foreground` | `#26332B` | Primary text |
| `--card` / `--popover` | `#FFFFFF` | White surfaces |
| `--primary` | `#668A6B` | Muted green brand/primary actions |
| `--primary-hover` | `#55785A` | Primary hover/pressed (**new token**) |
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

## Dark theme (derived, same hue family)

| Group | Values |
|---|---|
| Backgrounds | bg `#111513`, card/popover/sidebar `#171D1A` (sidebar-bg `#141917`), muted/secondary `#202824` |
| Green | primary `#7FA384`, hover `#8FB293`, primary-fg `#101512`, accent `#1F2B21`, accent-fg `#A9C3AC`, ring `#7FA384` |
| Text | fg `#E3EAE5`, muted-fg `#9AA79E`, faint `#6F7C73` |
| Structure | border/input `#2A332D`, row-border `#212925`, nav-badge `#28392E`, avatar-bg `#223228`, topbar `rgba(17,21,19,0.85)` |
| Status | destructive `#CE8080`, warning `#CFA05F`, warning-fg `#101512`, amber `#CFA05F`/`#2E2618`, violet `#A49ECB`/`#24223A`, blue `#8FB0C4`/`#1A2731` |
| Charts | `#7FA384` `#8FB0C4` `#A49ECB` `#CFA05F` `#9AA79E` |

Dark values are proposals — validate contrast during Phase 2 component work.

## Typography

**One stack**: IBM Plex Sans (+ IBM Plex Sans Thai) — already the body default and the direction's preferred font.

```css
@theme inline {
  --font-sans: 'IBM Plex Sans', 'IBM Plex Sans Thai', 'Noto Sans Thai', ui-sans-serif, system-ui, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, monospace;
}
```

`--font-plex-sans` / `--font-plex-mono` are removed (used only inside `base.css`); body switches to `var(--font-sans)`. `font-sans` utility and body default stop diverging.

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

- `pnpm -C apps/clinic test:screenshot:update` regenerates the 4 baselines — **review the diffs**, they are the visual record of the retheme.
- Grep gates for Phase 5: `var(--teal)`-family aliases, `--font-plex`, `--navy`, `--danger` hex fallbacks → all should trend to zero as views migrate.
