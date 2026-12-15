# 4 — Dependency map & compatibility report

## 4.1 Mermaid diagram (target, after Phase 1–2)

```mermaid
flowchart TD
    subgraph Web["Web / Desktop / Tauri Android (existing)"]
        UIW["apps/clinic Views<br/>Base UI + patterns + CSS"]
        PW["Providers & effects<br/>apps/clinic/src/app/store"]
        AW["Adapters: Tauri invoke / IndexedDB<br/>apps/clinic/src/shared/api"]
    end
    subgraph MobileApp["Mobile (new)"]
        UIM["Expo Router screens + RN components<br/>apps/mobile"]
        PM["Mobile provider & sync wiring<br/>apps/mobile/src/store"]
        AM["Expo adapters: SQLite Filesystem SecureStore<br/>Camera Notifications Network<br/>apps/mobile/src/platform"]
    end
    subgraph Core["Shared (extracted, framework-free)"]
        CC["packages/clinic-core<br/>domain · reducers · sync engine · ports · guards"]
        DT["packages/design-tokens<br/>token values"]
    end
    subgraph Servers["Servers (unchanged contract v1)"]
        WK["apps/cloud Worker + D1"]
        RS["apps/sync-server Rust Axum<br/>SQLite / PostgreSQL"]
    end
    UIW --> PW --> CC
    PW --> AW
    AW -->|"SQLite clinic_state<br/>photo files / IndexedDB"| DBW[("Desktop/Android/PWA storage")]
    UIM --> PM --> CC
    PM --> AM
    AM -->|"Expo SQLite + files"| DBM[("Phone storage")]
    CC -->|"HTTPS /v1/sync (device token)"| WK
    CC -->|"HTTPS /v1/sync (device token)"| RS
    UIW -.->|"CSS vars generated from"| DT
    UIM -.->|"RN theme from"| DT
    CC -.->|"fixture-pinned shapes"| FX["fixtures/*.json"]
    AW -.-> FX
    AM -.-> FX
```

## 4.2 Allowed and forbidden directions

**Allowed**

- `apps/clinic` Views → store providers → `clinic-core`; store → `shared/api`
  adapters → Tauri/IndexedDB.
- `apps/mobile` routes → features → mobile store → `clinic-core`; mobile
  store → `src/platform` Expo adapters.
- `clinic-core` → `design-tokens` types only if needed (prefer no back-import:
  tokens are standalone values; core does not depend on them).
- Servers → fixture-derived validators (existing compile-time derivation).

**Forbidden (enforced by oxlint on web, mirrored config on mobile)**

- `clinic-core` importing React, React DOM/RN, `@tauri-apps/*`, `expo-*`,
  `localStorage`, `document`, `window`, Node APIs. Violation = build failure,
  not a review comment.
- Any View/screen importing persistence/platform/native modules directly;
  mutations only via store → reducer (web and mobile alike).
- `apps/mobile` importing `apps/clinic/src/...` internals (cross-app imports);
  shared code comes from `packages/*` only. Symmetrically clinic never imports
  mobile.
- Servers importing client code; the sync contract is types + HTTP behavior,
  pinned by live e2e, not by shared imports (Rust/TS implementations remain
  independent by ADR-0032 design).
- New native deps outside `apps/mobile/src/platform` (ADR-0041).

## 4.3 Dependency compatibility report

Verdicts from investigation (`01` §1.3–1.5). “Portable” = runs unchanged in
Expo/RN (Hermes) modulo the noted spikes.

