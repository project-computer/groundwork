# 0032 — Whole-document sync with explicit conflicts

- Status: accepted
- Date: 2026-12-08

## Context

Several computers in one clinic must share one document. The app is
local-first: it persists the whole clinic document atomically (ADR-0012) and
must keep working with no server. Merging individual records between devices
would need per-record clocks, tombstones and a merge rule for every collection
— and a quantity merge is exactly what must never happen.

## Decision

- `apps/sync-server` (Axum) is authoritative for the shared document. It keeps
  the latest version, every replaced revision, and the devices allowed to
  write. Storage is SQLite for the MVP; the HTTP contract is small enough for
  PostgreSQL later.
- **The whole document is the sync unit.** Every collection travels together,
  so no device merges part of another device's state.
- **Optimistic concurrency.** A push names the `baseVersion` it last saw. Any
  other version is a `409` conflict, never a silent overwrite.
- **Idempotent retries.** The request id is a fingerprint of the document
  content, so retrying after a lost response is the same request, and a
  changed document is never mistaken for a retry.
- **Explicit resolution.** A conflict shows the differing collections and the
  user chooses "keep this device's version" (a deliberate overwrite) or "use
  the other device's version" (drop local edits). Nothing is merged.
- **Device identity.** A device token scopes every call to its clinic; the
  administrator token provisions devices and may name a clinic. Revoking a
  device blocks the server, never deletes its local records.
- **Bookkeeping stays local.** Device id, last server version and the unsynced
  flag live in localStorage, not in the clinic document.
- **Online validation.** Once sync is configured, finalizing a stock-consuming
  or money-taking action requires a synced state; drafts (held bills) can
  still be prepared offline. A single-device clinic with no server keeps the
  local authority.

## Consequences

- Sync is safe by construction for stock: an out-of-date device is rejected
  instead of merging quantities.
- A push moves the whole document, so document size is the scaling limit. The
  measurement planned during the trial decides whether record-level sync is
  needed later.
- Attachment bytes are not synced by this protocol; they stay local and move
  through Backup until an upload queue exists.
- The server stores readable clinic data, so the cloud deployment needs
  transport security, token storage and the PDPA review already noted in
  `docs/BACKEND.md`.
