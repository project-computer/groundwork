# Shared design assets (VetCare)

Canonical look-and-feel inputs for the VetCare web UI. The hotel app uses the
`@vetcare/design-tokens` workspace package instead.

- `tokens.json` - semantic colors (light + dark), radii, shadows and the
  font stack. The generated CSS copy lives at
  `apps/web/src/shared/styles/tokens.generated.css`; keep the two in sync.
- `fonts/` - LINE Seed Sans TH (self-hosted, offline): woff2 for web, TTF
  copies for the mobile companion.
- `icons/` - source app icon (`icon.png`).
