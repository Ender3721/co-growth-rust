"""Compile the embedded Windows app and assemble a small explicit allowlist."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TARGET = "x86_64-pc-windows-msvc"
OUT = ROOT / "target" / "portable"
VERSION = re.search(r'(?m)^version = "([\d.]+)"', (ROOT / "apps/local/Cargo.toml").read_text("utf8"))[1]
NAME = f"Co-Growth-Local-{VERSION}-windows-x64"


def cargo(*args):
    return subprocess.check_output(["cargo", *args], cwd=ROOT, encoding="utf8")


def crates():
    meta = json.loads(cargo("metadata", "--locked", "--format-version", "1", "--filter-platform", TARGET, "--features", "co-growth-local/desktop"))
    packages = {p["id"]: p for p in meta["packages"]}
    nodes = {n["id"]: n["deps"] for n in meta["resolve"]["nodes"]}
    pending = [p["id"] for p in meta["packages"] if p["name"] in
               ("co-growth-local", "canvas-layout-wasm", "information-core-wasm")]
    seen = set()
    while pending:
        key = pending.pop()
        if key in seen:
            continue
        seen.add(key)
        p = packages[key]
        pending.extend(d["pkg"] for d in nodes[key] if any(k["kind"] != "dev" for k in d["dep_kinds"]))
        if p["source"]:
            yield ("Rust", p["name"], p["version"], p["license"], Path(p["manifest_path"]).parent)


def javascript():
    seen = set()
    queue = [ROOT / "apps/web"]
    while queue:
        folder = queue.pop().resolve()
        if folder in seen:
            continue
        seen.add(folder)
        meta = json.loads((folder / "package.json").read_text("utf8"))
        if not meta["name"].startswith("@co-growth/"):
            yield ("JS", meta["name"], meta["version"], meta.get("license"), folder)
        for name in meta.get("dependencies", {}):
            if name in {"typescript", "@vitejs/plugin-react", "vite"}:
                continue
            for base in (folder, *folder.parents):
                package = base / "node_modules" / name
                if (package / "package.json").is_file():
                    queue.append(package)
                    break
            else:
                raise RuntimeError("Missing installed dependency: " + name)


def notices():
    records, texts = {}, {}
    for lang, name, version, license_name, path in sorted([*crates(), *javascript()]):
        key = f"{lang} {name} {version} ({license_name or 'see package'})"
        files = sorted(p for p in path.iterdir() if p.is_file() and
                       re.match(r"(?i)^(licen[cs]e|copyright|copying|notice)([\-.].*)?$", p.name))
        records[key] = []
        for p in files:
            text = p.read_text("utf8", errors="replace").replace("\r\n", "\n").strip()
            if not text:
                continue
            if text not in texts:
                texts[text] = len(texts) + 1
            records[key].append(f"[{texts[text]}]")
    output = ["Third-party components and build dependencies", ""]
    for key, ids in sorted(records.items()):
        output.append(key + " " + " ".join(ids))
    for text, idx in texts.items():
        output.extend(["", f"[{idx}]", text])
    print(f"{len(records)} dependency records, {len(texts)} distinct notices")
    return "\r\n".join(output).encode("utf8")


def panels(binary=None):
    # Publish separately to the authenticated API, never in the portable ZIP.
    dist=ROOT/"apps/web/dist"
    selected={}
    for kind in ("Roles","Statistics","Staff","Inbox","Review"):
        items=list((dist/"assets").glob(kind+"-*.js"))
        if len(items)!=1 or items[0].is_symlink() or not items[0].is_file():
            raise RuntimeError("Expected a single isolated module for "+kind)
        path=items[0]
        raw=path.read_bytes()
        if not 0<len(raw)<=256*1024 or binary and (raw in binary or hashlib.sha256(raw).hexdigest().encode() not in binary):
            raise RuntimeError("Wrong binary or embedded restricted module: "+kind)
        selected[path.relative_to(dist).as_posix()]=raw.decode("utf8")
    OUT.mkdir(parents=True,exist_ok=True)
    dest=OUT/("Co-Growth-Panels-"+VERSION+".json")
    dest.write_bytes((json.dumps(selected,sort_keys=True,ensure_ascii=False,separators=(",",":"))+"\n").encode("utf8"))
    print(dest.relative_to(ROOT),len(selected),"role-specific modules")


def startup_guide():
    text = (ROOT / "docs/启动说明.txt").read_text("utf-8-sig")
    if not text.startswith(f"Co-Growth 本地版 {VERSION} · "):
        raise RuntimeError("Update the version heading in docs/启动说明.txt")
    readme = (ROOT / "README.md").read_text("utf8")
    for url in (f"releases/download/local-v{VERSION}/{NAME}.zip", f"releases/tag/local-v{VERSION}"):
        if url not in readme:
            raise RuntimeError(f"Update the Windows download links in README.md for {VERSION}")
    return text.replace("\n", "\r\n").encode("utf-8-sig")


def main():
    if sys.platform != "win32" or ("host: " + TARGET) not in subprocess.check_output(["rustc", "-vV"], text=True):
        raise SystemExit("Use the Windows x64 MSVC Rust toolchain")
    guide = startup_guide()
    OUT.mkdir(parents=True, exist_ok=True)
    home = Path.home()
    env = dict(os.environ)
    # Explicit RUSTFLAGS replace target-specific flags, including static CRT.
    env["CARGO_ENCODED_RUSTFLAGS"] = "\x1f".join([
        "-C", "target-feature=+crt-static", "-C", "strip=symbols",
        f"--remap-path-prefix={home}=~", f"--remap-path-prefix={ROOT}=co-growth",
    ])
    subprocess.run(["cargo", "build", "--release", "--locked", "--target", TARGET,
                    "-p", "co-growth-local", "--features", "desktop"], cwd=ROOT, env=env, check=True)
    binary = (ROOT / "target" / TARGET / "release/co-growth-local.exe").read_bytes()
    assert binary[:2] == b"MZ"
    for word in (str(home), str(ROOT), "CO_GROWTH_TEST_PORT", "CO_GROWTH_WEB", "CO_GROWTH_CLOUD_TOKEN"):
        if any(word.encode(encoding) in binary for encoding in ("utf8", "utf-16le")):
            raise RuntimeError("Unexpected debug, local path or credential option in release build")
    panels(binary)
    items = {"Co-Growth.exe": binary, "LICENSE": (ROOT / "LICENSE").read_bytes(),
             "使用说明.txt": guide,
             "THIRD-PARTY.txt": notices()}
    file = OUT / (NAME + ".zip")
    with zipfile.ZipFile(file, "w") as archive:
        for name, data in items.items():
            archive.writestr(zipfile.ZipInfo("Co-Growth/" + name), data, zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(file) as archive:
        assert archive.testzip() is None
        assert all(archive.read("Co-Growth/" + k) == v for k, v in items.items())
    checksum = hashlib.sha256(file.read_bytes()).hexdigest() + "  " + file.name
    file.with_suffix(".zip.sha256").write_text(checksum + "\n", "ascii")
    print(file.relative_to(ROOT), file.stat().st_size, "bytes")
    print(checksum)


if __name__ == "__main__":
    main()
