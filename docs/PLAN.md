# VetCare — First Version (P0) Plan

> **Status:** Active · **Updated:** Dec 16, 2026

## 1. Goal

Prove that a small vet clinic can run its daily work on **free, offline software installed on their own device** (no internet, accounts, or subscriptions needed) before we build paid extras.

**The core workflow:**
Register a Patient → Book an Appointment → Check in → Record the Visit & photos → Find records later.

**Success means:**

* Works 100% offline on Desktop, mobile (Android/iOS via Expo), and Web (in English & Thai).
* Auto-saves everything locally with easy data export.
* 1–2 real clinics use it for a week and wouldn't want to switch back.

---

## 2. What’s In vs. Out

* **Included Now (P0):** Patient search & profiles, editable Visit notes (vitals, diagnosis, prescriptions, photos), drag-and-drop appointment calendar, and basic settings/backup.
* **Saved for Later:** Hosted cloud backup/sync (§5; the self-hosted sync server exists), staff logins, vaccine reminders, and multi-branch support.

---

## 3. Progress

* **Done (M0–M2):** App foundation, local database, simplified core screens (-84% code), and freely editable visit notes.
* **In Progress (M3):** Design polish, Dark Mode, and testing two note-taking layouts.
* **Up Next (M4):** App installers, importing old clinic records, and running the 1-week clinic trial.
* **Backend (B1–B3):** full backup/restore with daily snapshots, the browser document moved to IndexedDB, and the spreadsheet/VetCare importer are built (formats in [`data-model.md`](data-model.md), wiring in [`architecture.md`](architecture.md)). The cloud (B4, §5) waits for the trial.
* **Platforms (decided Dec 12, ADR-0034; amended Dec 14 by ADR-0036, Dec 16 by ADR-0046):** one Rust sync server (`server/` — the undeployed Cloudflare Worker port was removed), Rust storage (`crates/vetcare/storage`) behind the Tauri desktop, and the extracted TypeScript core (`packages/clinic-core`, ADR-0039). **Desktop (Windows/macOS/Linux) is a Tauri shell hosting the web UI** so desktop-local and web stay identical (ADR-0036, unchanged by ADR-0046). **Android and iOS move to the Expo app** (`apps/mobile`, React Native on `clinic-core`, Expo SQLite adapters, onboarding first with sync optional in Settings) under ADR-0046, which supersedes ADR-0036's mobile half and amends ADR-0037/0040/0044 (approved modules gain `expo-image-manipulator`; Reanimated/Gesture Handler land with swipe actions). The former native desktop shells were frozen and deleted Dec 14 once Tauri was restored; the former native mobile apps are now frozen and are retired after the Expo app passes the parity + pilot gates. Phase 0 (structure + core extraction) is done; Expo phases A, 2–7 and their gates are in [`multiplatform/10-decision-and-revised-phases.md`](multiplatform/10-decision-and-revised-phases.md); see [`platforms.md`](platforms.md). The web build is an installable PWA on the same TS core.
* **Future (M5):** Optional paid cloud services — automatic cloud backup first, then multi-device sync.

---

## 4. Next Steps

1. **Pick a note layout:** Choose between the `Boxed` or `Sheet` exam layout.
2. **Package the app:** Build easy-to-install desktop (Tauri shell over the web UI, ADR-0036) and mobile (Expo via `expo prebuild` + Gradle/Xcode, ADR-0046) versions; former native desktop shells deleted Dec 14, former native mobile apps retired after the parity/pilot gates.
3. **Build a data importer:** Let clinics easily move their existing Patient records into VetCare.
4. **Run the trial:** Watch 1–2 clinics use it for a week to spot any friction. Kit (prepared, not yet run — gated on #44): [`pilot-desktop-trial.md`](pilot-desktop-trial.md).
5. **Plan the cloud:** Cloud backup first, then sync — only after the offline trial succeeds.
6. **Ship the web app:** the installable PWA is built; hosting, when wanted, is the Rust sync server binary (§5) — the undeployed Worker port was removed (ADR-0034).

---

## 5. Backend future — the cloud (B4, after the trial)

**Gate:** starts only when §3's trial goal is met (1–2 clinics, one
week, wouldn't switch back). **During the trial:** measure (document
size/counts in Settings → Data — built; growth decides whole-document
vs record sync) and ask clinics what they keep records in today and
how many devices they'd want. **Decided: backup first.** The first
paid layer uploads the existing backup file — no merge logic, no
conflicts; sync follows only when clinics ask beyond restore. Today's
sync backend is the self-hosted Rust server (`server/`, protocol v1,
whole-document, ADR-0032).

**Cloud backup:** Settings → Cloud sign-up (clinic account, email +
code, pairing code for the next device; tokens in the OS credential
store). The server stores hash-keyed entries, not whole files, so a
daily backup sends only what changed. Entries are encrypted before
leaving the device (key never on the server; recovery code printed
at sign-up — exact scheme is an ADR at B4 start). Daily honest
upload: failure never blocks local work. Restore anywhere via
email + recovery code through the same `restore` transition. Only
the convenience is paid — local backup stays free; a lapsed
subscription pauses uploads while backups stay downloadable for a
grace period. The server stays small (sign-up/pairing, hash
upload/download, backup list, subscription check) and never holds
readable records.

**Sync later layer:** only if measured sizes/growth breach
whole-document budgets — then a record-level design (per-record
change clocks/tombstones, tenant = `clinic.id` from the signed-in
device, cross-device rules server-side) under a new ADR. Financial
entities stay optimistic-concurrency either way.

**Privacy gate:** Thailand's PDPA likely applies once owner data
leaves the clinic's device — confirm consent/export/deletion before
the first sign-up.

Open questions: Android backup file in/out (private app folder —
file picker vs share sheet; test on device) · typed-before-close
survival on desktop (page-hide journal built; verify in trial) ·
PDPA applicability (before B4). At B4.1 start: ADR for
encryption/recovery/pairing/subscription, and `CONTEXT.md` words
(Sync, Pairing code, Device) land with the code.
