# VetCare — Linux (Phase 5)

**Stack:** Rust + GTK4 / libadwaita (`gtk4-rs`) — the mainstream native
Linux desktop stack, and the only platform that links the core directly
(no FFI): `vetcare-domain` + `vetcare-storage` are path dependencies.
**Local storage:** the shared Rust store in `$XDG_DATA_HOME/vetcare/`
(or `~/.local/share/vetcare/`): `clinic.db`, `photos/`, `snapshots/`.

**Status:** done (Phase 5) — full GTK4 UI (onboarding, patients,
appointments, visits encounter editor, pharmacy FEFO, settings/backup)
over the core engine. `cargo build -p vetcare-linux` (needs
`libgtk-4-dev`); `--smoke` is the headless CI check.

Theme from `shared/design/tokens.json` (mapped to libadwaita/CSS),
strings from `shared/locales/` via gettext; packaging: `.desktop` +
AppStream metadata in `data/`, Flatpak manifest optional.

UI/requirement parity vs the web app: see `docs/UI-PARITY.md`.
