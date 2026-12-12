#!/usr/bin/env bash
# Builds VetCareFFI.xcframework (iOS device+simulator, macOS) from
# core/vetcare-ffi and installs it where XcodeGen expects it.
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
  # the generated Swift file is copied into both apps' Sources.
  local maclib="$1"
  local outdir="$2"
  rm -rf "$outdir"
  mkdir -p "$outdir"
  cargo run -q -p vetcare-ffi --bin uniffi-bindgen -- generate \
    --library "$maclib" --language swift --out-dir "$outdir" --no-format
  mkdir -p platforms/ios/Sources/Core/Generated platforms/macos/Sources/Core/Generated
  cp "$outdir/vetcare_ffi.swift" platforms/ios/Sources/Core/Generated/vetcare_ffi.swift
  cp "$outdir/vetcare_ffi.swift" platforms/macos/Sources/Core/Generated/vetcare_ffi.swift
  # xcodebuild only honors a modulemap literally named module.modulemap.
  cp "$outdir/vetcare_ffiFFI.modulemap" "$outdir/module.modulemap"
}

make_xcframework() {
  local out="$1"; shift
  local harness="$1"; shift
  rm -rf "$out"
  # $harness already holds the UniFFI-generated header + modulemap.
  local args=()
  for lib in "$@"; do
    args+=(-library "$lib" -headers "$harness")
  done
  xcodebuild -create-xcframework "${args[@]}" -output "$out"
}

if [ "$FLAVOR" = "ios-only" ] || [ "$FLAVOR" = "all" ]; then
  IOS_DEV="$(build_lib aarch64-apple-ios)"
  IOS_SIM_ARM="$(build_lib aarch64-apple-ios-sim)"
  IOS_SIM_X86="$(build_lib x86_64-apple-ios)"
  mkdir -p /tmp/vetcare-ios-sim
  lipo -create "$IOS_SIM_ARM" "$IOS_SIM_X86" -output /tmp/vetcare-ios-sim/libvetcare_ffi.a
  mkdir -p platforms/ios/Frameworks
  MAC_TMP="$(build_lib aarch64-apple-darwin)"
  prepare_swift_bindings "$MAC_TMP" /tmp/vetcare-swiftgen
  make_xcframework platforms/ios/Frameworks/VetCareFFI.xcframework /tmp/vetcare-swiftgen \
    "$IOS_DEV" /tmp/vetcare-ios-sim/libvetcare_ffi.a
  echo "built platforms/ios/Frameworks/VetCareFFI.xcframework"
fi

if [ "$FLAVOR" = "macos-only" ] || [ "$FLAVOR" = "all" ]; then
  MAC_ARM="$(build_lib aarch64-apple-darwin)"
  MAC_X86="$(build_lib x86_64-apple-darwin)"
  mkdir -p /tmp/vetcare-mac
  lipo -create "$MAC_ARM" "$MAC_X86" -output /tmp/vetcare-mac/libvetcare_ffi.a
  mkdir -p platforms/macos/Frameworks
  prepare_swift_bindings "$MAC_ARM" /tmp/vetcare-swiftgen
  make_xcframework platforms/macos/Frameworks/VetCareFFI.xcframework /tmp/vetcare-swiftgen \
    /tmp/vetcare-mac/libvetcare_ffi.a
  echo "built platforms/macos/Frameworks/VetCareFFI.xcframework"
fi
