---
name: better-ui
description: Polishes interfaces with exact values for visual hierarchy, button weights, surfaces, shadows, imagery and icon states.
---

# UI polish

This skill holds the visual polish for surfaces and icons, with the exact value each detail takes. It applies once the underlying interaction is sound, and a polish finding never outranks a broken interaction.

## Exact values, optional polish

The values below are exact, not ranges to approximate. An outline at `oklch(0 0 0 / 0.1)` is not one at `0.15`, and a `1.5px` stroke is not `2px`. The optical nudges and the concentric padding cutoff are the exceptions. They are starting points, judged by eye.

Keep the project's component library, tokens and density. A deliberate and consistent project convention, such as a style with no shadows, is a preference and not a finding. The same detail done two ways within the project is a finding.

Text wrapping, font rendering, tabular numbers and text spacing belong to `better-typography`. Hit areas, keyboard support, ARIA and the reduced-motion requirement belong to `better-accessibility`. Grouping, section spacing, breakpoints and spatial RTL belong to `better-layout`, except directional icon mirroring. Color tokens and contrast measurement belong to `better-colors`. Transitions, enters and exits, icon swaps and every other animation belong to `better-motion`.

## Hierarchy first, decoration last

Not all information is equally important, so the more important element is the more prominent. Rank with size first, then contrast, then spacing and position, and treat color as one signal among them. A screen read in the wrong order, or a primary action competing with three peers, has a hierarchy problem no amount of polish fixes.

Test it with the squint test: blur the design or step back, and the most important element should still stand out and the screen's purpose should still be recognisable.

## Similar looks mean similar behavior

Elements that look alike are expected to work alike. Give one visual treatment to everything with the same function, and visibly different treatments to different functions. An icon styled like a button, a badge that matches the primary button or a heading colored and underlined like a link promises an interaction it does not have. Interactive text is underlined as well as colored, while components that already read as interactive, such as navigation, cards and tabs, may drop the conventional link treatment.

## Prefer minimal styles that last

Decorative lines, colors, backgrounds and animations that carry no information compete with the elements that do. Remove them and keep the ones that convey meaning. Style trends fade, and the more trendy effects an interface carries the worse it ages; glassmorphism and neumorphism in particular make hierarchy and contrast hard to hold. Remove a container, border or icon when grouping and hierarchy survive without it.

## Three button weights

Most interfaces need exactly three: a primary with a solid action-color fill and white text, a secondary with a border and action-colored text, and a tertiary that reads as an underlined text link. The primary marks the one most important action; where none is more important, every action is secondary or tertiary. Secondary suits alternatives of equal weight, and tertiary the least important actions, destructive ones included, because low prominence is also protection.

The weights differ in shape, fill and text, never in color alone, and each boundary needs 3:1 against its surroundings. A light grey secondary reads as disabled, and a filled secondary in a second color competes with the primary. The contrast requirements are `better-accessibility`'s, and how color marks the primary is `better-colors`'.

## Outer radius equals inner radius plus padding

Where nested surfaces share a visible, even inset, the outer radius is the inner radius plus the padding plus any border width. Past `24px` of padding, or where the padding is deliberately asymmetric, treat the layers as separate surfaces and keep each one's radius token. Recipes are in [surfaces.md](surfaces.md).

## Align optically where geometry looks off

Where geometric centering looks off, nudge by eye. Give a button `2px` less padding on its icon side, shift a play triangle toward its point and fix asymmetric glyphs in the SVG itself. Recipes are in [surfaces.md](surfaces.md#optical-alignment).

## Shadows for elevation, borders for structure

Where a border exists only to create depth, replace it with layered transparent `box-shadow` values. Keep borders on dividers, separators, table cells and selected states. Keep them on form inputs too, whose boundary needs 3:1 non-text contrast under `better-accessibility`. Focus rings belong to `better-accessibility` as well.

Light comes from the top, so the shadow falls down. A small, sharp shadow raises an element slightly and a large, soft one raises it further. Take the shadow color from the palette's darkest step rather than black, so it belongs to the interface. A lighter surface already reads as elevated on a darker one, and needs no shadow at all.

Forced-colors mode removes every `box-shadow`. Keep `border: 1px solid transparent` under a shadow ring so that mode still draws an edge. Recipes are in [surfaces.md](surfaces.md#shadow-recipes).

## Outline images in pure black or white

Give content images a `1px` outline inset by `1px`. Use `oklch(0 0 0 / 0.1)` in light mode and `oklch(1 0 0 / 0.1)` in dark. Never use a palette near-black, a tinted neutral or the accent color, because the tint shows as a colored fringe on the image edge. Skip transparent artwork such as logos and illustrations. The recipe is in [surfaces.md](surfaces.md#image-outlines).

## Compose and tone imagery deliberately

Crop a photo so the subject sits on a third rather than dead centre: the asymmetry reads as more natural and more dynamic, especially in action shots. Match a decorative photo's color temperature to the palette, warm with warm and cool with cool, so the imagery and the interface read as one surface. Never do that to product photos, where the real color matters.

## Hover effects only on hover-capable pointers

Put hover-only styling behind `@media (hover: hover)`. On touch, `:hover` latches after a tap and reads as a stuck selected state. Tailwind 4's `hover:` variant already compiles under that query, and Tailwind 3's does not. Where a control draws its own pressed state, set `-webkit-tap-highlight-color: transparent` so the default gray flash does not double it.

## Contain scroll inside overlays

Give scrollable dialogs, drawers, menus and side panels `overscroll-behavior: contain`, so scrolling past their end never scrolls the page behind.

## Match icon stroke to text weight

An icon's rendered stroke tracks the weight of the text beside it, from `1.5px` at 400 to `2.5px` at 700. Use one icon library per surface. Balance an icon and its label by matching weight and size first, then by lowering the icon's contrast when it is unavoidably larger or heavier than the text. The table, sizing and grid rules are in [icons.md](icons.md).

## One SVG, recolored per state

Icons use `currentColor` and take hover, selected and disabled states from CSS color and opacity, never from separate assets. Outline is the default variant, and fill marks the active state. Under `dir="rtl"`, mirror only icons whose meaning follows reading direction. See [icons.md](icons.md#icons-in-rtl).

## Before you finish

| Detection | Fix |
| --- | --- |
| Padded parent and child with the same `rounded-*` or `border-radius` | Add the padding to the outer radius |
| `box-shadow: 0 0 0 1px` ring with no `border` beside it | `border: 1px solid transparent` |
| `outline-slate-*`, `outline-zinc-*` or a hex outline color on `img` | `outline-black/10` and `dark:outline-white/10` |
| `fill="#..."` or `stroke="#..."` inside an icon SVG | `currentColor` |
| Plain-CSS `:hover` or Tailwind 3 `hover:` outside `@media (hover: hover)` | Wrap it in the query |
| `overflow: auto` or `overflow-y-auto` on a dialog, drawer or menu with no `overscroll-behavior` | `overscroll-behavior: contain` |
| A badge, icon or chip styled exactly like the button beside it | Remove the button styling, or make it a button |
| A heading colored and underlined like a link | Remove the link treatment, or make it a link |
| More than one primary button in one view | Demote all but the most important action |
| A secondary button with a light grey fill | A border and action-colored text |
| `box-shadow` in pure black | The palette's darkest step |

## Reporting

**Verification.** Without a browser, read every state the component defines from the code, such as hover, pressed, selected, loading and empty. With one, walk each state in both themes. Report every check you could not run as `Not verified`.

A standalone review takes its severity ladder and format from [reporting.md](reporting.md).
