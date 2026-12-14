# VetCare — First Version (P0) Plan

> **Status:** Active · **Updated:** Dec 14, 2026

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
* **Native platforms (decided Dec 12, ADR-0034; amended Dec 14, ADR-0036):** one shared Rust core (`crates/vetcare/`), one Rust sync server (`server/` — the undeployed Cloudflare Worker port was removed). Since Dec 14 the shape is hybrid: **desktop (Windows/macOS/Linux) returns to a Tauri shell hosting the web UI** so desktop-local and web stay identical, while **Android/iOS keep native UIs** on the core FFI (camera, barcode, background sync, reminders). The native desktop shells (Linux GTK, Windows WinUI, macOS Swift) were frozen on Dec 14 and deleted the same day once the Tauri shell was restored and dev-verified. Phase 0 (structure + core extraction) is done; see [`platforms.md`](platforms.md). The web build remains an installable PWA with one writing tab until Phase 1 moves it onto `crates/vetcare/wasm`.
* **Future (M5):** Optional paid cloud services — automatic cloud backup first, then multi-device sync.

---

## 4. Next Steps

1. **Pick a note layout:** Choose between the `Boxed` or `Sheet` exam layout.
2. **Package the app:** Build easy-to-install desktop (Tauri shell over the web UI, ADR-0036) and Android versions; native desktop shells deleted Dec 14 (ADR-0036).
3. **Build a data importer:** Let clinics easily move their existing pet records into VetCare.
4. **Run the trial:** Watch 1–2 clinics use it for a week to spot any friction.
5. **Plan the cloud:** Cloud backup first, then sync — only after the offline trial succeeds.
6. **Ship the web app:** W (PWA shell) → D (Worker deployment) → S (sync on the Worker) — [`BACKEND.md` §11](BACKEND.md).

The backend side of steps 2–5 (backup and restore, the importer, and the cloud plan — backup first) is planned in [`BACKEND.md`](BACKEND.md).
