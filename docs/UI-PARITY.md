# UI & requirement parity — native apps vs the original web app

Audit requested before release (Dec 12, 2026): do the native apps in
`platforms/` match the UI and requirements of the original VetCare web
app (`platforms/web`, the former `apps/clinic`)?

**Short answer:** the P0 workflows are functionally present in every
native app — same domain rules (shared Rust core), same on-device
store, same data files — but the presentation is platform-native and
simpler than the web UI in the places noted below. Nothing from
P0 (`docs/PLAN.md`) is missing outright; polish-level surfaces
(calendar grid, POS cart, reports, photo thumbnails) are partial.

Legend: ✓ present · ◐ present in simpler form · ✗ absent in natives

| Requirement (web) | Web | Linux | Android | iOS/macOS | Windows |
|---|---|---|---|---|---|
| Onboarding (name clinic) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Patients list + search | ✓ | ✓ | ✓ | ✓ | ✓ |
| Patient register dialog | ✓ fields | ◐ inline form | ◐ inline form | ◐ inline form | ◐ inline form |
| Patient profile: Overview tab | ✓ | ◐ detail card | ◐ detail card | ◐ detail card | ◐ detail card |
| Patient profile: Visit history tab | ✓ | ◐ in detail | ◐ in detail | ◐ in detail | ◐ in detail |
| Patient profile: Files tab (view photos) | ✓ thumbnails | ◐ list + attach/delete + viewer window | ◐ same (+viewer) | ◐ same (+viewer) | ◐ same (+viewer) |
| Visit encounter: CC/Hx | ✓ | ✓ | ✓ | ✓ | ✓ |
| Visit: PE structured vitals + notes | ✓ | ✓ | ✓ | ✓ | ✓ |
| Visit: Assessment + diagnoses list | ✓ | ✓ add/list | ✓ add/list | ✓ add/list | ✓ add/list |
| Visit: TX items | ✓ | ✓ add/list | ✓ add/list | ✓ add/list | ✓ add/list |
| Visit: RX items | ✓ | ✓ add/list | ✓ add/list | ✓ add/list |link ✓ add/list |
| Visit: Plan + follow-up | ✓ | ◐ plan text | ◐ plan text | ◐ plan text | ◐ plan text |
| Visit review dialog (printable summary) | ✓ | ✗ | ✗ | ✗ | ✗ |
| Appointments: month calendar + time grid | ✓ | ◐ sorted list | ◐ sorted list | ◐ sorted list | ◐ sorted list |
| Appointments: booking dialog + clash warning | ✓ | ✓ form + warning | ✓ | ✓ | ✓ |
| Appointments: waiting queue + walk-in | ✓ | ✓ | ✓ | ✓ | ✓ |
| Appointment lifecycle actions | ✓ | ✓ buttons | ✓ buttons | ✓ buttons | ✓ buttons |
| Pharmacy: product catalog + stock | ✓ | ✓ derived stock | ✓ (+low-stock) | ✓ (+low-stock) | ✓ (+low-stock) |
| Pharmacy: receive stock (batch/expiry) | ✓ dialog | ✓ inline | ✓ inline | ✓ inline | ✓ inline |
| Pharmacy: POS cart + billing/receipts | ✓ | ◐ sell/dispense direct (core action) | ◐ same | ◐ same | ◐ same |
| Pharmacy: dispensing from prescription | ✓ | ◐ FEFO dispense action | ◐ same | ◐ same | ◐ same |
| Pharmacy: stock adjust | ✓ dialog | ✓ core action | ✓ core action | ✓ core action | ✓ core action |
| Pharmacy: suppliers CRUD | ✓ panel | ◐ create-by-name on receive | ◐ same | ◐ same | ◐ same |
| Pharmacy: reports + compliance workspace | ✓ | ✗ | ✗ | ✗ | ✗ |
| Settings: clinic profile | ✓ | ✓ | ✓ | ✓ | ✓ |
| Settings: backup / restore / snapshots list | ✓ | ◐ backup+restore+snapshot list/restore | ◐ same | ◐ same | ◐ same |
| Settings: JSON export | ✓ | ✓ | ✓ | ✓ | ✓ |
| Settings: sync (register/push/pull, conflicts) | ✓ panel + conflict banner | ◐ panel, manual pull-apply | ◐ same | ◐ same | ◐ same |
| Settings: CSV import + report | ✓ (+xlsx) | ◐ CSV only | ◐ CSV only | ◐ CSV only | ◐ CSV only |
| Settings: import VetCare file (merge) | ✓ | ✗ (restore covers replace) | ✗ | ✗ | ✗ |
| Languages EN/TH | ✓ full (Lingui) | ✗ EN labels | ◐ TH chrome + main actions, form labels EN | ✗ EN labels | ✗ EN labels |
| Theme: light/dark | ✓ toggle | ✓ system (GTK) | ✓ system | ✓ system | ✓ system |
| Design tokens (colors/type/radii) | ✓ source | ✓ generated GTK CSS + LINE Seed | ✓ hex tokens + LINE Seed | ✓ dynamic token colors + LINE Seed | ✓ ThemeDictionaries brushes + LINE Seed |
| Web visual restyle (cards/sidebar/type) | source of truth | ◐ sidebar + token CSS | ◐ rail + SectionCards | ◐ SectionCards + chrome | ◐ card Borders + brushes |
| Offline PWA install | ✓ web only | — | — | — | — |
| Daily snapshots (7) | desktop/none web | ✓ core (no list UI) | ✓ core | ✓ core | ✓ core |

