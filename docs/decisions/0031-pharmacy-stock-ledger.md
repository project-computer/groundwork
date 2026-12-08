# 0031 — Pharmacy stock is an append-only batch ledger

- Status: accepted
- Date: 2026-12-08

## Context

The clinic and the pharmacy counter must share one inventory: a medicine
dispensed during a visit and one sold at the shop are the same stock. Storing a
current quantity on each product invites lost updates and makes two devices
disagree. Regulated medicine also needs lot and expiry traceability, and the
records must show where every unit came from.

## Decision

- One clinic document holds the pharmacy records (`products`, `suppliers`,
  `purchases`, `batches`, `stockMovements`, `dispensings`, `sales`, `refunds`).
- A **Product** is the catalog item; a **Batch** is one received lot of it. They
  are separate records.
- **Stock is derived.** A batch's quantity is the sum of its append-only
  `StockMovement` rows (`quantityDelta`, signed). Nothing stores an editable
  balance, and no screen overwrites one.
- A **Purchase** creates its Batches and Stock Movements in the same reducer
  transition. A supplier invoice is received once, and one lot number keeps one
  expiry.
- Sales and dispensings allocate **first-expiry-first-out** from non-expired
  batches, using the same pure function the UI reads, and can never take a
  batch below zero.
- **Dispensing, prescription and billing are separate records.** A Visit's RX
  is the prescription; a Dispensing is what was supplied and which batches it
  consumed; a Sale is the money. Billing a dispensing is guarded so it happens
  once.
- A **prescription-only** Product leaves through dispensing, never the retail
  counter.
- A **refund** records money back against a paid Sale and never rewrites or
  deletes it. Returning stock is a separate, explicit decision, allowed only
  once on a full refund.
- Money is integer minor units (ADR-0005); expiry is stored as a month
  (`YYYY-MM`). A **Regulatory Classification** is an operator record per
  product, never a claim of compliance.

## Consequences

- Every quantity can be explained by replaying the ledger, and reports are
  read models over the same records.
- The document grows with every movement. Whole-document sync (ADR-0032) and
  eventual archival are the limits to watch; a clinic's stock history is far
  smaller than its clinical history.
- The reducer must validate against the in-transaction movements, not only the
  saved ones, or two lines of one cart could oversell the same unit.
- Multi-device correctness depends on the server refusing stale whole
  documents, because two devices can otherwise each sell the last unit.
