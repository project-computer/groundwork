---
name: better-layout
description: Sets grouping, alignment, reading order, responsive structure and room for translated text, so a layout holds up when it is resized, translated or mirrored.
---

# Layout

This skill sets grouping, alignment, spacing and responsive structure. It then stress-tests that structure by resizing it, translating it and mirroring it for RTL.

Write every fix in the project's styling system. The numbers below apply only where the project has no spacing scale or density system; otherwise use its tokens. A finding needs a failure you can show, such as a clip, an overlap, a broken mirror or a misread group. A value that differs from these starting points is not one.

Hit areas and focus behavior belong to `better-accessibility`. Radius and shadows belong to `better-ui`, and animation to `better-motion`. Line length, text spacing and truncation mechanics belong to `better-typography`. The words themselves belong to `better-writing`.

## Group with space, not lines

Space groups first, background shapes second, separator lines last and only where space alone can't carry the structure. The gap between groups is at least 2× the gap within one, so `8px` inside a group means `16px` or more between groups. Recipes are in [grouping-and-alignment.md](grouping-and-alignment.md#group-with-space-not-lines).

Four cues do the grouping, and they combine. A shared container (common region) is the strongest and the quickest to overstay. Proximity is the default. Similarity groups things that look alike. Continuity groups things on one line or path, and breaking that line ends the group. When proximity, similarity and continuity already agree, a border is clutter.

## Keep controls distinct from content

