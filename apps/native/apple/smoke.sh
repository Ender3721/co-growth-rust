#!/bin/bash
# Run only on a newly created simulator. No existing simulator, user library,
# signing identity or real account is selected by this script.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(cd "$here/../../.." && pwd)/target/native/apple/simulator"
app="$out/CoGrowthLocal.app"
test -s "$app/CoGrowthLocal"
bundle=cn.cogrowth.local
selection="$(xcrun simctl list -j | python3 -c '
import sys,json
info=json.load(sys.stdin)
runtimes=[r for r in info["runtimes"] if r["isAvailable"] and r["name"].startswith("iOS ")]
if not runtimes: raise SystemExit("Install an iOS simulator runtime first")
runtime=max(runtimes,key=lambda r:tuple(map(int,r["version"].split("."))))
types=runtime.get("supportedDeviceTypes") or info["devicetypes"]
phones=[d for d in types if d["name"].startswith("iPhone ")]
if not phones: raise SystemExit("No iPhone simulator type available")
phone=next((d for d in phones if d["name"]=="iPhone 16"),phones[0])
print(phone["identifier"],runtime["identifier"])
')"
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
home="$(xcrun simctl get_app_container "$device" "$bundle" data)"
library="$home/Library/Application Support/$bundle/CoGrowthLocal"
initial=""
for pass in initial reopen; do
  xcrun simctl launch "$device" "$bundle" -AppleLanguages '(en)' -AppleLocale en_US
  id="$(python3 - "$library" <<'PY'
import http.client, sqlite3, sys, time
from pathlib import Path
folder=Path(sys.argv[1])
for trial in range(90):
    try:
        port=int((folder/"webview.port").read_text())
        assert 1023<port<65536
        # The iOS simulator and Mac share loopback. Never request, print or
        # read the application launch key. The private API must reject us.
        conn=http.client.HTTPConnection("127.0.0.1",port,timeout=2)
        conn.request("GET","/")
        page=conn.getresponse()
        assert page.status==200 and b'id="root"' in page.read()
        conn.request("GET","/api/session")
        assert conn.getresponse().status in (401,403)
        conn.close()
        with sqlite3.connect((folder/"library.sqlite3").as_uri()+"?mode=ro",uri=True) as db:
            row=db.execute("SELECT id FROM objects WHERE kind=? AND space=?",("canvas","personal")).fetchone()
            assert row
            print(row[0])
            break
    except (OSError,ValueError,AssertionError,sqlite3.Error,http.client.HTTPException):
        time.sleep(1)
else: raise SystemExit("Local service, authorization or private library check failed")
PY
)"
  test -n "$id"
  if [ -n "$initial" ]; then test "$initial" = "$id"; fi
  initial="$id"
  # Allow the embedded WebKit client to finish rendering before the capture.
  sleep 4
  xcrun simctl io "$device" screenshot "$out/$pass.png"
  xcrun simctl terminate "$device" "$bundle"
done
echo "Local service and guest library reopened. Inspect initial.png and reopen.png for WebKit rendering."
