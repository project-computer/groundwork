# 0051: Web sync protocol, Visit lifecycle and go-live scope

**Date:** 2026-12-29 · **Status:** active

## Context

ADR-0046 replaced whole-document sync (ADR-0032) with a relational API and
outbox protocol, but the restored web clinic UI still persists a whole clinic
document and talks to a legacy whole-document transport
(`apps/web/src/shared/api/sync.ts`). The API's `/v1/sync/push` and
`/v1/sync/pull` cover only visit sections, treatments and prescriptions, and the
web entity shapes (Owner address, Patient MRN/microchip/allergies/diagnoses,
Visit status/finalizedAt, patient-level attachments) do not match the server
tables. CONTEXT.md also still describes a Visit as always editable, which
contradicts ADR-0046's Draft -> Finalized lock with append-only amendments.

Production go-live needs one clear answer for how the web syncs, what the Visit
lifecycle means on both clients, and which entities are on the server at all.

## Decision

Adopt row-level entity-staged sync, enforce the locked Visit lifecycle on the
web too, and cut go-live scope to the clinical core.

- **Protocol:** the web app joins the existing outbox protocol rather than a
  second whole-document transport. Saves are staged per entity (Owner, Patient,
  Visit, Attachment, and Visit child sections/treatments/prescriptions) as
  idempotent Mutations with client UUIDs; a local commit writes the entity and
  its outbox row together. `POST /v1/sync/push` applies mutations idempotently
  per `mutation_id`, with field-level last-write-wins where the schema allows
  and per-mutation results (`applied`, `duplicate`, `rejected`, with codes such
  as `VISIT_LOCKED`, `VALIDATION`, `NOT_FOUND`). `GET /v1/sync/pull?since=`
  returns changed entities and rows. The pull cursor is a server change-log
  sequence, not a timestamp, so long transactions cannot make a client skip
  rows. `processed_mutations` is scoped per clinic.
- **Visit lifecycle (web and mobile):**
  - A Draft Visit saves continuously and is freely editable.
  - Finalizing moves it to Finalized (locked). From then on no mutation may
    change the Visit or its children; edits are rejected with `VISIT_LOCKED`.
  - Corrections after finalization are append-only Amendments attached to the
    Visit; Amendments are never edited or deleted.
  - The CONTEXT.md Visit wording ("stays editable — corrections happen in
    place") is superseded by this rule; the Amendment definition is canonical.
    Existing finalized records are not reopened by migration.
- **Go-live entity scope:** clinical core only — **Owners, Patients, Visits,
  Attachments** (plus their Visit child rows and amendments).
  - Appointments, audit events, pharmacy catalog/stock, dispensing and billing
    stay local-only and are not synced or stored server-side in this cut.
  - Schema and field alignment for the scoped entities is part of the work
    (Owner contact/address, Patient MRN/microchip/allergies/diagnoses, Visit
    status/finalizedAt, patient-level attachments with optional Visit link).
  - Attachment bytes live in R2 (ADR-0050); metadata is synced as an entity.
    The media confirm step requires the object to exist (HEAD) and records the
    verified byte size; presign/confirm verify that the target Patient/Visit
    belongs to the calling clinic.
- **Not in scope:** user accounts/RBAC (device auth only, ADR-0049), a
  real-time/collaborative editing protocol, conflict UI beyond the existing
  `Needs review` state, and syncing local-only modules.

## Supersedes

- Supersedes the whole-document sync of ADR-0032 (already superseded by
  ADR-0046) and the "Visit stays editable" wording in CONTEXT.md. Does not
  supersede ADR-0046's architecture or ADR-0049/0050.

## Consequences

- The web UI keeps its local-first data; sync becomes per-entity and can use
  the same outbox worker as mobile.
- Web data-model adapters must map the document shape to row entities before
  the legacy `shared/api/sync.ts` transport can be removed; both shapes coexist
  only during migration.
- Users see one Visit lifecycle everywhere: draft edits are seamless, a
  finalized Visit is immutable, and corrections are auditable amendments.
- Launching without appointments/pharmacy/billing sync means those screens
  remain device-local until a later ADR brings them onto the server; clinics
  using multiple devices should not rely on those modules crossing devices at
  go-live.
- Pull correctness depends on the change-log sequence; the API must write it in
  the same transaction as every syncable row change.
