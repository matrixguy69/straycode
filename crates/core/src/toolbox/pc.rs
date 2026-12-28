//! What is installed on this PC. Looking only reads: names of files and
//! folders, the PATH and Windows' own list of installed programs. Nothing of
//! it leaves the PC, and nothing is started, except `asked`, which starts a
//! known program with `--version`, and only from a place programs are installed in.

use super::{Thing, THINGS};
use crate::agent::command;
use std::{
    cmp::Ordering,
    collections::HashMap,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant, SystemTime},
};

/// A folder of Windows in which programs are looked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Root {
    /// `C:\Program Files`, and the one for 32 bit programs.
    Programs,
    /// `AppData\Local`
    Local,
    Home,
    /// Games and tools of Steam, in every library.
    Steam,
    Itch,
    /// Where a downloaded zip is usually unpacked. What lies here may have been
    /// put there by any web page, so it is named but never started.
    Loose,
}

/// A line of Windows' list of installed programs.
#[derive(Debug, Clone, Default)]
pub struct Entry {
    pub name: String,
    pub version: String,
}

/// The places to look in. Tests make their own.
#[derive(Debug, Clone, Default)]
pub struct Pc {
    pub path: Vec<PathBuf>,
    pub roots: Vec<(Root, PathBuf)>,
    pub entries: Vec<Entry>,
    /// Programs the person pointed to: the thing's id and the file.
    pub pointed: Vec<(String, PathBuf)>,
}

/// Something that is on this PC.
#[derive(Debug, Clone, PartialEq)]
pub struct Found {
    pub thing: &'static Thing,
    /// The program, if its place is known.
    pub program: Option<PathBuf>,
    pub version: Option<String>,
    /// It lies among the downloads: the person has to point to it first.
    pub loose: bool,
}

/// The numbers in a version: "Godot_v4.7.1-stable" is 4, 7, 1.
pub fn numbers(text: &str) -> Vec<u64> {
    let digit = |c: char| c.is_ascii_digit();
    // The first run of digits with a dot in it, otherwise the first of all.
    let runs: Vec<&str> = text
        .split(|c: char| !digit(c) && c != '.')
        .map(|r| r.trim_matches('.'))
        .filter(|r| !r.is_empty())
        .collect();
    runs.iter()
        .find(|r| r.contains('.'))
        .or(runs.first())
        .map(|r| r.split('.').filter_map(|n| n.parse().ok()).collect())
        .unwrap_or_default()
}

pub fn at_least(version: &str, wanted: &str) -> bool {
    numbers(version) >= numbers(wanted)
}

fn plain_version(text: &str) -> Option<String> {
    let n = numbers(text);
    (n.len() > 1).then(|| n.iter().map(u64::to_string).collect::<Vec<_>>().join("."))
}

/// Whether a name fits a pattern with `*`. Windows does not mind capitals.
fn like(name: &str, pattern: &str) -> bool {
    let (name, pattern) = (name.to_lowercase(), pattern.to_lowercase());
    let mut parts = pattern.split('*');
    let Some(mut rest) = name.strip_prefix(parts.next().unwrap_or("")) else {
        return false;
    };
    let mut last = "";
    let mut starred = false;
    for part in parts {
        starred = true;
        last = part;
        match rest.find(part) {
            Some(at) => rest = &rest[at + part.len()..],
            None => return false,
        }
    }
    if starred {
        last.is_empty() || name.ends_with(last)
    } else {
        rest.is_empty()
    }
}

/// Files under `root` that fit, the newest version first.
fn fitting(root: &Path, pattern: &str) -> Vec<PathBuf> {
    /// Entries of one folder that are looked at.
    const MOST: usize = 2_000;
    let mut here = vec![root.to_path_buf()];
    for part in pattern.split('/') {
        here = here
            .into_iter()
            .flat_map(|dir| {
                if !part.contains('*') {
                    return vec![dir.join(part)];
                }
                std::fs::read_dir(&dir)
                    .into_iter()
                    .flatten()
                    .flatten()
                    .take(MOST)
                    .filter(|e| like(&e.file_name().to_string_lossy(), part))
                    .map(|e| e.path())
                    .collect()
            })
            .collect();
    }
    here.retain(|p| p.is_file());
    let when = |p: &PathBuf| p.metadata().and_then(|m| m.modified()).ok();
    here.sort_by(|a, b| {
        let of = |p: &Path| numbers(&p.strip_prefix(root).unwrap_or(p).to_string_lossy());
        // Folders without a version in their name, such as Roblox's, go by their age.
        match (
            plain_version(&a.to_string_lossy()),
            plain_version(&b.to_string_lossy()),
        ) {
            (Some(_), Some(_)) => of(b).cmp(&of(a)),
            _ => when(b).cmp(&when(a)),
        }
        .then(Ordering::Equal)
    });
    here
}

