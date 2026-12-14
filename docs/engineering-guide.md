# A Guided Tour of the VetCare Codebase

This is the lesson I would give a new engineer on their first day: the mental
model first, then the directories, then one change traced end to end. Read it
with the code open beside you. For the rules you must follow, see
[`../AGENT.md`](../AGENT.md); for the domain words, [`../CONTEXT.md`](../CONTEXT.md).

## 1. What the product is

VetCare is a clinic workspace for a veterinary clinic. It is **local-first**:
the clinic's records live on the device in front of you, not on a server. That
single decision explains most of the architecture:

- The app must work offline, so the desktop build owns a SQLite database and
  the browser build owns localStorage + IndexedDB.
- There is no account and no API, so "persistence" is a local seam, not a
  network client.
- Cloud sync is a *future layer*, never a dependency of the working loop.

## 2. The mental model: one document

Almost everything starts from one value, the **clinic document**:

```ts
interface ClinicState {
  clinic: Clinic          // who this clinic is
  owners: Owner[]         // people responsible for patients
  patients: Patient[]     // animals, identified by MRN
  appointments: Appointment[]  // scheduled future encounters
  visits: Visit[]         // clinical encounters (the medical record)
  attachments: Attachment[]    // photo/document metadata
  audit: AuditEvent[]     // append-only trail of changes
}
```

Two consequences worth internalizing:

1. **The document is the source of truth.** Screens do not own data; they read
   it from the store and dispatch actions that change it.
2. **Photo bytes are not in the document.** `Attachment` is metadata; the
   actual image lives beside the document (filesystem on desktop, IndexedDB on
   web). The document stays small and easy to save atomically.

## 3. The flow of data

```
 UI (features/, shared/ui/, app/layouts/)
        │  dispatch(action)
        ▼
 app/store/store.tsx  ── reducer: validates, applies, audits ──┐
        │                                                      │
        │  new ClinicState                                     │
        ▼                                                      │
 shared/api/persistence.ts → SQLite (desktop) / localStorage (web)
 shared/api/photos.ts      → filesystem (desktop) / IndexedDB (web)
```

Read it as a one-way street. The UI may import the store, the store may import
the API, the API may import the platform. Nothing points back up. That is what
makes the app testable: the reducer is pure, so most tests need no browser.

## 4. The three directories

```
apps/desktop/src/
├── app/        composition: App.tsx, the shell (layouts/), the store
├── features/   one folder per View (patients, visits, appointments, settings, onboarding)
└── shared/     reusable across features:
    ├── domain/   types.ts - the clinic document model
    ├── api/      persistence.ts · photos.ts - the only transport-aware files
    ├── lib/      format · schedule · i18n · theme · platform · utils
    ├── ui/       primitives + patterns (the shells every screen reuses)
    └── styles/   index.css - the whole design system
```

The placement rule is simple: **code used by one View lives in that feature;
code used by two Views moves to `shared/`.** When in doubt, keep it in the
feature until the second consumer appears.

## 5. Trace one change: booking an appointment

This is the best way to learn the codebase. Follow a single action:

1. **The UI dispatches.** The booking dialog builds an appointment draft and
   calls `dispatch({ type: 'bookAppointment', appointment })`. It does not
   write state itself.
2. **The reducer validates.** `store.tsx` checks that the patient still
   exists. If not, it calls `reject(...)`: the store records
   `session.lastRejection` with a stable code, and the banner explains it.
   The reducer is the bouncer; buttons are only decor.
3. **The reducer commits.** `commit(...)` changes the document and prepends
   the audit event in the same transition, so the record and its history can
   never disagree.
4. **The save effect persists.** The provider notices the document changed,
   debounces briefly, and calls `saveState(...)` through the API seam.
5. **The UI re-renders** from the new store value.

Every mutation in the app follows this shape. Once you can trace one, you can
trace all of them.

## 6. The two seams that know about the outside world

Only two files are allowed to care whether the app runs on Tauri or the web:

- `shared/api/persistence.ts` loads and saves the document. It also guards
  foreign payloads (`parseClinicState`): missing collections are backfilled so
  old documents keep opening, while a malformed collection is rejected rather
  than silently corrupting the clinic's data.
- `shared/api/photos.ts` stores attachment bytes, downscales images and hashes
  their content so a retried upload cannot create a duplicate row.

If you find yourself importing `@tauri-apps/*` anywhere else, stop: the
layering is telling you the code belongs in one of these two files.
`oxlint` enforces this.

## 7. Styling: one stylesheet, read from the tokens up

`shared/styles/index.css` is the entire design system. Read it in this order:

1. `@theme inline` - tokens registered as Tailwind utilities.
2. `:root` / `.dark` - the actual values. Canonical tokens describe meaning
   (`--primary`, `--border`); role tokens describe places (`--sidebar-bg`,
   `--row-border`) and usually alias canonical ones.
3. App classes - the component CSS, unlayered on purpose so legacy names like
   `.table-row` keep winning over Tailwind utilities with the same name.

The full rationale and value tables are in
[`design-system/design-tokens.md`](design-system/design-tokens.md). The rule
that matters day to day: **use tokens, never raw colors**, and never redefine a
token in a feature section.

## 8. Tests: through the interface, in layers

| Layer | Where | What it proves |
|---|---|---|
| Unit (jsdom) | beside modules under `__tests__/` | pure logic + full-app DOM |
| Component (Chromium) | `<feature>/__tests__/*.component.test.tsx` | real interaction |
| Screenshot | `__componentTests__/` | appearance did not drift |
| Page (Playwright) | `apps/desktop/e2e/pages/` | shell wiring only |
| Rust | `crates/vetcare/storage/tests/`, `server/tests/` | document validation + photo roundtrip |

Prefer the real reducer and real adapters. Mock only what leaves the process
(the Tauri bridge, the network). A test that needs many mocks is telling you
the seam is in the wrong place.

## 9. Vocabulary is part of the architecture

`CONTEXT.md` is not a glossary afterthought: the names in it are the names in
the code. **Patient** (never pet), **Owner** (never client), **Visit** (the
clinical encounter, never appointment), **Appointment** (the scheduled slot).
Synonyms are treated as bugs because they make search unreliable. Retired
words (`Vaccination`, `InventoryItem`, `StaffUser`, …) are reserved for future
layers - don't repurpose them.

## 10. Practice exercises

If you want to test your understanding, try these in order:

1. **Read-only:** find every place `AppointmentStatus` is handled. Which file
   owns the transitions, and which files only display them?
2. **Small change:** add a `--color-*` token for a new semantic color, use it
   in one component, and add its dark value. Which files had to change?
3. **Full loop:** add a field to `Visit`, from `types.ts` through the encounter
   form to the fixture and the Rust validator. Which guard or test fails first
   if you forget one copy?

When you can do #3 confidently, you understand the repo.
