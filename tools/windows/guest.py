"""Offline acceptance only. Run from a fresh Hyper-V candidate, never the user's profile."""
import ctypes as ct
from ctypes import wintypes as wt
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import traceback
import socket
import subprocess as sp
import sys
import time
import winreg as reg
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
if (not __debug__ or HERE.parent != Path("C:/CoGrowth")
        or not re.fullmatch(r"setup-[0-9a-f-]{36}", HERE.name)
        or reg.QueryValueEx(reg.OpenKey(reg.HKEY_LOCAL_MACHINE,
            r"HARDWARE\DESCRIPTION\System\BIOS"), "SystemProductName")[0] != "Virtual Machine"):
    raise SystemExit("Use a fresh, isolated Windows candidate")

os.chdir(HERE)
LOCAL = Path(os.environ["LOCALAPPDATA"])
HOME = LOCAL / "Programs/Co-Growth Local"
EXE = HOME / "Co-Growth.exe"
UNINSTALL = HOME / "Uninstall.exe"
STORE = LOCAL / "CoGrowthLocal"
LINK = Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs/Co-Growth 本地版.lnk"
ARP = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\CoGrowth.Local"
CAP = r"Software\CoGrowth\Local\Capabilities"
C = "Software\\Classes\\"
OTHER = "Example.Editor"
DOCS = {"cgraph": ("CGraph", "图文档", 32513), "cgraphx": ("CGraphX", "活图", 32514)}
PATHS = [HERE / "中文 路径" / ("课堂 记录." + ext) for ext in DOCS]
user = ct.windll.user32
kernel = ct.windll.kernel32


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def read(key, name=""):
    try:
        with reg.OpenKey(reg.HKEY_CURRENT_USER, key) as handle:
            return reg.QueryValueEx(handle, name)[0]
    except FileNotFoundError:
        return None


def command(file):
    key = C + "CoGrowth.Local." + DOCS[file.suffix[1:]][0] + r"\shell\open\command"
    value = read(key)
    assert value == f'"{EXE}" "%1"', value
    return value.replace("%1", str(file))


def snapshot(hwnd, target):
    rect = wt.RECT()
    time.sleep(.35)
    assert user.GetWindowRect(hwnd, ct.byref(rect))
    width, height = rect.right - rect.left, rect.bottom - rect.top
    ps = f"""
    Add-Type -AssemblyName System.Drawing
    Add-Type 'using System;using System.Runtime.InteropServices;public static class Capture {{
      [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr w,IntPtr dc,int flags);}}'
    $im=New-Object Drawing.Bitmap {width},{height}
    $g=[Drawing.Graphics]::FromImage($im)
    $dc=$g.GetHdc()
    if(![Capture]::PrintWindow([IntPtr]{hwnd},$dc,2)){{exit 2}}
    $g.ReleaseHdc($dc)
    $im.Save((Join-Path $pwd '{target}.png'),[Drawing.Imaging.ImageFormat]::Png)
    """
    sp.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", ps], check=True, timeout=25)


def wizard(path):
    app = sp.Popen([path])
    print("wizard started", flush=True)
    callback = ct.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)

    def find(parent, predicate):
        for _ in range(120):
            items = []

            @callback
            def visit(hwnd, unused):
                pid, text = wt.DWORD(), ct.create_unicode_buffer(2048)
                user.GetWindowThreadProcessId(hwnd, ct.byref(pid))
                if pid.value == app.pid:
                    user.SendMessageW(hwnd, 13, len(text), text)
                    if predicate(hwnd, text.value):
                        items.append(hwnd)
                return True

            user.EnumChildWindows(parent, visit, 0) if parent else user.EnumWindows(visit, 0)
            if items:
                return items[0]
            assert app.poll() is None, app.returncode
            time.sleep(.15)
        raise TimeoutError("Installer dialog")

    main = find(None, lambda hwnd, text: "Co-Growth" in text)
    user.ShowWindow(main, 5)  # PowerShell Direct runs on a non-interactive desktop.
    find(main, lambda hwnd, text: "仅为当前用户" in text)
    print("welcome", flush=True)
    snapshot(main, "welcome")
    user.PostMessageW(user.GetDlgItem(main, 1), 0xF5, 0, 0)
    check = find(main, lambda hwnd, text: "打开 Windows" in text)
    assert user.SendMessageW(check, 0xF0, 0, 0) == 0
    print("defaults", flush=True)
    snapshot(main, "defaults")
    user.PostMessageW(user.GetDlgItem(main, 1), 0xF5, 0, 0)
    assert app.wait(timeout=30) == 0


