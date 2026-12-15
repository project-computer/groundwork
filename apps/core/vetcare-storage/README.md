# vetcare-storage — the on-device store

Opened by every app (desktop Tauri commands, Android/iOS via FFI,
sync server, tests). One `Engine` handle owns:

- `src/db.rs` — SQLite (`clinic.db`): the clinic document and the
  pharmacy document, one JSON row each (ADR-0012). Migrations are
  append-only under `migrations/` (`00NN_*.sql`, registered in
  `db.rs`); a corrupt DB is recovered, never silently overwritten.
- `src/clinic.rs` / `src/pharmacy.rs` — load/save + validation on top
  of the domain guards.
- `src/photos.rs` — attachment files under `photos/`, named
  `<id>.<ext>`, written atomically; data-URL in/out at the API edge.
- `src/backup.rs` — the `.zip` backup container (manifest schema
  shared with the web TypeScript backup) + daily snapshots (kept 7).
- `src/sync.rs` — whole-document push/pull against `server/`
  (ADR-0032): version conflicts surface explicitly, device tokens
  authenticate, never auto-merge.
- `src/engine.rs` — the facade: `open(data_dir)`, load/save,
  apply-action (load → apply → save, serialized), photos, backup,
  sync. This is the API the Tauri shell and FFI wrap.

Data dir layout (everywhere): `clinic.db`, `photos/`, `snapshots/`,
`sync-state.json`. Run: `cargo test -p vetcare-storage`.