## Web visual restyle (Dec 13, 2026 — v0.6.2)

Native shells now mirror the web app's look instead of each
platform's defaults, driven by the same `shared/design/tokens.json`
and LINE Seed Sans TH fonts (TTFs converted from the canonical
woff2 in `shared/design/fonts/`, copied by `tools/vetcare-codegen`):

- **Android:** LINE Seed typography, token color scheme (light +
  dark verified on emulator), 6dp buttons / 8dp cards, left
  navigation rail with accent selection (web sidebar), `SectionCard`
  form sections and card list rows on every screen.
- **Linux:** generated GTK stylesheet (`@define-color` tokens,
  `.sidebar` / `.nav-button.active` accent pill in the sidebar,
  card list rows, 6px controls), LINE Seed installed from the
  binary into the user fonts dir at startup and bundled in the
  AppImage (`usr/share/fonts/vetcare` + `XDG_DATA_DIRS`).
- **iOS/macOS:** dynamic light/dark token colors, LINE Seed via
  `UIAppFonts`, green tint for prominent buttons, `SectionCard`
  form sections and card rows in the shared `VetCareAppleKit`
  views, token background at both app roots.
- **Windows:** ThemeDictionaries brushes from the generated
  `Tokens.xaml`, token-colored primary buttons, card `Border`s
  around every form section, LINE Seed registered privately at
  startup (`AddFontResourceEx`) from `Assets/Fonts`.

Functional gaps below (calendar grid, POS cart/reports, visit
review dialog, full TH form labels outside Android) are unchanged
by the restyle — presentation now matches; those surfaces remain
simpler list/form versions of the web screens.

## What "same build" means here

- **Data:** identical. All natives open the same SQLite document +
  `photos/` layout through `core/vetcare-storage`; a clinic's data
  moves between web/desktop/mobile unchanged (web backup ZIPs restore
  on natives and vice versa — same container format).
- **Rules:** identical where it matters — document guards, MRN
  sequencing, appointment transitions + clash warnings, FEFO stock
  allocation, ledger-derived quantities, CSV import semantics all
  come from `core/vetcare-domain` / the storage engine validators.
- **Screens:** same six features everywhere (onboarding, patients,
  visits, appointments, pharmacy, settings) with the same fields and
  lifecycle rules; presentation follows each platform's idioms
  (GTK4, Material 3, SwiftUI, WinUI Fluent) rather than copying the
  web DOM 1:1.

## Known follow-ups (not release blockers for the P0 trial)

1. Calendar month/time-grid in natives (list is the interim).
2. Photo viewing/thumbnails in natives (attach/delete/list today).
3. Pharmacy POS cart/receipts, reports, compliance workspace.
4. Full TH localization for Linux/iOS/macOS/Windows form labels;
   Android form labels.
5. Snapshot list/restore UI in natives (core already keeps them).
6. Visit review/print summary; VetCare-file merge import on natives.

## Core-action parity (Dec 12 review follow-up)

- Patient registration, appointment book/transition/walk-in,
  visit-start, and all pharmacy mutations (product.create,
  purchase.receive, stock.adjust, sale.dispense FEFO) are applied by
  the Rust core (`applyClinicAction` / `applyPharmacyAction`) on
  Linux/Android/iOS/macOS/Windows — shells send intents and adopt the
  returned document.
- Load failure ≠ empty store on every platform; failed MRN/quantity
  calls surface errors (no fabricated `PT-…-0001`); stable error codes
  ride beside messages; the version handshake is enforced at engine
  open; the FFI boundary panic-guards calls; sync runs off the UI
  thread (GTK worker + main-loop poll, Android IO dispatcher, Swift
  detached tasks, WinUI `Task.Run`).
