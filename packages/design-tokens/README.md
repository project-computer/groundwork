# @vetcare/design-tokens

The VetCare look-and-feel, unchanged from the pre-migration design system.

| File | Consumer |
|---|---|
| `src/tokens.json` | Canonical source (semantic colors for light/dark, radius, font) |
| `src/tokens.css` | Web: CSS custom properties on `:root` / `.dark` |
| `src/index.ts` | Mobile: typed palette, radius and font constants |

The web app imports `tokens.css` and maps the variables to Tailwind utilities
with `@theme inline` in `apps/web/src/styles.css`. The mobile app reads the
typed palette in `apps/mobile/src/theme.ts`.

When a token changes, update `tokens.json` first, then mirror it in
`tokens.css` and `index.ts`.
