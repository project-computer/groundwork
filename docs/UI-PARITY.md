# UI & requirement parity — native apps vs the original web app

Audit requested before release (Dec 12, 2026): do the native apps in
`apps/` match the UI and requirements of the original VetCare web
app (`apps/desktop`, the former `apps/clinic`)?

> **Dec 14 update (ADR-0036):** the native desktop shells (Linux,
> Windows, macOS columns below) were deleted — desktop is now the
> web UI in a Tauri shell, so desktop/web parity is exact by
> construction. Android/iOS columns remain the live parity surface;
> app folders are `apps/*` (ADR-0045).
>
> **Dec 16 update (ADR-0046):** Android and iOS now move to the Expo
> app (`apps/mobile`, running the TS `clinic-core`); the former
> native mobile apps are frozen and will be retired once the Expo app
> passes the parity and pilot gates. The **Android column below is
> the parity bar** for the Expo app. The table and audit notes below
> are the Dec 12–14 snapshot of the former shells (including the
> deleted desktop shells) — read them as the historical record and
> parity checklist, not as the current app inventory. Desktop/web
> parity is unchanged (Tauri, ADR-0036).

**Short answer:** the P0 workflows are functionally present in every
native app — same domain rules (shared Rust core), same on-device
store, same data files — but the presentation is platform-native and
simpler than the web UI in the places noted below. Nothing from
P0 (`docs/PLAN.md`) is missing outright; polish-level surfaces
(calendar grid, photo thumbnails) are still partial, while POS
cart/reports and the visit review summary landed on all
natives in the Dec 13 follow-ups.

Legend: ✓ present · ◐ present in simpler form · ✗ absent in natives

| Requirement (web) | Web | Linux | Android | iOS/macOS | Windows |
|---|---|---|---|---|---|
| Onboarding (name clinic) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Patients list + search | ✓ | ✓ | ✓ | ✓ | ✓ |
| Patient register dialog | ✓ fields | ◐ inline form | ◐ inline form (full fields incl. allergies/alerts) | ◐ inline form | ◐ inline form |
| Patient profile: Overview tab | ✓ | ◐ detail card | ✓ tab (owner, recent visits, alerts) | ◐ detail card | ◐ detail card |
| Patient profile: Visit history tab | ✓ | ◐ in detail | ✓ tab (follow-up shown) | ◐ in detail | ◐ in detail |
| Patient profile: Files tab (view photos) | ✓ thumbnails | ◐ list + attach/delete + viewer window | ✓ thumbnails + viewer, attach/delete | ◐ same (+viewer) | ◐ same (+viewer) |
| Visit encounter: CC/Hx | ✓ | ✓ | ✓ | ✓ | ✓ |
| Visit: PE structured vitals + notes | ✓ | ✓ | ✓ | ✓ | ✓ |
| Visit: Assessment + diagnoses list | ✓ | ✓ add/list | ✓ add/list | ✓ add/list | ✓ add/list |
| Visit: TX items | ✓ | ✓ add/list | ✓ add/list | ✓ add/list | ✓ add/list |
| Visit: RX items | ✓ | ✓ add/list | ✓ add/list | ✓ add/list | ✓ add/list |
| Visit: Plan + follow-up | ✓ | ◐ plan text | ✓ plan + follow-up date | ◐ plan text | ✓ plan + follow-up date |
| Visit review dialog (printable summary) | ✓ | ✓ review window | ✓ review dialog | ✓ review sheet | ✓ review dialog |
| Appointments: month calendar + time grid | ✓ | ◐ day list (◀ ▶ Today) | ✓ month calendar + day list | ◐ day list (◀ ▶ Today) | ✓ month calendar + day list |
| Appointments: booking dialog + clash warning | ✓ | ✓ form + warning | ✓ | ✓ | ✓ |
| Appointments: waiting queue + walk-in | ✓ | ✓ | ✓ | ✓ | ✓ |
| Appointment lifecycle actions | ✓ | ✓ buttons | ✓ buttons | ✓ buttons | ✓ buttons |
| Pharmacy: product catalog + stock | ✓ | ✓ derived stock | ✓ (+low-stock) | ✓ (+low-stock) | ✓ (+low-stock) |
| Pharmacy: receive stock (batch/expiry) | ✓ dialog | ✓ inline | ✓ inline | ✓ inline | ✓ inline |
| Pharmacy: POS cart + billing/receipts | ✓ | ◐ POS cart + charge + receipt | ✓ cart + charge + receipts | ◐ same | ✓ cart + charge + receipts |
| Pharmacy: dispensing from prescription | ✓ | ◐ FEFO dispense action | ◐ same | ◐ same | ◐ same |
| Pharmacy: stock adjust | ✓ dialog | ✓ core action | ✓ core action | ✓ core action | ✓ core action |
| Pharmacy: suppliers CRUD | ✓ panel | ◐ create-by-name on receive | ✓ list/add/edit + receive by supplier | ◐ same | ✓ list/add/edit |
| Pharmacy: reports + compliance workspace | ✓ | ◐ reports + compliance sections | ✓ period reports, top products, license profile, export | ◐ same | ◐ reports + compliance sections |
| Settings: clinic profile | ✓ | ✓ | ✓ | ✓ | ✓ |
| Settings: backup / restore / snapshots list | ✓ | ◐ backup+restore+snapshot list/restore | ✓ backup/restore + snapshot list/restore | ◐ same | ◐ same |
| Settings: JSON export | ✓ | ✓ | ✓ | ✓ | ✓ |
| Settings: sync (register/push/pull, conflicts) | ✓ panel + conflict banner | ◐ panel, manual pull-apply | ✓ panel + conflict banner (keep mine/theirs) | ◐ same | ◐ same |
| Settings: CSV import + report | ✓ (+xlsx) | ◐ CSV only | ✓ CSV + XLSX + preview | ◐ CSV only | ◐ CSV only |
| Settings: import VetCare file (merge) | ✓ | ✗ (restore covers replace) | ✓ merge import (core `import.merge`) | ✗ | ✓ merge import (core `import.merge`) |
| Languages EN/TH | ✓ full (Lingui) | ✗ EN labels | ✓ TH chrome + form labels | ✗ EN labels | ✓ TH localization |
| Theme: light/dark | ✓ toggle | ✓ system (GTK) | ✓ system | ✓ system | ✓ system |
| Design tokens (colors/type/radii) | ✓ source | ✓ generated GTK CSS + LINE Seed | ✓ hex tokens + LINE Seed | ✓ dynamic token colors + LINE Seed | ✓ ThemeDictionaries brushes + LINE Seed |
| Web visual restyle (cards/sidebar/type) | source of truth | ◐ sidebar + token CSS | ◐ rail + SectionCards | ◐ SectionCards + chrome | ◐ card Borders + brushes |
| Offline PWA install | ✓ web only | — | — | — | — |
| Daily snapshots (7) | desktop/none web | ✓ core (no list UI) | ✓ core + list/restore UI | ✓ core | ✓ core |

