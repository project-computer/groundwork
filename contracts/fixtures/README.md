# fixtures/ — the single source of document shapes

These are **not test mocks** — they are production contract:

- `clinic-document.json` / `pharmacy-document.json` — the canonical
  empty document shapes. Their top-level arrays **are** the collection
  lists: `vetcare-domain` derives its guards from them at compile
  time (`include_str!`), the sync server delegates to that derivation,
  the storage and server tests pin to them, and the TypeScript types in
  `apps/desktop/src/shared/domain/` are pinned to the exact key set
  by tests. Adding a collection means touching the fixture + both
  type definitions in the same change, or CI fails on both sides.
  Per-test copies would reintroduce exactly the drift this prevents.

They live in `contracts/` because the consumers span `crates/`,
`server/` and `apps/desktop` (ADR-0045) — no single one of them owns
them.

The golden contract workflow (`workflow.json`) is test-only spec
data, so it sits beside the storage tests that mirror it:
`../../crates/vetcare/storage/tests/contract-tests/`.
