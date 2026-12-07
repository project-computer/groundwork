# Data Model

Source of truth: the **clinic document** — one JSON blob in the `clinic_state`
table (migration 0003), validated by the Rust `validate_state` guard and
written atomically on every committed change. The TypeScript model lives in
`apps/clinic/src/shared/domain/types.ts`; domain vocabulary lives in `CONTEXT.md`.

## Tables

- **clinic_state** — single row (`id = 1`), `content` JSON is the whole clinic
  document: `clinic`, `owners`, `patients`, `appointments`, `visits`,
  `attachments` (metadata only), `audit`. The frontend reducer owns the
  domain logic; storage just persists the committed document. Attachment
  *bytes* live beside the document — files under `<app data>/photos/`
  (desktop) or IndexedDB (web) — keyed by attachment id.
- **schema_migrations** — applied migration versions, written by the runner
  in `src-tauri/src/db.rs`.

Legacy tables from 0001/0002 and the sidecar's `sync_meta` were dropped by
migrations 0005 and 0006; the document store is the only store.

## Document shape

```text
Clinic        id, name, contact, address, timezone, currency, setupComplete
Owner         id, name, phone, email?, address?
Patient       id, ownerId, mrn (PT-<year>-NNNN), name, species, breed, sex,
              birthDate, weightKg?, microchip?, allergies[], medicalAlerts[]
Appointment   id, patientId, startsAt, durationMin, reason, vetName,
              status (booked | checked_in | in_consult | completed |
              cancelled | no_show)
Visit         id, patientId, appointmentId?, openedAt,
              cc, hx,
              pe { weightKg, tempC, heartRate, respRate, notes },
              assessment { notes, diagnoses[] },
              tx { items[] }, rx { items[] },
              plan { text, followUpDate? }
Attachment    id, patientId, visitId?, kind (photo | document), caption,
              mime, bytes, storage (local-file | local-idb | cloud),
              storageKey?, contentHash?, createdAt
AuditEvent    id, action, entityType, entityId, summary, occurredAt
```

Key invariants live in the reducer: MRNs sequence per year; encounters stay
editable (corrections happen in place); discarding a visit removes it and
reverts a linked in-consult appointment to checked_in; identical attachment
content hashes never duplicate. Appointment completion is an explicit day-board
action, not a side effect of the record.

## Export format

`vetcare-export` **v1** (`{ format, version, exportedAt, state }`) — the
full clinic document as JSON, from Settings → Data. Data portability is a
free feature; photos stay in the local photos directory.
