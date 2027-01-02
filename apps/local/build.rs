//! Embed only the Vite entry and its shipped assets. Never scan the workspace,
//! user profile, local model, source maps, database or environment files.
use sha2::{Digest, Sha256};
use std::{env, fs, path::PathBuf};
const RESTRICTED: [&str; 5] = ["Roles", "Review", "Staff", "Inbox", "Statistics"];
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if env::var_os("CARGO_FEATURE_EMBEDDED").is_none() {
        return;
    }
    let dist = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../web/dist");
    println!("cargo:rerun-if-changed={}", dist.display());
    assert!(dist.join("index.html").is_file(), "Run the web build first");
    let mut keys = vec!["index.html".to_owned()];
    for file in fs::read_dir(dist.join("assets")).expect("Missing web build") {
        let file = file.expect("Cannot read web assets");
        let name = file.file_name().into_string().expect("Invalid asset name");
        assert!(
            file.file_type().unwrap().is_file()
                && !name.starts_with('.')
                && name
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
                && matches!(
                    name.rsplit('.').next(),
                    Some("js" | "mjs" | "css" | "woff2" | "svg" | "png" | "wasm")
                ),
            "Unexpected web asset: {name}"
        );
        keys.push(format!("assets/{name}"));
    }
    keys.sort();
    let mut source =
        String::from("fn embedded_asset(key: &str) -> Option<&'static [u8]> { match key {\n");
    // No role-specific script is shipped. Pin exact file names and digests to
    // the rest of this build so a server response cannot add executable code.
    let mut manifest = String::from("&[\n");
    let mut missing = RESTRICTED.to_vec();
    for key in keys {
        let item = dist.join(&key);
        assert!(fs::symlink_metadata(&item).unwrap().file_type().is_file());
        if let Some(kind) = RESTRICTED
            .iter()
            .find(|name| key.starts_with(&format!("assets/{name}-")) && key.ends_with(".js"))
        {
            let index = missing
                .iter()
                .position(|n| n == kind)
                .expect("Duplicate restricted chunk");
            missing.remove(index);
            let hash = format!("{:x}", Sha256::digest(fs::read(&item).unwrap()));
            manifest.push_str(&format!("({kind:?}, {key:?}, {hash:?}),\n"));
        } else {
            source.push_str(&format!("{key:?} => Some(include_bytes!({item:?})),\n"));
        }
    }
    source.push_str("_ => None, } }\n");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    assert!(
        missing.is_empty(),
        "Missing separate desktop scripts: {missing:?}"
    );
    manifest.push(']');
    fs::write(out.join("role_assets.rs"), manifest).unwrap();
    fs::write(out.join("assets.rs"), source).unwrap();
    println!("cargo:rerun-if-changed=cgraph.ico");
    println!("cargo:rerun-if-changed=cgraphx.ico");
    println!("cargo:rerun-if-changed=cgraph.rc");
    #[cfg(all(windows, feature = "desktop"))]
    {
        let windows =
            tauri_build::WindowsAttributes::new().append_rc_content(include_str!("cgraph.rc"));
        tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows))
            .expect("Failed to build Windows desktop resources");
    }
    if !cfg!(feature = "desktop") && env::var("TARGET").as_deref() == Ok("x86_64-pc-windows-msvc") {
        windows_resources(out);
    }
}

fn windows_resources(out: PathBuf) {
    println!("cargo:rerun-if-changed=co-growth.ico");
    println!("cargo:rerun-if-changed=co-growth.rc");
    println!("cargo:rerun-if-env-changed=RC");
    let compiler = env::var_os("RC")
        .map(PathBuf::from)
        .or_else(|| {
            let kits = PathBuf::from(env::var_os("ProgramFiles(x86)")?).join("Windows Kits/10/bin");
            fs::read_dir(kits)
                .ok()?
                .flatten()
                .map(|entry| entry.path().join("x64/rc.exe"))
                .filter(|path| path.is_file())
                .max()
        })
        .unwrap_or_else(|| PathBuf::from("rc.exe"));
    let res = out.join("co-growth.res");
    let version = env!("CARGO_PKG_VERSION");
    let status = std::process::Command::new(compiler)
        .args(["/nologo", "/d"])
        .arg(format!("APP_VERSION={version}"))
        .arg("/d")
        .arg(format!("FILE_VERSION={},0", version.replace('.', ",")))
        .arg("/fo")
        .arg(&res)
        .arg("co-growth.rc")
        .status()
        .expect("Install Windows SDK or set RC to the path to rc.exe");
    assert!(
        status.success(),
        "Failed to compile Windows application resources"
    );
    println!("cargo:rustc-link-arg-bin=co-growth-local={}", res.display());
}
