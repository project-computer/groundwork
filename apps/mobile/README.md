# VetCare mobile (Expo companion app)

Staff companion app for the revived multi-platform plan
(`docs/multiplatform/`, ADR-0037…0044): read-only clinic sync in Phase 2 —
enroll this device, pull the clinic document, browse Patients/Appointments
offline, and see sync status. Clinical/pharmacy writes are later phases.

## Run (local, Windows/macOS/Linux)

```bash
npm install --legacy-peer-deps   # required: react 19.3.0 pin vs transitive react-dom peer patch
npx expo start                   # then open in Expo Go / emulator
npm run typecheck
npm test                         # Jest (jest-expo) unit + component tests
npx expo export --platform android   # Metro bundle smoke check (no device needed)
```

Notes:

- SDK 58 / React Native 0.88 / React 19.3 (see `package.json`).
- Shared TS core is consumed from `apps/shared/clinic-core/src` via Metro
  `watchFolders` + tsconfig paths (`@clinic-core/*`) — no workspace install.
- i18n: Lingui 6.13 macros (`babel.config.js` adds
  `@lingui/babel-plugin-lingui-macro` explicitly — the preset does not add
  it for you) over the single-source catalogs in `apps/shared/locales/`.
- Device runtime (Hermes Intl, expo-crypto values, SQLite durability, EAS
  builds) is **not yet verified** — it needs an emulator/device and an Expo
  account; see `docs/multiplatform/00-phase0-spike-notes.md` carried items.