| Dependency / module | Where | Category | Mobile verdict |
|---|---|---|---|
| `shared/domain/types.ts`, `pharmacy-document.ts` | clinic | Pure TS types | **Portable** → `clinic-core/domain` |
| `shared/domain/pharmacy.ts`, `billing.ts` (ledger, FEFO, money derivations) | clinic | Pure TS math | **Portable** |
| `shared/domain/import.ts` normalization | clinic | Pure TS | **Portable** (CSV parsing in RN is a later feature decision) |
| Reducers in `store.tsx`, `pharmacy-store.tsx` | clinic | Pure logic fused with React effects | **Portable after split** — extract pure reducers; effects stay per-platform |
| `app/store/sync.ts` (`runSync`, `SyncAdapter`) | clinic | Generic TS over ports | **Portable** — mobile is adapter #3 |
| `shared/api/sync.ts` transport | clinic | `fetch` + `localStorage` meta | **Portable with injection** — token/meta ports replace localStorage |
| Fixture guards `isClinicState` etc. | TS + Rust + both servers | Pure validation | **Portable** (keep fixture-pinned approach; no Zod — ADR-0006 stays) |
| `shared/lib/schedule.ts`, `format.ts` | clinic | Mostly pure; date/`Intl` use | **Portable, spike Hermes Intl** (T0.3) |
| Lingui catalogs (PO + compiled mjs) | clinic | Data | **Reuse data;** Metro macro transform needs spike T0.3 |
| `@base-ui/react`, all of `shared/ui` + `patterns` | clinic | React-DOM | **Web-only.** Rewrite as RN primitives (ADR-0038) |
| `index.css` (Tailwind v4 implementation) | clinic | Web CSS | **Web-only implementation; token values portable** → `design-tokens` |
| `@solar-icons/react` | clinic | React-DOM SVGs | **Web-only as-is;** mobile picks RN-safe icon approach in T2.2 (same set if an RN renderer exists, else `expo-vector-icons` equivalents — visual parity not pixel parity) |
| `pwa.ts`, `tab-lease.ts`, `theme.ts`, `platform/index.ts` | clinic | Browser/Tauri shell | **Not portable;** RN equivalents via Expo modules |
| `persistence.ts`, `photos.ts`, `backup.ts`, `pharmacy-persistence.ts` | clinic | Adapter seam (interface portable, impls not) | **New Expo adapters** behind same port interfaces |
| `fflate` (web backup zip) | clinic | Pure TS | **Likely portable** to RN (verify in T5.1); Rust zip stays desktop-side |
| `crypto.randomUUID`, WebCrypto SHA-256 | clinic/Worker | Platform crypto | **Spike:** Hermes/`expo-crypto` equivalents behind `IdPort`/fingerprint port (T0.4) |
| Tauri commands + all `src-tauri` Rust | clinic | Tauri-specific | **Desktop/Android only;** not shared with Expo |
| Worker fetch/D1 code | cloud | Standards fetch + D1 binding | **Server-only;** mobile only consumes its HTTP contract |
| Rust sync-server | sync-server | OS binary | **Server-only;** unchanged |
| Vitest + Playwright (web tests) | clinic | Web test runners | **Stay web-side;** mobile tests use Jest/RNTL (T0.2) + `clinic-core` tests shared |

## 4.4 New mobile dependencies (each tied to a task)

| Package | Introduced in | Named job |
|---|---|---|
| `expo`, `expo-router` | T2.1 | App runtime + file navigation (ADR-0037) |
| `react-native-reanimated`, `react-native-gesture-handler` | T2.1 | Router peers; used only for ADR-0038 interactions |
| `expo-sqlite` | T2.3 | Document persistence port (ADR-0039) |
| `expo-secure-store` | T2.3 | Device-token port (never SQLite/plaintext) |
| `expo-file-system` | T2.3 | Photo bytes port |
| `expo-camera` | T3.4 (scan) / T5.1 (capture) | Barcode SKU/MRN scan; visit photos |
| `expo-image-picker` | T5.1 | Photo/document attach from library |
| `expo-notifications` | T6.1 | Local reminders (appointment 1h, sync conflict) |
| `expo-haptics` | T3.2 | Confirm/destructive feedback on Today board |
| `expo-linking`, `expo-constants` | T2.1 | Deep links, runtime version pinning |
| `expo-crypto` (if spike requires) | T0.4 | UUID/SHA-256 ports on Hermes |

No other native dependencies in v1. Anything else needs a roadmap-task
justification (ADR-0041) — in particular no bottom-sheet, database-engine, or
state/query libraries (ADR-0040).
