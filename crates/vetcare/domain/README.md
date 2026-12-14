# vetcare-domain — pure business rules

No I/O, no database: given a clinic/pharmacy document (JSON), decide
what is valid and what an action does.

- `src/lib.rs` — document guards. The required collection lists are
  derived at compile time from `../../../../contracts/fixtures/*.json` (single
  source, pinned to the TypeScript types by tests on both sides).
- `src/actions.rs` — typed clinic/pharmacy actions as data
  (`patient.register`, `appointment.book`, `visit.start`,
  pharmacy mutations, import/sync actions) with stable error codes.
- `src/projections.rs` — read models: patient search/medical record,
  appointment day board (+07:00 clinic-day bucketing), pharmacy overview.
- `src/import.rs` — CSV/VetCare-file import semantics (merge-by-id,
  MRN renumbering) shared by every shell.

If a rule changes, it changes here first; shells adopt the returned
document. Run: `cargo test -p vetcare-domain` (repo root).
