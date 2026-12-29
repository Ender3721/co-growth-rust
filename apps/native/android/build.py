"""Build an aligned, unsigned Co-Growth Local APK. Requires Python 3.11+."""
import argparse
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
from tempfile import TemporaryDirectory
import tomllib
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ABI = {"arm64-v8a": "aarch64-linux-android", "x86_64": "x86_64-linux-android"}
WINDOWS = os.name == "nt"
EXE = ".exe" if WINDOWS else ""
MIN_API = "26"


def run(*args, env=None, capture=False):
    process = subprocess.run([str(arg) for arg in args], check=True, cwd=ROOT, env=env,
                             stdout=subprocess.PIPE if capture else None)
    if capture:
        return process.stdout.decode("utf-8", errors="replace")


def required(path):
    if not path.is_file():
        raise SystemExit(f"Missing {path}")
    return path


def build_lib(abi, out, llvm):
    target = ABI[abi]
    clang = required(llvm / (target + MIN_API + "-clang" + (".cmd" if WINDOWS else "")))
    key = target.replace("-", "_")
    env = os.environ.copy()
    env.update({f"CC_{key}": str(clang), f"AR_{key}": str(llvm / ("llvm-ar" + EXE)),
                f"CARGO_TARGET_{key.upper()}_LINKER": str(clang)})
    run("cargo", "rustc", "--locked", "--release", "--target", target, "--features", "native",
        "--lib", "-p", "co-growth-local", "--crate-type", "staticlib", env=env)
    cargo = ROOT / os.environ.get("CARGO_TARGET_DIR", "target")
    archive = required(cargo / target / "release/libco_growth_local.a")
    shared = out / abi / "libcogrowth_local.so"
    shared.parent.mkdir()
    run(llvm / ("clang" + EXE), "--target=" + target + MIN_API, "-fPIC", "-shared", "-O2",
        "-I", HERE.parent / "include", HERE / "bridge.c", archive, "-o", shared,
        "-Wl,-soname,libcogrowth_local.so", "-Wl,-z,defs,-z,relro,-z,now,-z,max-page-size=16384",
        "-Wl,--gc-sections,--exclude-libs,ALL,--strip-all", "-llog", "-ldl", "-landroid", "-lm")
    symbols = run(llvm / ("llvm-nm" + EXE), "-D", "--defined-only", shared, capture=True)
    for name in ("startLocal", "allowExternal", "offerFile"):
        if "Java_cn_cogrowth_local_MainActivity_" + name not in symbols:
            raise SystemExit("Missing JNI entry point " + name)
    segments = run(llvm / ("llvm-readelf" + EXE), "--program-headers", "--wide", shared, capture=True)
    if any(int(line.split()[-1], 16) < 16384 for line in segments.splitlines()
           if line.strip().startswith("LOAD ")):
        raise SystemExit("Native library lacks 16 KiB page alignment")
    return shared


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--abi", choices=[*ABI, "both"], default="arm64-v8a")
    parser.add_argument("--sdk", type=Path, default=os.getenv("ANDROID_SDK_ROOT") or os.getenv("ANDROID_HOME")
                        or Path.home() / "AppData/Local/Android/Sdk")
    parser.add_argument("--ndk", type=Path, default=os.getenv("ANDROID_NDK_HOME"))
    parser.add_argument("--skip-web", action="store_true", help="Reuse a previously built, unchanged web client")
    args = parser.parse_args()
    sdk = args.sdk.resolve()
    ndk = args.ndk or sdk / "ndk/28.2.13676358"
    llvm = ndk / "toolchains/llvm/prebuilt" / (platform.system().lower() + "-x86_64") / "bin"
    tools = sdk / "build-tools/36.0.0"
    android = required(sdk / "platforms/android-36/android.jar")
    aapt = required(tools / ("aapt2" + EXE))
    zipalign = required(tools / ("zipalign" + EXE))
    d8 = required(tools / "lib/d8.jar")
    version = tomllib.loads((ROOT / "apps/local/Cargo.toml").read_text(encoding="utf-8"))["package"]["version"]
    major, minor, patch = map(int, version.split("."))
    code = str(major * 1_000_000 + minor * 1000 + patch)
    edition = version + "-preview"
    abis = list(ABI) if args.abi == "both" else [args.abi]
    out = ROOT / "target/native/android"
    out.mkdir(parents=True, exist_ok=True)
    if not args.skip_web:
        pnpm = shutil.which("pnpm")
        if not pnpm:
            raise SystemExit("pnpm is required")
        run(pnpm, "build:core")
        run(pnpm, "--filter", "@co-growth/web", "build")
    required(ROOT / "apps/web/dist/index.html")
    apk = out / f"Co-Growth-Local-{edition}-{args.abi}-unsigned.apk"
    with TemporaryDirectory(dir=out) as temp:
        work = Path(temp)
        libs = {abi: build_lib(abi, work, llvm) for abi in abis}
        res = work / "res"
        shutil.copytree(HERE / "res", res)
        icons = res / "drawable-nodpi"
        icons.mkdir()
        shutil.copyfile(ROOT / "apps/web/src/assets/co-growth-logo.png", icons / "co_growth_logo.png")
        run(aapt, "compile", "--dir", res, "-o", work / "resources.zip")
        draft = work / "app.apk"
        run(aapt, "link", "-o", draft, "-I", android, "--manifest", HERE / "AndroidManifest.xml",
            work / "resources.zip", "--java", work, "--min-sdk-version", MIN_API,
            "--target-sdk-version", "36", "--version-code", code, "--version-name", edition)
        classes = work / "classes"
        classes.mkdir()
        run("javac", "-encoding", "UTF-8", "--release", "17", "-classpath", android, "-d", classes,
            HERE / "MainActivity.java", HERE / "FileExport.java", *work.rglob("R.java"))
        run("java", "-cp", d8, "com.android.tools.r8.D8", "--lib", android,
            "--min-api", MIN_API, "--output", work, *classes.rglob("*.class"))
        with ZipFile(draft, "a") as archive:
            archive.write(required(work / "classes.dex"), "classes.dex", compress_type=ZIP_DEFLATED)
            for abi, lib in libs.items():
                archive.write(lib, f"lib/{abi}/{lib.name}", compress_type=ZIP_STORED)
        result = work / "aligned.apk"
        run(zipalign, "-f", "-P", "16", "4", draft, result)
        run(zipalign, "-c", "-P", "16", "4", result)
        manifest = run(aapt, "dump", "badging", result, capture=True)
        if "name='cn.cogrowth.local'" not in manifest or f"versionName='{edition}'" not in manifest:
            raise SystemExit("Unexpected application identity")
        # Without network state access WebView can report online even with both radios off.
        for permission in ("INTERNET", "ACCESS_NETWORK_STATE"):
            if f"uses-permission: name='android.permission.{permission}'" not in manifest:
                raise SystemExit(f"Missing WebView permission: {permission}")
        with ZipFile(result) as archive:
            if archive.testzip() or len(archive.namelist()) != len(set(archive.namelist())):
                raise SystemExit("Invalid APK archive")
        result.replace(apk)
    digest = hashlib.file_digest(apk.open("rb"), "sha256").hexdigest()
    apk.with_suffix(".apk.sha256").write_text(f"{digest}  {apk.name}\n", encoding="utf-8")
    print(f"{apk}\nSHA256 {digest}")


if __name__ == "__main__":
    main()
