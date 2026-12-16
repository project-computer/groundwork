# 0046 — Android + iOS move to Expo on the TS core; desktop stays Tauri

- Status: accepted
- Date: 2026-12-16 (direction decided 2026-12-15)
- Supersedes: ADR-0036 (mobile half only; the Tauri desktop half stands)
- Amends: ADR-0037, ADR-0040, ADR-0044
- Reaffirms: ADR-0041, ADR-0042, ADR-0043 (unchanged)
- Plan: `docs/PLAN.md`; platform layout: `docs/platforms.md`;
  revised phases: `docs/multiplatform/10-decision-and-revised-phases.md`

## Context

ADR-0036 (2026-12-14) kept the mobile UIs with the former native
Android and iOS apps on the shared Rust core (`vetcare-ffi`), while
desktop returned to Tauri. ADR-0037 (2026-12-15) then added the Expo
app in `apps/mobile` as an additional mobile surface alongside them,
with the existing shells kept supported.

Since then the TypeScript core has been extracted
(`packages/clinic-core` + `packages/design-tokens`, ADR-0039;
`docs/multiplatform/09-phase1-notes.md`) and the Expo scaffold has
landed (Phase 2, `docs/multiplatform/10-phase2-notes.md`): Expo
SQLite / SecureStore / FileSystem adapters behind the ADR-0044
ports, the ADR-0042 document store and sync engine reused verbatim,
and the ADR-0043 reducers running as-is. Keeping three mobile
surfaces — the former native Android app, the former native iOS
app, and the Expo app — means every Patient, Visit, Appointment
and pharmacy feature is built three times on mobile alone, which
is the parity cost ADR-0036 was written to reduce on desktop.

The direction decided on 2026-12-15 is therefore to make the Expo
app **the** mobile app. The earlier ADR-0036 argument for mobile
native mobile apps (camera, barcode, background work, notifications) is
now met by the approved Expo modules behind platform ports
(ADR-0044, amended below), so it no longer justifies two further
native codebases on top of the TS core.

## Decision

1. **Android and iOS move to the Expo app.** The single mobile app
   is `apps/mobile` (Expo / React Native), running the TypeScript
   `packages/clinic-core` directly — reducers, sync engine and
   ports per ADR-0042/0043/0044. The Rust core is **not** bridged
   into the phone app: no FFI on mobile. The Rust crates stay what
   they are for the Tauri desktop (storage) and the sync server;
   the mobile-only fate of `vetcare-ffi` is settled at retirement,
   not here.
2. **The former native mobile apps are frozen, then retired.**
   `apps/android` and `apps/ios` get no new features from this
   decision on (fixes that keep them building and keep existing
   clinic data safe are still allowed). They are deleted only
   after the Expo app passes the parity gate (the Android column
   of `docs/UI-PARITY.md`) and a pilot week — see the revised
   phases in `docs/multiplatform/10-decision-and-revised-phases.md`.
   Until then they stay in the tree but are no longer a parity
   target for new work. This supersedes the mobile half of
   ADR-0036 and the “existing shells stay supported” half of
   ADR-0037; ADR-0037’s Expo choice itself stands, without the
   side-by-side framing.
3. **Desktop stays Tauri.** ADR-0036’s desktop half is unchanged:
   the Tauri 2 shell hosts the same React app as the browser/PWA
   build (`apps/desktop`), over `crates/vetcare/storage`.
4. **The Expo app is local-first: onboarding first, sync optional.**
   First run is clinic onboarding on the device; the app is fully
   usable offline with no server and no account. Sync is
   configured afterwards, optionally, in **Settings** (server
   address, administrator token traded for a device token, ADR-0042).
   This amends ADR-0040: the enrollment gate is removed as an
   entry requirement — enrollment becomes a Settings flow, not a
   wall in front of local use. (The current scaffold still ships
   the ADR-0040 gate; replacing it is follow-up work under the
   revised phases.) Sync protocol v1 is unchanged (ADR-0042);
   the money/stock finalizing gate applies when sync is
   configured, and single-device rules apply when it is off.
