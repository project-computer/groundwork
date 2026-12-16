# Groundwork

Groundwork is a local-first foundation for business software that small
businesses run on their own machines. `groundwork` is the repository codename.
The first application built on it is **VetCare** (`apps/desktop`): management
software for veterinary clinics — patients, clinical visits, appointments,
documents and photos, pharmacy, and settings. New industry applications are
added only when a real use case justifies it.

The current scope is the **P0 validation build**; see
[`docs/PLAN.md`](docs/PLAN.md) for what is in and out. Desktop runs
the web UI in a Tauri shell; Android and iOS run the Expo app
(`apps/mobile`) on the shared TypeScript core — with one Rust sync
server, and Rust storage behind the Tauri desktop (ADR-0034/0036,
amended by ADR-0046; [`docs/platforms.md`](docs/platforms.md)). The
former native mobile apps are frozen and will be retired once the
Expo app passes its parity and pilot gates. The reasoning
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
| `apps/` | The apps that ship: `desktop` (web + Tauri), `mobile` (Expo for Android + iOS); `android`/`ios` are the frozen former native apps pending retirement (ADR-0046) |
| `packages/` | Shared TypeScript core: `clinic-core` (domain, reducers, sync), `design-tokens` |
| `crates/vetcare/` | Rust core: `domain`, `storage` (SQLite + photos + backup; Tauri desktop), `ffi` (frozen apps only), `wasm` |
| `server/` | The one sync server (Axum over SQLite or PostgreSQL) |
| `contracts/` | What every platform agrees on: document-shape fixtures, design tokens, fonts, EN/TH catalogs |
| `tools/` | Build-time only: the codegen that turns `contracts/` into each app's files |
| `docs/` | Plan, history, architecture, data model, ADRs, design system |

## Prerequisites

- Node 20+ and pnpm (root workspace)
- Rust stable
- GNU make (the task runner across all languages)

Per-OS extras (Tauri/WebKit deps on Linux, Xcode on macOS for desktop
and for Expo iOS builds, MSVC toolchain + WebView2 on Windows, JDK 17 +
Android SDK for Expo Gradle builds; the frozen Android app additionally
needs the NDK + Rust Android targets;
Windows has a one-shot installer at `tools/setup-windows.ps1`):
see [`docs/RUN.md`](docs/RUN.md).

## Commands

`make` is the entrypoint for everything that crosses language boundaries;
`make help` prints the current list. JS lives in the root pnpm workspace
(`apps/desktop`, `apps/mobile`, plus `packages/clinic-core` and
`packages/design-tokens`, ADR-0039/0046); the lockfile is at the root.

**How to run each platform: [`docs/RUN.md`](docs/RUN.md)** — web, Linux,
mobile (Expo), macOS, Windows, and the sync server, one command each.

```bash
make install       # pnpm install (root workspace) — once
make dev           # web app → http://localhost:1420
make build         # web production build (apps/desktop/dist)
make tauri-bundle  # desktop installers for this OS, unsigned (NSIS/MSI, .app/.dmg)
make build-linux   # native Linux build (target/debug/vetcare-linux)
make sync-server   # local Rust sync server (server/, port 8787)
make android       # Expo Android debug APK (prebuild + Gradle; JDK 17 + SDK)
pnpm -C apps/mobile start  # Expo dev server (mobile app)

make lint          # every linter (TS + Rust, incl. mobile)
make fmt           # format everything (rustfmt)
make typecheck     # tsc --noEmit
make test          # TS + Rust tests
make ci            # every check the CI workflow runs
```

(`make android` builds the Expo app — `expo prebuild` + Gradle, per
ADR-0046; `make android-native` builds the frozen former Android app;
see `docs/RUN.md`.)

## Mobile — Android & iOS (Expo)

The mobile app is **`apps/mobile`**: one Expo (React Native) codebase
for Android and iOS, running the TypeScript `clinic-core` with Expo
SQLite / SecureStore / FileSystem adapters behind ports (ADR-0046).
It is **local-first**: onboarding creates the clinic on the device and
the app works fully offline; sync to the Rust sync server is optional
and is configured in Settings. The theme follows the system setting.

Run it (Node + pnpm; JDK 17 + Android SDK for Gradle builds, macOS +
Xcode for iOS builds):

```bash
make install
pnpm -C apps/mobile start   # Expo dev server (Metro)
```

Production builds are generated with `expo prebuild` and built with
Gradle / Xcode — no Expo account needed (EAS later, only if release
needs it). `make android` runs that prebuild + Gradle flow and prints
the debug APK path (JDK 17 + Android SDK only); CI builds and uploads
the same APK. The frozen former native app builds with
`make android-native`. Signed release APKs for the frozen app and the release
keystore: see [`apps/android/README.md`](apps/android/README.md). Full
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
back to English. Mobile strings use `translate(...)` in `apps/mobile`
and are added to both PO files directly.

## Where local data is stored

Desktop Tauri (the shared Rust store) holds, in the OS app-data directory:

- `clinic.db` — one JSON document in SQLite (clinic, owners, patients,
  appointments, visits, attachment metadata, pharmacy stock, audit)
- `photos/` — the attachment files
- `snapshots/` — the last seven daily backups

Paths: Linux `~/.local/share/com.vetclinic.desktop/`, Windows
`%APPDATA%\com.vetclinic.desktop\`, macOS
`~/Library/Application Support/com.vetclinic.desktop/`. The Expo mobile
app holds the same clinic document in on-device Expo SQLite and photo
bytes in its app sandbox/files directory, behind the `clinic-core`
persistence/photo ports (ADR-0042/0046). The browser build keeps the document
and attachment bytes in IndexedDB (an old localStorage document is migrated
once). Settings → Data exports the records as JSON, and Settings → Backup &
restore writes or restores the complete backup (records and photos).

## Docs

Start with [`docs/PLAN.md`](docs/PLAN.md) — what we are building, what is in
P0, and what comes next. The rest of the documentation is organised by kind:

| Document | Read it for |
|---|---|
| [`docs/RUN.md`](docs/RUN.md) | How to run each platform (web, Linux, mobile/Expo, macOS, Windows) and the sync server |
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
