# Root task runner for the polyglot repo (TypeScript + Rust).
#
# All JS tooling (pnpm, lockfile, node_modules) lives inside apps/clinic;
# Make is the one orchestrator that reaches across languages. `make help`
# lists everything; targets with a language suffix (`lint-rust`, `test-ts`)
# are the building blocks, the bare verbs (`lint`, `test`, `ci`) run them all.

CLINIC := apps/clinic
TAURI  := $(CLINIC)/src-tauri
SYNC   := apps/sync-server
CLOUD  := apps/cloud

# The throwaway server `test-sync-e2e` starts. Its database lives under the
# server's own (gitignored) build directory.
SYNC_E2E_ADDR ?= 127.0.0.1:8799
SYNC_E2E_DB   ?= $(SYNC)/target/sync-e2e.db

# The Worker dev server `test-sync-e2e-worker` starts (in-memory D1).
WORKER_E2E_PORT ?= 8798
WORKER_E2E_ADDR ?= 127.0.0.1:$(WORKER_E2E_PORT)

# Cloudflare Pages hosting for the PoC: pinned wrangler, one Pages project.
WRANGLER     := wrangler@4.156.0
PAGES_CLINIC ?= vetcare-clinic

.DEFAULT_GOAL := help
SHELL := bash
.DELETE_ON_ERROR:

.PHONY: help install dev build build-clinic tauri sync-server
.PHONY: android-check android-init android
.PHONY: lint lint-ts lint-rust
.PHONY: fmt fmt-rust
.PHONY: test test-ts test-rust test-sync-e2e test-pages test-pwa test-screenshots
.PHONY: lint-worker test-worker test-sync-e2e-worker worker-dev deploy-worker deploy-worker-check cloud-init
.PHONY: pages-init deploy deploy-clinic
.PHONY: i18n-extract i18n-compile typecheck ci

help: ## list targets and what they do
	@grep -hE '^[a-z][a-z-]*:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

# ---------- day-to-day ----------

install: ## install JS deps (pnpm, inside apps/clinic)
	pnpm -C $(CLINIC) install

dev: ## Vite dev server (browser, localStorage adapter)
	pnpm -C $(CLINIC) dev

build: build-clinic ## production web build (tsc + vite)
build-clinic: ## production web build of the clinic app
	pnpm -C $(CLINIC) build

tauri: ## desktop shell (SQLite + photo files), via the Tauri CLI
	pnpm -C $(CLINIC) tauri dev

sync-server: ## run the sync server locally (SYNC_DB, SYNC_TOKEN, SYNC_ADDR)
	cargo run --manifest-path $(SYNC)/Cargo.toml

# ---------- Android (Tauri mobile) ----------
#
# `src-tauri/gen/android` is generated and gitignored (see .gitignore); the
# committed state is "no project, regenerate on demand". A debug APK needs an
# Android SDK + NDK, JDK 17 and the four Rust Android targets. Variables accept
# the usual environment names, so exporting ANDROID_HOME / NDK_HOME / JAVA_HOME
# (or passing them to make) is enough.

