# Root task runner for the polyglot repo (TypeScript + Rust).
#
# All JS tooling (pnpm, lockfile, node_modules) lives inside platforms/web;
# Make is the one orchestrator that reaches across languages. `make help`
# lists everything; targets with a language suffix (`lint-rust`, `test-ts`)
# are the building blocks, the bare verbs (`lint`, `test`, `ci`) run them all.

CLINIC := platforms/web
SYNC   := server

# The throwaway server `test-sync-e2e` starts. Its database lives in the
# workspace target dir (gitignored).
SYNC_E2E_ADDR ?= 127.0.0.1:8799
SYNC_E2E_DB   ?= target/sync-e2e.db

# Cloudflare Pages hosting for the PoC: pinned wrangler, one Pages project.
WRANGLER     := wrangler@4.156.0
PAGES_CLINIC ?= vetcare-clinic

.DEFAULT_GOAL := help
SHELL := bash
.DELETE_ON_ERROR:

.PHONY: help install dev build build-clinic sync-server
.PHONY: lint lint-ts lint-rust
.PHONY: fmt fmt-rust
.PHONY: test test-ts test-rust test-sync-e2e test-pages test-pwa test-screenshots
.PHONY: linux-shell android-lib android build-linux xcframework-ios xcframework-macos windows-lib release-local appimage generate generate-check
.PHONY: pages-init deploy deploy-clinic
.PHONY: i18n-extract i18n-compile typecheck ci

help: ## list targets and what they do
	@grep -hE '^[a-z][a-z-]*:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

# ---------- day-to-day ----------

install: ## install JS deps (pnpm, inside platforms/web)
	pnpm -C $(CLINIC) install

dev: ## Vite dev server (browser, localStorage adapter)
	pnpm -C $(CLINIC) dev

build: build-clinic ## production web build (tsc + vite)
build-clinic: ## production web build of the clinic app
	pnpm -C $(CLINIC) build

sync-server: ## run the sync server locally (SYNC_DB, SYNC_TOKEN, SYNC_ADDR)
	cargo run --manifest-path $(SYNC)/Cargo.toml

linux-shell: ## native Linux app smoke check (--smoke, headless)
	cargo run -p vetcare-linux -- --smoke

