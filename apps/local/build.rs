//! Embed only the Vite entry and its shipped assets. Never scan the workspace,
//! user profile, local model, source maps, database or environment files.
use std::{env, fs, path::PathBuf};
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
    for key in keys {
        let item = dist.join(&key);
        assert!(fs::symlink_metadata(&item).unwrap().file_type().is_file());
        source.push_str(&format!("{key:?} => Some(include_bytes!({item:?})),\n"));
    }
    source.push_str("_ => None, } }\n");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("assets.rs"), source).unwrap();
}
