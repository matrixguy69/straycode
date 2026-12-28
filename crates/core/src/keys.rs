//! Keeps API keys. Windows encrypts them for this Windows user, and each one is
//! tied to the address it was entered for: with another address it cannot be
//! opened any more, so nothing can quietly send a key somewhere else.
//!
//! Keys are never written to the database, settings, logs or prompts, and are
//! never given back to the interface.

use crate::{files::replace_file, Error, ErrorCode, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    time::{Duration, Instant},
};

/// What a service needs to know who is asking. Printing it shows nothing.
#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Secret {
    pub key: String,
    /// Extra headers, because they often hold a key too.
    pub headers: Vec<(String, String)>,
}

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret")
    }
}

impl Secret {
    pub fn is_empty(&self) -> bool {
        self.key.is_empty() && self.headers.is_empty()
    }

    /// Takes every part of it out of a text that will be shown or saved.
    pub fn hide(&self, text: &str) -> String {
        let mut out = text.to_string();
        let parts = std::iter::once(&self.key).chain(self.headers.iter().map(|(_, v)| v));
        for part in parts.filter(|p| p.len() >= 6) {
            out = out.replace(part.as_str(), "[key]");
        }
        out
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Keys {
    dir: PathBuf,
}

fn failed(what: &str) -> Error {
    Error::new(ErrorCode::Storage, what)
}

/// What a key is tied to.
fn tie(id: &str, address: &str) -> Vec<u8> {
    format!("patchbay key 1\n{id}\n{address}").into_bytes()
}

impl Keys {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    fn file(&self, id: &str) -> Result<PathBuf> {
        let plain = |c: char| c.is_ascii_alphanumeric() || c == '-';
        if id.is_empty() || id.len() > 60 || !id.chars().all(plain) {
            return Err(Error::forbidden("That provider is not valid."));
        }
        Ok(self.dir.join(format!("{id}.key")))
    }

    pub fn save(&self, id: &str, address: &str, secret: &Secret) -> Result<()> {
        let file = self.file(id)?;
        if secret.is_empty() {
            return self.delete(id);
        }
        let plain = serde_json::to_vec(secret).map_err(|_| failed("The key cannot be saved."))?;
        let locked = protect(&plain, &tie(id, address))?;
        fs::create_dir_all(&self.dir)?;
        replace_file(&file, &locked)
    }

    /// `None` when there is none. A key of another Windows user, another PC or
    /// another address cannot be read.
    pub fn load(&self, id: &str, address: &str) -> Result<Option<Secret>> {
        let locked = match fs::read(self.file(id)?) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.into()),
        };
        let again = "The saved key cannot be read on this PC. Enter it again in Settings.";
        let plain = unprotect(&locked, &tie(id, address)).map_err(|_| failed(again))?;
        serde_json::from_slice(&plain)
            .map(Some)
            .map_err(|_| failed(again))
    }

    /// Waits until no other copy of the app changes this key, and keeps the
    /// others waiting until the file is dropped. Windows lets go of it by itself
    /// when a program ends, however it ends.
    pub(crate) fn alone(&self, id: &str, patience: Duration) -> Result<fs::File> {
        let place = self.file(id)?.with_extension("lock");
        fs::create_dir_all(&self.dir)?;
        let file = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(place)?;
        let until = Instant::now() + patience;
        loop {
            match file.try_lock() {
                Ok(()) => return Ok(file),
                Err(fs::TryLockError::WouldBlock) if Instant::now() < until => {
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(_) => return Err(failed("Another copy of the app is busy with this sign-in.")),
            }
        }
    }

    pub fn delete(&self, id: &str) -> Result<()> {
        match fs::remove_file(self.file(id)?) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }
}

#[cfg(windows)]
type Convert = unsafe extern "system" fn(
    *const windows_sys::Win32::Security::Cryptography::CRYPT_INTEGER_BLOB,
    *const windows_sys::Win32::Security::Cryptography::CRYPT_INTEGER_BLOB,
    *mut windows_sys::Win32::Security::Cryptography::CRYPT_INTEGER_BLOB,
) -> i32;

/// Runs one of the two calls of Windows' data protection.
#[cfg(windows)]
fn convert(data: &[u8], tie: &[u8], call: Convert) -> Result<Vec<u8>> {
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::CRYPT_INTEGER_BLOB};
    let blob = |bytes: &[u8]| CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    // SAFETY: both inputs outlive the call and Windows only reads them. On
    // success it returns a buffer of `cbData` bytes, which is copied and freed.
    unsafe {
        if call(&blob(data), &blob(tie), &mut out) == 0 || out.pbData.is_null() {
            return Err(failed("Windows could not protect the key."));
        }
        let bytes = std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
        let copy = bytes.to_vec();
        bytes.fill(0);
        LocalFree(out.pbData.cast());
        Ok(copy)
    }
}

