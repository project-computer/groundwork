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

make_xcframework() {
  local out="$1"; shift
  local harness="$1"; shift
  rm -rf "$harness" "$out"
  mkdir -p "$harness"
  cp core/vetcare-ffi/include/vetcare_ffi.h "$harness/module.h"
  cat > "$harness/module.modulemap" <<'EOF'
module VetCareFFI {
  header "module.h"
  export *
}
EOF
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
  make_xcframework platforms/ios/Frameworks/VetCareFFI.xcframework /tmp/vetcare-ios-harness \
    "$IOS_DEV" /tmp/vetcare-ios-sim/libvetcare_ffi.a
  echo "built platforms/ios/Frameworks/VetCareFFI.xcframework"
fi

if [ "$FLAVOR" = "macos-only" ] || [ "$FLAVOR" = "all" ]; then
  MAC_ARM="$(build_lib aarch64-apple-darwin)"
  MAC_X86="$(build_lib x86_64-apple-darwin)"
  mkdir -p /tmp/vetcare-mac
  lipo -create "$MAC_ARM" "$MAC_X86" -output /tmp/vetcare-mac/libvetcare_ffi.a
  mkdir -p platforms/macos/Frameworks
  make_xcframework platforms/macos/Frameworks/VetCareFFI.xcframework /tmp/vetcare-mac-harness \
    /tmp/vetcare-mac/libvetcare_ffi.a
  echo "built platforms/macos/Frameworks/VetCareFFI.xcframework"
fi
