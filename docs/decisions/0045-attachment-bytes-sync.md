# 0045 ΓÇö Attachment bytes sync by content hash

- Status: accepted
- Date: 2026-12-18
- Amends: [0032](0032-whole-document-sync.md)

## Context

ADR-0032 keeps Attachment metadata in the clinic document and leaves the
bytes beside it on each device, so a photo captured on one device never
reaches another. Phase 5 (T5.3) needs bytes to move between devices without
folding them into the document payload: the document is pushed whole, so a
5 MiB photo inside every push would inflate every sync and every retained
revision. Attachment metadata already carries `contentHash`, the SHA-256 of
the bytes, on every platform.

## Decision

- Attachment bytes move beside the document, not inside it. The clinic
  document and its push/pull protocol are unchanged; each `Attachment` keeps
  its `contentHash` and only marks `storage: 'cloud'` after the bytes upload
  is confirmed.
- The sync server exposes a content-addressed resource, scoped per clinic and
  authenticated with the same bearer tokens as document sync:
  - `PUT /v1/attachments/:contentHash?clinicId=ΓÇª` with raw bytes stores the
    bytes only after verifying their SHA-256 equals the lowercase hex hash in
    the path. It answers `{ contentHash, duplicate }`; uploading the same
    bytes again is a no-op reported as `duplicate: true`, and a truncated or
    mismatched body stores nothing so a retry is clean (R-7).
  - `GET /v1/attachments/:contentHash?clinicId=ΓÇª` returns the bytes
    (`application/octet-stream`) or `404 attachment_not_found`.
  - `HEAD` on the same path answers existence without transferring the bytes,
    so a device can skip an upload or download another device already
    completed.
- A device token resolves to its own clinic (it may omit `clinicId` or repeat
  it); the administrator names `clinicId` explicitly. The same hash can exist
  in another clinic without being readable across the boundary.
- One attachment is capped at 5 MiB, matching the desktop upload rule
  (`MAX_DOCUMENT_BYTES` in `apps/desktop/src/shared/api/photos.ts`). Photos
  are downscaled before upload.
- The Rust server stores bytes in its existing store (SQLite BLOB, PostgreSQL
  BYTEA) keyed by `(clinic_id, content_hash)` rather than a separate
  filesystem tree, so the protocol keeps one storage contract and duplicate
  detection is atomic. The 5 MiB cap keeps rows bounded; if measured volume
  or backup size makes it necessary, a filesystem or object-store backend can
  replace the table without changing the HTTP contract.

## Consequences

- Two devices can share a photo once one uploads it and the other pulls the
  metadata and downloads by hash; duplicate uploads never create a second
  object.
- Metadata can be pushed before the bytes finish uploading; clients must only
  treat `storage: 'cloud'` as present after a confirmed upload and fall back
  to the honest missing-bytes state otherwise.
- Orphan bytes have no delete path yet; cleanup and storage quotas stay
  future work.
