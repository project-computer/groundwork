# 10 — Decision ADR-0046 and revised phases (A, 2–7)

- Date: 2026-12-16
- Status: **decided.** [ADR-0046](../decisions/0046-mobile-to-expo-desktop-stays-tauri.md)
  is the record; this note is the revised plan that follows from it.
- Numbering note: `10-phase2-notes.md` landed in parallel and keeps
  its number. This is the second `10-…` document; cite it by its
  full filename.
- Pruned-documents note: the earlier planning documents cited below
  by number or filename (`05`–`08`, `10-phase2-notes.md`) were pruned
  as superseded by ADR-0046 and this note. The numbers/task IDs
  (T…/R-…) are retained below as historical labels only; ADR-0046
  is the record.

## What ADR-0046 changes in the earlier plan

Where this note and the earlier documents disagree, this note (and
ADR-0046) wins. The earlier documents were the record of how the
direction was reached; they have since been pruned (see the note
above), and ADR-0046 is the record.

| Earlier plan said | Now decided (ADR-0046) |
|---|---|
| Expo app sits alongside the former native mobile apps, which stay supported (ADR-0037 as filed; `05` Phase 7 re-evaluates Tauri/native Android later) | Expo app **replaces** them on Android and iOS. The former native apps are frozen (no new features) and retired after the parity + pilot gates. |
| Enrollment gate in front of the app (ADR-0040): no device token, no app | **Onboarding first, sync optional.** First run is clinic onboarding on the device, fully usable offline. Enrollment (server address + administrator token → device token) moves to **Settings** and is never required for local use. |
| Desktop stays Tauri (ADR-0036) | Unchanged, reaffirmed. |
| Modularity/UI/sync from ADR-0041/0042/0043 | Unchanged, reaffirmed: RN primitives on mobile, Expo SQLite document store, sync protocol v1, reducers in `clinic-core`. |
| Approved Expo modules per ADR-0044 | Amended: add `expo-image-manipulator` (Attachment photo downscale/crop, behind the platform photo port). Reanimated / Gesture Handler are added when the Today-row swipe actions land, per ADR-0041’s named-job rule. |
| `export default` banned everywhere (`AGENT.md`) | Route files under `apps/mobile/app/**` are the one exception: named `const` screen + one-line default export (Expo Router requires it). |
| Builds via Expo tooling / EAS profiles (`05` T6.3, Phase 0 gaps) | Builds via **`expo prebuild` + Gradle (Android) / Xcode (iOS)**, locally and in CI, with no Expo account. EAS only later, if release signing/updates need it. Release APK signed with the existing keystore. |

Out of scope remains out of scope: Attachment **bytes** sync,
remote push, and user accounts each still need their own ADR
(`05` Phase 5/7 items T5.3, T7.3, T7.4 are not pulled forward by
ADR-0046).

## Revised phases and gates

Phase numbering follows `05-implementation-roadmap.md`, with
Phase 0 (spikes, `08-phase0-spike-notes.md`) and Phase 1
(extraction, `09-phase1-notes.md`) already recorded. “Phase A” is
the wiring phase that ADR-0046 adds before the device work.

| Phase | Goal | Gate to pass before the next phase |
|---|---|---|
| **A — Decide & wire** | ADR-0046 merged; living docs describe Expo mobile + Tauri desktop; mobile in the root workspace, `make` targets and CI job cover `apps/mobile`; `make android` rewired to `expo prebuild` + Gradle producing an installable APK | `make ci` green with mobile included; local Android build via `make android` installs; device-gate items from `08`/`10-phase2-notes.md` recorded (emulator smoke, Thai/`Intl`, SQLite kill-mid-write) |
| **2 — Read-only on device** (revised) | Phone onboards a clinic offline, browses Patients/Today/Appointments offline; sync enrollment lives in Settings and pull works against `make sync-server` | On a real phone/emulator: offline onboarding → Settings enrollment → pull → airplane-mode browsing, EN + TH |
| **3 — Clinical writes** | Owner/Patient create+edit, Today board actions (swipe actions land here, with Gesture Handler/Reanimated per ADR-0041), encounter capture, autosave, barcode → Patient lookup | Core workflow offline → sync → conflict between phone and desktop; kill-app-mid-edit drill passes |
| **4 — Pharmacy** | Pharmacy document, catalog/stock, POS drafts, receive/adjust | Gate matrix proves no money/stock finalizes while unsynced when sync is configured (`05` T4.3) |
| **5 — Photos, backup, import** | Photo capture/pick with `expo-image-manipulator` downscale + dedupe, backup/restore, snapshots, CSV/VetCare-file import | Backup round-trips phone ↔ desktop with Attachments; dedupe/no-orphan tests pass |
| **6 — Hardening & release** | Local reminders, security review (token lifecycle, encryption verdict), performance pass vs `06` budgets, signed release APK via prebuild + Gradle | Release candidate installed on a test device; reliability drills R-1…R-11 (`06`) pass or are explicitly re-baselined |
| **7 — Cutover** | Parity pass against the Android column of `docs/UI-PARITY.md`, re-marked for the Expo app; pilot week on Expo Android alongside Tauri desktop; then retire `apps/android` / `apps/ios` | Parity table done + pilot week recorded in `docs/PLAN.md` → retirement happens as its own change |

## Sequencing notes

- The frozen apps keep building until Phase 7. No Phase A–6 work
  adds features to them; fixes there are limited to keeping them
  building and existing clinic data safe.
- The ADR-0040 enrollment gate in the current scaffold
  (`apps/mobile/app/_layout.tsx`, `enroll.tsx`) is the first
  thing Phase A/2 reworks: onboarding becomes the entry path and
  enrollment moves behind Settings → Sync.
- Every phase still ends with the relevant `make` targets green
  (`make lint-mobile typecheck-mobile test-mobile`, plus the
  desktop/core targets when `packages/**` changes), the real
  `clinic-core` reducer in tests, and CONTEXT.md vocabulary in
  mobile strings via `translate(...)`.
- The parity bar for cutover is the Android column of
  `docs/UI-PARITY.md` as it stood for the frozen app — the new
  app is measured against the bar, it does not lower it.