Give every interactive element a background shape, a border, an underline or a consistent placement zone such as a toolbar. A control styled like the static text beside it does not read as a control. See [grouping-and-alignment.md](grouping-and-alignment.md#keep-controls-distinct-from-content).

## Align to shared edges

Pick a small set of alignment edges and put everything on them. Use one project spacing step per level of nesting, where `16px` is a useful default. One alignment per section: mixing left, centre and right edges makes the eye zig-zag. See [grouping-and-alignment.md](grouping-and-alignment.md#align-to-shared-edges).

## One spacing scale, chosen by relatedness

Without a project scale, start from an 8pt base with t-shirt sizes, `8`, `16`, `24`, `32`, `48`, `80`, and grow faster at the large end so spacing stays proportional. A 4pt base suits dense interfaces.

Pick a step by how related two things are, never by what space is left over. Spacing grows outwards: the smallest step inside a component, larger ones between components, the largest between page sections. When a gap is in doubt, take the next step up. Tight spacing hides grouping and hierarchy, and generous spacing reads as simpler and more considered.

## Align the page to a column grid

A 12-column grid gives the main layout one set of vertical edges: flexible columns, empty gutters narrower than the columns, and outer margins that keep content off the screen edge. Only the main containers need to sit on it; inner elements follow the spacing scale.

Gutters separate and hold nothing. Margins and gutters shrink on small screens, and the column count drops with the viewport, as three cards spanning 4 columns each collapse into one column.

## Logical properties for anything that mirrors

Write direction-dependent layout as leading and trailing: `margin-inline-start`, `padding-inline-end`, `inset-inline-start`, `text-align: start`. Reserve physical left and right for physical geometry such as safe-area insets. The mapping table and the RTL progression rules are in [grouping-and-alignment.md](grouping-and-alignment.md#logical-properties-for-anything-that-mirrors).

## Forms stack in one column

A single column keeps one downward momentum: less interaction cost, no decision about which field comes next, and fewer missed fields, especially for screen-magnifier users. Put labels directly above their inputs, close enough that label and input are read in one focus, and stack checkbox and radio groups too.

To reduce height, place only short related fields side by side, such as expiry and CVC, inside the one column. If the form is still long, split it into steps with progress, or group fields under headings.

Field width matches the expected input, never the container: a postcode field is as wide as a postcode, which also sets the expectation for what to type.

## Order by importance

The most important content sits near the top and the leading edge. Within a row, identifying content leads and metadata and actions trail. Visual order matches DOM order, so never move content out of source sequence with `order`, `row-reverse` or grid placement. See [grouping-and-alignment.md](grouping-and-alignment.md#order-by-importance).

## Order buttons by importance

Order actions from most to least important, and align them to the same edge as the content. Right-aligned actions get missed on wide screens and by magnifier users, and the primary action is the one most people need first. On mobile, stack them full-width in the same order, so either hand can reach them.

On a multi-step form, keep the primary forward action leading and put a tertiary "Back" at the top-left, where browser and mobile back controls already live, rather than a prominent back button beside "Next".

## One primary action per view

Give each view one primary action. Once a view has more than 3 secondary actions, put them behind a menu. Prefer a short view that links deeper over one long view that shows everything at the top level. `better-colors` owns how color marks the primary action.

## Hint at hidden content

Every piece of off-screen or collapsed content needs a visible cue. Use the project's established cue, let the next item peek `16–32px` past the scroll edge or show a disclosure control.

People don't use what they can't see, so hide only what stays discoverable. Progressive disclosure is the deliberate version: show the field only when it applies, such as a mobile number behind its opt-in checkbox, and trade a small interaction cost for a large drop in cognitive load.

A truncated value the user needs has a way to the full text: an expand control, a detail view or a tooltip that is also keyboard-reachable. Truncation mechanics are `better-typography`'s. Recipes are in [spacing-and-adaptivity.md](spacing-and-adaptivity.md#hint-at-hidden-content).

## Borderless controls need more clearance

Without an established density system, start with `12px` between adjacent bordered or filled controls. Leave `24px` between the visible glyphs of borderless text and icon controls, counting each button's own padding. Compact layouts may use less, as long as hit areas never overlap and the controls stay distinct. See [spacing-and-adaptivity.md](spacing-and-adaptivity.md#borderless-controls-need-more-clearance).

## Inset buttons from the edges

In content layouts, keep full-width buttons inside the layout margins, starting near `16px` inline on mobile. Edge-to-edge actions work when they follow established platform chrome, account for safe areas and stay distinguishable from system UI. See [spacing-and-adaptivity.md](spacing-and-adaptivity.md#inset-buttons-from-the-edges).

## Content bleeds, controls float

Backgrounds and media extend to the viewport edges. Controls and text stay inside the layout margins and safe areas. `env(safe-area-inset-*)` is non-zero only when the viewport meta includes `viewport-fit=cover`.

Content scrolls beneath sticky chrome. Set `scroll-padding-block-start` to the sticky header's height, so anchored targets and focused elements never land under it. See [spacing-and-adaptivity.md](spacing-and-adaptivity.md#content-bleeds-controls-float).

## Hold structure until it breaks

Breakpoints come from the content, not device presets. Keep the expanded layout until it stops fitting, then collapse. Prefer container queries for component-level adaptation, and test the smallest and largest supported sizes first. Start from the smallest screen: the restricted width forces priority and removal, and the larger layout then inherits the simpler interface. See [spacing-and-adaptivity.md](spacing-and-adaptivity.md#hold-structure-until-it-breaks).

## Plan for growth and clipping

Translated strings grow, and short ones grow proportionally more, so a one-word button label is the riskiest thing on the screen. Size text containers with `max-width` and `min-height`, never a fixed width or height, and let rows wrap. Test with pseudo-localization and one long-string locale such as German.

Never park a critical action where resizing, zoom or scrolling clips it. Keep it in the normal flow or in stable chrome. When a long value must be cropped, crop it in the middle rather than the end, so the part that differs between similar strings survives. See [spacing-and-adaptivity.md](spacing-and-adaptivity.md#plan-for-growth-and-clipping).

## Keep actions near their subject

The closer and larger a target, the faster it is to hit (Fitts's Law). Put a control beside the thing it changes, not at the far end of the row, and keep the path between a trigger and its menu short: a menu opened from the top-left closes at the top-left. This is the spatial half of the interaction cost `better-interface` measures.

## Align mixed text on the baseline

Text of different sizes in one row aligns on its baseline, not its vertical centre, so the bottom edge stays straight and the eye follows it. It matters most where a small unit sits beside a large number, such as `/month` beside a price.

## Before you finish

| Detection pattern | Fix |
| --- | --- |
| `grid-template-columns: … 1fr` or a flex child holding long text or a wide table, overflowing its track | `minmax(0, 1fr)` on the track, `min-width: 0` on the flex child |
| `width: 100vw` | `width: 100%`; `100vw` includes the scrollbar and scrolls horizontally on desktop |
| `height: 100vh` on a full-height mobile pane | `100dvh` tracks the toolbar. The on-screen keyboard resizes only the visual viewport, so keep the bottom action in stable chrome |
| `height:` with a fixed length on a box holding text | `min-height`, or `max-height` with `overflow-y: auto` |
| `@media (max-width: …)` inside a reusable component | `@container` on the component's parent |
| `container-type: inline-size` on a flex item, inline-block or absolute element with no width | Give it a definite width; size containment collapses a shrink-to-fit box to zero |
| `env(safe-area-inset-*)` with no `viewport-fit=cover` in the viewport meta | Add it, or the insets resolve to `0` |
| `inset-inline-*` or `*-inline-*` combined with `safe-area-inset-left` or `-right` | Physical `left` or `right` with the matching inset, plus a `[dir="rtl"]` override |
| `float: left` on mirrored UI | `float: inline-start` |
| `translateX` or `background-position: left` on mirrored UI | A `[dir="rtl"]` override; neither has a logical form |
| Sticky header with no `scroll-padding-block-start` | Set it to the header height |
| A form laid out in multiple columns | One column, labels above their inputs |
| Every input stretched to the container width | A width matching the expected input |
| A label `32px` from its input while sections sit `16px` apart | Closeness that matches relatedness |
| Mixed-size text in one row aligned with `items-center` | Align on the baseline |

## Reporting

**Verification.** Without a browser, check logical properties in place of physical ones, container and media queries against the supported viewport list and DOM order against visual order. With one, check every supported width, 320px, 200% zoom and the RTL mirror. Report every check you could not run as `Not verified`.

A standalone review takes its severity ladder and format from [reporting.md](reporting.md).
