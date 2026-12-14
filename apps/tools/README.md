# tools/ — build-time generators

Currently:

- `setup-windows.ps1` — Windows developer-machine installer
  (Git, Node, Rust MSVC, VS Build Tools, WebView2, MSYS2 make;
  `-Android` adds JDK 17 + Android Rust targets). See `docs/RUN.md`.
- `vetcare-codegen/` — reads `apps/shared/` (tokens + locales) and
  writes every app's generated strings/tokens/fonts. Run via
  `make generate`; `make generate-check` fails CI on drift.
  See its README for the input→output map.

Rule of thumb: if something must be *re-derived* from a canonical
source, it belongs here (or in `make`); if it's source a human edits
directly, it belongs in `apps/shared/`, `apps/core/`, or an app folder.
