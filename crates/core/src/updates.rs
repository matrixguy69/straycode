//! New versions of the app. Off unless the build was given an address and a
//! public key (`STRAYCODE_UPDATES_URL`, `STRAYCODE_UPDATES_KEY`).
//!
//! The list of the newest version is signed with a key only the owner has. It
//! names the installer's SHA-256, so whoever controls the server, or the way to
//! it, can neither change the installer nor invent a version. An old list that
//! is served again names a version that isn't newer, and is ignored.

use crate::{Error, ErrorCode, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    io::Read,
    path::{Path, PathBuf},
    time::Duration,
};
use ureq::tls;

const MOST_LIST: u64 = 64 * 1024;
const MOST_FILE: u64 = 200 * 1024 * 1024;

/// Where updates come from and whose signature counts.
#[derive(Debug, Clone, Copy)]
pub struct Source<'a> {
    pub url: &'a str,
    /// As `tauri signer generate` writes it: base64 of a minisign public key.
    pub key: &'a str,
}

/// What this build was made with. Nothing on the PC can change it.
pub fn source() -> Option<Source<'static>> {
    let set = |v: Option<&'static str>| v.filter(|v| !v.trim().is_empty());
    Some(Source {
        url: set(option_env!("STRAYCODE_UPDATES_URL"))?,
        key: set(option_env!("STRAYCODE_UPDATES_KEY"))?,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Update {
    pub version: String,
    /// Address of the installer.
    pub file: String,
    pub sha256: String,
    pub size: u64,
    #[serde(default)]
    pub notes: String,
}

fn bad(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Forbidden, message)
}

fn numbers(version: &str) -> Option<[u64; 3]> {
    let mut parts = version.split('.');
    let mut next = || {
        let part = parts.next()?;
        let plain = !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
        plain.then(|| part.parse().ok()).flatten()
    };
    let all = [next()?, next()?, next()?];
    parts.next().is_none().then_some(all)
}

/// Checks the signature first and only then reads what it says.
fn read(list: &[u8], signature: &str, key: &str, now: &str) -> Result<Option<Update>> {
    let wrong =
        || bad("The list of updates is not signed by the makers of this app, so it was not used.");
    let text = |coded: &str| {
        STANDARD
            .decode(coded.trim())
            .ok()
            .and_then(|b| String::from_utf8(b).ok())
            .ok_or_else(wrong)
    };
    let key = PublicKey::decode(&text(key)?).map_err(|_| wrong())?;
    let signature = Signature::decode(&text(signature)?).map_err(|_| wrong())?;
    key.verify(list, &signature, false).map_err(|_| wrong())?;
    let update: Update =
        serde_json::from_slice(list).map_err(|_| bad("The list of updates can't be read."))?;
    let (Some(new), Some(now)) = (numbers(&update.version), numbers(now)) else {
        return Err(bad(
            "The list of updates names a version that can't be read.",
        ));
    };
    Ok((new > now).then_some(update))
}

fn is_here(url: &str) -> bool {
    url.starts_with("http://127.0.0.1:")
}

/// One file over https. Redirects are followed, because everything that comes
/// is checked against the signature anyway.
fn get(url: &str, most: u64, time: Duration) -> Result<Vec<u8>> {
    let here = cfg!(test) && is_here(url);
    if !url.starts_with("https://") && !here {
        return Err(bad("Updates only come over https."));
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(time))
        .max_redirects(5)
        .https_only(!here)
        .user_agent("Straycode")
        .tls_config(
            tls::TlsConfig::builder()
                .provider(tls::TlsProvider::NativeTls)
                .root_certs(tls::RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .into();
    let failed = |e: String| {
        Error::new(
            ErrorCode::Io,
            format!("The server for updates could not be reached. ({e})"),
        )
    };
    let mut answer = agent.get(url).call().map_err(|e| failed(e.to_string()))?;
    let mut bytes = Vec::new();
    answer
        .body_mut()
        .as_reader()
        .take(most + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| failed(e.to_string()))?;
    if bytes.len() as u64 > most {
        return Err(bad("The server for updates sent more than it should."));
    }
    Ok(bytes)
}

/// The newer version, if there is one. Sends nothing but the question itself.
pub fn look(source: Source, now: &str) -> Result<Option<Update>> {
    let time = Duration::from_secs(20);
    let list = get(source.url, MOST_LIST, time)?;
    let signature = get(&format!("{}.sig", source.url), MOST_LIST, time)?;
    read(&list, &String::from_utf8_lossy(&signature), source.key, now)
}

fn fits(bytes: &[u8], update: &Update) -> bool {
    let sum: String = Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    bytes.len() as u64 == update.size && sum == update.sha256.to_ascii_lowercase()
}

/// Fetches the installer into `folder`. Only a file that fits is written.
pub fn fetch(update: &Update, folder: &Path) -> Result<PathBuf> {
    if update.size > MOST_FILE {
        return Err(bad("The update is bigger than it should be."));
    }
    let bytes = get(&update.file, update.size, Duration::from_secs(900))?;
    if !fits(&bytes, update) {
        return Err(bad(
            "The update is not the file its makers signed, so it was thrown away.",
        ));
    }
    // Earlier ones are of no use any more.
    let _ = std::fs::remove_dir_all(folder);
    std::fs::create_dir_all(folder)?;
    let file = folder.join("straycode-setup.exe");
    std::fs::write(&file, bytes)?;
    Ok(file)
}

/// Starts the installer, which waits for the app to close and opens it again.
pub fn install(file: &Path, update: &Update) -> Result<()> {
    // It lay on the disk meanwhile.
    if !fits(&std::fs::read(file)?, update) {
        return Err(bad(
            "The update was changed on the disk, so it was not started.",
        ));
    }
    std::process::Command::new(file)
        .args(["/P", "/R", "/UPDATE"])
        .spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
    };

    // Signed with a key made for this test and thrown away.
    const LIST: &[u8] = include_bytes!("testdata/updates.json");
    const SIGNATURE: &str = include_str!("testdata/updates.json.sig");
    const KEY: &str = include_str!("testdata/updates.key.pub");

    #[test]
    fn only_a_signed_and_newer_version_counts() {
        let u = read(LIST, SIGNATURE, KEY, "0.1.0").unwrap().unwrap();
        assert_eq!((u.version.as_str(), u.size), ("9.1.0", 5));
        assert!(read(LIST, SIGNATURE, KEY, "9.0.10").unwrap().is_some());
        // An old list served again, or the same version.
        for now in ["9.1.0", "9.2.0", "10.0.0"] {
            assert_eq!(read(LIST, SIGNATURE, KEY, now).unwrap(), None);
        }
        let changed = String::from_utf8_lossy(LIST).replace("9.1.0", "9.9.0");
        for (list, signature, key) in [
            (changed.as_bytes(), SIGNATURE, KEY),
            (LIST, "", KEY),
            (LIST, "bm9uc2Vuc2U=", KEY),
            (LIST, SIGNATURE, ""),
        ] {
            let e = read(list, signature, key, "0.1.0").unwrap_err();
            assert_eq!(e.code, ErrorCode::Forbidden);
        }
    }

    #[test]
    fn versions_are_numbers() {
        assert_eq!(numbers("1.20.3"), Some([1, 20, 3]));
        for v in [
            "1.2",
            "1.2.3.4",
            "1.2.x",
            "",
            "1.2.-3",
            "1.2.3-beta",
            "1..3",
        ] {
            assert_eq!(numbers(v), None, "{v}");
        }
    }

    #[test]
    fn nothing_but_https() {
        for url in ["http://example.com/a", "file:///c:/a.exe", "ftp://x/y"] {
            let e = get(url, 10, Duration::from_secs(1)).unwrap_err();
            assert!(e.message.contains("https"), "{url}");
        }
    }

    /// A server that gives every question the same answer.
    fn serve(body: &'static [u8]) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/setup.exe", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
                while lines.next().is_some_and(|l| l.is_ok_and(|l| !l.is_empty())) {}
                let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", body.len());
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(body);
            }
        });
        url
    }

    #[test]
    fn only_the_signed_file_is_kept_and_started() {
        let t = tempfile::tempdir().unwrap();
        let folder = t.path().join("updates");
        let with = |body| Update {
            file: serve(body),
            ..read(LIST, SIGNATURE, KEY, "0.1.0").unwrap().unwrap()
        };
        let good = with(b"hello");
        let file = fetch(&good, &folder).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"hello");
        std::fs::write(&file, "evil!").unwrap();
        assert!(install(&file, &good)
            .unwrap_err()
            .message
            .contains("changed"));
        // Another file of the same size, and one that is longer.
        for body in [b"jello".as_slice(), b"hello and more"] {
            let other = t.path().join("other");
            assert_eq!(
                fetch(&with(body), &other).unwrap_err().code,
                ErrorCode::Forbidden
            );
            assert!(!other.exists());
        }
    }

    #[test]
    fn a_build_without_a_key_has_no_updates() {
        assert!(source().is_none());
    }
}
