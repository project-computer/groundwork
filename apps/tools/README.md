# tools/ — build-time generators

Currently one tool:

- `vetcare-codegen/` — reads `../shared/` (tokens + locales) and
  writes every app's generated strings/tokens/fonts. Run via
  `make generate`; `make generate-check` fails CI on drift.
  See its README for the input→output map.

Rule of thumb: if something must be *re-derived* from a canonical
source, it belongs here (or in `make`); if it's source a human edits
directly, it belongs in `apps/shared/`, `apps/core/`, or an app folder.
