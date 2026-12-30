# Groundwork user guide

One illustrated guide to every product page and use case in the monorepo:

- **VetCare clinic workspace** (web/PWA) — patients, visits and clinical notes
  (including inline note photos), appointments and queue, pharmacy workspace,
  settings, backup/import and device sync.
- **Hotel back office** — rooms, room types, guests, bookings and hotel settings.

Every picture in this guide is a real screenshot of the running products,
captured automatically by the Playwright scene tests
(`apps/web/e2e/pages/scenes.spec.ts` and `apps/hotel/e2e/scenes.spec.ts`).
The scene tests seed deterministic sample records (Baan Sathorn Animal Clinic,
Sathorn Grand Hotel) — never real patient or guest data — drive each page or
dialog in a browser, assert what is on screen, and write the PNG to
`docs/screenshots/`.

Regenerate the pictures after UI changes with the scenes themselves (the tests
fail if a scene breaks, so the guide cannot silently drift):

```bash
pnpm --filter @vetcare/web exec playwright test e2e/pages/scenes.spec.ts
pnpm --filter @groundwork/hotel test:pages
```

## Contents

- [Part 1 — VetCare clinic workspace](#part-1--vetcare-clinic-workspace)
  - [1. First run and onboarding](#1-first-run-and-onboarding)
  - [2. Patients](#2-patients)
  - [3. Visits and clinical notes](#3-visits-and-clinical-notes)
  - [4. Appointments and queue](#4-appointments-and-queue)
  - [5. Pharmacy workspace](#5-pharmacy-workspace)
  - [6. Settings, backup, import and sync](#6-settings-backup-import-and-sync)
  - [7. Dark theme and Thai language](#7-dark-theme-and-thai-language)
- [Part 2 — Hotel back office](#part-2--hotel-back-office)
  - [1. Rooms](#1-rooms)
  - [2. Room types](#2-room-types)
  - [3. Guests](#3-guests)
  - [4. Bookings](#4-bookings)
  - [5. Hotel settings and export](#5-hotel-settings-and-export)
  - [6. Thai language and dark theme](#6-thai-language-and-dark-theme)
- [Part 3 — Platform coverage and screenshot index](#part-3--platform-coverage-and-screenshot-index)

---

## Part 1 — VetCare clinic workspace

The clinic workspace runs in the browser (installable as a PWA, works offline)
and on the companion mobile app. Records live on the device; a clinic can add
a sync server so several computers share the same records.

### 1. First run and onboarding

On a new device the app opens on the VetCare welcome screen with Dr. Paws, the
clinic puppy mascot. The calm green brand panel on the left introduces the
workspace with its three pillars — patients & visits, clinical notes, and
appointments & pharmacy — while the form on the right sets up the clinic:
choose the appearance (system, light or dark), then name the clinic and
optionally add a phone number and address. Only the clinic name is required;
everything can be changed later in Settings. A short reminder under the button
restates the local-first promises: works offline, data stays on this computer,
English and Thai.

![VetCare first-run onboarding](screenshots/web/onboarding.png)

### 2. Patients

#### 2.1 Patient list

**Patients** lists every patient with MRN, species, sex, age and owner. The
summary chips count patients, owners and patients with medical alerts. Search
matches name, MRN, owner, phone or microchip; the filters narrow by species and
sort by name. **Register patient** records an owner and patient together.

![Patient list](screenshots/web/patients.png)

#### 2.2 Patient profile

Clicking a patient opens the profile header: name, MRN, species, breed, sex,
age, weight, microchip, plus prominent chips for **medical alerts** and
**allergies**. **Edit** changes the record; **Start visit** opens a new draft
visit for this patient.

Below the header, the **Overview** tab shows the owner's contact card and the
most recent visits with follow-up dates.

![Patient profile overview](screenshots/web/patient-overview.png)

#### 2.3 Visit history

The **Visit history** tab lists every visit for the patient, newest first, so
the full clinical timeline is one click away from the profile.

![Patient visit history](screenshots/web/patient-visit-history.png)

#### 2.4 Documents and photos

The **Documents & photos** tab holds files attached to the patient (photos,
lab reports, PDFs and other documents) outside a specific visit.

- **Add photo** uploads a picture and asks for an optional caption.
- **Add document** attaches a PDF or other file.
- Photos are shown **inline at their natural aspect ratio** (never cropped into
  a tile), with caption, date, size and upload status underneath. Click a
  photo to open the larger preview.
- **Remove** deletes the file. When clinic sync is connected, files upload to
  the clinic store and appear on other devices.

![Patient documents and photos with an inline photo](screenshots/web/patient-documents.png)

### 3. Visits and clinical notes

#### 3.1 Visit list

**Visits** collects every visit in the clinic: drafts, finalized records and
amendments, with patient, date and reason at a glance.

![Visits list](screenshots/web/visits.png)

#### 3.2 Draft clinical record — Split editor

Opening a draft visit shows the editable clinical record. The toolbar offers
two layouts, **Split** and **One box**, plus **Discard**, **Review** and
**Finalize**.

In **Split** layout every section is its own card:

- **CC** — chief complaint
- **Hx** — history
- **PE** — vitals (weight, temperature, heart rate, respiratory rate) and
  findings
- **Assessment** — diagnoses (provisional or confirmed) and clinical notes
- **TX** — treatments performed
- **RX** — prescriptions (medication, dose, route, frequency, duration,
  quantity, instructions)
- **Plan** — next steps and optional follow-up date
- **Files** — photos and documents for this visit

You can paste an image straight into a free-text section (CC, Hx, PE findings,
Assessment, Plan); the pasted photo appears as a strip right under the field
while you write.

![Draft clinical record in Split layout](screenshots/web/encounter-draft.png)

#### 3.3 One box and inline note images

**One box** turns the whole record into one continuous note with section
headers (`CC:`, `Hx:`, `PE vitals:`, …), like a text editor. Toggle between
**Write** and **Preview**:

- Type in the note as usual.
- **Paste an image** (screenshot or copied photo) at the caret. The photo is
  stored as a visit-linked photo attachment — downscaled, saved locally and
  uploaded/synced like any other photo — and embedded in the text as
  `![alt](attachment:<id>)`.
- While writing, a live strip below the editor shows the pasted pictures.
- **Preview** renders the text with the photos **inline at the position they
  were pasted**, the same reading experience as images in a Markdown note.
- If a referenced attachment is deleted or unavailable, its spot keeps a
  labelled **Image not found** placeholder instead of a broken image.
- Pasted photos are not lost if the caret was in a structured section: the
  token is placed in the Plan section so it still saves with the record.

![One box note with a pasted photo rendered inline in Preview](screenshots/web/encounter-note-image.png)

#### 3.4 Finalized record

Finalizing locks the visit as a read-only record in One box view. The banner
shows the local finalized time (for example *Finalized 09:40*), the whole note
renders with its inline photos, and **Amend** starts a new version without
overwriting the signed record.

![Finalized clinical record](screenshots/web/encounter-finalized.png)

#### 3.5 Review dialog

**Review** opens a summary of the record before finalizing (or when reviewing
an amendment): every section in a compact list, with diagnoses, prescriptions
and inline photos rendered in place. Close the dialog to keep editing.

![Review dialog before finalizing](screenshots/web/encounter-review-dialog.png)

### 4. Appointments and queue

#### 4.1 Day view, waiting queue and upcoming

**Appointments & queue** is the front desk's day view. The schedule shows the
selected day's appointments on a time grid with a current-time line. Beside
it the monthly mini calendar jumps to any date, the **Waiting queue** lists
checked-in patients waiting for the vet (with **Start**, **Reschedule**,
**No-show** and **Cancel**, plus **Add walk-in**), and **Upcoming** lists the
next booked appointments.

![Appointments day view with waiting queue](screenshots/web/appointments-day.png)

#### 4.2 Week view

The **Week** mode shows the whole week on one grid. Drag empty space to book,
drag an appointment to move it, or drag its bottom edge to resize it.

![Appointments week overview](screenshots/web/appointments-week.png)

#### 4.3 Month view

The **Month** mode counts appointments per day; select any day to open it in
the day view.

![Appointments month overview](screenshots/web/appointments-month.png)

#### 4.4 Appointment details

Clicking an appointment opens its details: patient, owner, time, reason,
veterinarian, status and the actions for that state (check in, start visit,
reschedule, cancel).

![Appointment details dialog](screenshots/web/appointment-details.png)

#### 4.5 Booking an appointment

**Book appointment** opens a dialog with patient, date, time, duration, reason
and optional veterinarian. Appointments save to the local clinic database
immediately.

![Book appointment dialog](screenshots/web/appointments-booking.png)

#### 4.6 Clash warning

If the chosen veterinarian is already booked at the selected time, the dialog
warns before saving (for example *Dr. Pim Chaiyasit is already booked at
10:00*) so the front desk can pick another time or vet.

![Appointment clash warning](screenshots/web/appointments-clash.png)

### 5. Pharmacy workspace

**Pharmacy** is the shared catalog and stock ledger behind the clinic counter
and the pharmacy store. Every stock change is a ledger movement created by a
purchase, sale, dispensing or adjustment.

#### 5.1 Overview

The landing tab answers "what needs attention today": stock value and counts,
**Today** (sales, completed transactions, pending payments, expired stock),
**Needs attention** (low stock, out-of-stock, expiry risks), recent stock
movements, quick actions (Receive stock, Add product, Manage suppliers) and
setup status (regulatory classification, license profile, cloud sync).

![Pharmacy overview](screenshots/web/pharmacy-overview.png)

#### 5.2 POS (point of sale)

The counter view has three modes — **New sale**, **Open bills** and **Sales
history**. Search or scan a product by name, SKU or barcode; add it to the
cart; set optional customer, discount, payment method and reference; then
**Charge** or **Hold bill**. Nothing is deducted from stock until the sale is
completed. Prescription-only products require a prescription before they can
be sold.

![Pharmacy POS](screenshots/web/pharmacy-pos.png)

#### 5.3 Inventory

**Inventory** lists stock batches with quantities on hand, expiry dates and
status, and offers **Receive stock** and **Adjust stock** (an adjustment is
recorded against the batch with a reason).

![Pharmacy inventory](screenshots/web/pharmacy-inventory.png)

#### 5.4 Products

**Products** is the catalog: pricing, stock tracking, units, minimum stock and
regulatory classification. Products can be added and edited; Rx-only items are
labelled and cannot be added to a counter sale.

![Pharmacy products catalog](screenshots/web/pharmacy-products.png)

#### 5.5 Dispensing

**Dispensing** manages clinical prescriptions and their dispensing. Recording
a dispensing moves stock; billing it is a separate step. This keeps clinic
dispensing traceable from prescription to batch.

![Pharmacy dispensing](screenshots/web/pharmacy-dispensing.png)

#### 5.6 Billing

**Billing** lists every bill issued by counter sales and clinical dispensing,
with its status, payments and refunds. A refund keeps the original sale and
records the amount, a required reason and whether the items went back to
sellable stock (only once, with a single full refund). An unpaid bill can be
voided with a reason; the bill stays in the records as voided. Paid sales are
corrected with a refund, never edited in place.

![Pharmacy billing](screenshots/web/pharmacy-billing.png)

#### 5.7 Purchasing

**Purchasing** records supplier invoices and the batches received against
them. One invoice can carry several products and batches; each received line
adds stock through the ledger.

![Pharmacy purchasing](screenshots/web/pharmacy-purchasing.png)

#### 5.8 Suppliers

**Suppliers** is the directory of who the store buys stock from, with contact
details and notes; add or edit a supplier from here.

![Pharmacy suppliers](screenshots/web/pharmacy-suppliers.png)

#### 5.9 Reports

**Reports** summarizes a selected period (today, last 7 days, last 30 days or all time):
sales and stock KPIs, **Top products** by quantity sold, **Expiry watch**
(batches expired or expiring within three months), **Low stock** (at or below
the product minimum) and **Stock health** (batches with stock, movements,
supplier invoices, bills and refunds).

![Pharmacy reports](screenshots/web/pharmacy-reports.png)

#### 5.10 Compliance

**Compliance** records the license profile the pharmacy operates under
(premises, responsible practitioner, documents) and each product's regulatory
classification. The "What needs attention" list is a checklist of missing
information, not a legal compliance verdict.

![Pharmacy compliance](screenshots/web/pharmacy-compliance.png)

#### 5.11 Pharmacy settings

**Settings** holds the pharmacy details printed on receipts (name, contact,
currency), enabled payment methods and the sync status of the pharmacy
document. At least one payment method stays on.

![Pharmacy settings](screenshots/web/pharmacy-settings.png)

### 6. Settings, backup, import and sync

#### 6.1 Clinic profile, preferences and data

**Settings** starts with the clinic profile shown across the workspace and in
exports, preferences applied immediately (language and theme), and the
**Data** panel: clinic records export (JSON with patients, visits, attachment
metadata, pharmacy stock and the audit trail) with a live count of stored
records.

![Settings — clinic profile, preferences and data](screenshots/web/settings-profile.png)

#### 6.2 Synchronization and devices

**Synchronization** connects this computer to a clinic sync server. Enter the
server address, a device name and the enrolment token; **Connect this device**
enrols the browser with its own revocable device token. Changes made offline
are queued and sent as individual changes once connected. Enrolled devices are
listed with their status and can be revoked individually.

![Settings — synchronization](screenshots/web/settings-sync.png)

#### 6.3 Backup and restore

**Backup & restore** writes a full backup — one file with the records and
every photo — and can restore it on any device. Photos are stored separately
and included in the backup.

![Settings — backup and restore](screenshots/web/settings-backup.png)

#### 6.4 Import records

**Import records** brings owners, patients and visits in from a CSV exported
from a spreadsheet, or from another VetCare export (JSON). Choose a file and
the app validates and previews before importing.

![Settings — import records](screenshots/web/settings-import.png)

### 7. Dark theme and Thai language

Every screen follows the light/dark theme toggle in the top bar, and the
interface is available in English and Thai (the **EN/TH** toggle, or Language
in Settings). Preferences apply immediately on the device.

![Patient list in dark theme](screenshots/web/patients-dark.png)

![Settings in Thai](screenshots/web/settings-thai.png)

---

## Part 2 — Hotel back office

The hotel back office is a separate product on the same Groundwork stack: a
browser UI backed by its own `/v1` API. Screens in this part are driven
against a deterministic API fixture, so they show the same rules the real API
enforces (occupancy, overlap, archive refusal).

### 1. Rooms

#### 1.1 Room board

The **Rooms** board groups room cards by floor. Each card shows the room
number, status pill (**Available**, **Occupied**, **Cleaning**, **Out of
order**, or archived), room type, capacity, nightly rate and notes. An occupied
room also shows the current guest and check-out date. State actions follow the
room's state: **Mark cleaning**, **Mark out of order**, **Mark available**,
**Edit** and **Archive**. Status chips filter the board; **Show archived**
reveals archived rooms.

![Hotel rooms board](screenshots/hotel/rooms-board.png)

#### 1.2 Archived rooms

Archived rooms drop off the working board (and are excluded from booking
availability) but stay visible with **Show archived** and can be restored. An
occupied room cannot be archived until it is checked out.

![Hotel rooms board with archived rooms shown](screenshots/hotel/rooms-archived.png)

#### 1.3 Add or edit a room

**Add room** asks for the room type, room number, floor and optional notes.
The room inherits capacity and base rate from its room type and always starts
available.

![Add room dialog](screenshots/hotel/room-dialog.png)

### 2. Room types

**Room types** lists every category of room with capacity, nightly base rate,
amenities and how many active rooms belong to it. A row can be edited,
archived or restored; the archived *Garden Suite* stays visible with an
**Archived** pill.

![Hotel room types](screenshots/hotel/room-types.png)

Archiving is refused while a room type still has active rooms — the API's
refusal is shown as a banner so the front desk knows to move or archive the
rooms first. **Add room type** / **Edit** opens the form for name,
description, capacity, base rate and amenities.

![Add room type dialog](screenshots/hotel/room-type-dialog.png)

### 3. Guests

#### 3.1 Guest list

**Guests** lists the people who stay with the hotel with their contact
details and nationality. Search matches name, phone, email or nationality;
**Add guest** creates a new profile and each row has **Edit**.

![Hotel guests list](screenshots/hotel/guests.png)

#### 3.2 Add or edit a guest

The guest form records full name, phone, email, nationality and notes. A guest
needs at least a phone number or an email address; the API rejects a guest
with neither.

![Add guest dialog](screenshots/hotel/guest-dialog.png)

#### 3.3 Guest profile and stay history

Clicking a guest opens their profile with contact details and notes, an
**Edit guest** action, and the complete **Stay history**: every booking with
room, room type, dates, nights, total and status (reserved, checked in,
checked out, cancelled, no-show).

![Guest profile with stay history](screenshots/hotel/guest-profile.png)

### 4. Bookings

#### 4.1 Bookings list

**Bookings** shows every reservation with guest and phone, room and room type,
stay dates and nights/guests, status and total. The status filter switches
between **All**, **Reserved**, **Checked in**, **Checked out**, **Cancelled**
and **No-show**. **New booking** creates a reservation.

![Hotel bookings list](screenshots/hotel/bookings.png)

#### 4.2 Booking detail — checked in

Opening a checked-in booking shows the stay, guest and room details, the total,
and the **Check out** action. Check-out marks the stay checked out and moves
the room to **Cleaning**.

![Checked-in booking detail](screenshots/hotel/booking-detail.png)

#### 4.3 Booking detail — reserved

A reserved booking offers **Check in** (the room must be available; check-in
turns it **Occupied**), **Edit**, **Cancel** and **No-show**. The same rules
are enforced by the API regardless of what the dialog displays.

![Reserved booking detail](screenshots/hotel/booking-reserved-detail.png)

#### 4.4 New booking

**New booking** asks for the guest, check-in and check-out dates, the room,
adults, children, nightly rate and notes. The room picker only offers rooms
that are free for those dates and not out of order or occupied. The total is
calculated from nights × nightly rate. If the room is already booked for an
overlapping date range, the API refuses the booking and the dialog explains
that the room is unavailable.

![New booking dialog](screenshots/hotel/booking-dialog.png)

### 5. Hotel settings and export

**Settings** holds the hotel name (shown in the sidebar), address, phone,
email, currency, check-in and check-out times. **Save settings** applies the
change everywhere in the back office. **Download JSON** exports the hotel's
records as a dated JSON file.

![Hotel settings](screenshots/hotel/settings.png)

### 6. Thai language and dark theme

Like the clinic workspace, the hotel back office ships English and Thai and
follows the light/dark theme toggle in the top bar. Both preferences are
remembered per browser.

![Hotel rooms board in Thai with dark theme](screenshots/hotel/rooms-thai-dark.png)

---

## Part 3 — Platform coverage and screenshot index

### What is not captured here

- **Mobile companion app** (Expo, iOS/Android): patient/visit lookup and the
  MD-style note reader run as native apps; camera capture, QR scanning and
  secure keychain storage need a real device or emulator rather than a
  browser, so they are not part of the browser scene suites.
- **Native desktop shell**: the web workspace is the same UI; desktop packaging
  and local file storage are not screenshot scenes.
- **Real network sync and real API data**: web scenes run against seeded
  local documents; hotel scenes run against an in-memory `/v1` mock. Real
  multi-device sync and the real APIs are covered by their own integration
  tests and were exercised manually during the release.

### Screenshot index

Every file in `docs/screenshots/` is produced by one scene above:

| Product | Screenshot | Scene / use case |
|---|---|---|
| Web | `onboarding.png` | First-run clinic setup |
| Web | `patients.png` | Patient list, search and filters |
| Web | `patient-overview.png` | Patient profile, alerts, owner, recent visits |
| Web | `patient-visit-history.png` | Full visit timeline |
| Web | `patient-documents.png` | Documents & photos with inline photo |
| Web | `visits.png` | All visits |
| Web | `encounter-draft.png` | Draft visit, Split editor |
| Web | `encounter-note-image.png` | One box with pasted inline photo in Preview |
| Web | `encounter-finalized.png` | Finalized read-only record |
| Web | `encounter-review-dialog.png` | Review dialog with inline photos |
| Web | `appointments-day.png` | Day schedule, waiting queue, upcoming |
| Web | `appointments-week.png` | Week overview, drag to book/move/resize |
| Web | `appointments-month.png` | Month overview |
| Web | `appointment-details.png` | Appointment details dialog |
| Web | `appointments-booking.png` | Book appointment dialog |
| Web | `appointments-clash.png` | Veterinarian clash warning |
| Web | `pharmacy-overview.png` | Pharmacy landing / needs attention |
| Web | `pharmacy-pos.png` | Point of sale |
| Web | `pharmacy-inventory.png` | Inventory batches and adjustments |
| Web | `pharmacy-products.png` | Product catalog |
| Web | `pharmacy-dispensing.png` | Prescriptions and dispensing |
| Web | `pharmacy-billing.png` | Bills, payments and refunds |
| Web | `pharmacy-purchasing.png` | Supplier invoices and received stock |
| Web | `pharmacy-suppliers.png` | Supplier directory |
| Web | `pharmacy-reports.png` | Sales, expiry, low stock and stock health |
| Web | `pharmacy-compliance.png` | License profile and classifications |
| Web | `pharmacy-settings.png` | Pharmacy details and payment methods |
| Web | `settings-profile.png` | Clinic profile, preferences, data export |
| Web | `settings-sync.png` | Sync enrolment and devices |
| Web | `settings-backup.png` | Backup, restore, import |
| Web | `settings-import.png` | Import from CSV or VetCare export |
| Web | `patients-dark.png` | Dark theme |
| Web | `settings-thai.png` | Thai locale |
| Hotel | `rooms-board.png` | Room board by floor and status |
| Hotel | `rooms-archived.png` | Show archived rooms |
| Hotel | `room-dialog.png` | Add room dialog |
| Hotel | `room-types.png` | Room types list |
| Hotel | `room-type-dialog.png` | Add room type dialog |
| Hotel | `guests.png` | Guest list and search |
| Hotel | `guest-dialog.png` | Add guest dialog |
| Hotel | `guest-profile.png` | Guest profile and stay history |
| Hotel | `bookings.png` | Bookings list and status filter |
| Hotel | `booking-detail.png` | Checked-in booking detail |
| Hotel | `booking-reserved-detail.png` | Reserved booking detail |
| Hotel | `booking-dialog.png` | New booking dialog |
| Hotel | `settings.png` | Hotel settings and JSON export |
| Hotel | `rooms-thai-dark.png` | Thai locale and dark theme |
