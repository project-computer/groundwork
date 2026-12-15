# 0039 — Local database & synchronization (mobile joins protocol v1)

- Status: accepted
- Date: 2026-12-15
- Builds on ADR-0012 (document store),
  ADR-0032 (whole-document sync), ADR-0003 (SQLite), ADR-0031 (ledger).
- **Context.** Mobile needs offline-first storage with zero silent loss for
  medical + money records, multi-device consistency, duplicate-proof retries.
  Both servers already implement whole-document optimistic-concurrency sync
  with device tokens; attachment bytes do not sync; sequences race into
  conflicts by design.
- **Decision.**
  1. **Local persistence mirrors the document model:** Expo SQLite with the
     same tables as desktop (`clinic_state`, `pharmacy_state`, single-row
     JSON, append-only mobile migrations, WAL-equivalent durability settings
     verified by spike). Photo bytes in the app’s files directory
     (Expo FileSystem), metadata in-document with SHA-256 `contentHash`
     (existing dedupe). The document — not per-entity tables — is the
     transaction boundary: one reducer commit = one SQLite upsert.
  2. **Sync protocol v1 unchanged.** Mobile registers as a normal device
     (admin-provisioned token → SecureStore), then speaks the existing
     push/pull/devices contract byte-compatibly to Worker or Rust server.
     `runSync` logic is reused from `clinic-core`; mobile supplies adapters
     (SQLite persistence, SecureStore token/meta, NetInfo-style reachability
     via Expo APIs). Conflict UX (keep mine / use theirs, collection-count
     summary) is reimplemented natively with the same semantics.
  3. **Money/stock finalizing gate reused verbatim:** with sync configured,
     mobile refuses to settle/deduct/refund/dispense/receive unless status is
     `synced`; drafts/held bills allowed offline. With sync off, single-device
     rules apply (as today).
  4. **No silent merges, no last-write-wins** — anywhere. Per-entity policy
     table lives in `01` §1.6 / roadmap Phase 6; future field-level merge for
     non-financial fields requires its own ADR + measured need.
  5. **Photo bytes:** v1 = local capture with explicit “on this device” state;
     bytes-sync (content-addressed upload by hash, both servers, R2/filesystem
     storage) is Phase 5 with its own contract tests. Metadata must not claim
     `storage:'cloud'` until bytes are confirmed uploaded.
- **Alternatives.** *Normalized RN schema + record-level sync (rejected for
  v1):* a second data model + merge rules for every collection, contradicting
  ADR-0032’s “a quantity merge is exactly what must never happen”; revisit only
  if trial measurements (document size/growth) demand it. *WatermelonDB/RxDB/
  PowerSync-style engines (rejected now):* powerful, but they imply the
  record-level model above; adding one before the measured need is premature.
- **Consequences.** Mobile inherits whole-document cost + conflict UX — accepted
  for v1 correctness. Known inherited flaws are documented, not hidden:
  last-request-only idempotency, sequence collisions surfacing as conflicts,
  restore-must-mark-dirty fixed in the mobile implementation (and filed for
  web/desktop parity).