impl Pc {
    /// This PC.
    pub fn here(pointed: Vec<(String, PathBuf)>) -> Self {
        if let Some(pc) = crate::fresh::test_pc() {
            return Self::stand_in(&pc, pointed);
        }
        let var = |n: &str| std::env::var_os(n).map(PathBuf::from);
        let mut roots = Vec::new();
        let mut add = |root: Root, place: Option<PathBuf>| {
            if let Some(p) = place.filter(|p| p.is_absolute() && p.is_dir()) {
                if !roots.contains(&(root, p.clone())) {
                    roots.push((root, p));
                }
            }
        };
        for name in ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"] {
            add(Root::Programs, var(name));
        }
        add(Root::Local, var("LOCALAPPDATA"));
        add(Root::Itch, var("APPDATA").map(|a| a.join("itch/apps")));
        if let Some(home) = var("USERPROFILE") {
            for place in ["Downloads", "Desktop"] {
                add(Root::Loose, Some(home.join(place)));
            }
            add(Root::Home, Some(home));
        }
        for library in steam() {
            add(Root::Steam, Some(library.join("steamapps/common")));
        }
        Self {
            path: command::fresh_path(),
            roots,
            entries: installed(),
            pointed,
        }
    }

    /// A folder of a test in place of the PC: `Program Files`, `AppData/Local`,
    /// `AppData/Roaming`, `Steam`, `Downloads` and `Desktop` as on a real one,
    /// `bin` for the PATH, and `installed.txt` with "name|version" on each line.
    fn stand_in(pc: &Path, pointed: Vec<(String, PathBuf)>) -> Self {
        let list = std::fs::read_to_string(pc.join("installed.txt")).unwrap_or_default();
        let entries = list.lines().filter_map(|l| {
            let (name, version) = l.split_once('|')?;
            Some(Entry {
                name: name.trim().into(),
                version: version.trim().into(),
            })
        });
        Self {
            path: vec![pc.join("bin")],
            roots: vec![
                (Root::Programs, pc.join("Program Files")),
                (Root::Local, pc.join("AppData/Local")),
                (Root::Itch, pc.join("AppData/Roaming/itch/apps")),
                (Root::Steam, pc.join("Steam/steamapps/common")),
                (Root::Loose, pc.join("Downloads")),
                (Root::Loose, pc.join("Desktop")),
                (Root::Home, pc.to_path_buf()),
            ],
            entries: entries.collect(),
            pointed,
        }
    }

    fn on_path(&self, names: &[&str]) -> Option<PathBuf> {
        names.iter().find_map(|name| {
            self.path.iter().find_map(|dir| {
                [".exe", ".cmd", ".bat"]
                    .iter()
                    .map(|e| dir.join(format!("{name}{e}")))
                    .find(|p| p.is_file())
            })
        })
    }

    /// Looks for one thing.
    pub fn look(&self, thing: &'static Thing) -> Option<Found> {
        let found = |program: Option<PathBuf>, version: Option<String>, loose: bool| {
            Some(Found {
                thing,
                program,
                version,
                loose,
            })
        };
        let entry = self.entries.iter().find(|e| {
            thing
                .entries
                .iter()
                .any(|n| like(&e.name, n) || like(&e.name, &format!("{n} *")))
        });
        let listed = entry.and_then(|e| plain_version(&e.version));
        if let Some((_, file)) = self.pointed.iter().find(|(id, _)| id == thing.id) {
            if file.is_file() {
                let version = plain_version(&file.to_string_lossy());
                return found(Some(file.clone()), version, false);
            }
        }
        if let Some(file) = self.on_path(thing.run) {
            return found(Some(file), listed, false);
        }
        for loose in [false, true] {
            for (root, pattern) in thing.places {
                for (_, dir) in self.roots.iter().filter(|(r, _)| r == root) {
                    if (*root == Root::Loose) != loose {
                        continue;
                    }
                    if let Some(file) = fitting(dir, pattern).into_iter().next() {
                        let inside = file.strip_prefix(dir).unwrap_or(&file);
                        let version = plain_version(&inside.to_string_lossy());
                        return found(Some(file.clone()), version.or(listed), loose);
                    }
                }
            }
        }
        entry.and_then(|_| found(None, listed, false))
    }

    /// Everything the app knows that is here.
    pub fn all(&self) -> Vec<Found> {
        THINGS.iter().filter_map(|t| self.look(t)).collect()
    }

    /// Programs may be started from here: a place they are installed in, the
    /// saved PATH, or a file the person pointed to. Never downloads, temporary
    /// folders or something inside a project.
    fn trusted(&self, found: &Found, projects: &[PathBuf]) -> bool {
        let Some(program) = &found.program else {
            return false;
        };
        // However it is written: other capitals, a short name, a link.
        let real = |p: &Path| dunce::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        // The folder: placeholders of the Store cannot be opened themselves.
        let place = real(program.parent().unwrap_or(program));
        !found.loose
            && program.is_absolute()
            && !place.starts_with(real(&std::env::temp_dir()))
            && !projects.iter().any(|p| place.starts_with(real(p)))
    }

    /// Fills in the version by asking the program itself, if it can be asked.
    /// `None`: it is not really there, such as the Windows Store's placeholder
    /// for Python, which is a file too.
    pub fn asked(&self, found: Found, projects: &[PathBuf]) -> Option<Found> {
        let Some(words) = found.thing.version else {
            return Some(found);
        };
        if !self.trusted(&found, projects) {
            return Some(found);
        }
        let program = found.program.clone()?;
        let version = say_version(&program, words)?;
        Some(Found {
            version: Some(version),
            ..found
        })
    }
}

