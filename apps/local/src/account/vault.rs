//! Keep the service credential out of browser storage and the user library.
//! The portable Windows edition can resume offline as the same OS user.
use super::Device;
use crate::model::{Error, Result};
use std::path::Path;

#[cfg(windows)]
pub(super) fn transform(input: &mut [u8], seal: bool) -> Result<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    let data = CRYPT_INTEGER_BLOB {
        cbData: input.len().try_into().map_err(|_| Error::Invalid)?,
        pbData: input.as_mut_ptr(),
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // SAFETY: DPAPI reads the borrowed slice synchronously. No machine-wide
    // flag is used. Copy and release its allocated buffer before returning.
    unsafe {
        let ok = if seal {
            CryptProtectData(
                &data,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &data,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pbData.is_null() {
            return Err(Error::Storage);
        }
        let bytes = std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize);
        let result = bytes.to_vec();
        bytes.fill(0);
        LocalFree(output.pbData.cast());
        Ok(result)
    }
}
#[cfg(windows)]
fn open(dir: &Path) -> Result<rusqlite::Connection> {
    let db = rusqlite::Connection::open(dir.join("device.sqlite3"))?;
    db.execute_batch("PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS login (slot INTEGER PRIMARY KEY, sealed BLOB NOT NULL)")?;
    Ok(db)
}
#[cfg(windows)]
pub fn save(dir: &Path, device: &Device) -> Result<()> {
    let mut raw = serde_json::to_vec(device)?;
    let sealed = transform(&mut raw, true)?;
    raw.fill(0);
    open(dir)?.execute("INSERT OR REPLACE INTO login VALUES (1,?1)", [sealed])?;
    Ok(())
}
#[cfg(windows)]
pub fn restore(dir: &Path) -> Result<Option<Device>> {
    use rusqlite::OptionalExtension;
    let saved = open(dir)?
        .query_row("SELECT sealed FROM login WHERE slot=1", [], |r| {
            r.get::<_, Vec<u8>>(0)
        })
        .optional()?;
    let Some(mut encrypted) = saved else {
        return Ok(None);
    };
    let mut raw = transform(&mut encrypted, false)?;
    let result = serde_json::from_slice(&raw);
    raw.fill(0);
    Ok(Some(result?))
}
#[cfg(windows)]
pub fn clear(dir: &Path) -> Result<()> {
    open(dir)?.execute("DELETE FROM login", [])?;
    Ok(())
}
// Source builds on other systems keep credentials in memory only.
#[cfg(not(windows))]
pub fn save(_: &Path, _: &Device) -> Result<()> {
    Ok(())
}
#[cfg(not(windows))]
pub fn restore(_: &Path) -> Result<Option<Device>> {
    Ok(None)
}
#[cfg(not(windows))]
pub fn clear(_: &Path) -> Result<()> {
    Ok(())
}
#[cfg(all(windows, test))]
#[test]
fn windows_user_roundtrip() {
    let dir = tempfile::tempdir().unwrap();
    let d = Device {
        id: "aa".repeat(16),
        account: crate::model::id(),
        name: "本机登录".into(),
        until: 123456,
        personal: true,
        online: true,
        offline: true,
        token: format!("dv1.{}", "Q".repeat(43)),
    };
    save(dir.path(), &d).unwrap();
    let bytes = std::fs::read(dir.path().join("device.sqlite3")).unwrap();
    assert!(!bytes
        .windows(d.token.len())
        .any(|part| part == d.token.as_bytes()));
    let restored = restore(dir.path()).unwrap().unwrap();
    assert_eq!(restored.token, d.token);
    assert!(restored.offline);
    clear(dir.path()).unwrap();
    assert!(restore(dir.path()).unwrap().is_none());
}