## Web visual restyle (Dec 13, 2026 — v0.6.2)

Native shells now mirror the web app's look instead of each
platform's defaults, driven by the same `contracts/design/tokens.json`
and LINE Seed Sans TH fonts (TTFs converted from the canonical
woff2 in `contracts/design/fonts/`, copied by `tools/vetcare-codegen`):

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

## Day board, POS cart & visit review (Dec 13, 2026 — follow-up)

Linux, Android and iOS/macOS gained the three surfaces in one
pass; Windows gained equivalents (month calendar, POS cart,
reports/compliance, visit review) in its own Dec 13 pass:

- **Appointments day board:** list scoped to one clinic day
  (+07:00 bucketing, so 00:00–07:00 ICT walk-ins land on the
  clinic day) with ◀ Prev / Today / Next ▶ navigation; the
  waiting-queue count is for the selected day. Lifecycle exits
  are uniform: `booked` → check-in/cancel/no-show, `checked_in`
  → start/cancel/no-show, `in_consult` → complete/cancel.
- **Pharmacy POS:** cart (merge-by-product, remove lines,
  discount capped at subtotal, payment method) charged through
  the core `sale.create` (multi-line FEFO allocation with the
  working-ledger oversell guard); sales history with a receipt
  view; Reports (sales today/total, purchases total, stock
  value at cost) and Compliance (expired, expiring within
  90 days, low stock) sections. The single-product
  sell/dispense action remains for clinical dispensing.
- **Visit review:** "Review summary" next to Save encounter
  shows the printable summary (patient/MRN/species, opened,
  CC/Hx, PE vitals + notes, assessment + diagnoses, TX, RX,
  plan) built from the editor state — GTK text window on
  Linux, dialog on Android/Windows, sheet on iOS/macOS.

## Android parity pass (Dec 13, 2026 — follow-up)

Android closed its remaining table gaps in one pass (other
platforms unchanged by this pass):

- **Appointments:** month calendar (Monday-start 6-week grid,
  per-day counts, tap a day to open it and pre-fill booking)
  above the day list; editing the booking slot re-arms the
  clash warning so an acknowledgement only applies to the exact
  slot that clashed.
- **Patients:** profile split into Overview / Visit history /
  Documents & photos tabs (recent visits + follow-up on
  Overview, full history, photo thumbnails with tap-to-view);
  patient edit dialog (`patient.update`); register form gained
  weight/microchip/allergies/medical alerts (core
  `patient.register` now accepts them).
- **Visits:** follow-up date on the plan, RX frequency/duration,
  and a Share button on the review summary (Android share sheet).