def verify(version, installed=True):
    assert read(ARP, "DisplayVersion") == (version if installed else None)
    assert read(r"Software\RegisteredApplications", "Co-Growth 本地版") == (CAP if installed else None)
    assert EXE.exists() == UNINSTALL.exists() == LINK.exists() == installed
    assert read(C + ".cgraph") == OTHER
    assert read(C + ".cgraphx") is None
    assert read(C + OTHER + r"\shell\open\command") == '"Example.exe" "%1"'
    assert read(C + r".cgraph\DefaultIcon") == "Example.exe,0"
    for ext, (suffix, label, icon) in DOCS.items():
        prog = "CoGrowth.Local." + suffix
        assert read(C + "." + ext + r"\OpenWithProgids", OTHER) == b"x"
        if installed:
            assert read(C + "." + ext + r"\OpenWithProgids", prog) in (b"", None)
        with reg.OpenKey(reg.HKEY_CURRENT_USER, C + "." + ext + r"\OpenWithProgids") as key:
            assert (prog in [reg.EnumValue(key, i)[0] for i in range(reg.QueryInfoKey(key)[1])]) == installed
        assert read(CAP + r"\FileAssociations", "." + ext) == (prog if installed else None)
        assert read(C + prog) == ("Co-Growth " + label if installed else None)
        assert read(C + prog + r"\DefaultIcon") == (f'"{EXE}",-{icon}' if installed else None)
        assert read(C + prog + r"\shell\open\command") == (f'"{EXE}" "%1"' if installed else None)
        choice = r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\." + ext + r"\UserChoice"
        assert read(choice, "ProgId") is None
        if installed:
            big, small = wt.HICON(), wt.HICON()
            assert ct.windll.shell32.ExtractIconExW(str(EXE), -icon, ct.byref(big), ct.byref(small), 1) == 2
            assert big.value and small.value
            user.DestroyIcon(big)
            user.DestroyIcon(small)
    with ZipFile(f"Co-Growth-Local-{version}-windows-x64.zip") as pack:
        for name in pack.namelist():
            file = HOME / Path(name).name
            assert file.read_bytes() == pack.read(name) if installed else not file.exists()
    if installed:
        assert read(ARP, "UninstallString") == f'"{UNINSTALL}"'
    print("verified", version, "installed" if installed else "removed", flush=True)


def editor(setup):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, WEBVIEW2_BROWSER_EXECUTABLE_FOLDER=str(HERE / "runtime"),
               CO_GROWTH_PORT="0", TEST_PY=sys.executable,
               WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={port}")
    app = sp.Popen(command(PATHS[0]), env=env, stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.PIPE,
                   creationflags=sp.CREATE_NO_WINDOW)
    try:
        for _ in range(350):
            assert app.poll() is None
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.15):
                    mode = "webview"
                    break
            except OSError:
                time.sleep(.08)
        else:
            raise TimeoutError("No editor")
        print("editor", mode, flush=True)
        assert sp.run([setup, "/S"], timeout=22).returncode == 2
        sp.run(["C:/CoGrowth/kit/node/node.exe", "editor.cjs", mode, str(port), *PATHS],
               env=env, stdin=sp.DEVNULL, check=True, timeout=125, stdout=sys.stdout, stderr=sys.stderr)
        assert app.poll() is None
        for path, label in zip(PATHS, ("图文档", "活图")):
            with ZipFile(path) as pack:
                assert "已修改 · " + label in pack.read("graph.txt").decode()
        return mode
    finally:
        if app.poll() is None:
            app.terminate()
        app.wait(timeout=10)


