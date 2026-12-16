# 0047 — `expo-document-picker` approved for the import file workflow

- Status: accepted
- Date: 2026-12-16
- Amends: ADR-0044 (approved Expo module list), as amended by ADR-0046 §8
- Issue: #117 — mobile: import CSV + VetCare file with preview

## Context

Settings → Import on mobile needs the system file picker to choose a
spreadsheet CSV or a VetCare JSON export. No module on the ADR-0044
approved list (as amended by ADR-0046) can pick arbitrary documents:
`expo-file-system` reads files the app already owns, and
`expo-image-picker` is limited to media. The web import panel's file
input has no equivalent among the approved modules.

## Decision

The approved Expo module list gains **`expo-document-picker`**, for the
named workflow in #117 only: picking the import file in Settings. It sits
behind the `DocumentPickerPort` (`apps/mobile/src/store/import-tools.ts`),
implemented by `apps/mobile/src/platform/document-picker.ts`; routes,
features, components and the store never import it directly (enforced by
`.oxlintrc.json` alongside the other native modules). The picked file's
bytes are read through the already-approved `expo-file-system`, and the
content is sniffed and parsed by clinic-core — the picker's MIME filter
is a convenience, never a correctness boundary.

## Alternatives considered

- *Reuse `expo-image-picker`:* media only — cannot select `.csv`/`.json`
  documents from the file system. Rejected.
- *Paste-the-file-content fallback:* no file workflow on a phone; the
  desktop import flow is picker-based, and parity matters. Rejected.

## Consequences

- One more SDK-pinned native dependency (`~58.0.5` for Expo SDK 58),
  shipped through store builds like every other approved module.
- Every other module still needs a named workflow in the roadmap task
  that introduces it (ADR-0044, unchanged).
