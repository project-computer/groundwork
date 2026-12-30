# VetCare brand mark

**Dr. Paws** — a friendly golden puppy vet, built from the original concept
(vet + pet in one icon) as a flat cartoon mark in the same family as the
ERPKAE beaver-constructor icon.

![VetCare mascot layers check](vetcare-layers-check.png)

## Design notes

- One character says "veterinary clinic": the golden puppy is the pet, the
  green scrub cap with the paw emblem and the teal stethoscope make it the vet.
- The paw emblem on the cap replaces the old paw-print block, so the mark still
  ties back to the previous VetCare logo.
- The stethoscope teal and the navy/teal of the line-art concept icon carry
  over as the cool accent; the cap uses the VetCare green family.
- Palette: ink `#12241B`, halo `#1A3124`, cap `#5D8765` / band `#4A7254`,
  fur `#E4A35A` / ears `#C07C42`, muzzle `#F6E3C4`, stethoscope `#3E9E93`,
  chest piece `#E9C36B`.

## Layers

- **Adaptive circle / squircle** — full icon (ink background, halo, mascot).
- **Maskable / Android adaptive foreground** — mascot scaled to 0.76 around
  its visual centre (safe zone), with a solid `#12241B` background layer.
- **Monochrome** — true alpha silhouette (white with transparent cut-outs for
  eyes, nose, mouth, inner ears, cap brim gap, paw emblem and chest piece), so
  Android can tint it for themed icons. No colour survives into the mono layer.

## Files

| File | Purpose |
|---|---|
| `vetcare-mascot.svg` | Master 1024 icon (source of truth; `bg:start/end` and `mark:start/end` markers split background from mascot) |
| `vetcare-mascot-monochrome.svg` | Single-colour silhouette with real cut-outs |
| `vetcare-layers-check.png` | Review sheet: adaptive circle, adaptive squircle, monochrome on dark at 145 / 82 / 48 px |
| `render-brand-assets.mjs` | Renders every PNG/ICO asset and this sheet |

## Regenerate

```bash
node docs/branding/render-brand-assets.mjs
```

The script borrows the Playwright Chromium already installed for `@vetcare/web`
and writes:

- `apps/web/public/` — `favicon.svg`, `favicon.ico` (16/32/48), `favicon-32x32.png`,
  `favicon-64x64.png`, `apple-touch-icon.png`, `icon.png`, `pwa-192x192.png`,
  `pwa-512x512.png`, `pwa-maskable-512x512.png`
- `apps/mobile/assets/` — `icon.png`, `android-icon-background.png`,
  `android-icon-foreground.png`, `android-icon-monochrome.png`, `favicon.png`,
  `splash-icon.png`

## Where it is used

- **Web first-run/login screen** (`apps/web/src/features/onboarding/`): a plain, calm two-column welcome screen adapted from the ERPKAE sign-in layout — a soft medical-green brand panel with the mascot, a simple statement and three product highlights beside the form (appearance switch, clinic details, local-first reminders).
- **Web shell**: sidebar, boot screen and read-only tab use the same mark
  through `apps/web/src/shared/ui/brand-mark.tsx`.
- **Mobile**: app icon and Android adaptive layers wired in
  `apps/mobile/app.json`.
