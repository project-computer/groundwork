# apps/ — the VetCare applications

| Folder | App | UI stack | Core / storage binding |
|---|---|---|---|
| `desktop/` | Web PWA **and** Tauri desktop window (same React UI) | React 19 + TypeScript + Vite | TS `clinic-core` in the browser (IndexedDB); desktop: Tauri commands (`src-tauri/`) over the Rust storage core |
| `mobile/` | Android + iOS phone app (one codebase) | Expo / React Native + TypeScript (Expo Router) | Runs `packages/clinic-core` directly; Expo SQLite / SecureStore / FileSystem adapters in `src/platform/` (ADR-0046) |
| `android/`, `ios/` | Former native phone apps — **frozen** | Former platform UIs, no new features | `crates/vetcare/ffi` (UniFFI) — legacy until retirement |

Going forward there are two apps that ship: `desktop` and `mobile`.
All of them share: the TypeScript core and design tokens
(`../packages/`), the contracts (`../contracts/`, turned into per-app
files by `make generate`), and the same clinic-document model
(SQLite document + `photos/`). The mobile app is local-first:
onboarding first, sync to the Rust server (`../server/`) optional in
Settings (ADR-0046).

How to run each one: [`../docs/RUN.md`](../docs/RUN.md).
UI/requirement parity between them: [`../docs/platforms.md`](../docs/platforms.md) (§ Parity);
the Android column of [`../docs/UI-PARITY.md`](../docs/UI-PARITY.md) is
the bar the Expo app must meet (ADR-0046).

Not here anymore: the former native desktop shells (Linux GTK,
Windows WinUI, macOS Swift) were deleted Dec 14 — desktop is Tauri
now (ADR-0036, `../docs/decisions/`). The former native mobile apps
in `android/`/`ios/` are frozen under ADR-0046 and are deleted only
after the Expo app passes the parity and pilot gates (see
[`../docs/multiplatform/10-decision-and-revised-phases.md`](../docs/multiplatform/10-decision-and-revised-phases.md)).
