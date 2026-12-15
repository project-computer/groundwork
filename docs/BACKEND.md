# VetCare — Backend Plan

> **Status:** Active · **Updated:** Dec 8, 2026 · Companion to [`PLAN.md`](PLAN.md)

B1 (backup, browser storage, integrity), B2 (import) and the B3 measurement are
implemented; B4 (the cloud) stays planned until the trial succeeds.

[`PLAN.md`](PLAN.md) decides *what* ships and *when*. This file decides *how*
for the backend: the parts that store, protect and move a clinic's data.

## 1. The short version

- **There is no server today, and the trial doesn't need one.** The backend
  is the Rust shell inside the app. It stores one clinic document in SQLite
  and the attachment files beside it.
- **The first job is keeping the data safe.** A clinic has exactly one copy
  of its records: one database and one photos folder on one device. There is
  no backup, no restore and no import. Backup and restore come first.
- **Almost nothing needs building for cloud sync yet.** Records already use
  ids that can merge later. What sync still needs (delete markers, change
  timestamps, a device id) is added when sync starts, because a clinic's
  first sync uploads everything it has.
- **Decided: the cloud starts as a backup.** The first paid layer uploads
  the backup file automatically and restores it on any device. It is small
  and has no conflicts. Sync, which is large, waits until clinics ask for
  more than restore.

## 2. Where we are

### What exists

| Piece | Where | What it does |
|---|---|---|
| Document store | `crates/vetcare/storage/src/clinic.rs` | Saves the whole clinic document as one JSON row in `clinic_state`. Rejects a document that lacks a required collection. |
| Database | `crates/vetcare/storage/src/db.rs` | Opens `clinic.db` in WAL mode and runs the append-only migrations (1, 2, 3, 5, 6). |
| Attachment files | `crates/vetcare/storage/src/photos.rs` | One file per Attachment under `<app data>/photos/`, written atomically. Rejects path traversal. |
| Commands | `src-tauri/src/lib.rs` | `state_load`, `state_save`, `photo_save`, `photo_load`, `photo_delete`. |
| Browser build | `shared/api/persistence.ts`, `shared/api/photos.ts` | The same interface over localStorage (document) and IndexedDB (attachment bytes). No Rust. |
| Export | `features/settings/index.tsx` | Downloads the document as `vetcare-export` v1 JSON. One-way. No attachment files. |

It is under 400 lines of Rust, and it is deliberately simple: the reducer in
`store.tsx` owns every rule, and Rust only stores what it is given. **This
plan keeps that split.** No business rule moves into SQL.

### What is missing

| # | Gap | Why it matters |
|---|---|---|
| G1 | **No backup and no restore.** `PLAN.md` §2 lists backup as part of P0, but no code for it exists. Export is one-way and has no photos. | If the device is lost or breaks during the trial, the clinic's records are gone. |
| G2 | **The browser build keeps the document in localStorage.** That store holds about 5 MB per site and blocks the page while it writes. | A Visit with its audit event is about 1.3 KB of JSON (measured on one full sample visit), so the web build holds roughly 3,500–4,000 visits. After that, saves fail and the clinic cannot record work. |
| G3 | **Every save rewrites the whole document.** Section edits dispatch on each keystroke; the save follows 400 ms later. | Fine at trial size. It sets the ceiling on how large one clinic's document can grow. |
| G4 | **No import.** Nothing takes a clinic's existing records. | This is `PLAN.md` step 3. |
| G5 | **A broken database locks the clinic out.** If `clinic.db` fails to open, the app stops at startup (`lib.rs`) with no way to restore. | One bad file, no records, no recovery screen. |
| G6 | **Deletes remove the record outright.** The only trace is the audit event. MRNs are numbered "highest + 1" on the device. | Both break when two devices share records. Neither matters on one device (§6). |
| G7 | **Pharmacy work in progress.** Stock movements are append-only, but a batch's unit cost is recomputed on each delivery, and the invoice and batch duplicate checks only look at local data. | Fine on one device. Needs a decision before sync (§7). |

