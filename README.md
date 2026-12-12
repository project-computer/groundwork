# Groundwork

Groundwork is a local-first foundation for business software that small
businesses run on their own machines. `groundwork` is the repository codename.
The first application built on it is **VetCare** (`platforms/web`): management
software for veterinary clinics — patients, clinical visits, appointments,
documents and photos, pharmacy, and settings. New industry applications are
added only when a real use case justifies it.

The current scope is the **P0 validation build**; see
[`docs/PLAN.md`](docs/PLAN.md) for what is in and out. The app is becoming
**native per platform** (web, Android, iOS, Windows, Linux, macOS) on one
shared Rust core with one Rust sync server (ADR-0034,
[`docs/platforms.md`](docs/platforms.md)); the legacy Tauri app in
`platforms/web` ships until its platform phases replace it. The reasoning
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

| Path | Purpose |
|---|---|
| `platforms/web` | VetCare — Web app — React PWA (ADR-0034 Phase 1) |
| `core/` | Shared Rust core: `vetcare-domain`, `vetcare-storage` (SQLite + photos + backup), `vetcare-ffi`, `vetcare-wasm` |
| `server/` | The one sync server (Axum over SQLite or PostgreSQL) |
| `platforms/` | Native apps per platform: `web`, `android`, `ios`, `windows`, `linux`, `macos` (phased, see `docs/platforms.md`) |
| `shared/` | Canonical design tokens and locales for every platform |
| `docs/` | Plan, history, architecture, data model, ADRs, design system |

## Prerequisites

- Node 20+ and pnpm (JS package manager, used inside `platforms/web`)
- Rust stable (Tauri 2 prerequisites, e.g. `webkit2gtk` on Linux)
- GNU make (the task runner across all languages)
- Android builds only: JDK 17, Android SDK + NDK `27.2.12479018`, and the four
  Rust Android targets (see [Android](#android-mobile))

## Commands

`make` is the entrypoint for everything that crosses language boundaries;
`make help` prints the current list. The JS app owns its own tooling
(`package.json`, lockfile, `node_modules`) — the repository root has no JS.

```bash
make install       # pnpm install (platforms/web)
make help          # list every target

make dev           # Vite dev server (browser, localStorage + IndexedDB)
make tauri         # desktop shell (SQLite + photo files)
make build         # web build (tsc + vite)

make android-init  # generate the (gitignored) Android project
make android       # Android debug APK (ANDROID_TARGET=aarch64 by default)

make sync-server   # local Rust sync server (server/)
make linux-shell   # native Linux shell smoke check (core-linked binary)

make lint          # every linter (TS + Rust)
make lint-ts       # oxlint + knip (unused files, deps, exports)
make lint-rust     # Rust crates: cargo fmt --check + clippy -D warnings
make fmt           # format everything (rustfmt)
make typecheck     # tsc --noEmit

make test          # TS + Rust tests
make test-ts       # vitest (unit + component; screenshots local-only)
make test-rust     # cargo tests for the Rust crates (Tauri shell + sync server)
make test-pages    # Playwright page tests
make test-pwa      # offline e2e: the built web app reopens with no network
make ci            # exactly what the CI workflow runs
```

## Android (mobile)

The Android app is **local-only**: the APK stores its document in the
on-device SQLite database and photo files in the app data directory, exactly
like the desktop build. The theme follows the system setting, keeping the
status-bar icons readable (the in-app theme toggle is hidden there).

`platforms/web/src-tauri/gen/android` is **generated and gitignored**.
Regenerate it on demand with `make android-init`; any local edits to it are
disposable.

Prerequisites:

- JDK 17
- Android SDK with the platform/build-tools for the generated `compileSdk`,
  and NDK `27.2.12479018`
- The four Rust targets:

  ```bash
  rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
  ```

Point the build at the toolchains (or export the usual environment
variables):

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"
export JAVA_HOME="$HOME/.jdks/temurin-17"
```

Then:

```bash
make android-init                  # validate env, generate gen/android
make android                       # aarch64 debug APK (real devices)
make android ANDROID_TARGET=x86_64  # emulator/debug APK
```

`make android` fails early with an actionable message if the SDK, NDK, JDK 17
or any Rust target is missing. The APK lands under
`platforms/web/src-tauri/gen/android/app/build/outputs/apk/`. CI builds an
`x86_64` debug APK and uploads it as the `android-debug-apk` artifact.

### Signed release (AAB/APK)

1. Create an upload keystore once:

   ```bash
   keytool -genkey -v -keystore ~/upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

2. Create `platforms/web/src-tauri/gen/android/keystore.properties` (gitignored
   with the rest of `gen/`):

   ```properties
   storeFile=/absolute/path/to/upload-keystore.jks
   storePassword=<password>
   keyAlias=upload
   keyPassword=<password>
   ```

3. Add the `signingConfigs` block and wire it into the `release` build type in
   `gen/android/app/build.gradle.kts` as documented in the
   [Tauri Android signing guide](https://v2.tauri.app/distribute/sign/android/).

4. Build the bundle:

   ```bash
   pnpm -C platforms/web exec tauri android build --aab
   ```

> **Note:** `gen/android` is regenerated by `make android-init`, so re-apply
> the Gradle signing patch after regenerating (keep it in your CI step or a
> local script). Never commit the generated project, `keystore.properties` or
> the keystore.

## Languages (English / Thai)

The UI ships in English (`en`, source) and Thai (`th`) via
[Lingui](https://lingui.dev). Strings live in the components as
`<Trans>…</Trans>` / `t` macros; catalogs are PO files under
`platforms/web/src/locales/{en,th}/messages.po`. English renders from the source
strings; the Thai catalog is lazy-loaded on first use. The language toggle is
in the top bar and Settings, and the choice persists per device
(`vet.locale`, defaults to the OS language).

```bash
make i18n-extract   # sync catalogs with source (new strings appear in both PO files)
make i18n-compile   # validate ICU syntax of the catalogs (strict)
```

To add a UI string: write the English source string inside a `Trans`/`t`
macro, run `make i18n-extract`, then fill `msgstr` in
`src/locales/th/messages.po`. Untranslated Thai entries fall back to English.

## Where local data is stored

Desktop: the OS app-data directory holds

- `clinic.db` — one JSON document in SQLite (clinic, owners, patients,
  appointments, visits, attachment metadata, pharmacy stock, audit)
- `photos/` — the attachment files
- `snapshots/` — the last seven daily backups

Example path on Windows: `%APPDATA%/com.vetclinic.desktop/`. Browser builds
keep the document and attachment bytes in IndexedDB (an old localStorage
document is migrated once). Settings → Data exports the records as JSON, and
Settings → Backup & restore writes or restores the complete backup (records
and photos).

## Docs

Start with [`docs/PLAN.md`](docs/PLAN.md) — what we are building, what is in
P0, and what comes next. The rest of the documentation is organised by kind:

| Document | Read it for |
|---|---|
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
