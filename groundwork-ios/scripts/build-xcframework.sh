#!/usr/bin/env bash
# Builds VetCareFFI.xcframework (iOS device+simulator, macOS) from
# core/vetcare-ffi into groundwork-ios/apple-shared/Frameworks, and refreshes
# the generated UniFFI Swift bindings in apple-shared.
# Usage: build-xcframework.sh [ios-only|macos-only|all]
set -euo pipefail

FLAVOR="${1:-all}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

build_lib() {
  local target="$1"
  cargo build -p vetcare-ffi --release --target "$target"
  echo "$ROOT/target/$target/release/libvetcare_ffi.a"
}

prepare_swift_bindings() {
  # UniFFI Swift bindings + FFI header/modulemap from the macOS library;
  # the generated Swift file lands in apple-shared (single copy).
  local maclib="$1"
  local outdir="$2"
  rm -rf "$outdir"
  mkdir -p "$outdir"
  cargo run -q -p vetcare-ffi --bin uniffi-bindgen -- generate \
    --library "$maclib" --language swift --out-dir "$outdir" --no-format
  mkdir -p groundwork-ios/apple-shared/Sources/VetCareAppleKit/Generated
  cp "$outdir/vetcare_ffi.swift" groundwork-ios/apple-shared/Sources/VetCareAppleKit/Generated/vetcare_ffi.swift
  # xcodebuild only honors a modulemap literally named module.modulemap.
  cp "$outdir/vetcare_ffiFFI.modulemap" "$outdir/module.modulemap"
}

LIBS=()
BINDTMP=""

if [ "$FLAVOR" = "ios-only" ] || [ "$FLAVOR" = "all" ]; then
  IOS_DEV="$(build_lib aarch64-apple-ios)"
  IOS_SIM_ARM="$(build_lib aarch64-apple-ios-sim)"
  IOS_SIM_X86="$(build_lib x86_64-apple-ios)"
  mkdir -p /tmp/vetcare-ios-sim
  lipo -create "$IOS_SIM_ARM" "$IOS_SIM_X86" -output /tmp/vetcare-ios-sim/libvetcare_ffi.a
  LIBS+=("$IOS_DEV" /tmp/vetcare-ios-sim/libvetcare_ffi.a)
  BINDTMP="$(build_lib aarch64-apple-darwin)"
fi

if [ "$FLAVOR" = "macos-only" ] || [ "$FLAVOR" = "all" ]; then
  MAC_ARM="$(build_lib aarch64-apple-darwin)"
  MAC_X86="$(build_lib x86_64-apple-darwin)"
  mkdir -p /tmp/vetcare-mac
  lipo -create "$MAC_ARM" "$MAC_X86" -output /tmp/vetcare-mac/libvetcare_ffi.a
  LIBS+=(/tmp/vetcare-mac/libvetcare_ffi.a)
  BINDTMP="$MAC_ARM"
fi

# Swift bindings are generated from a macOS library in every flavor:
# ios-only builds one above just for bindgen; macos flavors reuse theirs.
prepare_swift_bindings "$BINDTMP" /tmp/vetcare-swiftgen

OUT="groundwork-ios/apple-shared/Frameworks/VetCareFFI.xcframework"
rm -rf "$OUT"
mkdir -p groundwork-ios/apple-shared/Frameworks
ARGS=()
for lib in "${LIBS[@]}"; do
  ARGS+=(-library "$lib" -headers /tmp/vetcare-swiftgen)
done
xcodebuild -create-xcframework "${ARGS[@]}" -output "$OUT"
echo "built $OUT (${FLAVOR})"