/// What a program answers to `--version`. Kept until the file changes.
fn say_version(program: &Path, words: &[&str]) -> Option<String> {
    type Kept = HashMap<PathBuf, (Option<SystemTime>, Option<String>)>;
    static KEPT: Mutex<Option<Kept>> = Mutex::new(None);
    // The link's own age: placeholders of the Store cannot be opened.
    let age = std::fs::symlink_metadata(program)
        .and_then(|m| m.modified())
        .ok();
    let kept = || KEPT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((then, said)) = kept().as_ref().and_then(|k| k.get(program)) {
        // One that did not work is asked again: it may be installed by now.
        if *then == age && said.is_some() {
            return said.clone();
        }
    }
    let said = start_for_version(program, words);
    kept()
        .get_or_insert_default()
        .insert(program.to_path_buf(), (age, said.clone()));
    said
}

fn start_for_version(program: &Path, words: &[&str]) -> Option<String> {
    use std::io::Read;
    const PATIENCE: Duration = Duration::from_secs(8);
    let mut cmd = Command::new(program);
    cmd.args(words)
        // Not a folder in which something could wait to be loaded.
        .current_dir(std::env::var_os("SystemRoot").map_or_else(std::env::temp_dir, PathBuf::from))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .env("NoDefaultCurrentDirectoryInExePath", "1");
    for (key, _) in std::env::vars_os() {
        if command::secret_variable(&key.to_string_lossy()) {
            cmd.env_remove(key);
        }
    }
    let (mut child, group) = command::start(&mut cmd, program).ok()?;
    let out = child.stdout.take()?;
    let (tell, told) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut text = Vec::new();
        let _ = out.take(4_096).read_to_end(&mut text);
        let _ = tell.send(String::from_utf8_lossy(&text).to_string());
    });
    let until = Instant::now() + PATIENCE;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(20)),
            _ => break None,
        }
    };
    if status.is_none() {
        let _ = child.kill();
        let _ = child.wait();
    }
    // Ends what it may have started, so the reader ends too.
    drop(group);
    let text = told.recv_timeout(Duration::from_secs(1)).ok()?;
    status.filter(|s| s.success())?;
    text.lines().find_map(plain_version)
}

