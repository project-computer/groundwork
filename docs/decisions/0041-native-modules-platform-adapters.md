# 0041 — Native modules & platform adapters boundary

- Status: accepted
- Date: 2026-12-15
- **Context.** Brief lists Expo Camera/Image Picker, SecureStore,
  Notifications, SQLite; plus Reanimated/Gesture Handler, Haptics, barcode
  scanning, background sync. iOS background execution is best-effort by OS
  design.
- **Decision.** Platform capabilities sit behind **port interfaces in
  `clinic-core`** (`PersistencePort`, `PhotoStorePort`, `TokenStorePort`,
  `ClockPort`, `IdPort`, `NotifierPort`, `ReachabilityPort`), implemented per
  platform: Tauri/Rust (existing), IndexedDB (existing), Expo (new:
  SQLite, FileSystem, SecureStore, Notifications, Camera, Haptics, network).
  Approved Expo modules for v1: `expo-router`, `expo-sqlite`,
  `expo-secure-store`, `expo-camera`, `expo-image-picker`,
  `expo-notifications`, `expo-file-system`, `expo-haptics`, `expo-linking`,
  plus `react-native-reanimated` + `react-native-gesture-handler` (Expo
  Router peer requirements) used only for the named interactions in
  ADR-0038. **Background sync = opportunistic** (foreground, `online` events,
  OS-permitted background fetch attempt); correctness never depends on it —
  foreground pull on open is the guarantee. Push notifications (APNs/FCM via
  a server registry) are Phase 6; v1 notifications are **local** (appointment
  reminders, sync-conflict alerts) scheduled on-device.
- **Alternatives.** *Direct native imports in feature code:* violates the
  existing oxlint-enforced layering; rejected. *Background-fetch-dependent
  sync:* unreliable on iOS; rejected as a correctness dependency.
- **Consequences.** Every new native dependency needs a named workflow in the
  roadmap task that introduces it; EAS/OTA runtime pinning (ADR-0034) applies
  to all of them.

