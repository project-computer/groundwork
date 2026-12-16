# Root task runner for the polyglot repo (TypeScript + Rust).
#
# JS lives in the root pnpm workspace (apps/desktop Tauri/web +
# apps/mobile Expo on the TS clinic-core, ADR-0039/0046 + packages/*);
# Make is the one orchestrator that reaches across languages. `make help`
# lists everything; targets with a language suffix (`lint-rust`, `test-ts`,
# `lint-mobile`) are the building blocks, the bare verbs (`lint`, `test`,
# `ci`) run them all. Desktop stays Tauri (ADR-0036); mobile builds go
# through expo prebuild + Gradle/Xcode (EAS later) per ADR-0046.

CLINIC := apps/desktop
CORE   := packages/clinic-core
TOKENS := packages/design-tokens
MOBILE := apps/mobile
SYNC   := server

# The throwaway server `test-sync-e2e` starts. Its database lives in the
# workspace target dir (gitignored).
SYNC_E2E_ADDR ?= 127.0.0.1:8799
SYNC_E2E_DB   ?= target/sync-e2e.db
SYNC_E2E_MOBILE_ADDR ?= 127.0.0.1:8800
SYNC_E2E_MOBILE_DB   ?= target/sync-e2e-mobile.db

# Cloudflare Pages hosting for the PoC: pinned wrangler, one Pages project.
WRANGLER     := wrangler@4.156.0
PAGES_CLINIC ?= vetcare-clinic

# Tauri CLI for `tauri-bundle`: pinned like wrangler and fetched on demand
# via `pnpm dlx` (not a workspace dependency — only release builds need it).
# 2.13.x matches the tauri crate in apps/desktop/src-tauri/Cargo.lock.
TAURI_CLI := @tauri-apps/cli@2.13.1

.DEFAULT_GOAL := help
SHELL := bash
.DELETE_ON_ERROR:

.PHONY: help install dev dev-mobile build build-clinic sync-server
.PHONY: lint lint-ts lint-rust lint-mobile
.PHONY: fmt fmt-rust
.PHONY: test test-ts test-rust test-sync-e2e test-sync-e2e-mobile test-pages test-pwa test-screenshots test-mobile
.PHONY: tauri tauri-build tauri-bundle server-build android-lib android android-release android-native android-native-release xcframework-ios ios ios-native-build ios-native-ipa release-local generate generate-check
.PHONY: pages-init deploy deploy-clinic
.PHONY: i18n-extract i18n-compile typecheck typecheck-mobile ci

help: ## list targets and what they do
	@grep -hE '^[a-z][a-z-]*:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

# ---------- day-to-day ----------

install: ## install JS deps (pnpm workspace, root lockfile)
	pnpm install

dev: ## Vite dev server (browser, IndexedDB adapter)
	pnpm -C $(CLINIC) dev

dev-mobile: ## Expo dev server in apps/mobile (expo start)
	pnpm -C $(MOBILE) start

build: build-clinic ## production web build (tsc + vite)
build-clinic: ## production web build of the clinic app
	pnpm -C $(CLINIC) build

sync-server: ## run the sync server locally (SYNC_DB, SYNC_TOKEN, SYNC_ADDR)
	cargo run --manifest-path $(SYNC)/Cargo.toml

tauri: ## run desktop shell (Vite dev on :1420 + Tauri window; Ctrl-C stops both)
	@pnpm -C $(CLINIC) dev > /tmp/vetcare-vite.log 2>&1 & echo $$! > /tmp/vetcare-vite.pid; \
	trap 'kill $$(cat /tmp/vetcare-vite.pid) 2>/dev/null; true' EXIT; \
	for i in $$(seq 1 30); do curl -sf http://127.0.0.1:1420 >/dev/null && break; sleep 1; done; \
	cargo run --manifest-path $(CLINIC)/src-tauri/Cargo.toml

tauri-build: build ## production desktop binary with embedded web dist (release)
	cargo build --release --features custom-protocol --manifest-path $(CLINIC)/src-tauri/Cargo.toml

# Unsigned installers for the host OS (bundle targets "all" in tauri.conf.json:
# NSIS .exe + MSI on Windows, .app + .dmg on macOS, deb/appimage on Linux).
# `tauri build` runs the frontend build, the release Rust build and the
# bundler; --no-sign keeps every bundle unsigned (no cert/identity env).
# Run the CLI from apps/desktop (cd, not pnpm -C) so its beforeBuildCommand
# `pnpm build` resolves in that package, not the workspace root.
tauri-bundle: ## build + bundle desktop installers for this OS (unsigned)
	cd $(CLINIC) && pnpm dlx $(TAURI_CLI) build --ci --no-sign