- **Pharmacy:** suppliers list/add/edit (`supplier.upsert`)
  with purchase counts, receive-stock by existing supplier;
  Reports gained a period selector (today/7d/30d/all), bills,
  average sale, refunds, top products and stock-health counts;
  Compliance gained the license profile (`pharmacy.update`),
  needs-attention gaps (missing license/practitioner,
  unclassified products, expired stock) and a compliance
  records export file.
- **Settings:** import became preview-then-confirm for CSV,
  .xlsx (read in-app to CSV text; no new dependency) and
  VetCare .json merge via the new core `import.merge` action
  (merge-by-id, MRN renumbering, `recordsKept` report — the
  same action the Windows shell uses); fixed the CSV import
  adopting no document (it checked a reply field the core
  never sends). Sync gained the conflict banner: keep this
  device's version (core `sync_resolve_keep_local` rebase +
  push) or use the server copy (forced pull).
- **Languages:** all Android form labels, section titles and
  buttons now go through `stringResource` (`values-th` from
  the shared catalog via `tools/vetcare-codegen` KEYS), so
  Thai covers the forms, not just chrome. Status/error
  sentences remain English, as on other natives.
- **Responsive shell + onboarding (web look):** wide screens
  get the web sidebar (paw logo, "Clinic workspace", accent
  selection pill, clinic footer); phones get the web mobile
  pattern — hamburger drawer over full-width content — so
  forms/tabs no longer squeeze beside a permanent rail.
  Onboarding mirrors web (centered card, paw badge, centered
  labels, full-width submit, footer chips); the patients list
  gained web stat chips and the dashed empty state. Verified
  on the emulator in light/dark and EN/TH, including the full
  register → visit → pharmacy → backup flows.

## Linux look & feel + startup fixes (Dec 14, 2026 — follow-up)

- **Linux onboarding mirrors web/Android:** narrow centered card,
  centered title/subtitle, labeled Clinic name / Timezone / Pharmacy
  fields, token-green submit button, and the muted chips row
  ("Works offline · Data stays on this computer · English & Thai",
  localized via the generated strings). The sidebar is hidden until
  setup completes, then shown with Patients active — the full-screen
  first-run pattern web/Android use. No paw badge: GTK renders the
  emoji paw in platform blue, so it was omitted rather than off-token.
- **Buttons/focus rings are token-green:** the generated GTK CSS now
  sets `background-image: none` on buttons/entries/cards (Adwaita's
  theme gradient was painting over `background-color`, turning
  primary buttons `#3282E4` blue instead of primary `#55785A`) and a
  `:focus-visible` outline in `@vetcare_primary`. Verified by
  screenshot pixel sampling.
- **Startup fix:** removed a duplicate append of the patient-detail
  buttons (`gtk_box_append` Gtk-CRITICAL on every launch); the
  sidebar status label now wraps within its column
  (`max_width_chars`).
- **Android:** current build verified on the emulator (installs and
  launches; onboarding paw badge, labels, chips, and sage submit
  match web).
- **Apple/Windows onboarding** is unchanged this pass (simpler
  placeholder forms; token-tinted primary buttons — vetcarePrimary
  tint / `PrimaryBrush` — verified by inspection; both compile only
  in CI on their native runners).

## What "same build" means here

- **Data:** identical. All natives open the same SQLite document +
  `photos/` layout through `crates/vetcare/storage`; a clinic's data
  moves between web/desktop/mobile unchanged (web backup ZIPs restore
  on natives and vice versa — same container format).
- **Rules:** identical where it matters — document guards, MRN
  sequencing, appointment transitions + clash warnings, FEFO stock
  allocation, ledger-derived quantities, CSV import semantics all
  come from `crates/vetcare/domain` / the storage engine validators.
- **Screens:** same six features everywhere (onboarding, patients,
  visits, appointments, pharmacy, settings) with the same fields and
  lifecycle rules; presentation followed each platform's idioms
  rather than copying the web DOM 1:1. (Dec 16, ADR-0046: the Expo
  app's presentation follows ADR-0041 — RN primitives, token-level
  parity with web.)

## Known follow-ups (not release blockers for the P0 trial)

1. Calendar month/time-grid in natives (month calendar landed on
   Android/Windows; day list is the interim on Linux/Apple).
2. Photo thumbnails in natives (Android done; list + viewer window
   exist today elsewhere).
3. Pharmacy compliance *workspace* parity with web (reports +
   compliance sections on all natives; Android's period/license/
   export pass is the deepest).
4. Full TH localization for Linux/iOS/macOS form labels
   (Android/Windows done).
5. Snapshot list/restore UI in natives (Android done; core already
   keeps them everywhere).
6. Visit review *print* output (summary dialogs/sheets/shares on
   natives; VetCare-file merge import is done on Android/Windows
   via core `import.merge`).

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
