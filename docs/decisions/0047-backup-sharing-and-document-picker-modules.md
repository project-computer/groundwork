# 0047 — Backup share sheet & document picker join the approved Expo modules

- Status: accepted
- Date: 2026-12-16
- Amends: ADR-0044 (approved Expo module list), ADR-0046 point 7/8
- Workflow: issue #113 (mobile backup create + restore)

## Context

ADR-0044 approved a fixed Expo module list for v1, and ADR-0046 point 8
amended it once (`expo-image-manipulator` for Attachment capture). Issue
#113 adds the Backup workflow to the mobile app (CONTEXT.md: Backup —
one file holding the clinic document and every Attachment photo,
restorable on any device; scenario S-6 round-trips it phone ↔ desktop).
That workflow has two named system surfaces no approved module covers:

- handing the packed container to the user ("Back up now" → share
  sheet, "Save to Files" on iOS / any share target on Android);
- choosing an existing backup file ("Restore" → document picker).

`expo-file-system` alone can write/read files inside the app sandbox
but cannot present either system UI.

## Decision

The approved Expo module list (ADR-0044, as amended by ADR-0046)
gains **`expo-sharing`** and **`expo-document-picker`**, for the Backup
workflow only. Both are used exclusively behind the backup file port
in `apps/mobile/src/platform/backup-files.ts` (ADR-0044 layering: no
route, feature, component or store code imports them; the mobile
oxlint restricted-imports override enforces this). The store binds the
port to the clinic-core backup container: pack on create,
inspect → confirm → verify-before-unpack → reducer `restore` on
restore. No other feature may import these modules without its own
named workflow.

## Alternatives considered

- *React Native `Share` for the share sheet:* on Android it shares
  text/URLs, not local files reliably; `expo-sharing` is the Expo-native
  file share sheet on both platforms. Rejected.
- *Skip the picker, share-into-app only:* restores would require the
  file to arrive via an incoming-share intent, which puts backup
  restore behind OS share plumbing instead of the in-app Restore flow
  the desktop panel has. Rejected.

## Consequences

- Two more native dependencies ride the EAS/OTA runtime pinning
  (ADR-0037/0044); `expo-sharing` registers its config plugin.
- The deviation from the ADR-0044 list as originally filed is recorded
  here, following the ADR-0046 point 8 amendment pattern.