# ---------- desktop (Tauri, ADR-0036) + Android/iOS ----------
#
# The Expo app (`android`, ADR-0046) needs only the Android SDK
# (ANDROID_HOME) and JDK 17 (JAVA_HOME) — no NDK, no Rust targets.
# The frozen native app (`android-native*`, via `android-lib`)
# additionally needs NDK 27.2.12479018; the Rust core is built per ABI
# with the NDK clang and copied into jniLibs/. Host-OS aware so the
# same targets work on Linux, macOS and Windows (Git Bash/MSYS2): the
# NDK prebuilt dir and the JAVA_HOME default both depend on the host.
HOST_OS := $(shell uname -s 2>/dev/null)
ifneq (,$(findstring Windows,$(HOST_OS))$(findstring MSYS,$(HOST_OS))$(findstring CYGWIN,$(HOST_OS))$(findstring MINGW,$(HOST_OS)))
NDK_PREBUILT := windows-x86_64
else ifeq ($(HOST_OS),Darwin)
NDK_PREBUILT := darwin-x86_64
else
NDK_PREBUILT := linux-x86_64
endif
ANDROID_SDK   ?= $(or $(ANDROID_HOME),$(ANDROID_SDK_ROOT),$(HOME)/Android/Sdk)
ANDROID_NDK   ?= $(or $(NDK_HOME),$(lastword $(sort $(wildcard $(ANDROID_SDK)/ndk/*))))
NDK_LLVM      := $(ANDROID_NDK)/toolchains/llvm/prebuilt/$(NDK_PREBUILT)/bin
# Default JAVA_HOME only where that Temurin install exists (Linux dev box);
# on Windows/macOS it must come from the environment (JDK/Android Studio).
ifeq ($(wildcard $(HOME)/.jdks/temurin-17),$(HOME)/.jdks/temurin-17)
JAVA_HOME     ?= $(HOME)/.jdks/temurin-17
endif
ifdef JAVA_HOME
export JAVA_HOME
endif
export ANDROID_HOME := $(ANDROID_SDK)

android-lib: ## (frozen app) build libvetcare_ffi.so for arm64 + x86_64 into jniLibs/
	@mkdir -p apps/android/app/src/main/jniLibs/arm64-v8a apps/android/app/src/main/jniLibs/x86_64
	CC_aarch64_linux_android=$(NDK_LLVM)/aarch64-linux-android21-clang \
	AR_aarch64_linux_android=$(NDK_LLVM)/llvm-ar \
	CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=$(NDK_LLVM)/aarch64-linux-android21-clang \
		cargo build -p vetcare-ffi --target aarch64-linux-android
	CC_x86_64_linux_android=$(NDK_LLVM)/x86_64-linux-android21-clang \
	AR_x86_64_linux_android=$(NDK_LLVM)/llvm-ar \
	CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER=$(NDK_LLVM)/x86_64-linux-android21-clang \
		cargo build -p vetcare-ffi --target x86_64-linux-android
	cp target/aarch64-linux-android/debug/libvetcare_ffi.so apps/android/app/src/main/jniLibs/arm64-v8a/
	cp target/x86_64-linux-android/debug/libvetcare_ffi.so apps/android/app/src/main/jniLibs/x86_64/

android: ## build the Expo Android debug APK (prebuild + Gradle; JDK 17 + SDK, no NDK/Rust)
	pnpm -C $(MOBILE) exec expo prebuild -p android --clean
	cd $(MOBILE)/android && ./gradlew assembleDebug --no-daemon
	@echo "Debug APK: $(abspath $(MOBILE))/android/app/build/outputs/apk/debug/app-debug.apk"

android-release: ## build the Expo Android release APK (debug-signed until H2 adds release signing)
	pnpm -C $(MOBILE) exec expo prebuild -p android --clean
	cd $(MOBILE)/android && ./gradlew assembleRelease --no-daemon
	@echo "Release APK: $(abspath $(MOBILE))/android/app/build/outputs/apk/release/app-release.apk"

android-native: android-lib ## build the frozen Android debug APK (Compose app + Rust core)
	cd apps/android && ./gradlew assembleDebug --no-daemon

android-native-release: android-lib ## build unsigned release APK of the frozen app (CI signs it)
	cd apps/android && ./gradlew assembleRelease --no-daemon

server-build: ## build sync server release binary
	cargo build --release -p vetcare-sync

xcframework-ios: ## build VetCareFFI.xcframework for iOS (macOS only)
	bash apps/ios/scripts/build-xcframework.sh ios-only

ios: ## build the Expo iOS simulator app, unsigned (macOS only; Xcode, no Rust)
	pnpm -C $(MOBILE) exec expo prebuild -p ios --clean
	cd $(MOBILE)/ios && xcodebuild build -workspace VetCare.xcworkspace -scheme VetCare -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build CODE_SIGNING_ALLOWED=NO
	@echo "Simulator app: $(abspath $(MOBILE))/ios/build/Build/Products/Debug-iphonesimulator/VetCare.app"

ios-native-build: xcframework-ios ## (frozen app) build iOS simulator app, unsigned (macOS only; XcodeGen required)
	cd apps/ios && xcodegen generate && xcodebuild build -scheme VetCare -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO

ios-native-ipa: xcframework-ios ## (frozen app) build iOS release app, unsigned (macOS only; XcodeGen required)
	cd apps/ios && xcodegen generate && xcodebuild build -scheme VetCare -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO

# ---------- codegen (Milestone 2: contracts/ -> all platforms) ----------

generate: ## regenerate platform locale/token files from contracts/ sources + UniFFI bindings
	cargo run -p vetcare-codegen
	cargo build -p vetcare-ffi
	cargo run -q -p vetcare-ffi --bin uniffi-bindgen -- generate --library target/debug/libvetcare_ffi.so --language kotlin --out-dir apps/android/app/src/main/java --no-format
	mkdir -p /tmp/vetcare-swiftgen
	cargo run -q -p vetcare-ffi --bin uniffi-bindgen -- generate --library target/debug/libvetcare_ffi.so --language swift --out-dir /tmp/vetcare-swiftgen --no-format
	mkdir -p apps/ios/apple-shared/Sources/VetCareAppleKit/Generated
	cp /tmp/vetcare-swiftgen/vetcare_ffi.swift apps/ios/apple-shared/Sources/VetCareAppleKit/Generated/vetcare_ffi.swift
	cargo fmt --all

generate-check: ## fail if generated outputs drift from contracts/ sources
	$(MAKE) generate
	@drift="$$(git status --porcelain -- apps/android/app/src/main/res apps/android/app/src/main/java/com/vetcare/design apps/desktop/src/shared/styles/tokens.generated.css apps/ios/Resources/Localizable.xcstrings apps/ios/apple-shared/Sources/VetCareAppleKit/Core/GeneratedTokens.swift apps/android/app/src/main/java/uniffi apps/ios/apple-shared/Sources/VetCareAppleKit/Generated)"; \
	if [ -n "$$drift" ]; then echo "generated outputs drift:"; echo "$$drift"; exit 1; fi; \
	echo "generated outputs in sync"

# Local release bundle: web zip + desktop binary + sync server + Android APK
# (debug-signed) into dist-release/ with SHA256SUMS. iOS artifacts come
# from the release workflow's macOS runner.
release-local: build tauri-build ## build local release artifacts into dist-release/
	@mkdir -p dist-release
	cargo build --release -p vetcare-sync
	cp target/release/vetcare-sync dist-release/
	cp $(CLINIC)/src-tauri/target/release/vetcare-desktop dist-release/
	cd $(CLINIC)/dist && zip -qr $(abspath dist-release)/vetcare-web.zip .
	cp apps/android/app/build/outputs/apk/debug/app-debug.apk dist-release/vetcare-android-debug.apk
	cd dist-release && sha256sum * > SHA256SUMS && ls -lh

# ---------- linting & formatting ----------

lint: lint-ts lint-rust ## every linter (TS, Rust)

lint-ts: ## oxlint (deny warnings) in apps/desktop + shared packages + apps/mobile, + knip (unused files/exports)
	pnpm -C $(CLINIC) lint:strict
	pnpm -C $(CORE) lint:strict
	pnpm -C $(TOKENS) lint:strict
	pnpm -C $(MOBILE) lint:strict
	pnpm -C $(CLINIC) exec knip

typecheck: ## TypeScript typecheck of the clinic app + shared packages + mobile app (tsc --noEmit)
	pnpm -C $(CLINIC) typecheck
	pnpm -C $(CORE) typecheck
	pnpm -C $(TOKENS) typecheck
	pnpm -C $(MOBILE) typecheck

lint-rust: ## Rust crates (root workspace: core + server + codegen): fmt --check + clippy -D warnings
	cargo fmt --all --check --manifest-path Cargo.toml
	cargo clippy --manifest-path Cargo.toml --workspace --all-targets -- -D warnings

fmt: fmt-rust ## format everything
fmt-rust: ## rustfmt the Rust crates (root workspace)
	cargo fmt --all --manifest-path Cargo.toml

# ---------- tests ----------

test: test-ts test-rust ## every test suite

# Screenshot baselines are pixel-exact against the dev machine's fonts, so
# they only pass where they were generated — keep them out of CI.
test-ts: ## vitest in apps/desktop (unit + component) + shared-package tests + jest in apps/mobile
	pnpm -C $(CLINIC) test:ci
	pnpm -C $(CORE) test
	pnpm -C $(TOKENS) test
	pnpm -C $(MOBILE) test

test-screenshots: ## visual baselines — dev machine only (pnpm test:screenshot:update to re-pin)
	pnpm -C $(CLINIC) test:screenshot

lint-mobile: ## oxlint (deny warnings) in apps/mobile
	pnpm -C $(MOBILE) lint:strict

typecheck-mobile: ## TypeScript typecheck of the mobile app (tsc --noEmit)
	pnpm -C $(MOBILE) typecheck

test-mobile: ## jest/RNTL tests in apps/mobile
	pnpm -C $(MOBILE) test

test-rust: ## cargo tests for the Rust crates (root workspace)
	cargo test --manifest-path Cargo.toml --workspace

# Starts a real sync server on a throwaway database and drives it with the
# clinic app's real transport and sync cycle (src/app/store/__tests__/
# sync.live.test.ts is skipped unless SYNC_LIVE_URL is set). The server binary
# is started directly — not through cargo — so `kill` reaches it.
test-sync-e2e: ## clinic app syncing against a real sync server
	cargo build --manifest-path $(SYNC)/Cargo.toml
	@rm -f $(SYNC_E2E_DB)*
	@SYNC_DB=$(SYNC_E2E_DB) SYNC_TOKEN=e2e-token SYNC_ADDR=$(SYNC_E2E_ADDR) \
		target/debug/vetcare-sync >/dev/null 2>&1 & \
		server=$$!; \
	for _ in $$(seq 1 60); do \
		node -e "fetch('http://$(SYNC_E2E_ADDR)/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" && break; \
		sleep 0.5; \
	done; \
	SYNC_LIVE_URL=http://$(SYNC_E2E_ADDR) SYNC_LIVE_TOKEN=e2e-token \
		pnpm -C $(CLINIC) exec vitest run --project unit src/app/store/__tests__/sync.live.test.ts; \
	status=$$?; kill $$server 2>/dev/null; wait $$server 2>/dev/null; \
	rm -f $(SYNC_E2E_DB)*; exit $$status

# Same throwaway-server shape for the mobile store wiring
# (src/store/__tests__/sync.live.test.tsx, gated on SYNC_LIVE_MOBILE_URL).
test-sync-e2e-mobile: ## mobile store syncing against a real sync server
	cargo build --manifest-path $(SYNC)/Cargo.toml
	@rm -f $(SYNC_E2E_MOBILE_DB)*
	@SYNC_DB=$(SYNC_E2E_MOBILE_DB) SYNC_TOKEN=e2e-token SYNC_ADDR=$(SYNC_E2E_MOBILE_ADDR) \
		target/debug/vetcare-sync >/dev/null 2>&1 & \
		server=$$!; \
	for _ in $$(seq 1 60); do \
		node -e "fetch('http://$(SYNC_E2E_MOBILE_ADDR)/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" && break; \
		sleep 0.5; \
	done; \
	SYNC_LIVE_MOBILE_URL=http://$(SYNC_E2E_MOBILE_ADDR) SYNC_LIVE_MOBILE_TOKEN=e2e-token \
		pnpm -C $(MOBILE) exec jest sync.live --runInBand; \
	status=$$?; kill $$server 2>/dev/null; wait $$server 2>/dev/null; \
	rm -f $(SYNC_E2E_MOBILE_DB)*; exit $$status

test-pages: ## Playwright page tests against the Vite dev server
	pnpm -C $(CLINIC) test:pages

test-pwa: ## offline end-to-end against the production build (service worker)
	pnpm -C $(CLINIC) exec playwright test --config playwright.pwa.config.ts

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

ci: lint-ts typecheck i18n-compile build test-ts lint-rust test-rust test-sync-e2e test-sync-e2e-mobile test-pages test-pwa ## every check the CI workflow runs, in sequence (CI runs them as parallel jobs: TS/Rust/Android plus a dedicated sync-e2e job for this target)