# ---------- native platforms (ADR-0034) ----------
#
# Android needs the SDK + NDK 27.2.12479018 (ANDROID_HOME) and JDK 17
# (JAVA_HOME, defaulting to ~/.jdks/temurin-17 on this machine). The Rust
# core is built per ABI with the NDK clang and copied into jniLibs/.
ANDROID_SDK   ?= $(or $(ANDROID_HOME),$(ANDROID_SDK_ROOT),$(HOME)/Android/Sdk)
ANDROID_NDK   ?= $(or $(NDK_HOME),$(lastword $(sort $(wildcard $(ANDROID_SDK)/ndk/*))))
NDK_LLVM      := $(ANDROID_NDK)/toolchains/llvm/prebuilt/linux-x86_64/bin
JAVA_HOME     ?= $(HOME)/.jdks/temurin-17
export JAVA_HOME
export ANDROID_HOME := $(ANDROID_SDK)

android-lib: ## build libvetcare_ffi.so for arm64 + x86_64 into jniLibs/
	@mkdir -p platforms/android/app/src/main/jniLibs/arm64-v8a platforms/android/app/src/main/jniLibs/x86_64
	CC_aarch64_linux_android=$(NDK_LLVM)/aarch64-linux-android21-clang \
	AR_aarch64_linux_android=$(NDK_LLVM)/llvm-ar \
	CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=$(NDK_LLVM)/aarch64-linux-android21-clang \
		cargo build -p vetcare-ffi --target aarch64-linux-android
	CC_x86_64_linux_android=$(NDK_LLVM)/x86_64-linux-android21-clang \
	AR_x86_64_linux_android=$(NDK_LLVM)/llvm-ar \
	CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER=$(NDK_LLVM)/x86_64-linux-android21-clang \
		cargo build -p vetcare-ffi --target x86_64-linux-android
	cp target/aarch64-linux-android/debug/libvetcare_ffi.so platforms/android/app/src/main/jniLibs/arm64-v8a/
	cp target/x86_64-linux-android/debug/libvetcare_ffi.so platforms/android/app/src/main/jniLibs/x86_64/

android: android-lib ## build the Android debug APK (Compose app + Rust core)
	cd platforms/android && ./gradlew assembleDebug --no-daemon

build-linux: ## build the native Linux (GTK4) app
	cargo build -p vetcare-linux

xcframework-ios: ## build VetCareFFI.xcframework for iOS (macOS only)
	bash platforms/ios/scripts/build-xcframework.sh ios-only

xcframework-macos: ## build VetCareFFI.xcframework for macOS (macOS only)
	bash platforms/ios/scripts/build-xcframework.sh macos-only

windows-lib: ## build vetcare_ffi.dll (Windows only, MSVC toolchain)
	cargo build -p vetcare-ffi --release --target x86_64-pc-windows-msvc

# ---------- codegen (Milestone 2: shared/ -> all platforms) ----------

generate: ## regenerate platform locale/token files from shared/ sources + UniFFI bindings
	cargo run -p vetcare-codegen
	cargo build -p vetcare-ffi
	cargo run -q -p vetcare-ffi --bin uniffi-bindgen -- generate --library target/debug/libvetcare_ffi.so --language kotlin --out-dir platforms/android/app/src/main/java --no-format
	mkdir -p /tmp/vetcare-swiftgen
	cargo run -q -p vetcare-ffi --bin uniffi-bindgen -- generate --library target/debug/libvetcare_ffi.so --language swift --out-dir /tmp/vetcare-swiftgen --no-format
	mkdir -p platforms/apple-shared/Sources/VetCareAppleKit/Generated
	cp /tmp/vetcare-swiftgen/vetcare_ffi.swift platforms/apple-shared/Sources/VetCareAppleKit/Generated/vetcare_ffi.swift
	cargo fmt --all

generate-check: ## fail if generated outputs drift from shared/ sources
	$(MAKE) generate
	@drift="$$(git status --porcelain -- platforms/android/app/src/main/res platforms/android/app/src/main/java/com/vetcare/design platforms/windows/VetCare.Windows/Strings platforms/windows/VetCare.Windows/Styles/Tokens.xaml platforms/linux/src/generated platforms/web/src/shared/styles/tokens.generated.css platforms/ios/Resources/Localizable.xcstrings platforms/macos/Resources/Localizable.xcstrings platforms/apple-shared/Sources/VetCareAppleKit/Core/GeneratedTokens.swift platforms/android/app/src/main/java/uniffi platforms/apple-shared/Sources/VetCareAppleKit/Generated)"; \
	if [ -n "$$drift" ]; then echo "generated outputs drift:"; echo "$$drift"; exit 1; fi; \
	echo "generated outputs in sync"

# ---------- Linux AppImage (linuxdeploy + GTK plugin) ----------

appimage: ## build dist-release/VetCare-x86_64.AppImage (bundles GTK libs)
	cargo build --release -p vetcare-linux
	@mkdir -p dist-release /tmp/vetcare-appimage-tools
	@test -x /tmp/vetcare-appimage-tools/linuxdeploy-x86_64.AppImage || \
		curl -L -o /tmp/vetcare-appimage-tools/linuxdeploy-x86_64.AppImage \
			https://github.com/linuxdeploy/linuxdeploy/releases/download/continuous/linuxdeploy-x86_64.AppImage
	@test -x /tmp/vetcare-appimage-tools/appimagetool-x86_64.AppImage || \
		curl -L -o /tmp/vetcare-appimage-tools/appimagetool-x86_64.AppImage \
			https://github.com/AppImage/AppImageKit/releases/download/continuous/appimagetool-x86_64.AppImage
	@chmod +x /tmp/vetcare-appimage-tools/*.AppImage
	rm -rf /tmp/vetcare-appdir
	mkdir -p /tmp/vetcare-appdir/usr/bin /tmp/vetcare-appdir/usr/share/applications \
		/tmp/vetcare-appdir/usr/share/icons/hicolor/512x512/apps \
		/tmp/vetcare-appdir/usr/share/glib-2.0/schemas \
		/tmp/vetcare-appdir/usr/share/fonts/vetcare
	cp target/release/vetcare-linux /tmp/vetcare-appdir/usr/bin/
	cp platforms/linux/data/com.vetclinic.desktop.desktop /tmp/vetcare-appdir/
	cp platforms/linux/data/com.vetclinic.desktop.desktop /tmp/vetcare-appdir/usr/share/applications/
	cp shared/design/icons/icon.png /tmp/vetcare-appdir/com.vetclinic.desktop.png
	cp shared/design/icons/icon.png /tmp/vetcare-appdir/usr/share/icons/hicolor/512x512/apps/
	cp shared/design/fonts/LINESeedSansTH_Rg.ttf shared/design/fonts/LINESeedSansTH_Bd.ttf /tmp/vetcare-appdir/usr/share/fonts/vetcare/
	APPIMAGE_EXTRACT_AND_RUN=1 /tmp/vetcare-appimage-tools/linuxdeploy-x86_64.AppImage \
		--appimage-extract-and-run --appdir=/tmp/vetcare-appdir \
		--executable=/tmp/vetcare-appdir/usr/bin/vetcare-linux \
		--desktop-file=/tmp/vetcare-appdir/com.vetclinic.desktop.desktop \
		--icon-file=/tmp/vetcare-appdir/com.vetclinic.desktop.png
	cp /usr/share/glib-2.0/schemas/*.gschema.xml /tmp/vetcare-appdir/usr/share/glib-2.0/schemas/ 2>/dev/null || true
	@command -v glib-compile-schemas >/dev/null && glib-compile-schemas /tmp/vetcare-appdir/usr/share/glib-2.0/schemas || true
	@loaders="$$(pkg-config --variable=libdir gdk-pixbuf-2.0)/gdk-pixbuf-2.0/2.10.0/loaders"; \
		mkdir -p /tmp/vetcare-appdir/usr/lib/gdk-pixbuf-2.0/2.10.0/loaders; \
		cp -a "$$loaders"/. /tmp/vetcare-appdir/usr/lib/gdk-pixbuf-2.0/2.10.0/loaders/ 2>/dev/null || true; \
		rm -f /tmp/vetcare-appdir/usr/lib/gdk-pixbuf-2.0/2.10.0/loaders/loaders.cache
	cp -a /usr/share/icons/Adwaita /tmp/vetcare-appdir/usr/share/icons/ 2>/dev/null || true
	rm -f /tmp/vetcare-appdir/AppRun
	printf '%s\n' '#!/bin/sh' \
		'APPDIR="$$(dirname "$$(readlink -f "$$0")")"' \
		'export LD_LIBRARY_PATH="$$APPDIR/usr/lib$${LD_LIBRARY_PATH:+:$$LD_LIBRARY_PATH}"' \
		'export XDG_DATA_DIRS="$$APPDIR/usr/share$${XDG_DATA_DIRS:+:$$XDG_DATA_DIRS}"' \
		'export GSETTINGS_SCHEMA_DIR="$$APPDIR/usr/share/glib-2.0/schemas$${GSETTINGS_SCHEMA_DIR:+:$$GSETTINGS_SCHEMA_DIR}"' \
		'export GDK_PIXBUF_MODULEDIR="$$APPDIR/usr/lib/gdk-pixbuf-2.0/2.10.0/loaders"' \
		'exec "$$APPDIR/usr/bin/vetcare-linux" "$$@"' > /tmp/vetcare-appdir/AppRun
	chmod +x /tmp/vetcare-appdir/AppRun
	ARCH=x86_64 /tmp/vetcare-appimage-tools/appimagetool-x86_64.AppImage --appimage-extract-and-run /tmp/vetcare-appdir VetCare-x86_64.AppImage
	mv VetCare-x86_64.AppImage dist-release/
	ls -lh dist-release/VetCare-x86_64.AppImage

# Local release bundle: web zip + Linux binary + sync server + Android APK
# (debug-signed) into dist-release/ with SHA256SUMS. iOS/macOS/Windows
# artifacts come from the release workflow's native runners.
release-local: build ## build local release artifacts into dist-release/
	@mkdir -p dist-release
	cargo build --release -p vetcare-linux -p vetcare-sync
	cp target/release/vetcare-linux target/release/vetcare-sync dist-release/
	cd $(CLINIC)/dist && zip -qr $(abspath dist-release)/vetcare-web.zip .
	cp platforms/android/app/build/outputs/apk/debug/app-debug.apk dist-release/vetcare-android-debug.apk
	cd dist-release && sha256sum * > SHA256SUMS && ls -lh

# ---------- linting & formatting ----------

lint: lint-ts lint-rust ## every linter (TS, Rust)

lint-ts: ## oxlint (deny warnings) in platforms/web + knip (unused files/exports)
	pnpm -C $(CLINIC) lint:strict
	pnpm -C $(CLINIC) exec knip

typecheck: ## TypeScript typecheck of the clinic app (tsc --noEmit)
	pnpm -C $(CLINIC) typecheck

lint-rust: ## Rust crates (root workspace: core + server + linux): fmt --check + clippy -D warnings
	cargo fmt --all --check --manifest-path Cargo.toml
	cargo clippy --manifest-path Cargo.toml --workspace --all-targets -- -D warnings

fmt: fmt-rust ## format everything
fmt-rust: ## rustfmt the Rust crates (root workspace)
	cargo fmt --all --manifest-path Cargo.toml

# ---------- tests ----------

test: test-ts test-rust ## every test suite

# Screenshot baselines are pixel-exact against the dev machine's fonts, so
# they only pass where they were generated — keep them out of CI.
test-ts: ## vitest in platforms/web (unit + component; screenshots are local-only)
	pnpm -C $(CLINIC) test:ci

test-screenshots: ## visual baselines — dev machine only (pnpm test:screenshot:update to re-pin)
	pnpm -C $(CLINIC) test:screenshot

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

ci: lint-ts typecheck i18n-compile build test-ts lint-rust test-rust test-sync-e2e test-pages test-pwa ## every check the CI workflow runs, in sequence (CI runs them as parallel jobs: TS/Rust/Android plus a dedicated sync-e2e job for this target)
