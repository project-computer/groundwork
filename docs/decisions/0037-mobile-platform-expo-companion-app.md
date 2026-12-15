# 0037 — Mobile platform: Expo companion app, existing shells stay

- Status: accepted
- Date: 2026-12-15
- **Context.** Mobile today = Tauri Android WebView (full app) + installable
  PWA. No iOS project. Requirements: touch-first workflows, camera/barcode,
  push/local notifications, secure storage, offline DB, iOS + Android.
- **Decision.** Add `apps/mobile`: an **Expo + React Native** staff companion
  app (Expo Router, Reanimated/Gesture Handler only where a named interaction
  needs them, Expo SQLite/Camera/Image Picker/SecureStore/Notifications).
  Native RN UI; no WebView shell. WebView allowed only for explicitly listed
  web-only surfaces (e.g. printable reports) with a per-surface justification.
  **Tauri desktop, Tauri Android, and the PWA remain supported unchanged**
  during migration. Retiring Tauri Android is a separate later decision
  (roadmap Phase 7 gate) once Expo covers the workflows clinics actually use.
- **Alternatives considered.**
  - *WebView/PWA only:* cheapest, reuses 100% UI — but no real iOS app, weak
    camera/barcode/notification story, desktop patterns (tables, hover,
    1280px assumptions) copied to phones. Rejected as the *only* mobile story.
  - *Tauri mobile for iOS too:* reuses the DOM app on iOS — but inherits the
    same phone-UX limits and Tauri iOS tooling immaturity for this team;
    camera/notifications still need native plugins. Deferred, not chosen.
  - *Fully native (Swift/Kotlin):* best performance, two codebases, zero reuse
    of TS domain/reducers. Rejected on cost for a small team.
  - *Expo (chosen):* one RN codebase for iOS+Android, Managed/Prebuild flow,
    EAS builds, direct reuse of TS domain/reducers/sync. Cost: a second UI
    codebase and Metro/Jest tooling to learn.
- **Consequences.** Three mobile surfaces until the Phase-7 gate — accepted,
  time-boxed, with Tauri Android explicitly “maintenance, no new mobile-only
  features” from Phase 2 on. OTA updates (EAS Update) permitted only within
  the same native runtime; any native module or runtime-version change ships
  through store builds (see §12 of the brief; enforced in roadmap T6.3).

