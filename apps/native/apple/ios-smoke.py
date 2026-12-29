"""Checks for a newly created iOS Simulator. No access to the launch token."""
import hashlib
import http.client
import json
from pathlib import Path
import re
import sqlite3
import sys
import time
from uuid import UUID, uuid4


def version(value):
    return tuple(int(part) for part in re.findall(r"\d+", value)[:2])


def simulator(info, sdk):
    # Runners can have two Xcode generations side by side. Prefer a runtime
    # from the active SDK, not the newest runtime installed on the machine.
    active = version(sdk)
    runtimes = [item for item in info["runtimes"] if item.get("isAvailable")
                and item["name"].startswith("iOS ") and version(item["version"]) >= (16, 0)]
    if not runtimes:
        raise SystemExit("Install a compatible iOS Simulator runtime first")
    runtime = max(runtimes, key=lambda item: (
        version(item["version"]) == active,
        version(item["version"])[0] == active[0],
        version(item["version"]) <= active,
        version(item["version"])))
    devices = {item["identifier"]: item for item in info["devicetypes"]}
    available = runtime.get("supportedDeviceTypes") or list(devices)
    candidates = []
    for value in available:
        item = value if isinstance(value, dict) else devices.get(value, {})
        device = devices.get(item.get("identifier"), item)
        if not device.get("name", "").startswith("iPhone "):
            continue
        if not (version(device.get("minRuntimeVersionString", "0.0"))
                <= version(runtime["version"]) <= version(device.get("maxRuntimeVersionString", "65535.0"))):
            continue
        candidates.append(device)
    if not candidates:
        raise SystemExit("No iPhone type compatible with the selected iOS runtime")
    phone = next((item for item in candidates if item["name"] == "iPhone 16"), candidates[0])
    return phone["identifier"], runtime["identifier"]


def library(home, device):
    home = Path(home).resolve(strict=True)
    if str(UUID(device)) not in [part.lower() for part in home.parts] or "CoreSimulator" not in home.parts:
        raise SystemExit("Expected the fresh simulator's data container")
    directory = home / "Library/Application Support/cn.cogrowth.local/CoGrowthLocal"
    if not directory.resolve().is_relative_to(home):
        raise SystemExit("Unexpected local library location")
    return directory


def stage(folder, sample):
    # Prepare the same private, single-use handoff left by cg_local_offer.
    # Only the web editor can parse this file and register it in the catalogue.
    # This does not simulate interacting with an external Files provider.
    folder = folder.resolve(strict=True)
    target = folder / "documents" / str(uuid4())
    inbox = folder / "cgraph-inbox"
    if target.parent.is_symlink() or inbox.is_symlink():
        raise SystemExit("Unexpected symlink in the test library")
    target.mkdir(parents=True, exist_ok=False)
    inbox.mkdir(exist_ok=True)
    copy = target / sample.name
    copy.write_bytes(sample.read_bytes())
    (inbox / (str(uuid4()) + ".open")).write_text(str(copy), encoding="utf-8")


def query(path, sql, parameters=()):
    connection = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=1)
    try:
        return connection.execute(sql, parameters).fetchone()
    finally:
        connection.close()


def check(folder, sample, phase):
    port = int((folder / "webview.port").read_text())
    if not 1023 < port < 65536:
        raise ValueError("Invalid port")
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request("GET", "/")
        page = conn.getresponse()
        if page.status != 200 or b'id="root"' not in page.read():
            raise ValueError("No local web entry")
        conn.request("GET", "/api/session")
        if conn.getresponse().status != 403:
            raise ValueError("Anonymous request was not rejected")
    finally:
        conn.close()
    row = query(folder / "library.sqlite3",
                "SELECT id FROM objects WHERE kind='canvas' AND space='personal' ORDER BY created LIMIT 1")
    if not row:
        raise ValueError("No guest canvas")
    # A previous preview alone cannot prove that WebKit launched this time.
    # Keep verifying the original and require a second, distinct import after restart.
    samples = [] if phase == "initial" else [sample]
    if phase == "reopen":
        samples.append(sample.with_name("mentoring.zh-CN.cgraph"))
    for fixture in samples:
        digest = hashlib.sha256(fixture.read_bytes()).hexdigest()
        opened = query(folder / "cgraph-files.sqlite3",
                       "SELECT d.path FROM documents d JOIN previews p ON p.file_id=d.id "
                       "AND p.file_revision=d.revision WHERE d.revision=? AND d.nodes>0",
                       (digest,))
        if not opened:
            raise ValueError("WebKit has not registered " + fixture.name)
        file = Path(opened[0]).resolve(strict=True)
        if not file.is_relative_to(folder.resolve() / "documents") or file.read_bytes() != fixture.read_bytes():
            raise ValueError("Local graph copy changed")
    return row[0]


def main():
    command = sys.argv[1]
    if command == "select":
        print(*simulator(json.load(sys.stdin), sys.argv[2]))
        return
    folder = library(sys.argv[2], sys.argv[3])
    sample = Path(__file__).resolve().parents[3] / "examples/rain-garden.en.cgraph"
    if command in ("stage", "stage-reopen"):
        stage(folder, sample if command == "stage" else sample.with_name("mentoring.zh-CN.cgraph"))
        return
    if command not in ("initial", "import", "reopen"):
        raise SystemExit("Unknown iOS check")
    last = "Timed out"
    for _ in range(60):
        try:
            print(check(folder, sample, command))
            return
        except (OSError, ValueError, sqlite3.Error, http.client.HTTPException) as problem:
            last = str(problem) if type(problem) is ValueError else type(problem).__name__
            time.sleep(1)
    raise SystemExit(f"{command} check failed: {last}")


if __name__ == "__main__":
    main()