## 3. Order of work

| Phase | What it delivers | Ships |
|---|---|---|
| B1.1 | Backup and restore | First, before installers go out |
| B1.2 | The web build keeps its document in IndexedDB | Before the web build holds real records |
| B1.3 | Integrity check, daily snapshots, recovery from a broken database | With B1.1 |
| B2 | Import of existing records | `PLAN.md` step 3 |
| B3 | Measurements and questions for the trial | `PLAN.md` step 4 |
| B4.1 | Cloud backup (uploads and restores the backup file) | `PLAN.md` step 5, only after the trial succeeds |
| B4.2 | Multi-device sync | After cloud backup proves clinics want more than restore |

The hosted web deployment (W → D → S) that serves all of this is §11.

## 4. Phase B1 — Keep the data safe

The seams after this phase. Only the three modules on the right know how the
data is stored; nothing above them changes.

```
Views ── dispatch ──▶ store.tsx (reducer: every rule)
                        │
                        ├── persistence.ts ── Rust state_* ──── SQLite: one JSON document
                        ├── photos.ts ─────── Rust photo_* ──── <app data>/photos/ files
                        └── backup.ts (new) ─ Rust backup_* ─── one backup file
                        (web build: all three use IndexedDB)
```

### B1.1 Backup and restore

**What a clinic gets.** Settings gains a **Backup & restore** panel with two
buttons. **Back up** saves one file with everything in it: the records and
every attachment file. **Restore** brings that file back on any device.
Export stays as it is.

Export and backup do different jobs:

| | Export (exists) | Backup (new) |
|---|---|---|
| Contains | The clinic document as readable JSON | The document and every attachment file |
| For | Reading the records, or moving them to other software | Getting a clinic back after a lost or broken device |
| Direction | Out only | Restores in one step |
| Price | Free | Free |

**The backup file** is a ZIP named `vetcare-backup-<date>.zip` with three
kinds of entry:

- `manifest.json`: format and version, date, app version, the clinic's id and
  name, record counts, and a SHA-256 hash of the document and of each
  attachment file.
- `document.json`: the clinic document, exactly as the store holds it.
- `photos/<storageKey>`: only the files the document refers to.

It carries the document rather than the database file so that desktop,
Android and the web build all produce the same file, so the file stays
readable, and so an older backup opens in a newer app through the loader that
already fills in old documents (`parseClinicState`).

**Backup rules**

1. **Back up what is on screen.** The store finishes any pending save, then
   hands the current document to Rust.
2. **One consistent set.** Only attachment files the document refers to are
   copied. A file that disappears mid-copy is listed in the manifest, never
   silently skipped.
3. **Free and local.** No account and no network.

**Restore rules**

1. **Check everything before changing anything:** the format, the version,
   the hashes, the document shape (`validate_state`), and that every
   Attachment in the document has its file.
2. **Refuse a backup from a newer app version** and say "update VetCare
   first".
3. **Keep what is there now.** Before anything is replaced, the current
   records and files are saved as a rollback backup (desktop; it lands in the
   snapshots folder). The browser build never deletes the previous photo
   bytes, but it has no rollback file — export first if you want a copy of
   what you replace.
4. **Replace, then reload.** The restored document is written with
   `state_save`, attachment files are swapped to match it, and the store
   receives it through the existing `hydrate` action. Open views reset to
   Patients.
