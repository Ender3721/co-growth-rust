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
  # Avoid leaking Xcode's simulator/device sysroot into host build scripts.
  (
    unset SDKROOT
    cargo rustc --locked --release --target "$target" -p co-growth-local \
      --features native --lib --crate-type staticlib
  )
  archives+=("${CARGO_TARGET_DIR:-$root/target}/$target/release/libco_growth_local.a")
done
xcrun lipo -create "${archives[@]}" -output "$BUILT_PRODUCTS_DIR/libco_growth_local.a"
xcrun lipo -info "$BUILT_PRODUCTS_DIR/libco_growth_local.a"
