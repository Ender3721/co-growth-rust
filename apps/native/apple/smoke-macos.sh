#!/bin/bash
# No identity, signing account, test credentials or UI scripting permission.
# Only throwaway app copies are ad-hoc signed for launch. Check the archive
# first, then link a window-test host from the same Swift files and Rust lib.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
out="$root/target/native/apple/macos"
test -s "$out/CoGrowthLocal.app/Contents/MacOS/CoGrowthLocal"
test -s "$out/libco_growth_local.a"
work="$(mktemp -d "${TMPDIR:-/tmp}/cogrowth-mac.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
cd "$root"
# Run the native approval, link and revocation checks on a real Unix filesystem.
sdk="$(xcrun --sdk macosx --show-sdk-path)"
clang="$(xcrun --sdk macosx --find clang)"
SDKROOT="$sdk" CC="$clang" cargo test --locked -p co-growth-local --lib --features native -- \
  room::grant::selected:: native::mac_room_tests::
xcrun --sdk macosx swiftc -swift-version 5 "$here/Tests/RunningApplication.swift" -o "$work/running"
python3 -B "$here/mac-smoke.py" package "$work" "$out"
xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library -O -D CG_MAC_CHECK \
  -target "$(uname -m)-apple-macosx13.0" \
  -import-objc-header "$here/../include/co_growth.h" "$here"/Sources/*.swift "$here/Tests/MacWindowCheck.swift" \
  -L "$out" -lco_growth_local -framework Security -framework SystemConfiguration \
  -framework CoreFoundation -framework WebKit -liconv -lz -lc++ -o "$work/WindowCheck"
python3 -B "$here/mac-smoke.py" window "$work" "$out"
