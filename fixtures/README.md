# fixtures/ — the single source of document shapes

- `clinic-document.json` / `pharmacy-document.json` — the canonical
  empty document shapes. Their top-level arrays **are** the collection
  lists: Rust guards derive them at compile time (`include_str!` in
  `core/vetcare-domain`) and the TypeScript types are pinned to the
  exact key set by a test. Adding a collection means touching the
  fixture + both type definitions in the same change, or CI fails.
- `contract-tests/` — scripted end-to-end journeys replayed against
  the core engine.

This folder sits at the repo root (not in `shared/`) because it is
test/contract data for `core/` and the web app, not a runtime asset
that gets generated into apps.
