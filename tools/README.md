# tools/ — build-time only; nothing here ships

- `vetcare-codegen/` — a workspace crate that reads `contracts/`
  (tokens + locales) and writes every app's generated
  strings/tokens/fonts. Run via `make generate`; `make generate-check`
  fails CI on drift. See its README for the input-to-output map.
- `setup-windows.ps1` — Windows developer-machine installer
  (Git, Node, Rust MSVC, VS Build Tools, WebView2, MSYS2 make;
  `-Android` adds JDK 17 + Android Rust targets). See `docs/RUN.md`.

Rule of thumb: if something must be *re-derived* from a canonical
source, it belongs here (or in `make`); if it's source a human edits
directly, it belongs in `contracts/`, `crates/vetcare/`, or an app
folder. A build script that serves one app only (such as
`apps/ios/scripts/`) stays beside that app (ADR-0045).
