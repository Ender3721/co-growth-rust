#!/bin/bash
# Run only on a newly created simulator. No existing simulator, user library,
# signing identity or real account is selected by this script.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(cd "$here/../../.." && pwd)/target/native/apple/simulator"
app="$out/CoGrowthLocal.app"
test -s "$app/CoGrowthLocal"
bundle=cn.cogrowth.local
sdk="$(xcrun --sdk iphonesimulator --show-sdk-version)"
selection="$(xcrun simctl list -j | python3 "$here/ios-smoke.py" select "$sdk")"
read -r phone runtime <<< "$selection"
device="$(xcrun simctl create "CoGrowth-Local-$$" "$phone" "$runtime")"
[[ "$device" =~ ^[0-9A-Fa-f-]{36}$ ]]
cleanup() {
  xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
  xcrun simctl delete "$device"
}
trap cleanup EXIT
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
initial=""
for pass in initial import reopen; do
  xcrun simctl launch "$device" "$bundle" -AppleLanguages '(en)' -AppleLocale en_US
  home="$(xcrun simctl get_app_container "$device" "$bundle" data)"
  id="$(python3 "$here/ios-smoke.py" "$pass" "$home" "$device")"
  test -n "$id"
  if [ -n "$initial" ]; then test "$initial" = "$id"; fi
  initial="$id"
  # Capture the browser UI as well as the machine-checkable receipt.
  sleep 4
  xcrun simctl io "$device" screenshot "$out/$pass.png"
  xcrun simctl terminate "$device" "$bundle"
  if [ "$pass" = initial ]; then
    python3 "$here/ios-smoke.py" stage "$home" "$device"
  elif [ "$pass" = import ]; then
    python3 "$here/ios-smoke.py" stage-reopen "$home" "$device"
  fi
done
echo "WebKit imported distinct graphs before and after reopening the same guest library. Inspect initial.png, import.png and reopen.png."
