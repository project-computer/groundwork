# Root task runner for the polyglot repo (TypeScript + Rust).
#
# All JS tooling (pnpm, lockfile, node_modules) lives inside apps/clinic;
# Make is the one orchestrator that reaches across languages. `make help`
# lists everything; targets with a language suffix (`lint-rust`, `test-ts`)
# are the building blocks, the bare verbs (`lint`, `test`, `ci`) run them all.

CLINIC := apps/clinic
TAURI  := $(CLINIC)/src-tauri

# Cloudflare Pages hosting for the PoC: pinned wrangler, one Pages project.
WRANGLER     := wrangler@4.156.0
PAGES_CLINIC ?= vetcare-clinic

.DEFAULT_GOAL := help
SHELL := bash
.DELETE_ON_ERROR:

.PHONY: help install dev build build-clinic tauri
.PHONY: android-check android-init android
.PHONY: lint lint-ts lint-rust
.PHONY: fmt fmt-rust
.PHONY: test test-ts test-rust test-pages test-screenshots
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

lint-rust: ## Tauri shell: cargo fmt --check + clippy -D warnings
	cargo fmt --check --manifest-path $(TAURI)/Cargo.toml
	cargo clippy --manifest-path $(TAURI)/Cargo.toml --all-targets -- -D warnings

fmt: fmt-rust ## format everything
fmt-rust: ## rustfmt the Tauri shell
	cargo fmt --manifest-path $(TAURI)/Cargo.toml

# ---------- tests ----------

test: test-ts test-rust ## every test suite

# Screenshot baselines are pixel-exact against the dev machine's fonts, so
# they only pass where they were generated — keep them out of CI.
test-ts: ## vitest in apps/clinic (unit + component; screenshots are local-only)
	pnpm -C $(CLINIC) test:ci

test-screenshots: ## visual baselines — dev machine only (pnpm test:screenshot:update to re-pin)
	pnpm -C $(CLINIC) test:screenshot

test-rust: ## cargo tests for the Tauri shell
	cargo test --manifest-path $(TAURI)/Cargo.toml

test-pages: ## Playwright page tests against the Vite dev server
	pnpm -C $(CLINIC) test:pages

# ---------- i18n ----------

i18n-extract: ## sync lingui catalogs with source strings
	pnpm -C $(CLINIC) i18n:extract

i18n-compile: ## compile catalogs, strict ICU validation
	pnpm -C $(CLINIC) i18n:compile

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

ci: lint-ts typecheck i18n-compile build test-ts lint-rust test-rust test-pages ## every check the CI workflow runs, in sequence (CI splits it into parallel TS/Rust jobs; same targets)
