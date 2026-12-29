"""macOS integration checks for an unsigned Co-Growth archive on an Apple runner."""
import hashlib
import http.client
import json
from pathlib import Path
import plistlib
import runpy
import shutil
import sqlite3
import subprocess
import sys
import time
from uuid import uuid4


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
BUNDLE = "cn.cogrowth.local"
EXE = Path("Contents/MacOS/CoGrowthLocal")
# The guest DB, preview schema and anonymous loopback check are shared.
ios = runpy.run_path(str(HERE / "ios-smoke.py"))


def run(*args):
    return subprocess.run([str(x) for x in args], check=True, stdout=subprocess.PIPE,
                          text=True, timeout=60).stdout.strip()


def require(value, message):
    if not value:
        raise RuntimeError(message)


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as data:
        for block in iter(lambda: data.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def verify(app):
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    require(info["CFBundleIdentifier"] == BUNDLE, "Unexpected bundle")
    require(info["DTPlatformName"] == "macosx", "Not a Mac app")
    require((app / "Contents/Resources/CoGrowth.icns").read_bytes().startswith(b"icns"), "Missing Mac icon")
    types = {item["UTTypeIdentifier"]: item for item in info["UTExportedTypeDeclarations"]}
    document_types = {kind for item in info["CFBundleDocumentTypes"] for kind in item["LSItemContentTypes"]}
    for ext in ("cgraph", "cgraphx"):
        kind = "cn.cogrowth." + ext
        require(kind in document_types and ext in types[kind]["UTTypeTagSpecification"]["public.filename-extension"],
                "Missing graph document type")
    run("xcrun", "lipo", app / EXE, "-verify_arch", "arm64", "x86_64")
    return info["CFBundleShortVersionString"]


def until(description, test, seconds=65):
    last = "not ready"
    for _ in range(seconds * 2):
        try:
            result = test()
            if result:
                return result
        except (OSError, ValueError, sqlite3.Error, http.client.HTTPException) as exc:
            last = str(exc) if type(exc) is ValueError else type(exc).__name__
        time.sleep(0.5)
    raise RuntimeError(description + " failed (" + last + ")")


class DisposableApp:
    def __init__(self, work, out, phase, archive):
        self.control = work / "running"
        self.identifier = BUNDLE + ".verify.p" + uuid4().hex
        home = Path.home() / "Library/Containers" / self.identifier
        require(not home.exists() and not home.is_symlink(), "Test container must be new")
        self.library = home / "Data/Library/Application Support" / self.identifier / "CoGrowthLocal"
        directory = work / phase
        directory.mkdir()
        self.app = directory / "CoGrowthLocal.app"
        run("ditto", "-x", "-k", archive, directory)
        verify(self.app)
        require(digest(self.app / EXE) == digest(out / "CoGrowthLocal.app" / EXE), "Wrong app in archive")
        if phase == "window":
            shutil.copy2(work / "WindowCheck", self.app / EXE)
        run("plutil", "-replace", "CFBundleIdentifier", "-string", self.identifier,
            self.app / "Contents/Info.plist")
        # A fresh bundle id gives this smoke copy its own app sandbox. No
        # developer certificate, profile, keychain item or user data is used.
        run("codesign", "--force", "--sign", "-", "--timestamp=none", "--options", "runtime",
            "--entitlements", HERE / "Local.entitlements", self.app)
        run("codesign", "--verify", "--strict", self.app)
        self.fixtures = []
        for name in ("mentoring.zh-CN.cgraph", "signal-flow.en.cgraphx"):
            copy = directory / name
            copy.write_bytes((ROOT / "examples" / name).read_bytes())
            copy.chmod(0o400)
            self.fixtures.append(copy)

    def diagnostics(self):
        # Only fixed milestones in this randomly named, disposable container.
        # Do not include private URLs, PID, filenames from Finder or log data.
        container = Path.home() / "Library/Containers" / self.identifier
        try:
            running = bool(self.state())
        except (OSError, subprocess.SubprocessError):
            running = None
        def present(path):
            try:
                return path.stat().st_size >= 0
            except FileNotFoundError:
                return False
            except OSError:
                return None
        return {"running": running, "sandbox": present(container),
                "library": present(self.library), "port": present(self.library / "webview.port"),
                "store": present(self.library / "library.sqlite3"),
                "catalog": present(self.library / "cgraph-files.sqlite3"),
                "documentFolder": present(self.library / "documents")}

    def state(self, action="pid"):
        return run(self.control, action, self.identifier, self.app)

    def launch(self, *files):
        run("open", "-n", "-a", self.app, *files)
        return until("macOS launch", self.state, seconds=25)

    def close(self):
        # Issue one ordinary Quit, never a repeated request that could mask a
        # delivery race. The force-quit path is for failed-test cleanup only.
        status = self.state("quit")
        require(status in ("requested", "refused"), "App stopped before Quit")
        until(f"Quit with saved data ({status})", lambda: not self.state(), seconds=20)

    def receipt(self, sample, count=1):
        row = ios["check"](self.library, sample, "import")
        copies = ios["query"](self.library / "cgraph-files.sqlite3",
                              "SELECT count(DISTINCT d.path) FROM documents d JOIN previews p "
                              "ON p.file_id=d.id AND p.file_revision=d.revision WHERE d.revision=? AND d.nodes>0",
                              (digest(sample),))
        return row if copies and copies[0] >= count else None

    def package(self):
        first, second = self.fixtures
        pid = self.launch(first)
        # On a clean machine the first app container and WebKit process are
        # created on demand. A process that disappeared is never a success.
        guest = until("cold Finder open", lambda: self.receipt(first), seconds=100)
        require(self.state() == pid, "Cold launch lost the original process")
        run("open", "-a", self.app, second)
        require(until("warm Finder open", lambda: self.receipt(second)) == guest, "Guest changed on open")
        require(self.state() == pid, "Second document started a separate process")
        self.close()
        self.launch(first)
        require(until("fresh copy after relaunch", lambda: self.receipt(first, 2)) == guest,
                "Relaunch lost the guest library")
        self.close()
        for file in self.fixtures:
            require(digest(file) == digest(ROOT / "examples" / file.name), "Finder source changed")
        return {"coldOpen": True, "warmOpen": True, "sameProcess": True, "relaunch": True,
                "guestPreserved": True, "originalsUnchanged": True, "anonymousAccessRejected": True}

    def windows(self, evidence):
        self.launch(self.fixtures[0])
        output = self.library / "window-check"
        until("window UI report", lambda: (output / "status.txt").is_file() or not self.state(), seconds=95)
        status = (output / "status.txt").read_text() if (output / "status.txt").is_file() else "no-report"
        captured = set()
        for name in ("document", "overview", "unsaved", "reopened", "problem"):
            shot = output / (name + ".png")
            if shot.is_file() and not shot.is_symlink() and shot.read_bytes().startswith(b"\x89PNG"):
                shutil.copyfile(shot, evidence / shot.name)
                captured.add(name)
        require(status == "passed", "Mac UI check failed at " + status[:64])
        require({"document", "overview", "unsaved", "reopened"} <= captured,
                "Missing WebKit evidence")
        self.close()
        require(digest(self.fixtures[0]) == digest(ROOT / "examples" / self.fixtures[0].name),
                "The original was changed")
        return {"separateWindowTestHost": True, "titleOverlay": True,
                "cancelClose": True, "save": True, "closeAndReopen": True}


def main(phase, work, out):
    require(phase in ("package", "window") and work.name.startswith("cogrowth-mac."), "Unexpected check")
    version = verify(out / "CoGrowthLocal.app")
    archive = out / ("Co-Growth-Local-" + version + "-preview-macos-unsigned.zip")
    fingerprint = digest(archive)
    evidence = out / "smoke"
    evidence.mkdir(exist_ok=True)
    report = evidence / "report.json"
    if phase == "package":
        require(not evidence.is_symlink(), "Unexpected evidence path")
        for name in ("document.png", "overview.png", "unsaved.png", "reopened.png", "problem.png", "report.json"):
            (evidence / name).unlink(missing_ok=True)
    data = {"version": version, "sha256": fingerprint, "platform": "macosx", "result": "incomplete"}
    if phase == "window":
        data = json.loads(report.read_text())
        require(data["sha256"] == fingerprint and data.get("package"), "Archive changed during validation")
    session = DisposableApp(work, out, phase, archive)
    try:
        if phase == "package":
            data["package"] = session.package()
        else:
            data["window"] = session.windows(evidence)
            data["result"] = "passed"
        require(digest(archive) == fingerprint, "The unsigned archive changed")
        print("Mac", phase, "checks passed")
    except Exception:
        data["diagnostics"] = session.diagnostics()
        print("Mac", phase, "milestones", json.dumps(data["diagnostics"]), flush=True)
        raise
    finally:
        session.state("cleanup")
        report.write_text(json.dumps(data, indent=2) + "\n")


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]).resolve(strict=True), Path(sys.argv[3]).resolve(strict=True))
