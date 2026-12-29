#!/bin/bash
# Build a device, simulator or Mac application. No account or signing identity.
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH:/opt/homebrew/bin:/usr/local/bin"
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
cd "$root"
# Use the same increasing build number as Android. Check the project itself
# so a signed Xcode build cannot silently lag behind the unsigned candidate.
version="$(awk -F '"' '/^version = / { print $2; exit }' apps/local/Cargo.toml)"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
IFS=. read -r major minor patch <<< "$version"
build=$((major * 1000000 + minor * 1000 + patch))
if ! awk -v version="$version;" -v build="$build;" '
  $1 == "MARKETING_VERSION" { versions++; if ($3 != version) bad=1 }
  $1 == "CURRENT_PROJECT_VERSION" { builds++; if ($3 != build) bad=1 }
  END { exit (bad || versions != 4 || builds != 4) }
' "$here/CoGrowthLocal.xcodeproj/project.pbxproj"; then
  echo "Set both iOS and macOS Debug/Release versions to $version ($build) in Xcode." >&2
  exit 1
fi
echo "Co-Growth Local $version ($build)"
if [ "${1:-}" = check-version ]; then exit 0; fi
arch="$(uname -m)"
case "${1:-}" in
  ios)
    scheme=CoGrowth-iOS
    sdk=iphoneos
    destination="generic/platform=iOS"
    arch=arm64
    targets=(aarch64-apple-ios) ;;
  simulator)
    scheme=CoGrowth-iOS
    sdk=iphonesimulator
    destination="generic/platform=iOS Simulator"
    if [ "$arch" = arm64 ]; then targets=(aarch64-apple-ios-sim); else targets=(x86_64-apple-ios); fi ;;
  macos)
    scheme=CoGrowth-macOS
    sdk=macosx
    destination="generic/platform=macOS"
    arch="arm64 x86_64"
    targets=(aarch64-apple-darwin x86_64-apple-darwin) ;;
  *) echo "Usage: bash apps/native/apple/build.sh ios|simulator|macos|check-version" >&2; exit 2 ;;
esac
rustup target add "${targets[@]}"
if [ "$sdk" != macosx ]; then
  xcrun --sdk macosx swift "$here/package-ios-icons.swift" \
    "$root/apps/web/src/assets/co-growth-logo.png" "$here/iOS.xcassets"
fi
pnpm install --frozen-lockfile
pnpm build:core
pnpm --filter @co-growth/web build
out="$root/target/native/apple/$1"
mkdir -p "$out"
xcodebuild -project "$here/CoGrowthLocal.xcodeproj" -scheme "$scheme" \
  -configuration Release -sdk "$sdk" -destination "$destination" \
  -derivedDataPath "$out/derived" CONFIGURATION_BUILD_DIR="$out" \
  CG_PREPARED_WEB=1 ARCHS="$arch" ONLY_ACTIVE_ARCH=NO \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
app="$out/CoGrowthLocal.app"
if [ "$sdk" = macosx ]; then
  binary="$app/Contents/MacOS/CoGrowthLocal"
  plist="$app/Contents/Info.plist"
  test "$(plutil -extract DTPlatformName raw "$plist")" = macosx
  test -s "$app/Contents/Resources/CoGrowth.icns"
  test ! -f "$app/Contents/embedded.provisionprofile"
else
  binary="$app/CoGrowthLocal"
  plist="$app/Info.plist"
  # Apple silicon simulator and device builds are both arm64. Inspect the
  # packaged platform and resources before giving the archive its label.
  test "$(plutil -extract DTPlatformName raw "$plist")" = "$sdk"
  test -s "$app/Assets.car"
  test ! -f "$app/embedded.mobileprovision"
fi
test -s "$binary"
plutil -lint "$plist"
test "$(plutil -extract CFBundleShortVersionString raw "$plist")" = "$version"
test "$(plutil -extract CFBundleVersion raw "$plist")" = "$build"
xcrun lipo "$binary" -verify_arch $arch
archive="$out/Co-Growth-Local-$version-preview-$1-unsigned.zip"
ditto -c -k --keepParent "$app" "$archive"
shasum -a 256 "$archive"
