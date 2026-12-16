# Groundwork

Groundwork is a local-first foundation for business software that small
businesses run on their own machines. `groundwork` is the repository codename.
The first application built on it is **VetCare** (`apps/desktop`): management
software for veterinary clinics — patients, clinical visits, appointments,
documents and photos, pharmacy, and settings. New industry applications are
added only when a real use case justifies it.

The current scope is the **P0 validation build**; see
[`docs/PLAN.md`](docs/PLAN.md) for what is in and out. Desktop runs
the web UI in a Tauri shell; Android/iOS keep native UIs — all on one
shared Rust core with one Rust sync server (ADR-0034, amended by
ADR-0036; [`docs/platforms.md`](docs/platforms.md)). The reasoning
behind the scope reset is in [`docs/HISTORY.md`](docs/HISTORY.md).

> **Note:** Agents and humans working in this repository should read
> [`AGENT.md`](AGENT.md) first. It sets the code, structure and workflow
> standard and links the canonical sources (`CONTEXT.md`, `.agents/skills/`,
> `docs/decisions/`).

## Principles

- **Free core.** Operating a business on the software requires no
  subscription.
- **Local-first.** The local database is the operational database; the cloud
  is an optional capability.
- **Data ownership.** Data can be accessed, exported and backed up without a
  cloud account.
- **Paid convenience only.** Managed hosting, cloud sync and automated backup
  are paid services; data portability, security updates and basic reliability
  are not.
- **Built for operators.** The interface targets daily use by veterinarians
  and reception staff.

## Layout

One top-level folder per kind of thing (ADR-0045): `apps/` holds only
what ships to a user.

| Path | Purpose |
|---|---|
| `apps/` | The three apps: `desktop` (web + Tauri), `android`, `ios` |
| `crates/vetcare/` | Shared Rust core: `domain`, `storage` (SQLite + photos + backup), `ffi`, `wasm` |
| `server/` | The one sync server (Axum over SQLite or PostgreSQL) |
| `contracts/` | What every platform agrees on: document-shape fixtures, design tokens, fonts, EN/TH catalogs |
| `tools/` | Build-time only: the codegen that turns `contracts/` into each app's files |
| `docs/` | Plan, history, architecture, data model, ADRs, design system |

## Prerequisites

- Node 20+ and pnpm (root workspace)
- Rust stable
- GNU make (the task runner across all languages)

Per-OS extras (Tauri/WebKit deps on Linux, Xcode on macOS, MSVC
toolchain + WebView2 on Windows, JDK 17 + Android SDK/NDK for Android;
Windows has a one-shot installer at `tools/setup-windows.ps1`):
see [`docs/RUN.md`](docs/RUN.md).

## Commands

`make` is the entrypoint for everything that crosses language boundaries;
`make help` prints the current list. JS lives in the root pnpm workspace
(`apps/desktop` plus `packages/clinic-core` and `packages/design-tokens`,
ADR-0039); the lockfile is at the repository root.

**How to run each platform: [`docs/RUN.md`](docs/RUN.md)** — web, Linux,
Android, iOS, macOS, Windows, and the sync server, one command each.

```bash
make install       # pnpm install (apps/desktop) — once
make dev           # web app → http://localhost:1420
make build         # web production build (apps/desktop/dist)
make tauri-bundle  # desktop installers for this OS, unsigned (NSIS/MSI, .app/.dmg)
make build-linux   # native Linux build (target/debug/vetcare-linux)
make android       # Android debug APK (+ Rust core for arm64 + x86_64)
make sync-server   # local Rust sync server (server/, port 8787)

make lint          # every linter (TS + Rust)
make fmt           # format everything (rustfmt)
make typecheck     # tsc --noEmit
make test          # TS + Rust tests
make ci            # every check the CI workflow runs
```

## Android (mobile)

The Android app is **local-only**: the on-device SQLite database and photo
files in the app data directory, exactly like the desktop build. The theme
follows the system setting (`isSystemInDarkTheme`).

Build and install it (JDK 17, Android SDK + NDK `27.2.12479018`, Rust
targets `aarch64-linux-android` + `x86_64-linux-android`):

```bash
make android    # Rust core (.so, both ABIs) + debug APK
adb install -r apps/android/app/build/outputs/apk/debug/app-debug.apk
```

Signed release APKs and the release keystore: see
[`apps/android/README.md`](apps/android/README.md). Full
per-platform instructions: [`docs/RUN.md`](docs/RUN.md).

## Languages (English / Thai)

The UI ships in English (`en`, source) and Thai (`th`) via
[Lingui](https://lingui.dev). Strings live in the components as
`<Trans>…</Trans>` / `t` macros; catalogs are PO files under
`contracts/locales/{en,th}.po`. English renders from the source
strings; the Thai catalog is lazy-loaded on first use. The language toggle is
in the top bar and Settings, and the choice persists per device
(`vet.locale`, defaults to the OS language).

```bash
make i18n-extract   # sync catalogs with source (new strings appear in both PO files)
make i18n-compile   # validate ICU syntax of the catalogs (strict)
```

To add a UI string: write the English source string inside a `Trans`/`t`
macro, run `make i18n-extract`, then fill `msgstr` in
`contracts/locales/th.po`. Untranslated Thai entries fall
back to English.

## Where local data is stored

Native apps (the shared Rust store) hold, in the OS app-data directory:

- `clinic.db` — one JSON document in SQLite (clinic, owners, patients,
  appointments, visits, attachment metadata, pharmacy stock, audit)
- `photos/` — the attachment files
- `snapshots/` — the last seven daily backups

Paths: Linux `~/.local/share/com.vetclinic.desktop/`, Windows
`%APPDATA%\com.vetclinic.desktop\`, macOS
`~/Library/Application Support/com.vetclinic.desktop/`; Android and iOS use
their app data / sandbox containers. The browser build keeps the document
and attachment bytes in IndexedDB (an old localStorage document is migrated
once). Settings → Data exports the records as JSON, and Settings → Backup &
restore writes or restores the complete backup (records and photos).

## Docs

Start with [`docs/PLAN.md`](docs/PLAN.md) — what we are building, what is in
P0, and what comes next. The rest of the documentation is organised by kind:

| Document | Read it for |
|---|---|
| [`docs/RUN.md`](docs/RUN.md) | How to run each platform (web, Linux, Android, iOS, macOS, Windows) and the sync server |
| [`docs/PLAN.md`](docs/PLAN.md) | The active plan: goal, P0 scope, progress, next steps |
| [`docs/HISTORY.md`](docs/HISTORY.md) | Why the scope was cut to P0 and what was removed (frozen) |
| [`CONTEXT.md`](CONTEXT.md) | Domain language — the words to use in code and docs |
| [`AGENT.md`](AGENT.md) | Rules for agents and contributors: style, layering, tests, commands |
| [`docs/architecture.md`](docs/architecture.md) | How the app is wired: UI → store → persistence → SQLite/localStorage |
| [`docs/data-model.md`](docs/data-model.md) | Clinic document shape and storage tables |
| [`docs/decisions/`](docs/decisions/) | ADRs that still bind the code (index in `docs/decisions/README.md`) |
| [`docs/design-system/`](docs/design-system/) | Design tokens and UI inventory |
| [`docs/README.md`](docs/README.md) | The map of all documentation |

## License

[MIT](LICENSE) — free to use, modify and build on.
