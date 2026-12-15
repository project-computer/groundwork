# 0037 — Navigation & app structure (mobile)

- Status: accepted
- Date: 2026-12-15
- **Context.** No user accounts exist; “login” is device enrollment (admin
  provisions a device token). Clinic Views are Patients / Visits /
  Appointments / Pharmacy / Settings with modal dialogs on desktop.
- **Decision.** **Expo Router** (file-based) in `apps/mobile/app/`:
  - Root stack with an **enrollment gate** (no token → enroll screen; token in
    SecureStore → app). Not a user login; copy must say “this device”.
  - Bottom tabs mirroring clinic vocabulary: **Today** (appointments +
    waiting queue), **Patients**, **Appointments**, **Pharmacy**,
    **Settings** (sync status, device, backup). Visits live under
    Patient → Visit history → encounter (stack push), not a tab.
  - Modal routes for create/edit flows (new Owner/Patient, encounter capture,
    checkout draft). Deep links: `vetcare://patients/<id>`,
    `vetcare://appointments/<id>` (UUIDs; MRN is search text, not a route key).
  - Error boundaries per tab stack; offline/sync banner is app-level (from
    sync session state, §ADR-0039), pull-to-refresh triggers a sync cycle.
- **Alternatives.** *React Navigation by hand:* more boilerplate, same result.
  *Single-screen scroll app:* fails at patient-list scale and deep-linking.
- **Consequences.** Route files own navigation only; all mutations still call
  `clinic-core` use-cases/reducers — routes never write storage directly
  (same rule as web Views).

