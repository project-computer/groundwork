# 0041 — UI strategy: native RN primitives, web stays Base UI

- Status: accepted
- Date: 2026-12-15
- Extends ADR-0008.
- **Context.** Web primitives are React-DOM + Base UI + Tailwind classes;
  patterns (Modal/DataTable/DatePicker) are DOM-specific. Token *values* are
  shared data.
- **Decision.** Two UI implementations, one token source:
  - Web/desktop: unchanged Base UI primitives + patterns + `index.css`.
  - Mobile: RN primitives in `apps/mobile/src/components/` (`Screen`, `Field`,
    `Sheet`, `ListRow`, `SegmentedControl`, …) styled from
    `packages/design-tokens`; “one shell per shape” applies *within* mobile.
    No attempt to render DOM components on RN, and no RN components in web.
  - Native interactions only with a named job: Gesture Handler swipe actions
    (check-in/complete on Today rows), Reanimated for list-entry/shared
    motion, pull-to-refresh, haptics on destructive/confirm actions, camera +
    barcode scan (SKU/MRN search), bottom sheet for quick actions via RN
    `Modal`-based shell first — a sheet library is added only if the shell
    proves insufficient (avoid-library rule).
- **Alternatives.** *Shared component library rendering both:* no such layer
  exists for Base UI → RN; forcing one would compromise both. *WebView for
  complex screens:* allowed case-by-case (reports/print), never as the shell.
- **Consequences.** Visual parity is token-level (color/type/radius), not
  pixel-level; mobile layouts are designed for touch (44pt targets, thumb
  reach) rather than shrunk desktop tables.

