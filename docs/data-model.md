# Data Model

Source of truth: the **clinic document** — one JSON blob in the `clinic_state`
table (migration 0003), validated by the Rust `validate_state` guard and
written atomically on every committed change. The pharmacy has its own
document in `pharmacy_state` (migration 0007), synced as a separate tenant.
The TypeScript model lives in `packages/clinic-core/src/domain/types.ts`
(+ `pharmacy-document.ts`); domain vocabulary lives in `CONTEXT.md`.

## Tables

- **clinic_state** — single row (`id = 1`), `content` JSON is the whole clinic
  document: `clinic`, `owners`, `patients`, `appointments`, `visits`,
  `attachments` (metadata only), `audit`. The
  frontend reducer owns the domain logic; storage just persists the committed
  document. Attachment *bytes* live beside the document — files under
  `<app data>/photos/` (desktop) or IndexedDB (web) — keyed by attachment id.
- **pharmacy_state** — single row, `content` JSON is the whole pharmacy
  document: `pharmacy`, `customers`, `prescriptions`, `products`, `suppliers`,
  `purchases`, `batches`, `stockMovements`, `dispensings`, `sales`, `refunds`,
  `audit`. Same reducer-owned discipline, synced as its own tenant.
- **schema_migrations** — applied migration versions, written by the runner
  in `crates/vetcare/storage/src/db.rs`.
- **mobile_migrations** (Expo app, `apps/mobile/src/platform/sqlite.ts`) —
  the phone's own append-only migration record: v1 created `clinic_state`,
  v2 (#89) added the phone's `pharmacy_state` row beside it, synced as its
  own tenant with its own device registration (same table names, separate
  database file).

Legacy tables from 0001/0002 and the sidecar's `sync_meta` were dropped by
migrations 0005 and 0006; the document store is the only store.

## Document shape

```text
Clinic        id, name, contact, address, timezone, currency, setupComplete,
              license? { licenseNumber, licenseType, responsiblePractitioner,
              premisesAddress, validFrom?, validUntil?, conditions?, updatedAt? }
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
Product       id, name, sku, barcode?, category, type, brand?,
              activeIngredient?, strength?, dosageForm?, species?,
              registrationNumber?, regulatory, unit,
              purchasePriceMinor, sellingPriceMinor,
              trackBatches, trackExpiry, requiresPrescription?, minimumStock,
              storageRequirements?
Supplier      id, name, phone?, email?, address?
Purchase      id, supplierId, invoiceNumber, receivedAt, totalMinor,
              lines [{ id, productId, batchId, quantity, unitCostMinor }]
Batch         id, productId, batchNumber, expiryDate? (YYYY-MM), receivedAt,
              unitCostMinor, purchaseId?
StockMovement id, productId, batchId, type, quantityDelta, occurredAt,
              sourceType (purchase | sale | dispensing | adjustment | refund),
              sourceId, reason?
Dispensing    id, visitId, patientId, dispensedAt, saleId?,
              lines [{ id, productId, batchId, quantity, unitPriceMinor,
                       prescriptionItemId? }]
Sale          id, number (SL-<year>-NNNN), kind (retail | clinical),
              customerName?, patientId?, visitId?, discountMinor, totalMinor,
              status (open | paid | voided), createdAt, closedAt?,
              lines [{ id, productId?, batchId?, description, quantity,
                       unitPriceMinor, sourceType?, sourceId? }],
              payments [{ id, method, amountMinor, paidAt, reference?,
                          status (confirmed | reversed) }]
Refund        id, saleId, amountMinor, reason, restocked, refundedAt
AuditEvent    id, action, entityType, entityId, summary, occurredAt
```

Key invariants live in the reducer: MRNs sequence per year; encounters stay
editable (corrections happen in place); discarding a visit removes it and
reverts a linked in-consult appointment to checked_in; identical attachment
content hashes never duplicate. Appointment completion is an explicit day-board
action, not a side effect of the record.

Pharmacy invariants also live in the reducer: stock is the sum of movements
per batch, never an overwritten balance; receiving creates the Purchase, its
Batches and their movements together; a supplier invoice is received once and
a lot number keeps one expiry; sales and dispensings allocate first-expiry-first
out and can never go below zero; a prescription-only Product leaves through
dispensing, not the retail counter; a Dispensing is billed at most once; money
and stock come back from a refund as separate decisions, and a paid Sale is
never deleted or edited in place. Expired batches stay on hand but are not
available.

## Export format

`vetcare-export` **v1** (`{ format, version, exportedAt, state }`) — the
full clinic document as JSON, from Settings → Data. Data portability is a
free feature; photos stay in the local photos directory.

## Backup format

`vetcare-backup` **v2** — one ZIP (`vetcare-backup-<date>.zip`) written by the
Rust storage engine (`crates/vetcare/storage/src/backup.rs`) and by
`shared/api/backup.ts` in the browser (web + Tauri), with the same schema on
both sides so a backup made on one restores on the other:

- `manifest.json` — `{ format, version, createdAt, appVersion, clinic: {id,
  name}, counts, pharmacy?: {id, name}, pharmacyCounts?, documentSha256,
  pharmacySha256?, entries: [{ name, bytes, sha256 }], missing }` — the
  counts show both documents before a restore is confirmed.
- `document.json` — the full clinic document.
- `pharmacy.json` — the full pharmacy document (v2 only): products, batches,
  stock movements, purchases, dispensings, sales, payments and refunds.
- `photos/<storageKey>` — every Attachment file the document refers to.

**v1** backups (clinic document + photos only, no `pharmacy.json`) still
restore: the clinic document is replaced, the pharmacy document is left
untouched, and the restore shows a "this backup has no pharmacy records"
notice. The committed fixture `contracts/fixtures/clinic-only-backup.zip`
pins that format on both sides. Daily snapshots use the same v2 container
(since DW5) when a pharmacy document is saved — older v1 snapshots in the
folder still restore the clinic document only — and the last seven are kept.

Restore verifies every hash and both document guards before replacing
anything — a tampered backup is refused and nothing is replaced. A v2
restore replaces both documents; the desktop rollback backup kept in
`<app data>/snapshots/` carries the pharmacy document exactly when the
restore replaced it. The seven daily snapshots also live in that directory.
A corrupt `clinic.db` is moved aside as `clinic.db.corrupt-<stamp>`, never
deleted.

## Where the document is stored

| Platform | Document | Attachment bytes |
|---|---|---|
| Desktop / Android | `clinic.db` (`clinic_state`, one JSON row) | `<app data>/photos/` files |
| Browser | IndexedDB (`vetcare-document`) | IndexedDB (`vetcare-photos`) |

The browser's old `localStorage` key (`vetcare:state:v1`) is read once and
migrated to IndexedDB; it remains only as the last-resort fallback when a
browser has no IndexedDB.