def main():
    spec = json.loads((HERE / "candidate.json").read_text("utf-8-sig"))
    for name, expected in spec["files"].items():
        assert digest(Path(name)) == expected, name
    session = wt.DWORD()
    assert kernel.ProcessIdToSessionId(os.getpid(), ct.byref(session)) and session.value > 0
    assert not HOME.exists() and not STORE.exists() and not LINK.exists() and not read(ARP, "DisplayName")
    assert not os.environ.get("CO_GROWTH_DATA")
    PATHS[0].parent.mkdir()
    for ext, path in zip(DOCS, PATHS):
        shutil.copyfile("mentoring.zh-CN." + ext, path)
        assert read(C + "." + ext) is None
        with reg.CreateKey(reg.HKEY_CURRENT_USER, C + "." + ext + r"\OpenWithProgids") as key:
            reg.SetValueEx(key, OTHER, 0, reg.REG_BINARY, b"x")
    for key, value in ((".cgraph", OTHER), (r".cgraph\DefaultIcon", "Example.exe,0"),
                       (OTHER + r"\shell\open\command", '"Example.exe" "%1"')):
        reg.SetValue(reg.HKEY_CURRENT_USER, C + key, reg.REG_SZ, value)
    previous, version = spec["versions"]
    old, setup = [HERE / f"Co-Growth-Local-{v}-windows-x64-installer.exe" for v in spec["versions"]]
    sp.run([old, "/S"], check=True, timeout=35)
    verify(previous)
    STORE.mkdir(exist_ok=True)
    marker = STORE / "保留资料.txt"
    marker.write_bytes(b"keep")
    personal = HOME / "我的 作品.cgraph"
    shutil.copyfile(PATHS[0], personal)
    original = digest(personal)
    wizard(setup)
    verify(version)
    assert sp.run([old, "/S"], timeout=30).returncode == 2
    sp.run([setup, "/S"], check=True, timeout=35)
    verify(version)
    mode = editor(setup)
    library = list(STORE.rglob("*.sqlite3"))
    assert library, "No library"
    protected = {path: digest(path) for path in [*library, *PATHS]}
    assert marker.read_bytes() == b"keep" and digest(personal) == original
    sp.run([UNINSTALL, "/S"], check=True, timeout=35)
    for _ in range(100):
        if not UNINSTALL.exists() and not read(ARP, "DisplayVersion"):
            break
        time.sleep(.15)
    verify(version, False)
    assert marker.read_bytes() == b"keep" and digest(personal) == original
    assert all(digest(p) == value for p, value in protected.items())
    for name, expected in spec["files"].items():
        assert digest(Path(name)) == expected, name
    images = {p.name: digest(p) for p in HERE.glob("*.png")}
    result = dict(candidate=spec, mode=mode, screenshots=images, libraries=len(library),
                  passed=True, session=session.value, build=sys.getwindowsversion().build)
    (HERE / "receipt.json").write_text(json.dumps(result, indent=2), "utf8")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--open"]:
        file = Path(sys.argv[2])
        assert file in PATHS
        # Use the registered Shell verb explicitly without changing the user's defaults.
        class Execute(ct.Structure):
            _fields_ = [("size", wt.DWORD), ("flags", wt.DWORD), ("hwnd", wt.HWND),
                        ("verb", wt.LPCWSTR), ("file", wt.LPCWSTR), ("args", wt.LPCWSTR),
                        ("cwd", wt.LPCWSTR), ("show", ct.c_int), ("instance", wt.HANDLE),
                        ("item", wt.LPVOID), ("prog", wt.LPCWSTR), ("key", wt.HANDLE),
                        ("hotkey", wt.DWORD), ("icon", wt.HANDLE), ("process", wt.HANDLE)]
        info = Execute(size=ct.sizeof(Execute), flags=0x541, verb="open", file=str(file),
                       show=1, prog="CoGrowth.Local." + DOCS[file.suffix[1:]][0])
        assert ct.windll.shell32.ShellExecuteExW(ct.byref(info)) and info.process
        handle = wt.HANDLE(info.process)
        status = wt.DWORD()
        assert kernel.WaitForSingleObject(handle, 10000) == 0
        assert kernel.GetExitCodeProcess(handle, ct.byref(status)) and status.value == 0
        kernel.CloseHandle(handle)
    else:
        with (HERE / "guest.log").open("w", encoding="utf8", buffering=1) as log:
            sys.stdout = sys.stderr = log
            try:
                main()
            except Exception:
                traceback.print_exc()
                (HERE / "failed.txt").write_text("See guest.log")
                raise SystemExit(1)
