# Design Tokens

The visual language is defined once, in `contracts/design/tokens.json`;
`tools/vetcare-codegen` generates the CSS custom properties in
`apps/desktop/src/shared/styles/tokens.generated.css` (and the native
Android/iOS token files) from it. The `@groundwork/design-tokens` package
wraps the same JSON for TS/RN consumers, pinned by a parity test. Components never hardcode colors:
they consume tokens through Tailwind utilities or `var(--token)`. This file
explains how the token system is built and how to extend it without breaking a
theme.

## How the system is organized

```
@theme inline   → registers tokens as Tailwind utilities (bg-primary, text-meta…)
:root           → light values: canonical tokens + role tokens
.dark           → dark overrides: canonical values, and role literals that differ
app classes     → unlayered component CSS consuming var(--token)
```

`index.html` sets the `dark`/`light` class on `<html>` before first paint, so
there is exactly one dark definition to maintain and no flash of the wrong
theme.

## Two layers of naming

- **Canonical tokens** use the shadcn semantic names (`--primary`, `--border`,
  `--foreground`, …). They describe meaning, not appearance, and are what the
  primitives consume via Tailwind.
- **Role tokens** name a surface or piece of anatomy (`--sidebar-bg`,
  `--topbar-bg`, `--row-border`, …). Where the mapping never changes, a role
  token is an alias (`--nav-fg: var(--muted-foreground)`), so it re-resolves
  automatically when the theme flips. `.dark` only re-declares the role
  literals that actually differ.

## One palette, no aliases

The old VetDesk palette was merged into the canonical names and the alias
layer deleted. Canonical names are the only names:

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

Regression gate: `grep -rE -- '--teal|--ink:|--paper|--surface|--canvas|--line:|--danger|--navy' apps/desktop/src`
must return nothing.

## Color tokens — light theme

### Canonical (shadcn semantics)

| Token | Value | Role |
|---|---|---|
| `--background` | `#F7F8F7` | Page background |
| `--foreground` | `#26332B` | Primary text |
| `--card` / `--popover` | `#FFFFFF` | White surfaces |
| `--primary` | `#55785A` | Muted green brand/primary actions (5:1 with white text) |
| `--primary-hover` | `#4A6B50` | Primary hover |
| `--primary-active` | `#3F5E45` | Primary pressed |
| `--primary-foreground` | `#FFFFFF` | Text on primary |
| `--secondary` / `--muted` | `#F0F2F0` | Neutral fills |
| `--muted-foreground` | `#69736C` | Secondary text |
| `--faint` | `#6A746D` | Meta text |
| `--accent` | `#EDF4ED` | Primary-subtle (active nav, selected) |
| `--accent-foreground` | `#33503A` | Text on accent |
| `--destructive` | `#A84A4A` | Restrained red |
| `--warning` | `#C18B45` | Restrained amber |
| `--warning-foreground` | `#3D2F15` | Text on warning |
| `--border` / `--input` | `#E5E9E5` | Thin neutral separators |
| `--ring` | `#668A6B` | Focus |
| `--chart-1..5` | `#668A6B` `#6D8FA6` `#8B84B8` `#C18B45` `#9AA29C` | Muted categorical set |
| `--sidebar` set | white bg, green accents | Sidebar primitive tokens (`--sidebar-foreground`, `-primary`, `-accent`, `-ring`) |
| `--radius` | `0.25rem` (4px) | Base radius |

### Role tokens (light)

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
| `--shadow` / `--sidebar-shadow` | `none` | No shadows by default |
| `--overlay-shadow` | `0 8px 24px rgba(22,28,24,0.14)` | Modals/popovers only |

### Category accents (charts/status only — never decorative surfaces)

`--amber #C18B45` · `--amber-soft #F6EBDD` · `--violet #8B84B8` ·
`--violet-soft #EEEDF6` · `--blue #6D8FA6` · `--blue-soft #E7EFF4`

## Dark theme

Surface ladder and green identity:

| Group | Values |
|---|---|
| Backgrounds | bg `#101310`, card/surface `#171C18`, elevated (popover/secondary) `#1D241E`, sidebar `#131713`, thead `#161B17` |
| Green | primary `#55785A` (same brand green as light), hover `#4A6B50`, pressed `#3F5E45`, primary-fg `#FFFFFF`, accent `#203124`, accent-fg `#CFE6D0`, ring `#A5D6A7` |
| Text | fg `#EEF3EE`, muted-fg `#A0AAA1`, faint `#737E75` |
| Structure | border/input `#2A332C`, row-border `#20261F`, nav-badge `#2C4130`, topbar `rgba(16,19,16,0.85)` |
| Status | destructive `#CE8080`, warning `#CFA05F`, amber `#CFA05F`/`#2B2417`, violet `#A49ECB`/`#242238`, blue `#8FB0C4`/`#1A242E` |
| Charts | `#A5D6A7` `#8FB0C4` `#A49ECB` `#CFA05F` `#737E75` |

Button behavior in dark: primary = `#55785A` fill + white text (hover
`#4A6B50`, pressed `#3F5E45`); secondary = elevated charcoal `#1D241E` +
border; ghost = green text / subtle `#203124` hover; destructive = restrained
red tint. Both themes share `--primary-active` so pressed states exist
everywhere.

> **Why the dark primary is not bright green.** The earlier direction used
> `#A5D6A7` with dark text. It was retired in favour of the same green as
> light mode. A mid-migration state had `--primary-hover` at `#B8E5BA` (1.4:1
> with white text); the hover is now `#4A6B50` (5.9:1). `#A5D6A7` survives
> only as the dark `--ring` / `--chart-1` accent.

## Typography

**One stack**: LINE Seed Sans TH — Thai + Latin in one family, **self-hosted**
in `contracts/design/fonts/` (no runtime CDN; the clinic app must render
offline). `@font-face` in the stylesheet maps `font-medium` (500) → Regular and
`font-semibold` (600) → Bold via weight-range descriptors, so there is no
synthetic bolding. `--font-mono` is the plain system mono stack.

Size tokens (Tailwind v4 `@theme`):

| Token | Size/line | Role |
|---|---|---|
| `--text-page-title` | 18px / 26px | Page title (with `font-semibold`) |
| `--text-body` | 13px / 19px | Body default |
| `--text-meta` | 11px / 16px | Supporting text (lower bound) |
| `text-sm` (14px) | existing | Section title (with `font-semibold`) |
| `text-xs` (12px) | existing | Table content |

## Shape, spacing, elevation

- `--radius: 0.25rem` → derived scale sm 2.4 / md 3.2 / lg 4 / xl 5.6px:
  inputs and buttons 3–4px, cards 4px.
- Spacing uses Tailwind's default 4px scale (4/8/12/16/24/32); no new tokens.
  Rule: no arbitrary values.
- Elevation: `--shadow: none`; only `--overlay-shadow` on modal/popover
  surfaces. `shadow-panel` intentionally resolves to no shadow.

## Adding a token

1. Check whether an existing canonical token already means the same thing.
2. If it is a new *meaning*, add the canonical token; if it is a new *place*,
   add a role token that aliases the canonical one.
3. Register it in `@theme inline` only if a Tailwind utility is needed.
4. Put the light value in `:root`; add a `.dark` override only when the
   literal changes (aliases flip on their own).
5. Update this file, and keep the grep gate above clean.
