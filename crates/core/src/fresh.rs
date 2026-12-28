//! Where Windows finds programs at this moment.
//!
//! A program gets its PATH when it starts and keeps it. So what an installer
//! adds while the app is open would stay invisible until the next start. The
//! saved PATH in the registry is what a program started from the desktop right
//! now would get; it is read again each time, which takes well under a
//! millisecond.

use std::path::PathBuf;

/// A setting of an end-to-end test. It counts only together with a data folder
/// of the test's own, so it can never matter where somebody really works.
pub(crate) fn test_switch(name: &str) -> Option<std::ffi::OsString> {
    std::env::var_os("PATCHBAY_DATA_DIR")?;
    std::env::var_os(name)
}

/// A folder that stands for this whole PC when programs are looked for, so a
/// test knows for certain what is installed. See `toolbox::Pc::here`.
pub(crate) fn test_pc() -> Option<PathBuf> {
    test_switch("PATCHBAY_TEST_PC")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
}

/// The folders of the saved PATH and of the app's own, in the order they count.
pub fn fresh_path() -> Vec<PathBuf> {
    let own = std::env::var("PATH").unwrap_or_else(|_| {
        std::env::var_os("PATH")
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    });
    let saved = [
        registry::text(registry::Whose::Machine, "Path"),
        registry::text(registry::Whose::User, "Path"),
    ];
    let find = |name: &str| {
        std::env::var(name)
            .ok()
            // Set by an installer since the app was started, such as NVM_HOME.
            .or_else(|| registry::text(registry::Whose::User, name))
            .or_else(|| registry::text(registry::Whose::Machine, name))
    };
    let mut all = merge(&own, &saved, &find);
    if let Some(pc) = test_pc() {
        // Commands still find node, but nothing can really be installed.
        all.retain(|dir| !dir.join("winget.exe").exists());
        all.insert(0, pc.join("bin"));
    }
    all
}

/// Joins the app's own PATH with the saved ones. What was put in front of the
/// saved folders on purpose stays in front; then comes the saved order, because
/// an installer may have put itself before an older entry (Python does that,
/// to be found before the stub of the Store); then what only the app has.
fn merge(
    own: &str,
    saved: &[Option<String>],
    find: &dyn Fn(&str) -> Option<String>,
) -> Vec<PathBuf> {
    let split = |text: &str| -> Vec<PathBuf> {
        std::env::split_paths(text)
            // A relative entry would be looked for in whatever folder is current.
            .filter(|p| p.is_absolute())
            .collect()
    };
    let same = |p: &PathBuf| {
        p.to_string_lossy()
            .trim_end_matches(['\\', '/'])
            .replace('/', "\\")
            .to_lowercase()
    };
    let saved: Vec<PathBuf> = saved
        .iter()
        .flatten()
        .flat_map(|text| split(&expand(text, find)))
        .collect();
    let known: Vec<String> = saved.iter().map(same).collect();
    let own = split(own);
    let front = own
        .iter()
        .position(|p| known.contains(&same(p)))
        .unwrap_or(own.len());
    let mut seen = Vec::new();
    own[..front]
        .iter()
        .chain(&saved)
        .chain(&own[front..])
        .filter(|p| {
            let key = same(p);
            let new = !seen.contains(&key);
            if new {
                seen.push(key);
            }
            new
        })
        .cloned()
        .collect()
}

/// `%NAME%` replaced by its value, as Windows does. An unknown name stays.
fn expand(text: &str, find: &dyn Fn(&str) -> Option<String>) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find('%') {
        out.push_str(&rest[..at]);
        let after = &rest[at + 1..];
        let value = after
            .find('%')
            .and_then(|end| Some((find(&after[..end])?, end)));
        if let Some((value, end)) = value {
            out.push_str(&value);
            rest = &after[end + 1..];
        } else {
            out.push('%');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

#[cfg(windows)]
mod registry {
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_NOEXPAND, RRF_RT_REG_EXPAND_SZ,
        RRF_RT_REG_SZ,
    };

    #[derive(Clone, Copy)]
    pub enum Whose {
        Machine,
        User,
    }

    /// A saved variable, as it is written there.
    pub fn text(whose: Whose, name: &str) -> Option<String> {
        let (root, key) = match whose {
            Whose::Machine => (
                HKEY_LOCAL_MACHINE,
                r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
            ),
            Whose::User => (HKEY_CURRENT_USER, "Environment"),
        };
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (key, name) = (wide(key), wide(name));
        // Windows allows 32,767 characters for a variable.
        let mut value = vec![0u16; 32_768];
        let mut size = (value.len() * 2) as u32;
        // SAFETY: both names end with zero, and `value` has the bytes `size` promises.
        let code = unsafe {
            RegGetValueW(
                root,
                key.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND,
                std::ptr::null_mut(),
                value.as_mut_ptr().cast(),
                &mut size,
            )
        };
        if code != 0 {
            return None;
        }
        value.truncate(size as usize / 2);
        let end = value.iter().position(|c| *c == 0).unwrap_or(value.len());
        Some(String::from_utf16_lossy(&value[..end]))
    }
}

#[cfg(not(windows))]
mod registry {
    #[derive(Clone, Copy)]
    pub enum Whose {
        Machine,
        User,
    }
    pub fn text(_: Whose, _: &str) -> Option<String> {
        None
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn joined(own: &str, machine: &str, user: &str) -> Vec<String> {
        let find = |name: &str| (name == "NVM_HOME").then(|| r"C:\nvm".to_string());
        merge(own, &[Some(machine.into()), Some(user.into())], &find)
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn what_was_installed_since_the_start_is_found() {
        assert_eq!(
            joined(
                r"C:\Windows;C:\Users\a\Store",
                r"c:\windows\;C:\Program Files\nodejs",
                r"C:\Users\a\Python312;C:\Users\a\Store;%NVM_HOME%"
            ),
            [
                r"c:\windows\",
                r"C:\Program Files\nodejs",
                // Before the stub of the Store, as its installer wanted it.
                r"C:\Users\a\Python312",
                r"C:\Users\a\Store",
                r"C:\nvm",
            ]
        );
    }

    #[test]
    fn what_was_put_in_front_on_purpose_stays_there() {
        assert_eq!(
            joined(r"E:\tools;C:\Windows;E:\late", r"C:\Windows;C:\new", ""),
            [r"E:\tools", r"C:\Windows", r"C:\new", r"E:\late"]
        );
        // Without anything saved it is simply the app's own.
        assert_eq!(joined(r"E:\a;E:\b", "", ""), [r"E:\a", r"E:\b"]);
    }

    #[test]
    fn relative_and_unknown_entries_lead_nowhere() {
        let got = joined(r".;bin;C:\a", r"%NOBODY%\x;node_modules\.bin;;C:\b", "");
        assert_eq!(got, [r"C:\a", r"C:\b"]);
        assert_eq!(expand("100% of %A%", &|_| None), "100% of %A%");
    }

    #[test]
    fn the_real_one_has_windows_in_it() {
        let all = fresh_path();
        assert!(all
            .iter()
            .any(|p| p.join("cmd.exe").is_file() || p.join("where.exe").is_file()));
    }
}
