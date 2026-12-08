# VetCare — First Version (P0) Plan

> **Status:** Active · **Updated:** Dec 8, 2026

## 1. Goal

Prove that a small vet clinic can run its daily work on **free, offline software installed on their own device** (no internet, accounts, or subscriptions needed) before we build paid extras.

**The core workflow:**
Register pet → Book appointment → Check in → Record exam & photos → Find records later.

**Success means:**

* Works 100% offline on Desktop, Android, and Web (in English & Thai).
* Auto-saves everything locally with easy data export.
* 1–2 real clinics use it for a week and wouldn't want to switch back.

---

## 2. What’s In vs. Out

* **Included Now (P0):** Pet search & profiles, editable exam notes (vitals, diagnosis, prescriptions, photos), drag-and-drop appointment calendar, and basic settings/backup.
* **Saved for Later:** Cloud sync, staff logins, billing/inventory, vaccine reminders, reports, and multi-branch support.

---

## 3. Progress

* **Done (M0–M2):** App foundation, local database, simplified core screens (-84% code), and freely editable visit notes.
* **In Progress (M3):** Design polish, Dark Mode, and testing two note-taking layouts.
* **Up Next (M4):** App installers, importing old clinic records, and running the 1-week clinic trial.
* **Backend (B1–B3, see [BACKEND.md](BACKEND.md)):** full backup/restore with daily snapshots, the browser document moved to IndexedDB, and the spreadsheet/VetCare importer are built. The cloud (B4) waits for the trial.
* **Web deployment (W → D → S, decided Dec 8):** W and the code for D/S are built: the web build is an installable PWA with one writing tab, and `apps/cloud` is a Cloudflare Worker serving the app and the sync API over D1 (ADR-0033, [`BACKEND.md` §11](BACKEND.md)). Deploying it and the production-D1 spike wait on Cloudflare credentials; the shared live sync test is currently blocked by the pharmacy-removal refactor.
* **Future (M5):** Optional paid cloud services — automatic cloud backup first, then multi-device sync.

---

## 4. Next Steps

1. **Pick a note layout:** Choose between the `Boxed` or `Sheet` exam layout.
2. **Package the app:** Build easy-to-install desktop and Android versions.
3. **Build a data importer:** Let clinics easily move their existing pet records into VetCare.
4. **Run the trial:** Watch 1–2 clinics use it for a week to spot any friction.
5. **Plan the cloud:** Cloud backup first, then sync — only after the offline trial succeeds.
6. **Ship the web app:** W (PWA shell) → D (Worker deployment) → S (sync on the Worker) — [`BACKEND.md` §11](BACKEND.md).

The backend side of steps 2–5 (backup and restore, the importer, and the cloud plan — backup first) is planned in [`BACKEND.md`](BACKEND.md).
