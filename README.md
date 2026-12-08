# Groundwork

<p align="center">
  <img src="docs/assets/groundwork-mark.jpeg" alt="Groundwork mark — stacked blocks on a foundation slab" width="320">
</p>

**The foundation that helps small businesses operate and grow.**

Groundwork gives independent businesses the operational capabilities large
companies have — without enterprise budgets. Free at its core, local-first by
default, and built so the people who run a business own their software and
their data.

`groundwork` is the repository codename. The first application built on the
foundation is **VetCare** (`apps/clinic`): local-first management software for
veterinary clinics — patients, clinical visits (CC, Hx, PE, Assessment, TX,
RX, Plan), appointments, documents & photos, and clinic settings. New
industry applications share this foundation as real use cases justify it —
not before (see [Docs](#docs) below).

## Principles

- **Free by default.** Starting a business on this software requires no
  subscription.
- **Own your data.** Local-first where practical; access, export, back up and
  keep data without depending on anyone's cloud.
- **Local is the product.** The local database is the operational database;
  the cloud is an additional capability, never a dependency for everyday
  clinical work.
- **Enterprise quality, small-business simplicity.** Reliable, secure,
  polished — without enterprise complexity.
- **Pay for convenience, not permission.** Managed hosting, cloud sync and
  automated backup will be paid services; data portability, security updates
  and basic reliability never are.
- **Built for real operators.** Designed for the veterinarian and reception
  staff who use the software every day.

Agents (and humans) working in this repo: read [`AGENT.md`](AGENT.md) first —
it sets the code, structure, and workflow standard and links the canonical
sources (`CONTEXT.md`, `.agents/skills/`, `docs/decisions/`). The current plan
is [`docs/PLAN.md`](docs/PLAN.md).

## Layout

| Path | Purpose |
|---|---|
| `apps/clinic` | VetCare — Tauri 2 + React app: React UI, Rust local backend (SQLite document store + photo files) |
| `docs/` | Plan, history, architecture, data model, ADRs, design system |
| `docs/assets/groundwork-mark.jpeg` | Foundation mark (concept) |

The scope is the **P0 validation build**: Patients, Visits, Appointments and
Settings. Cloud sync, inventory, billing and RBAC return as validated layers
once a pilot proves the core loop; the cloud tier is hosted on Cloudflare
Workers (ADR-0033): the web app ships as an installable PWA and a Worker serves
it with sync, while the Rust sync server remains for self-hosting.
The full plan and the reasoning behind the reset live in
[`docs/PLAN.md`](docs/PLAN.md) and [`docs/HISTORY.md`](docs/HISTORY.md).

## Prerequisites

- Node 20+ and pnpm (JS package manager — used inside `apps/clinic`)
- Rust stable (Tauri 2 prerequisites: webkit2gtk on Linux)
- GNU make — the task runner across all languages
- Android builds only: JDK 17, Android SDK + NDK 27.2.12479018, and the four
  Rust Android targets (see [Android](#android))

## Commands

`make` is the entrypoint for everything that crosses language boundaries;
`make help` prints the current list. The JS app owns its own tooling
(package.json, lockfile, node_modules) — the repo root has no JS.

```bash
make install       # pnpm install (apps/clinic)
make help          # list every target

make dev           # Vite dev server (browser, localStorage + IndexedDB)
make tauri         # desktop shell (SQLite + photo files)
make build         # web build (tsc + vite)

make android-init  # generate the (gitignored) Android project
make android       # Android debug APK (ANDROID_TARGET=aarch64 by default)

make lint       # every linter (TS + Rust)
make lint-ts    # oxlint + knip (unused files, deps, exports)
make lint-rust  # Rust crates: cargo fmt --check + clippy -D warnings
make fmt        # format everything (rustfmt)
make typecheck  # tsc --noEmit

make test       # TS + Rust tests
make test-ts    # vitest (unit + component; screenshots local-only)
make test-rust  # cargo tests for the Rust crates (Tauri shell + sync server)
make test-pages # Playwright page tests
make ci         # exactly what the CI workflow runs
```

## Android (mobile)

The Android app is **local-only**: the APK stores its document in the
on-device SQLite database and photo files in the app data directory, exactly
like the desktop build. The theme follows the system setting, keeping the
status-bar icons readable (the in-app theme toggle is hidden there).

`apps/clinic/src-tauri/gen/android` is **generated and gitignored** — the repo
does not commit the Android project. Regenerate it on demand; any local edits
to it are disposable.

Prerequisites:

- JDK 17
- Android SDK with the platform/build-tools for the generated `compileSdk`, and
  NDK `27.2.12479018`
- The four Rust targets:

  ```bash
  rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
  ```

Point the build at the toolchains (or export the usual environment variables):

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"
export JAVA_HOME="$HOME/.jdks/temurin-17"
```

Then:

```bash
make android-init                 # validate env, generate gen/android
make android                     # aarch64 debug APK (real devices)
make android ANDROID_TARGET=x86_64  # emulator/debug APK
```

`make android` fails early with an actionable message if the SDK, NDK, JDK 17 or
any Rust target is missing. The APK lands under
`apps/clinic/src-tauri/gen/android/app/build/outputs/apk/`. CI builds an
`x86_64` debug APK and uploads it as the `android-debug-apk` artifact.

### Signed release (AAB/APK)

1. Create an upload keystore once:

   ```bash
   keytool -genkey -v -keystore ~/upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

2. Create `apps/clinic/src-tauri/gen/android/keystore.properties` (gitignored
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
   pnpm -C apps/clinic exec tauri android build --aab
   ```

Because `gen/android` is regenerated by `make android-init`, re-apply the Gradle
signing patch after regenerating (keep that patch in your CI step or local
script — never commit the generated project, `keystore.properties` or the
keystore).

## Languages (English / Thai)

The UI ships in English (`en`, source) and Thai (`th`) via
[Lingui](https://lingui.dev). Strings live in the components as
`<Trans>…</Trans>` / `t` macros; catalogs are PO files under
`apps/clinic/src/locales/{en,th}/messages.po`. English renders from the
source strings; the Thai catalog is lazy-loaded on first use. The language
toggle is in the top bar and Settings, and the choice persists per device
(`vet.locale`, defaults to the OS language).

```bash
make i18n-extract    # sync catalogs with source (new strings appear in both PO files)
make i18n-compile    # validate ICU syntax of the catalogs (strict)
```

Workflow for new UI strings: write the English source string inside a
`Trans`/`t` macro, run `i18n:extract`, then fill `msgstr` in
`src/locales/th/messages.po`. Untranslated Thai entries fall back to English.

## Where local data is stored

Desktop: the OS app-data dir holds `clinic.db` (one JSON document in SQLite —
clinic, owners, patients, appointments, visits, attachment metadata, pharmacy
stock, audit), a `photos/` directory with the attachment files, and a
`snapshots/` directory with the last seven daily backups, e.g. on Windows
`%APPDATA%/com.vetclinic.desktop/`. Browser builds keep the document and
attachment bytes in IndexedDB (an old localStorage document is migrated once).
Settings → Data exports the records as JSON, and Settings → Backup & restore
writes or restores the complete backup (records and photos).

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