ANDROID_SDK     ?= $(or $(ANDROID_HOME),$(ANDROID_SDK_ROOT))
ANDROID_NDK     ?= $(or $(NDK_HOME),$(NDK_HOME),$(lastword $(sort $(wildcard $(ANDROID_SDK)/ndk/*))))
ANDROID_TARGET  ?= aarch64
ANDROID_TARGETS := aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android

export ANDROID_HOME      := $(ANDROID_SDK)
export ANDROID_SDK_ROOT  := $(ANDROID_SDK)
export NDK_HOME          := $(ANDROID_NDK)
export ANDROID_NDK_HOME  := $(ANDROID_NDK)

## Fails with an actionable message instead of letting Gradle/cargo fail deep
## in the build. Checks SDK, NDK, JDK 17 and all four Rust targets.
android-check:
	@status=0; \
	if [ -z "$(ANDROID_SDK)" ] || [ ! -d "$(ANDROID_SDK)" ]; then \
		echo "error: Android SDK not found. Set ANDROID_HOME (or ANDROID_SDK_ROOT)."; status=1; \
	fi; \
	if [ -z "$(ANDROID_NDK)" ] || [ ! -d "$(ANDROID_NDK)" ]; then \
		echo "error: Android NDK not found. Set ANDROID_HOME (for example $$ANDROID_HOME/ndk/27.2.12479018)."; status=1; \
	fi; \
	if [ ! -x "$(JAVA_HOME)/bin/java" ]; then \
		echo "error: JDK 17 not found. Set JAVA_HOME to a JDK 17 installation."; status=1; \
	else \
		major=$$("$(JAVA_HOME)/bin/java" -version 2>&1 | awk -F'"' '/version/{print $$2}' | cut -d. -f1); \
		if [ "$$major" != "17" ]; then \
			echo "error: JDK 17 is required (found $$major). Set JAVA_HOME to a JDK 17 installation."; \
		fi; \
	fi; \
	if ! command -v rustup >/dev/null 2>&1; then \
		echo "error: rustup is not installed; cannot verify the Android Rust targets."; status=1; \
	else \
		for target in $(ANDROID_TARGETS); do \
			rustup target list --installed | grep -qx "$$target" || { \
				echo "error: Rust target $$target is not installed. Run: rustup target add $$target"; status=1; \
			}; \
		done; \
	fi; \
	exit $$status

android-init: android-check ## generate the (gitignored) Android project
	pnpm -C $(CLINIC) exec tauri android init --ci

android: android-init ## build a debug APK (ANDROID_TARGET=aarch64|x86_64|…)
	pnpm -C $(CLINIC) exec tauri android build --debug --apk --ci --target $(ANDROID_TARGET)

# ---------- linting & formatting ----------

lint: lint-ts lint-rust ## every linter (TS, Rust)

lint-ts: ## oxlint (deny warnings) in apps/clinic + knip (unused files/exports)
	pnpm -C $(CLINIC) lint:strict
	pnpm -C $(CLINIC) exec knip

typecheck: ## TypeScript typecheck of the clinic app (tsc --noEmit)
	pnpm -C $(CLINIC) typecheck

lint-rust: ## Rust crates (Tauri shell + sync server): cargo fmt --check + clippy -D warnings
	cargo fmt --check --manifest-path $(TAURI)/Cargo.toml
	cargo clippy --manifest-path $(TAURI)/Cargo.toml --all-targets -- -D warnings
	cargo fmt --check --manifest-path $(SYNC)/Cargo.toml
	cargo clippy --manifest-path $(SYNC)/Cargo.toml --all-targets -- -D warnings

fmt: fmt-rust ## format everything
fmt-rust: ## rustfmt the Rust crates (Tauri shell + sync server)
	cargo fmt --manifest-path $(TAURI)/Cargo.toml
	cargo fmt --manifest-path $(SYNC)/Cargo.toml

# ---------- tests ----------

test: test-ts test-rust ## every test suite

# Screenshot baselines are pixel-exact against the dev machine's fonts, so
# they only pass where they were generated — keep them out of CI.
test-ts: ## vitest in apps/clinic (unit + component; screenshots are local-only)
	pnpm -C $(CLINIC) test:ci

test-screenshots: ## visual baselines — dev machine only (pnpm test:screenshot:update to re-pin)
	pnpm -C $(CLINIC) test:screenshot

test-rust: ## cargo tests for the Rust crates (Tauri shell + sync server)
	cargo test --manifest-path $(TAURI)/Cargo.toml
	cargo test --manifest-path $(SYNC)/Cargo.toml

# Starts a real sync server on a throwaway database and drives it with the
# clinic app's real transport and sync cycle (src/app/store/__tests__/
# sync.live.test.ts is skipped unless SYNC_LIVE_URL is set). The server binary
# is started directly — not through cargo — so `kill` reaches it.
test-sync-e2e: ## clinic app syncing against a real sync server
	cargo build --manifest-path $(SYNC)/Cargo.toml
	@rm -f $(SYNC_E2E_DB)*
	@SYNC_DB=$(SYNC_E2E_DB) SYNC_TOKEN=e2e-token SYNC_ADDR=$(SYNC_E2E_ADDR) \
		$(SYNC)/target/debug/vetcare-sync >/dev/null 2>&1 & \
		server=$$!; \
	for _ in $$(seq 1 60); do \
		node -e "fetch('http://$(SYNC_E2E_ADDR)/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" && break; \
		sleep 0.5; \
	done; \
	SYNC_LIVE_URL=http://$(SYNC_E2E_ADDR) SYNC_LIVE_TOKEN=e2e-token \
		pnpm -C $(CLINIC) exec vitest run --project unit src/app/store/__tests__/sync.live.test.ts; \
	status=$$?; kill $$server 2>/dev/null; wait $$server 2>/dev/null; \
	rm -f $(SYNC_E2E_DB)*; exit $$status

test-pages: ## Playwright page tests against the Vite dev server
	pnpm -C $(CLINIC) test:pages

test-pwa: ## offline end-to-end against the production build (service worker)
	pnpm -C $(CLINIC) exec playwright test --config playwright.pwa.config.ts

# ---------- i18n ----------

i18n-extract: ## sync lingui catalogs with source strings
	pnpm -C $(CLINIC) i18n:extract

i18n-compile: ## compile catalogs, strict ICU validation
	pnpm -C $(CLINIC) i18n:compile

# ---------- Cloudflare Worker (apps/cloud) ----------
#
# The hosted web deployment: one Worker serves the clinic SPA and the sync API
# over D1 (ADR-0033). Cloudflare Pages (`make deploy`) stays as the static PoC.
# The Worker code has no dependencies of its own: Node runs and tests it
# directly (type stripping), with node:sqlite standing in for D1.

lint-worker: ## oxlint + tsc for the Worker app
	cd $(CLOUD) && ../clinic/node_modules/.bin/oxlint .
	pnpm -C $(CLINIC) exec tsc -p ../cloud/tsconfig.json
	pnpm -C $(CLINIC) exec tsc -p ../cloud/tsconfig.test.json

test-worker: ## node --test for the Worker (D1 over node:sqlite)
	cd $(CLOUD) && node --test test/*.test.ts

test-sync-e2e-worker: ## clinic app syncing against the Worker's sync API
	@PORT=$(WORKER_E2E_PORT) SYNC_TOKEN=e2e-token node $(CLOUD)/scripts/dev-server.ts >/dev/null 2>&1 & \
		server=$$!; \
		for _ in $$(seq 1 60); do \
			node -e "fetch('http://$(WORKER_E2E_ADDR)/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" && break; \
			sleep 0.5; \
		done; \
		SYNC_LIVE_URL=http://$(WORKER_E2E_ADDR) SYNC_LIVE_TOKEN=e2e-token \
			pnpm -C $(CLINIC) exec vitest run --project unit src/app/store/__tests__/sync.live.test.ts; \
		status=$$?; kill $$server 2>/dev/null; wait $$server 2>/dev/null; exit $$status

worker-dev: ## run the Worker's sync API locally (SYNC_TOKEN defaults to dev-token)
	cd $(CLOUD) && SYNC_TOKEN=$${SYNC_TOKEN:-dev-token} node scripts/dev-server.ts

cloud-init: ## one-time: create the D1 database, then paste its id into wrangler.toml
	pnpm dlx $(WRANGLER) d1 create vetcare-cloud

deploy-worker: build-clinic ## build + deploy the Worker (serves the app + sync)
	pnpm dlx $(WRANGLER) deploy --config $(CLOUD)/wrangler.toml

deploy-worker-check: build-clinic ## dry-run the Worker deploy
	pnpm dlx $(WRANGLER) deploy --dry-run --config $(CLOUD)/wrangler.toml

# ---------- deploy (Cloudflare Pages) ----------
#
# Shareable PoC URL for the clinic SPA. One-time setup per machine and
# account: pnpm dlx wrangler login (or export CLOUDFLARE_API_TOKEN), then
# `make pages-init`. After that `make deploy` builds and uploads the app;
# wrangler prints the URL. The web build runs fully in the browser on the
# localStorage + IndexedDB adapters — no server. Deploys pin --branch=main
# so every upload refreshes the production URL instead of spawning previews.

pages-init: ## one-time: create the Cloudflare Pages project
	@pnpm dlx $(WRANGLER) pages project list | grep -q "$(PAGES_CLINIC)" || \
		pnpm dlx $(WRANGLER) pages project create $(PAGES_CLINIC) --production-branch=main

deploy: deploy-clinic ## build + upload the SPA to Cloudflare Pages
deploy-clinic: build-clinic ## upload the clinic app (browser/localStorage build)
	pnpm dlx $(WRANGLER) pages deploy $(CLINIC)/dist \
		--project-name=$(PAGES_CLINIC) --branch=main --commit-dirty=true

# ---------- CI ----------

ci: lint-ts typecheck i18n-compile build test-ts lint-rust test-rust test-sync-e2e test-pages test-pwa lint-worker test-worker test-sync-e2e-worker ## every check the CI workflow runs, in sequence (CI runs them as parallel jobs: TS/Rust/Android plus a dedicated sync-e2e job for this target)