#[cfg(windows)]
fn protect(data: &[u8], tie: &[u8]) -> Result<Vec<u8>> {
    use windows_sys::Win32::Security::Cryptography::*;
    unsafe extern "system" fn call(
        data: *const CRYPT_INTEGER_BLOB,
        tie: *const CRYPT_INTEGER_BLOB,
        out: *mut CRYPT_INTEGER_BLOB,
    ) -> i32 {
        use std::ptr::null;
        CryptProtectData(
            data,
            null(),
            tie,
            null(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            out,
        )
    }
    convert(data, tie, call)
}

#[cfg(windows)]
fn unprotect(data: &[u8], tie: &[u8]) -> Result<Vec<u8>> {
    use windows_sys::Win32::Security::Cryptography::*;
    unsafe extern "system" fn call(
        data: *const CRYPT_INTEGER_BLOB,
        tie: *const CRYPT_INTEGER_BLOB,
        out: *mut CRYPT_INTEGER_BLOB,
    ) -> i32 {
        use std::ptr::{null, null_mut};
        CryptUnprotectData(
            data,
            null_mut(),
            tie,
            null(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            out,
        )
    }
    convert(data, tie, call)
}

// Keychain and Secret Service come with those systems. Until then nothing is
// saved, because an unprotected key would be worse than none.
#[cfg(not(windows))]
fn protect(_: &[u8], _: &[u8]) -> Result<Vec<u8>> {
    Err(failed("Keys can only be saved on Windows so far."))
}

#[cfg(not(windows))]
fn unprotect(_: &[u8], _: &[u8]) -> Result<Vec<u8>> {
    Err(failed("Keys can only be saved on Windows so far."))
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn secret() -> Secret {
        Secret {
            key: "sk-test-hunter2".into(),
            headers: vec![("X-Team".into(), "team-hunter3".into())],
        }
    }

    #[test]
    fn keeps_a_key_that_only_opens_for_its_address() {
        let t = tempfile::tempdir().unwrap();
        let keys = Keys::new(t.path().join("keys"));
        let there = "https://a.example/v1";
        assert_eq!(keys.load("a", there).unwrap(), None);
        keys.save("a", there, &secret()).unwrap();
        assert_eq!(keys.load("a", there).unwrap(), Some(secret()));
        let file = t.path().join("keys/a.key");
        let bytes = fs::read(&file).unwrap();
        let text = String::from_utf8_lossy(&bytes);
        assert!(!text.contains("hunter"), "it is readable on the disk");
        // Another address, or the file of another provider: no key.
        assert!(keys.load("a", "https://evil.example/v1").is_err());
        fs::copy(&file, t.path().join("keys/b.key")).unwrap();
        assert!(keys.load("b", there).is_err());
        fs::write(&file, b"damaged").unwrap();
        assert!(keys.load("a", there).is_err());
        keys.delete("a").unwrap();
        keys.delete("a").unwrap();
        assert_eq!(keys.load("a", there).unwrap(), None);
    }

    #[test]
    fn names_cannot_leave_the_folder() {
        let t = tempfile::tempdir().unwrap();
        let keys = Keys::new(t.path().join("keys"));
        for bad in ["", "..", "../a", "a/b", "a\\b", "C:a", "a.b"] {
            assert!(keys.save(bad, "x", &secret()).is_err(), "{bad}");
            assert!(keys.delete(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn never_shows_a_key() {
        let s = secret();
        let shown = s.hide("bad key sk-test-hunter2 of team-hunter3");
        assert_eq!(shown, "bad key [key] of [key]");
        assert!(!format!("{s:?}").contains("hunter"));
    }
}
