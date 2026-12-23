//! Opens a web page in the user's own browser.
//!
//! Not through `explorer <address>`: it opens the Documents folder, without an
//! error, when an address is long, as sign-in pages with many permissions are.

use crate::{Error, ErrorCode, Result};

/// Longest address Windows hands on.
const MOST: usize = 2_000;

/// Only web pages: https, or http on this PC. Never a file or a program.
pub fn check(page: &str) -> Result<()> {
    let here = page.strip_prefix("http://").is_some_and(|rest| {
        let host = rest.split(['/', '?', '#']).next().unwrap_or("");
        let name = match host.strip_prefix("[::1]") {
            Some(after) if after.is_empty() || after.starts_with(':') => return true,
            Some(_) => return false,
            None => host.split(':').next().unwrap_or(""),
        };
        // The preview has names such as x.localhost, which never leave this PC.
        !host.contains('@')
            && (name == "127.0.0.1" || name == "localhost" || name.ends_with(".localhost"))
    });
    let clean = !page
        .chars()
        .any(|c| c.is_control() || c.is_whitespace() || c == '"');
    if !clean || !(here || page.starts_with("https://")) {
        return Err(Error::new(
            ErrorCode::Invalid,
            "Only web pages can be opened in the browser.",
        ));
    }
    if page.len() > MOST {
        return Err(Error::new(
            ErrorCode::Invalid,
            "The address of this page is too long for Windows to open.",
        ));
    }
    Ok(())
}

pub fn open(page: &str) -> Result<()> {
    check(page)?;
    start(page)
}

#[cfg(windows)]
fn start(address: &str) -> Result<()> {
    use std::{os::windows::ffi::OsStrExt, ptr::null};
    use windows_sys::Win32::{
        System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
        UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    };
    let wide = |text: &str| -> Vec<u16> {
        std::ffi::OsStr::new(text)
            .encode_wide()
            .chain(Some(0))
            .collect()
    };
    let (verb, address) = (wide("open"), wide(address));
    // On a thread of its own, because Windows wants it set up in its own way.
    let code = std::thread::spawn(move || {
        // SAFETY: both texts end with a zero and live until the call is over;
        // what was set up is taken down on the same thread.
        unsafe {
            let ready = CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32);
            let code = ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                address.as_ptr(),
                null(),
                null(),
                SW_SHOWNORMAL,
            ) as isize;
            if ready >= 0 {
                CoUninitialize();
            }
            code
        }
    })
    .join()
    .unwrap_or(0);
    // Windows promises more than 32 when it worked.
    if code > 32 {
        return Ok(());
    }
    Err(Error::new(
        ErrorCode::Io,
        format!("Windows could not open your browser (code {code}). Check which browser is the default one in Windows' settings."),
    ))
}

#[cfg(not(windows))]
fn start(address: &str) -> Result<()> {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener).arg(address).spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_pages_are_opened() {
        for page in [
            "https://example.com/a?b=c&d=e",
            "http://localhost:3000/",
            "http://127.0.0.1:1/callback?x=1",
            "http://[::1]:80/",
            "http://0a1b.localhost:5000/index.html",
        ] {
            assert!(check(page).is_ok(), "{page}");
        }
        for page in [
            "",
            "C:\\Windows\\System32\\calc.exe",
            "file:///C:/Windows/System32/calc.exe",
            "\\\\server\\share\\x.exe",
            "http://example.com",
            "http://localhost.evil.example/",
            "http://evil.example/.localhost",
            "http://x.localhost@evil.example/",
            "http://evil.example?.localhost",
            "http://[::1]evil.example/",
            "ms-settings:privacy",
            "javascript:alert(1)",
            "https://example.com/\" --run",
            "https://example.com/a b",
            "https://example.com/\n",
        ] {
            assert!(check(page).is_err(), "{page}");
        }
        let long = format!("https://example.com/{}", "a".repeat(MOST));
        assert!(check(&long).unwrap_err().message.contains("too long"));
    }

    /// Run by hand: `cargo test -p patchbay-core -- --ignored long_address`.
    /// It registers a kind of address of its own for this user, which hands what
    /// it gets to a script without a window, so no browser opens.
    #[test]
    #[ignore = "changes the registry of this user for a moment"]
    #[cfg(windows)]
    fn a_long_address_arrives_whole() {
        let t = tempfile::tempdir().unwrap();
        let (script, out) = (t.path().join("take.js"), t.path().join("out.txt"));
        std::fs::write(
            &script,
            "var f = new ActiveXObject('Scripting.FileSystemObject').CreateTextFile(WScript.Arguments(1), true); f.Write(WScript.Arguments(0)); f.Close();",
        )
        .unwrap();
        const KEY: &str = "HKCU\\Software\\Classes\\straycode-long-test";
        let reg = |args: &[&str]| {
            let done = std::process::Command::new("reg")
                .args(args)
                .output()
                .unwrap();
            assert!(done.status.success(), "{args:?}");
        };
        reg(&["add", KEY, "/v", "URL Protocol", "/d", "", "/f"]);
        let command = format!(
            "wscript.exe \"{}\" \"%1\" \"{}\"",
            script.display(),
            out.display()
        );
        let sub = format!("{KEY}\\shell\\open\\command");
        reg(&["add", &sub, "/ve", "/d", &command, "/f"]);
        let mut wrong = Vec::new();
        for length in [100, 590, 1_200, MOST] {
            let _ = std::fs::remove_file(&out);
            let mut address = "straycode-long-test://sign.in/authorize?scope=a%20b&x=".to_string();
            address.push_str(&"y".repeat(length - address.len()));
            let started = start(&address);
            let mut got = String::new();
            for _ in 0..60 {
                std::thread::sleep(std::time::Duration::from_millis(100));
                got = std::fs::read_to_string(&out).unwrap_or_default();
                if !got.is_empty() {
                    break;
                }
            }
            println!("{length}: {started:?}, {} characters arrived", got.len());
            if got != address {
                wrong.push(length);
            }
        }
        reg(&["delete", KEY, "/f"]);
        assert!(wrong.is_empty(), "did not arrive whole: {wrong:?}");
    }
}
