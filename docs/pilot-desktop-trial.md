# VetCare desktop pilot — 1-week clinic trial kit

> **Status: PREPARED — NOT RUN.** This kit was prepared on 16 Dec 2026
> against `origin/main` (`cbb6e2b`) for issue #49. No clinic trial has
> taken place, and nothing in this file may be read as trial evidence.
>
> **Gate:** the trial must not start until #44 — *snapshots: include the
> pharmacy document* (DW5) — is merged. On the prepared-against `main`,
> daily snapshots are still v1 clinic-only ([`data-model.md`](data-model.md),
> "Backup format"), so a snapshot restore would leave pharmacy records
> unchanged. The other blockers are closed: #41 (snapshot list/restore
> in Settings), #47 (Windows/macOS release-build check), #48 (Wayland
> Thai-typing check). DW5 is the last gate, plus a real clinic.

The trial itself (issue #49 acceptance): at least one real clinic runs
the Tauri desktop app for a week; every friction point is filed as an
issue; document sizes are recorded; [`PLAN.md`](PLAN.md) progress is
updated with the outcome. This kit prepares all of that. The human
steps still owed are listed in [§0](#0-gate-check--before-anything-is-handed-over).

## 0. Gate check — before anything is handed over

The maintainer (human) works through this list and initializes it in
the trial's copy of the feedback log ([§4](#4-feedback-log)):

- [ ] #44 merged and closed; [`data-model.md`](data-model.md) on `main`
  no longer says daily snapshots are clinic-only (re-check the
  snapshot manifest of a test restore shows pharmacy counts). If #44
  slips and the trial proceeds anyway on a maintainer decision, record
  that decision here and keep the manual-backup warning in
  [§2](#2-one-page-quick-start--print-this-page) in force.
- [ ] A new release cut **after** #44 lands — do not reuse the v0.6.4
  GitHub release assets (13 Dec 2026): they predate both #44 and the
  Windows/macOS installer workflow merged afterwards (`#132`). The
  release workflow builds on a pushed `v*` tag
  (`.github/workflows/release.yml`); record the exact tag, version and
  artifact file names handed over. (The Tauri version on prepared-against
  `main` is `0.6.4` in `apps/desktop/src-tauri/tauri.conf.json` and
  `Cargo.toml` — confirm the version in the artifacts actually handed over.)
- [ ] The artifact matches the clinic machine's OS (and, on macOS, the
  architecture in the file name) — see [§1](#1-what-to-hand-over).
- [ ] Install happens with the maintainer present for the first hour if
  possible (issue #49), so the unsigned-installer OS warning is accepted
  together and the exact warning text is logged (§4).
- [ ] A backup destination the clinic controls (a folder on a separate
  drive or USB stick) is agreed, and one named staff member owns the
  daily backup habit (§2).
- [ ] The feedback-log owner and the escalation contact (name + how to
  reach them same day) are filled in — placeholders in §4/§6 are for the
  human to complete; this kit invents neither.

## 1. What to hand over

Desktop (Tauri) only — that is the trial under #49. The web zip, sync
server zip and mobile builds in a release are not pilot artifacts
(the browser build keeps its data in IndexedDB, a different store —
see [`RUN.md`](RUN.md)); do not hand them over unless the maintainer
explicitly switches the trial to a web fallback and records that in §4.

| Clinic machine | Hand over (file names from the release workflow) | Notes |
|---|---|---|
| Windows x64 | `vetcare-desktop-windows-x64-setup.exe` (preferred) or `vetcare-desktop-windows-x64.msi` | Unsigned NSIS/MSI installers from `make tauri-bundle` on the `windows-latest` job. |
| macOS | `vetcare-desktop-macos-<arch>.dmg` (contains `VetCare.app`), or `vetcare-desktop-macos-<arch>-app.tar.gz` | Unsigned `.app`/`.dmg` from the `macos-latest` job; `<arch>` is in the file name — match the machine. |
| Linux x64 | `vetcare-desktop-linux-x64.tar.gz` | Plain release binary tarball (`vetcare-desktop`), **not** an installer — the release Linux job still ships the `make tauri-build` binary ([`RUN.md`](RUN.md)). A local `make tauri-bundle` on Linux additionally produces deb/AppImage under `apps/desktop/src-tauri/target/release/bundle/`. |

**Unsigned-warning note.** No code-signing identity/certificate is
configured (`make tauri-bundle` passes `--no-sign`; see [`RUN.md`](RUN.md)),
so Windows SmartScreen / macOS Gatekeeper will warn on first install.
That warning is expected for this pilot, not a sign of a bad download.
Accept it via the OS's own prompt with the maintainer present at first
install, and log the exact wording (§4). Do not ask clinic staff to
disable antivirus or SmartScreen/Gatekeeper wholesale.

**Record with the hand-over** (header of the feedback log): release
tag/version, exact file name(s) handed over, clinic OS (+ version),
date, and who installed it. The installed app's version is the version
in those artifacts — the repo version strings above are preparation-time
facts, not a substitute for recording what was handed over.

## 2. One-page quick start — print this page

> **VetCare on this computer — quick start**
>
> 1. **Install.** Run the installer the maintainer handed over and
>    accept the OS's unsigned-app warning together (see §1 note).
>    VetCare then works fully offline — no account, no internet needed.
> 2. **First run.** VetCare asks only for your clinic's identity:
>    clinic name (required), phone and address (optional). Press
>    **Open workspace**. You can change name/phone/email/address later
>    in **Settings → Clinic profile**, and language/theme in
>    **Settings → Preferences** (applied immediately on this computer).
> 3. **Where your data lives.** On this computer, in the app-data
>    folder `com.vetclinic.desktop`:
>    - Linux: `~/.local/share/com.vetclinic.desktop/`
>    - Windows: `%APPDATA%\com.vetclinic.desktop\`
>    - macOS: `~/Library/Application Support/com.vetclinic.desktop/`
>
>    Clinic records are in `clinic.db` there; Attachment (photo) files
>    are in its `photos/` folder; automatic daily snapshots are in its
>    `snapshots/` folder.
> 4. **Daily backup habit (every working day).** Open
>    **Settings → Backup & restore → Back up**. VetCare writes one file,
>    `vetcare-backup-<date>.zip`, holding the clinic records, the
>    pharmacy records and every Attachment file. Note the location the
>    app reports ("Backup saved: …") and copy that file to the backup
>    place agreed on Day 1 (separate drive/USB) — a backup that stays
>    only on this computer does not protect against losing this computer.
>    Automatic daily snapshots (last seven, kept in `snapshots/` on
>    this computer) are a convenience net, not a substitute: on the
>    build prepared for this kit they do not include pharmacy records.
>    *(Remove this sentence only after the §0 gate confirms #44 landed.)*
> 5. **If something looks wrong**, stop, write it in the feedback log
>    (§4) with the exact words on screen, and tell the escalation
>    contact the same day — especially anything that looks like lost
>    or wrong-patient records (§6).

## 3. Day-by-day trial script

Core workflow (from [`PLAN.md`](PLAN.md) §1 and [`../CONTEXT.md`](../CONTEXT.md)
vocabulary): register a Patient → Book an Appointment → Check in →
Record the Visit & photos → Find records later. Pharmacy work is
exercised on Day 3; the backup/restore drill on Day 5.

| Day | Script |
|---|---|
| **Before Day 1** | §0 gate complete. Maintainer copies the feedback log (§4) and measurement table (§5), fills the header (release tag, OS, escalation contact, backup destination + owner). |
| **Day 1 — install & first records** | Install (§1/§2), accept unsigned warning together, sit in for the first hour if possible. Complete first run (onboarding: clinic name/phone/address → **Open workspace**). In Settings, check the clinic profile and set language (English/Thai). Register the first real **Patient** with their **Owner** (name, phone, email). Book an **Appointment** for today/tomorrow. End of day: first manual backup (§2 step 4), copy it off the machine. Record the Day-1 measurements (§5). |
| **Day 2 — Visit + Attachment** | Check the Appointment in (**Check in**), **Start visit**, and record a real Visit (CC, Hx, PE, Assessment, TX, RX, Plan). Add an Attachment under **Documents & photos** (in the Visit, or on the Patient profile's Documents & photos tab). Re-open the Patient later and find the Visit history + Attachment again — this "find records later" step is part of the trial, not an afterthought. **Complete** the Appointment from the day board when the Visit is done. Note any typed-before-close surprise in the log (open question in `PLAN.md` §5). If the clinic types Thai on Linux/Wayland, log how Thai input behaved. |
| **Day 3 — pharmacy Sale** | In **Pharmacy**: **Add product** (a general-retail product the clinic really sells), then **Receive stock** against a supplier invoice (creates the Batch + stock). Then **POS → New sale**: add the product, set the payment method, settle. Confirm the bill appears in the POS/billing history and that stock went down by the quantity sold. Use a clearly marked, small trial quantity if the clinic prefers not to sell real stock on the drill. |
| **Day 4 — ordinary day** | Clinic runs its normal day on VetCare (Patients, Appointments, Visits, pharmacy as needed). Daily backup at end of day. Maintainer reviews the feedback log so far — anything S1 (§6) gets filed as an issue now, not on Day 7. |
| **Day 5 — backup/restore drill** | Run with the maintainer present, after the clinic closes or at a quiet moment: (1) take a fresh manual full backup and copy it off the machine (§2 step 4); (2) *preview drill (any time):* **Settings → Backup & restore → Restore…**, read the preview (clinic name, patient/visit/attachment counts, pharmacy counts or the "no pharmacy records" notice, missing-photo warning), then **Cancel**; (3) *full drill (maintainer present only):* restore the snapshot or backup file from step 1 via its **Restore…** preview, confirm, and verify the counts and a known Patient/Visit/Attachment afterwards — the previous data is kept as a rollback backup on desktop, and its path is reported on screen; then restore the newest backup back if the drill used an older one. Log the outcome of each step (§4); a failed preview or restore is S1. Note: restoring a daily snapshot on the prepared-against build leaves pharmacy records unchanged (v1 snapshots, §0) — log whether that surprised anyone; that surprise is exactly what #44 removes. |
| **Day 6 — ordinary day** | Normal use, daily backup. File any remaining S1/S2 issues the same day (§6). |
| **Day 7 — close-out** | Normal day. End of day: final manual backup, copied off the machine and verified present (name + size logged, §5). Record Day-7 measurements (§5). Exit interview with the clinic: could you run your week on this? What would make you switch back? (This is the `PLAN.md` §1 criterion — record the clinic's own words.) Decide continue-vs-exit with the rollback/exit plan (§7). Maintainer turns the log into issues and updates `PLAN.md` progress — the trial is only complete when #49's acceptance criteria are met, not when Day 7 ends. |

Every day: end-of-day manual backup (§2 step 4) and at least one log
check — "nothing to report" is a valid log entry.

## 4. Feedback log

Copy this table into the trial's own log (paper, spreadsheet or a repo
file — the clinic/maintainer's choice). One row per friction point,
failure or surprise. Exact on-screen wording beats paraphrase.

Header (fill in once, Day 1): clinic OS + version ·
release tag/version + exact installer file name · install date + who
installed · clinic name · language(s) used · backup destination ·
daily-backup owner · escalation contact *(human fills these in)*.

| Date | Day | Area | What happened / friction (steps + exact on-screen words) | Severity |
|---|---|---|---|---|
| 2026-… | 1 | Install / Onboarding / Patients / Appointments / Visits / Pharmacy / Settings–backup / Other | … | S1 / S2 / S3 |

Severity (this kit's scale):

- **S1 — blocks the trial or risks records:** cannot install/launch,
  lost or wrong-patient records, backup/restore failure, anything in
  [§6](#6-success-criteria-and-escalation). Stop that workflow, escalate
  the same day (§6).
- **S2 — real friction with a workaround:** the day's work finished,
  but slowly, confusingly, or by going around the app.
- **S3 — annoyance / polish:** wording, layout, speed that does not
  block work.

## 5. Measurements to record

Record at **end of Day 1** and **end of Day 7** (same procedure both
times, from the app's own screens plus the backup file — no extra tooling):

| When | Patients | Visits | Attachments (count) | Document JSON size | Backup file size on disk | Attachment bytes | Pharmacy counts |
|---|---|---|---|---|---|---|---|
| Day 1 (end) | Settings → Data count line | same line | same line | Settings → Backup & restore: "This document is … of JSON" | OS file details for that day's `vetcare-backup-<date>.zip` | maintainer sums `photos/…` entry `bytes` in the backup's `manifest.json` | from a restore preview / snapshot row (products · sales), if shown |
| Day 7 (end) | same | same | same | same | same (final backup, §3 Day 7) | same method | same method |

- Counts come from the **Settings → Data** panel line
  ("N patients · N visits · N attachments stored locally").
- The document size is the **Settings → Backup & restore** line
  ("This document is … of JSON. Photos are stored separately…") —
  record the figure exactly as shown; photos are not in that number.
- Attachment **bytes**: the backup manifest lists every entry with its
  byte count (`entries: [{ name, bytes, sha256 }]`, and `photos/<storageKey>`
  entries for Attachment files — format in [`data-model.md`](data-model.md)).
  The maintainer sums the `bytes` of `photos/…` entries in the Day-1 and
  Day-7 backup manifests. Clinic staff do not need to open the zip.
- Also log, per day if observed: anything that felt slow (which screen,
  what was done). These numbers close the carried-forward unknown in
  [`multiplatform/README.md`](multiplatform/README.md) — "Real clinic
  document sizes/growth rates (trial not yet run) — decides record-level
  sync timing" — and feed the Phase 6 performance pass in
  [`10-decision-and-revised-phases.md`](multiplatform/10-decision-and-revised-phases.md)
  (issue #49 originally pointed at the §6.5 budgets of the former
  `06-testing-and-reliability-plan.md`; that plan was pruned as
  superseded, so the maintainer re-baselines from these trial numbers
  rather than from the removed budgets). They are the first real-world
  scale/growth point for the whole-document-vs-record-sync decision in
  `PLAN.md` §5 — not a pass/fail run of any mobile budget table.

## 6. Success criteria and escalation

**Success** is `PLAN.md` §1, in substance:

- Works 100% offline on Desktop (and the other platforms) in English & Thai;
- auto-saves everything locally, with easy data export;
- **1–2 real clinics use it for a week and wouldn't want to switch back.**

Issue #49 adds: feedback filed as issues, document sizes recorded
(§5), and `PLAN.md` progress updated with the outcome. A trial where
the clinic coped but would switch back is a completed trial with a
negative result — record it honestly; it still gates the cloud work
(`PLAN.md` §5) the same way.

**Escalate immediately (same day, do not wait for Day 7)** — file a
GitHub issue with date, OS, release version, exact steps and on-screen
wording, and notify the escalation contact *(human fills in: name +
contact)*:

- any lost, wrong-patient, or silently changed record;
- a backup that cannot be previewed/restored, or a restore preview
  whose counts do not match what the clinic expects;
- the app will not install, launch or reopen, or a Visit loses typed text;
- a pharmacy Sale/stock mismatch (sold but stock unchanged, double
  charge, prescription-only product sold at the counter);
- anything that stops the clinic running its day on VetCare.

While waiting for a fix: keep taking the daily manual backup (§2) if
the app still opens, keep paper notes of anything the clinic still
has to handle on paper, and say so in the log. Local work never depends on the network
being present — the trial is offline by design (§2 step 1).

## 7. Rollback / exit plan

Decided at the Day-7 close-out (§3), or immediately on any S1 that
makes continuing unsafe:

1. **Backup file out first.** Take a final **Settings → Backup & restore
   → Back up** and copy the resulting `vetcare-backup-<date>.zip` off
   the clinic machine (to the backup destination, §2). That one file
   holds the clinic document, the pharmacy document (v2) and every
   Attachment file, and restores on any device ([`data-model.md`](data-model.md))
   — it is the clinic's exit copy. (The Settings → Data JSON export is
   *not* a substitute: photos stay out of it.)
2. **Verify the exit copy exists** outside the app (file name + size in
   the log, §5 Day-7 row) before touching the installation.
3. **Uninstall the app.** Plan on the app-data directory surviving
   uninstall — treat it as a record, not rubbish: records (`clinic.db`),
   Attachment files (`photos/`) and daily snapshots (`snapshots/`) live
   at the §2 step-3 path for the clinic's OS. Only delete that folder
   manually, by choice, after the backup file in step 1 is verified
   somewhere the clinic keeps it.
4. **Close the loop.** Log the last good backup's name/date, the exit
   reason in the clinic's own words, and any open issues; the
   maintainer files the outstanding feedback as issues and updates
   `PLAN.md` progress (§6). If the clinic later wants VetCare back,
   reinstalling the same-or-newer release and restoring the backup
   file from step 1 brings the records back — no records are held
   hostage by the uninstall.

---

*Kit sources (verified at preparation, 16 Dec 2026, `origin/main` `cbb6e2b`):*
[`RUN.md`](RUN.md) *(installers, `make tauri-bundle`, app-data paths)* ·
[`data-model.md`](data-model.md) *(backup/snapshot formats, storage)* ·
[`PLAN.md`](PLAN.md) §1/§4/§5 *(goal, trial, measurement gate)* ·
[`multiplatform/README.md`](multiplatform/README.md) *(carried-forward
unknowns: trial document sizes)* ·
[`multiplatform/10-decision-and-revised-phases.md`](multiplatform/10-decision-and-revised-phases.md)
*(Phase 6 performance pass)* ·
`.github/workflows/release.yml` *(Tauri version `0.6.4` in
`apps/desktop/src-tauri/tauri.conf.json` + `Cargo.toml`)* ·
Settings UI copy in `apps/desktop/src/features/settings/` and onboarding in
`apps/desktop/src/features/onboarding/`. *Commands named in this kit are
maintainer build commands from `RUN.md`/`Makefile` (`make tauri-bundle`,
`make tauri-build`) — clinic staff run none of them.*
