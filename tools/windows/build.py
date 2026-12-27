"""Build a per-user setup from an accepted portable ZIP. No network or app launch."""
import argparse
import ctypes as ct
from ctypes import wintypes as wt
import hashlib
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
NSIS = "ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8"
FILES = ("Co-Growth.exe", "使用说明.txt", "LICENSE", "THIRD-PARTY.txt")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_binary(exe, version):
    """Read the PE without running code. Match every image of both document icons."""
    with exe.open("rb") as stream:
        stream.seek(60)
        stream.seek(int.from_bytes(stream.read(4), "little"))
        if stream.read(6) != b"PE\0\0\x64\x86":
            raise ValueError("Expected Windows x64")
    api = ct.WinDLL("kernel32", use_last_error=True)
    api.LoadLibraryExW.restype = wt.HMODULE
    api.FindResourceW.restype = api.LoadResource.restype = api.LockResource.restype = wt.HANDLE
    module = wt.HMODULE(api.LoadLibraryExW(str(exe), None, 2))
    if not module:
        raise ct.WinError(ct.get_last_error())

    def resource(kind, number):
        item = wt.HANDLE(api.FindResourceW(module, number, kind))
        if not item:
            raise ValueError(f"Missing PE resource {kind}/{number}")
        data = wt.HANDLE(api.LoadResource(module, item))
        return ct.string_at(api.LockResource(data), api.SizeofResource(module, item))

    try:
        info = resource(16, 1)
        pos = info.index(b"\xbd\x04\xef\xfe")
        ms, ls = struct.unpack_from("<II", info, pos + 8)
        if (ms >> 16, ms & 65535, ls >> 16, ls & 65535) != (*map(int, version.split(".")), 0):
            raise ValueError("Version mismatch between filename and PE")
        for name, rid in (("cgraph", 32513), ("cgraphx", 32514)):
            ico = (ROOT / "apps/local" / (name + ".ico")).read_bytes()
            group = resource(14, rid)
            count = int.from_bytes(ico[4:6], "little")
            if not count or group[:6] != ico[:6]:
                raise ValueError("Unexpected icon group")
            for i in range(count):
                size, start = struct.unpack_from("<II", ico, 14 + 16 * i)
                number, = struct.unpack_from("<H", group, 18 + 14 * i)
                if resource(3, number) != ico[start:start + size]:
                    raise ValueError(f"Unexpected {name} icon at index {i}")
    finally:
        api.FreeLibrary(module)


def build(portable, expected, compiler, output):
    match = re.fullmatch(r"Co-Growth-Local-(\d+\.\d+\.\d+)-windows-x64\.zip", portable.name)
    if not match or digest(portable) != expected.lower():
        raise ValueError("Supply the exact portable ZIP and its independently accepted SHA-256")
    if digest(compiler) != NSIS:
        raise ValueError("Expected the official nsis-3.13.zip")
    version = match[1]
    output.mkdir(parents=True, exist_ok=True)
    dest = output / (portable.stem + "-installer.exe")
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        work = Path(tmp)
        with ZipFile(portable) as pack:
            if sorted(pack.namelist()) != sorted("Co-Growth/" + n for n in FILES):
                raise ValueError("Unexpected portable payload")
            for name in FILES:
                (work / name).write_bytes(pack.read("Co-Growth/" + name))
        check_binary(work / FILES[0], version)
        shutil.copyfile(ROOT / "apps/local/co-growth.ico", work / "app.ico")
        shutil.copyfile(HERE / "setup.nsi", work / "setup.nsi")
        with ZipFile(compiler) as nsis:
            nsis.extractall(work)
        # No compiler configuration from the machine. File timestamps are excluded.
        subprocess.run([work / "nsis-3.13/Bin/makensis.exe", "/NOCONFIG", "/V2", "/WX",
                        "/INPUTCHARSET", "UTF8", "/DVERSION=" + version, "setup.nsi"],
                       cwd=work, check=True)
        checksum = f"{digest(work / 'CoGrowth-Win64.exe')}  {dest.name}\n"
        sidecar = dest.with_suffix(".exe.sha256")
        if dest.exists() and digest(dest) != digest(work / "CoGrowth-Win64.exe"):
            raise FileExistsError(f"Refusing to replace {dest}")
        if sidecar.exists() and sidecar.read_bytes() != checksum.encode("ascii"):
            raise FileExistsError(f"Refusing to replace {sidecar}")
        if not dest.exists():
            (work / "CoGrowth-Win64.exe").rename(dest)
        if not sidecar.exists():
            sidecar.write_bytes(checksum.encode("ascii"))
        print(checksum, end="")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("portable", type=Path)
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--nsis", required=True, type=Path)
    parser.add_argument("--out", type=Path, default=ROOT / "target/setup")
    args = parser.parse_args()
    build(args.portable, args.sha256, args.nsis, args.out.resolve())