5. **Builds: `expo prebuild`, then Gradle / Xcode; EAS later.**
   Native projects are generated with `expo prebuild` and built
   with Gradle (Android) and Xcode (iOS) locally and in CI — no
   Expo account is required to build. EAS is adopted only later,
   if release signing or updates actually need it; OTA updates
   remain same-runtime-only (ADR-0037). The release APK is signed
   with the existing keystore. Today `make android` still builds
   the frozen native app; rewiring it to the Expo build is
   tooling follow-up in Phase A of the revised phases.
6. **Route-file exception to the arrow/name rules.** The repo rule
   is arrow functions with named exports and no default exports
   (`AGENT.md` rule 2). Expo Router requires a default export per
   route file, so files under `apps/mobile/app/**` are the one
   documented exception: a named `const` screen component plus a
   one-line `export default`. Everything else in `apps/mobile`
   follows the normal rule.
7. **Mobile layering (reaffirms ADR-0044).** Routes, features,
   components, store and lib code never import Expo native modules;
   only `apps/mobile/src/platform` imports them (Expo SQLite,
   SecureStore, FileSystem, Camera, Image Picker, Notifications,
   Haptics, Crypto, NetInfo, …), implementing the `clinic-core`
   ports. React Native primitives and Expo Router wiring in
   route files are the UI layer, not platform capabilities. This
   is enforced by the mobile oxlint overrides, mirroring desktop.
8. **Approved-module amendment (amends ADR-0044).** The approved
   Expo module list gains **`expo-image-manipulator`** (photo
   downscale/crop for Attachments on capture, behind the photo
   port in `src/platform`). `react-native-reanimated` and
   `react-native-gesture-handler` remain approved only for the
   named interactions in ADR-0041, and are to be added when the
   Today-row swipe actions land — not speculatively before. Every
   other module still needs a named workflow in the roadmap task
   that introduces it (ADR-0044).

ADR-0041 (RN primitives on mobile, Base UI on web, one token
source), ADR-0042 (Expo SQLite document store, sync v1 unchanged,
photo bytes local in v1) and ADR-0043 (reducers + sync session, no
new state libraries) are reaffirmed without change. ADR-0034/0035
remain the record for the Rust core and sync server; their
per-platform native mobile UI direction is superseded by point 2
above. ADR-0038 (Make, no Nx), ADR-0039 (the two shared packages)
and ADR-0045 (repo layout) are unaffected.

## Alternatives considered

- *Keep the former native mobile apps as the mobile UIs (ADR-0036
  mobile half):* best platform feel, but two extra codebases and
  the proven multi-surface parity lag. Rejected on cost once the
  TS core existed to reuse.
- *Three mobile surfaces side by side (ADR-0037 as filed):*
  accepted as a migration step, rejected as an end state — the
  Expo app was built on the shared TS core, so the extra surfaces
  buy nothing the Expo app cannot cover through its approved
  modules.
- *WebView / Tauri on phones:* rejected in ADR-0037 and unchanged
  here — phone workflows (camera, barcode, notifications) and
  iOS tooling make it the wrong mobile shell.

## Consequences

- One mobile codebase, shared with desktop/web through
  `clinic-core`; a mobile bug fix in the reducer is fixed
  everywhere. Mobile UI remains a second implementation beside
  the web Base UI primitives (ADR-0041) — parity between mobile
  and web is token-level by design.
- The frozen apps stay in the tree until the parity + pilot
  gates pass, so CI still builds them during the transition;
  that cost is time-boxed by those gates, not open-ended.
- Generated native projects (`expo prebuild`) are build output:
  `android/` and `ios/` under `apps/mobile` are not hand-edited
  source, and native-module changes ship through store builds.
- Enrollment-gate code from the scaffold does not match point 4
  and must be reworked (onboarding first; sync enrollment moves
  to Settings) in the Phase A / Phase 2 follow-up issues.
- Desktop is untouched by this decision: Tauri shell, Rust
  storage, data directory and browser/PWA build carry on exactly
  as ADR-0036 describes.

## Follow-ups

The phased plan, gates and sequencing are recorded in
`docs/multiplatform/10-decision-and-revised-phases.md` (Phases A
and 2–7). Retirement of `apps/android` and `apps/ios` is a
separate cutover step after the parity and pilot gates pass; it
is not part of this decision’s merge.