5. **Record it.** The reducer adds a `data.restore` audit event, and Settings
   shows what came back ("1,200 patients, 5,400 visits, from the backup of
   7 Dec").
6. **Fail safely.** A restore that fails part-way leaves the rollback backup
   intact and says so.

No restart is needed because there is one open connection and one document in
memory. The store's save effect cancels its pending timer whenever the
document changes, so a restore dispatch drops a save that has not fired yet.
A save already in flight is serialized by the single SQLite connection, so it
lands before the restored document is written. The reducer test
`restore.test.ts` pins that a restore replaces the document, records itself in
the audit trail and resets open views.

**Where the code goes**

| Piece | Location |
|---|---|
| Write, read, check and restore the file | New `src-tauri/src/backup.rs`, with `backup_create`, `backup_inspect` and `backup_restore` commands |
| File picker | `tauri-plugin-dialog`, called from Rust so no View touches Tauri |
| ZIP and hashes | `zip` crate with entries stored, not compressed (photos are already JPEG); `sha2` crate |
| Web build | The same file written and read in TypeScript, with a small ZIP writer (for example `fflate`) |
| Transport seam | New `src/shared/api/backup.ts` beside `persistence.ts`. Add it to the `no-restricted-imports` override so Views cannot import it. The store owns the flow; this module only talks to the storage. |
| Shared fixture | `fixtures/backup/` holding a small valid backup that Rust and TypeScript tests both read, the way both read `contracts/fixtures/clinic-document.json` |
| UI | Settings → Data, built from the existing `Modal` and `Field` primitives. Strings go through `Trans` and the Thai catalog. |

**Done when**

- A backup taken on desktop restores on a fresh Android install, and the
  reverse, with every photo visible. *(Rust and browser unit tests pass; the
  device roundtrip is still to verify on real devices.)*
- A truncated file, a wrong hash, a document missing a collection, or a
  backup from a newer version is refused, and the current data is untouched.
- After every desktop restore the rollback backup exists and opens.
- Rust and TypeScript tests both read the shared fixture, and `make ci`
  passes.

### B1.2 Web build: keep the document in IndexedDB

**The problem** is G2. localStorage is capped and synchronous.

**The change.** `loadState` and `saveState` in `persistence.ts` keep the
document in IndexedDB, the store the attachment bytes already use. It has no
practical size limit and does not block the page. The first time an existing
browser install starts after the update, its localStorage document is copied
across and the old key is removed.

Nothing above the seam changes: same interface, same store, same reducer.
ADR-0003 already names IndexedDB as the web adapter, so this needs no new
decision. Only `architecture.md` and the `repo-structure` skill need updating.

Browser storage can still be evicted by the browser (ADR-0003). Backup
(B1.1) is the answer, and the web build should say so.

**Done when**

- A unit test round-trips the document through IndexedDB (`fake-indexeddb` in
  jsdom) and proves a document written by the old localStorage build migrates.
- localStorage is no longer written (except as the last-resort fallback when
  a browser has no IndexedDB).

### B1.3 Integrity and recovery

Today a broken database is discovered when the app fails to start (G5).
Three changes close that:

1. **Check at start.** Run `PRAGMA quick_check` once per launch and show the
   result in Settings → Data ("Local database: OK").
2. **Recover instead of stopping.** If `clinic.db` cannot be opened or fails
   the check, move it aside (never delete it), start on a fresh database, and
   show a notice: "Your local database could not be opened. Restore a backup
   or start fresh. The previous file has been kept." Restore (B1.1) is then
   one click away.
3. **Daily local snapshots.** Once a day at startup, save the document and
   its attachment files as an automatic backup under
   `<app data>/snapshots/`. Keep the last seven and list them in Settings →
   Data with a Restore button. They use the B1.1 file, so restoring one is the
   same code. Only files the document refers to are copied, so an attachment
   deleted after the snapshot shows as missing (the UI already handles
   missing files).

Smaller items in the same phase:

- **Pin `PRAGMA synchronous = FULL` with a test.** It is SQLite's default. In
  WAL mode it means a power cut cannot lose a saved note.
- **Plain error messages.** Storage errors get a stable code and a sentence
  the clinic can act on (`storage.disk_full` for "database or disk is full").
- **Missing files, listed.** Settings → Data lists Attachments whose file is
  gone, so a damaged photos folder is visible at once.
- **Verify:** is text typed in the last 400 ms before the window closes
  kept? If not, save when the window closes.

## 5. Phase B2 — Import existing records

**What a clinic gets.** Settings → Import records: pick a file, see what will
import, confirm. A CSV from a spreadsheet, or a VetCare export file.

**Sources, in this order**

| Source | What comes in | Notes |
|---|---|---|
| A VetCare export or backup | Everything in the file | For a clinic that used two devices and wants one set of records |
| CSV from a spreadsheet | Owners and Patients, plus one Visit per row that has a date and a note | Most small clinics keep records in Excel. Thai Excel saves CSV in Windows-874, not UTF-8, so detect and decode it. v1 reads CSV only; no XLSX reader. |
| Another clinic system's export | Not yet | Wait until a trial clinic shows what it uses |

One spreadsheet row becomes an Owner (matched by phone), a Patient, and, when
the row has a date and a note, one Visit with the note as its chief complaint
and the other sections empty. Confirm that with the trial clinics before
building it.

**How an import runs**

1. **Preview and report first.** The clinic sees how many rows will import
   and every row that will be skipped, with a reason.
2. **Valid rows import. Skipped rows are listed** and download as a CSV, so
   they can be fixed and imported again. Nothing is dropped silently.
3. **Duplicates never double.** A Patient is a duplicate by microchip, then
   by owner phone plus patient name. A file whose hash is already in the
   audit trail gets a warning ("Imported on 7 Dec").
4. **Merging a VetCare file never overwrites.** New ids are added. A record
   that exists on both sides stays as it is locally and is listed.
5. **One change, one save.** An import is a single new reducer action
   (`import`) and a single audit event (`clinic.import`) that records the
   file's hash and the counts. All mutations go through the reducer, so a
   crash cannot leave half a clinic imported.
6. **The same rules as the rest of the app.** The reducer assigns MRNs. Its
   current `nextMrn` scans every Patient on each call, so an import computes
   the sequence once.

Pharmacy rows (products, suppliers) stay out of the importer until that work
lands.

**Where the code goes.** Parsing and column matching are pure TypeScript in
`src/shared/lib/import/`, tested beside the module. The wizard is a dialog
under `features/settings/`. The `import` action lives in `store.tsx`. There
is no Rust change and no new dependency.

**Done when**

- A test imports a Windows-874 CSV fixture through the real reducer and
  checks the counts.
- Importing the same file twice adds nothing.
- The report names every skipped row with a reason.

## 6. Phase B3 — During the trial

`PLAN.md` plans cloud sync only after the trial succeeds. During the trial
the backend has two small jobs and one list of rules.

**Measure.** Settings → Data shows the document size beside the record counts
it already shows. The number is worked out when Settings opens, so there is
no extra work on each save. Two facts come out of the trial: how large one
clinic's document grows, and how often it changes. They decide whether sync
can send whole documents or must send single records (§7).

**Ask the clinics.** Add two questions to the trial visit.

1. What do you keep your records in today, and what does one row look like?
   This sets the importer's real formats.
2. How many devices would you want VetCare on? This decides when sync
   (§7.2) becomes worth building.

**Rules for all work during the trial.** Each is cheap to keep now and
expensive to undo once clinics have data.

- Ids stay UUIDs (ADR-0005). Never reuse an id or introduce counting ids.
- Do not prune `audit`. Until delete markers exist, it is the only record
  that something was deleted.
- Attachment files stay outside the document and keep `contentHash`.
- A new collection goes into all three places in one change: the fixture,
  `CLINIC_STATE_COLLECTIONS` and the Rust `validate_state`.
- Only `persistence.ts`, `photos.ts` and `backup.ts` know the transport.
  Views and the store never do.
- Checks for unique values (MRN, SKU, supplier invoice number) stay in the
  reducer for now. Under sync they become the server's job (§7).

## 7. Phase B4 — The cloud

**Gate.** This starts only when the trial goal in `PLAN.md` is met: one or
two clinics used VetCare for a week and don't want to switch back.

**Decided: backup first.** The first paid layer uploads the B1.1 backup file.
It reuses code that already exists by then, has no merge logic and no
conflicts, and answers what a trial clinic is most likely to fear: losing the
device. Sync follows when clinics ask for more than restore.

### 7.1 Cloud backup — the first paid layer

**What a clinic gets.** Settings → Cloud: sign up, pair this device, and see
"Last cloud backup: 7 Dec, 09:14". Buttons for **Back up to cloud now** and
**Restore from cloud…**. An account belongs to the clinic, not to staff —
staff logins stay out of scope (`PLAN.md` §2). One device signs up with an
email and a code, then shows a pairing code for the next device. Tokens live
in the operating system's credential store, never in the clinic document.

**How it works**

1. **The unit is the B1.1 backup file.** The app builds the same file it
   would save to a USB stick. The server stores entries, not whole files: the
   document and each photo upload once, keyed by their hashes, so a daily
   backup sends only what changed.
2. **Encrypted before it leaves the device.** The clinic's key encrypts
   every entry, and the key never reaches the server. The app prints a
   recovery code at sign-up, because a lost key means a lost backup. The
   exact scheme is an ADR for when this starts.
3. **Scheduled and honest.** Once a day, the app uploads when the last cloud
   backup is more than a day old and shows the outcome. A failed upload never
   blocks local work, and the clinic can always also copy the file to a USB
   stick.
4. **Restore anywhere.** A new device signs in with the clinic's email and
   recovery code — the path that works when the old device is gone — lists
   the stored backups with their dates and counts, and restores through the
   same code path as B1.1.
5. **Only the convenience is paid.** Local backup and restore stay free.
   When a subscription ends, uploads pause, stored backups stay downloadable
   for a grace period, and nothing local changes (`FULL-JOURNEY.md`, Flow H).
6. **The server stays small.** Sign-up and pairing, upload and download by
   hash, the backup list, and a subscription check. Hosted on the Worker
   (ADR-0033): D1 for accounts, devices and subscriptions, R2 for the
   encrypted entries. The Rust server can host it for a self-hosted clinic.
   The server never holds readable records, so it never needs record-level
   rules.

**Local work:** Settings → Cloud, the upload queue, the key in the
operating system's credential store, and the recovery code.

### 7.2 Sync — the later layer

**When.** When clinics ask for more than restore: several devices, one set
of records.

**Stack and placement.** The hosted Worker tier (`apps/cloud`, ADR-0033)
was removed undeployed (see §11's superseded note); today the one sync
server is the self-hosted Rust + Axum server in `server/`, speaking protocol
v1 to clinic, pharmacy and (Phase 2+) mobile devices. The document validator
stays pinned across every copy: `isClinicState` (TS), `validate_state` (Rust)
and the server's guard, all against the fixture.

**Tenancy.** `clinic.id` is the tenant key. The server takes the clinic from
the signed-in device and never from the payload. Every row carries
`clinic_id`.

**Server data.** One row per record, not one table per collection:
`records (clinic_id, entity_type, id, body jsonb, changed_at, deleted_at,
seq)`, plus a table holding every replaced version, a `devices` table and
subscriptions. A new collection then syncs with no server change. Attachment
files go to object storage keyed by `contentHash`, so a photo is stored
once.

**Sync model**

- **The document is the outbox.** Nothing can be lost between saving and
  queuing, because there is no queue. Before each sync the device compares
  its document with the copy from its last sync. The difference is what it
  pushes.
- **Every record says when it last changed,** using a clock that also counts
  edits (a hybrid logical clock), so device clocks do not have to be right.
  Deleting leaves a marker (a tombstone) instead of removing the record.
  Both change the document shape, so they touch all three copies. Existing
  records become the baseline at a clinic's first sync.
- **Two calls.** Push sends the changed records. The server keeps the newest
  version of each, stores the version it replaced, and returns the outcome.
  Pull fetches everything that changed since the last pull. Attachments
  upload and download by hash.
- **Only rules that span devices move to the server:** MRN uniqueness per
  year, SKU, supplier invoice number, and appointment clashes, which stay a
  warning (ADR-0013). A conflict comes back as something to resolve, by
  renaming or merging. It never rejects the whole push. Every other rule
  stays in the reducer.
- **Stock.** Stock movements merge by id because they are append-only. Two
  devices can each sell the last unit while offline. That shows up as
  negative stock to fix, not as a block. A batch's `unitCostMinor` is
  recomputed on each delivery, so it should be calculated from the ledger
  rather than merged (this settles G7).
- **When a subscription ends,** the server answers "sync paused" with a
  stable code. The app keeps the pending changes and every local feature
  (`FULL-JOURNEY.md`, Flow H).
- **The clinic always knows where its data is.** The six sync states from
  `FULL-JOURNEY.md` (Flow G) show in the top bar. Cloud failure never blocks
  local work. Pending changes are never dropped before the server confirms
  them. A retry never duplicates a record.

**Local work in the same release:** a device id, the change clock and
tombstones, a new `shared/api/sync.ts`, an upload queue for attachments, and
Settings → Cloud.

**Privacy.** Owner names, phone numbers and addresses are personal data.
Thailand's PDPA is likely to apply once they leave the clinic's device
(consent, export, deletion). Confirm this before the first sign-up.

## 8. Milestones

| Backend work | `PLAN.md` step | Size | Needs first |
|---|---|---|---|
| B1.1 Backup and restore | Step 2, Package the app | L | Nothing |
| B1.3 Integrity and recovery | Step 2 | M | B1.1 |
| B1.2 Web document in IndexedDB | Before the web build holds real records | M | Nothing |
| B2 Import | Step 3, Build a data importer | L | B1.2, if clinics import on the web build |
| B3 Measurement and trial questions | Step 4, Run the trial | S | Nothing |
| B4.1 Cloud backup | Step 5, Plan the cloud | M | A successful trial, and B1.1 |
| B4.2 Sync | Later | Large | Clinics asking for more than restore |

Sizes are rough and for ordering only. S is up to half a day, M is one to
two days, L is three to five days.

## 9. Open questions

| Question | Why it matters | How to answer |
|---|---|---|
| What do trial clinics keep records in today? | Sets the importer's formats (§5) | Ask before the trial |
| How does a backup file leave and enter an Android phone? The app's data folder is private. | Decides whether Android gets a file picker or the share sheet | Test on a device when B1.1 starts |
| Does text typed just before the window closes survive? | A lost sentence in a visit note is a data loss | Test on desktop during the trial |
| Does the PDPA apply to the cloud tier? | Must be settled before sign-ups open | Check before B4 |

## 10. Records to write along the way

| When | Record |
|---|---|
| B1.1 starts | ADR-0026: the backup file and how restore works. The topic of the retired ADR-0014 returns as a new number. |
| B1.1 and B1.2 land | `architecture.md` (new modules and commands), `data-model.md` ("Backup format" beside "Export format"), `README.md` (where local data is stored), and the `repo-structure` skill |
| B2 starts | ADR-0027: an import is one reducer transition |
| Each phase starts | New words in `CONTEXT.md` as they enter the code: Backup, Snapshot, Import, then Sync, Sync base, Tombstone, Pairing code, Device |
| B4.1 starts | ADR-0028 onward: the backup upload design (encryption and the recovery code), sign-in and pairing, and subscription gating |
| B4.2 starts | The sync model, tenancy, and the server data model |
| W/D/S (decided 2026-12-08) | ADR-0033: the cloud tier hosted on Cloudflare Workers |

## 11. The hosted web deployment (W → D → S)

> **Superseded Dec 12, 2026 (ADR-0034):** the Worker deployment described
> below (`apps/cloud`, D/S phases) was removed undeployed; the one Rust
> sync server is `server/`, and the web app's future is Phase 1 of
> [`platforms.md`](platforms.md). Kept as the record of the W phase
> (installable PWA), which shipped.

Decided 2026-12-08 (ADR-0033): the cloud tier is hosted on Cloudflare Workers,
with Inkstone's design ported into this repo's conventions. Cloudflare Pages
stays as the static PoC deploy (`make deploy`). Three phases, in order.

### W. Web base: installable, offline web app

Today the deployed web build is a plain SPA: no service worker, no manifest,
and nothing stops two tabs from writing the document.

- **PWA shell.** `apps/desktop/public/manifest.webmanifest` (icons generated
  from the existing 512 px `public/icon.png`), linked from `index.html` with
  the apple-touch-icon and standalone meta tags.
- **Service worker.** `apps/desktop/pwa.config.ts` is a Vite plugin that emits
  `sw.js` with a content-derived build id. The shell is small (one app JS
  chunk, one CSS file, two fonts, two locale chunks), so install precaches all
  of it. Navigations fall back to the cached `index.html`; `/api/` and `/v1/`
  are never cached; old shell caches are deleted on activate.
- **Registration and updates.** `src/shared/lib/pwa.ts` registers the worker
  in production builds only, reports an update, and the shell asks the store
  to flush a pending save before `SKIP_WAITING` + reload.
- **Keep the data.** `navigator.storage.persist()` at boot so the browser does
  not evict clinic records (the ADR-0003 risk).
- **One writer per browser.** A Web Locks lease: the first tab writes, a second
  tab opens read-only with a banner. Without it, two tabs each save the whole
  document and the last writer wins.

Done when: a built web app reopens with DevTools offline; two tabs never both
write; `make ci` passes.

### D. Worker deployment

`apps/cloud` is a new Cloudflare Worker with its own `package.json`; the repo
root stays Make-only.

- **One origin.** The Worker serves the built SPA (`../clinic/dist` through the
  ASSETS binding) and the API. Worker-first for `/`, `/v1/*` and `/health`; SPA
  fallback for the rest.
- **Headers.** nosniff, frame deny, referrer policy and a CSP without
  `unsafe-inline`; the inline theme bootstrap in `apps/desktop/index.html` moves
  to a file.
- **Config and tasks.** `wrangler.toml` (D1 binding, vars, observability),
  `make cloud-init` (create the D1 database), `make worker-dev` (Worker + Vite
  dev server), `make deploy-worker`.
- **Deploy path.** Workers Builds from the Cloudflare dashboard
  (Git-connected), or a GitHub Actions deploy job if the monorepo build
  command is not detected.

Done when: `curl https://<worker>/health` answers and the Worker serves the app.

### S. Sync on the Worker

`apps/sync-server`'s contract (`README.md`: push, pull, devices, register,
revoke) is ported to Hono + D1 in the Worker, keeping the same tables
(`clinics`, `devices`, `revisions`) and responses, so one client works against
either server. The document is split into chunks under D1's 2 MB row limit and
reassembled on pull. The Rust integration tests are ported so both servers are
checked against the same contract.

Ported from Inkstone: bounded streaming body reads (413 before parsing),
attempt-budget throttling for bad tokens, and a cron trigger that trims old
revisions under a lease lock.

The client already speaks the contract (`shared/api/sync.ts`); on the hosted
site the sync panel prefills the Worker's own URL.

First a half-day spike against a real D1 database: a realistic document's push
and pull, CPU time and row size. The free plan's CPU budget may force the paid
plan; that is the "pay for convenience" model.

Done when: `sync.live.test.ts` passes against the local Worker; a device pushes
and pulls through the deployed Worker; the Rust server's tests still pass.
