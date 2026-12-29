#!/bin/bash
# Invoked by both Xcode targets. Xcode chooses the actual slice(s) to link.
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH:/opt/homebrew/bin:/usr/local/bin"
root="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$root"
if [ "${CG_PREPARED_WEB:-0}" != 1 ]; then
  pnpm build:core
  pnpm --filter @co-growth/web build
fi
test -s apps/web/dist/index.html
archives=()
for arch in $ARCHS; do
  case "$PLATFORM_NAME:$arch" in
    iphoneos:arm64) target=aarch64-apple-ios ;;
    iphonesimulator:arm64) target=aarch64-apple-ios-sim ;;
    iphonesimulator:x86_64) target=x86_64-apple-ios ;;
    macosx:arm64) target=aarch64-apple-darwin ;;
    macosx:x86_64) target=x86_64-apple-darwin ;;
    *) echo "Unsupported platform or architecture: $PLATFORM_NAME/$arch" >&2; exit 1 ;;
  esac
  (
    if [ "$PLATFORM_NAME" = macosx ]; then
      # Xcode puts its bare cc on PATH. Give cc-rs the complete compiler
      # path so it adds -isysroot when compiling bundled SQLite for each CPU.
      sdk="${SDKROOT:-$(xcrun --sdk macosx --show-sdk-path)}"
      clang="$(xcrun --sdk macosx --find clang)"
      test -f "$sdk/usr/include/stdio.h"
      export SDKROOT="$sdk"
      export "CC_${target//-/_}=$clang"
    else
      # A device/simulator SDK must not be inherited by host build scripts.
      unset SDKROOT
    fi
    cargo rustc --locked --release --target "$target" -p co-growth-local \
      --features native --lib --crate-type staticlib
  )
  archives+=("${CARGO_TARGET_DIR:-$root/target}/$target/release/libco_growth_local.a")
done
xcrun lipo -create "${archives[@]}" -output "$BUILT_PRODUCTS_DIR/libco_growth_local.a"
xcrun lipo -info "$BUILT_PRODUCTS_DIR/libco_growth_local.a"