/// Checks a program the person chose in Windows' own dialog, such as an engine
/// that comes as a zip. The answer is what to keep.
pub fn point(id: &str, file: &Path, projects: &[PathBuf]) -> crate::Result<PathBuf> {
    let wrong = |m: &str| Err(crate::Error::new(crate::ErrorCode::Invalid, m));
    let Some(thing) = THINGS.iter().find(|t| t.id == id) else {
        return wrong("The app does not know this program.");
    };
    let Ok(file) = dunce::canonicalize(file) else {
        return wrong("This file does not exist.");
    };
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    let known = thing
        .places
        .iter()
        .filter_map(|(_, p)| p.rsplit('/').next())
        .map(str::to_string)
        .chain(thing.run.iter().map(|r| format!("{r}.exe")))
        .any(|p| like(&name, &p));
    if !file.is_file() || !known || !name.to_lowercase().ends_with(".exe") {
        return wrong(&format!("This does not look like {}.", thing.name));
    }
    let real = |p: &PathBuf| dunce::canonicalize(p).unwrap_or_else(|_| p.clone());
    if projects.iter().any(|p| file.starts_with(real(p))) {
        return wrong("Programs inside a project are not used as tools.");
    }
    Ok(file)
}

// ------------------------------------------------------- what only Windows has

#[cfg(not(windows))]
fn steam() -> Vec<PathBuf> {
    Vec::new()
}
#[cfg(not(windows))]
fn installed() -> Vec<Entry> {
    Vec::new()
}

#[cfg(windows)]
use registry::{installed, steam};

#[cfg(windows)]
mod registry {
    use super::Entry;
    use std::path::PathBuf;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER,
        HKEY_LOCAL_MACHINE, KEY_READ, RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    /// One text of the registry. Names such as %USERPROFILE% in it are filled in.
    fn text(root: HKEY, key: &str, name: &str) -> Option<String> {
        let (key, name) = (wide(key), wide(name));
        let mut into = vec![0u16; 16_384];
        let mut size = (into.len() * 2) as u32;
        // SAFETY: both names end with zero, and `into` has the bytes `size` promises.
        let code = unsafe {
            RegGetValueW(
                root,
                key.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ,
                std::ptr::null_mut(),
                into.as_mut_ptr().cast(),
                &mut size,
            )
        };
        (code == 0).then(|| {
            let long = (size as usize / 2).min(into.len());
            String::from_utf16_lossy(&into[..long])
                .trim_end_matches('\0')
                .to_string()
        })
    }

    fn keys(root: HKEY, key: &str) -> Vec<String> {
        const MOST: u32 = 3_000;
        let name = wide(key);
        let mut open: HKEY = std::ptr::null_mut();
        // SAFETY: the name ends with zero, and `open` is a place for the answer.
        if unsafe { RegOpenKeyExW(root, name.as_ptr(), 0, KEY_READ, &mut open) } != 0 {
            return Vec::new();
        }
        let mut all = Vec::new();
        for n in 0..MOST {
            // Windows allows 255 characters for a key's name.
            let mut into = [0u16; 256];
            let mut long = into.len() as u32;
            // SAFETY: `open` is open until the end of this function, and `into`
            // has the room `long` promises.
            let code = unsafe {
                RegEnumKeyExW(
                    open,
                    n,
                    into.as_mut_ptr(),
                    &mut long,
                    std::ptr::null(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if code != 0 {
                break;
            }
            all.push(String::from_utf16_lossy(&into[..long as usize]));
        }
        // SAFETY: opened above and closed once.
        unsafe { RegCloseKey(open) };
        all
    }

    /// Steam's libraries, from its own list.
    pub fn steam() -> Vec<PathBuf> {
        let Some(home) = text(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath") else {
            return Vec::new();
        };
        let home = PathBuf::from(home);
        let list = std::fs::read_to_string(home.join("steamapps/libraryfolders.vdf"));
        let more = list.unwrap_or_default();
        let more = more.lines().filter_map(|l| {
            let place = l.trim().strip_prefix("\"path\"")?.trim().trim_matches('"');
            Some(PathBuf::from(place.replace(r"\\", r"\")))
        });
        std::iter::once(home).chain(more).collect()
    }

    pub fn installed() -> Vec<Entry> {
        const LISTS: [(HKEY, &str); 3] = [
            (
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
            (
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
            (
                HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
        ];
        let mut all = Vec::new();
        for (root, list) in LISTS {
            for key in keys(root, list) {
                let key = format!(r"{list}\{key}");
                if let Some(name) = text(root, &key, "DisplayName").filter(|n| !n.is_empty()) {
                    all.push(Entry {
                        version: text(root, &key, "DisplayVersion").unwrap_or_default(),
                        name,
                    });
                }
            }
        }
        all
    }
}
