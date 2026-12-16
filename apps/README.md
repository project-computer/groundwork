# apps/ — the three VetCare applications

| Folder | App | UI stack | Talks to the Rust core via |
|---|---|---|---|
| `desktop/` | Web PWA **and** Tauri desktop window (same React UI) | React 19 + TypeScript + Vite | Browser: IndexedDB · Desktop: Tauri commands (`src-tauri/`) |
| `android/` | Android phone app | Kotlin + Jetpack Compose | `crates/vetcare/ffi` → `.so` (UniFFI bindings) |
| `ios/` | iPhone/iPad app | Swift + SwiftUI | `crates/vetcare/ffi` → XCFramework (`apple-shared/` package inside) |

All three share: the Rust core (`../crates/vetcare/`), design tokens and locales
(`../contracts/`, turned into per-app files by `make generate`), and the
same on-device store layout (SQLite document + `photos/`).

How to run each one: [`../docs/RUN.md`](../docs/RUN.md).
UI/requirement parity between them: [`../docs/platforms.md`](../docs/platforms.md) (§ Parity).

Not here anymore: the former native desktop shells (Linux GTK,
Windows WinUI, macOS Swift) were deleted Dec 14 — desktop is Tauri
now (ADR-0036, `../docs/decisions/`).
