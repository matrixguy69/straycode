//! A project's own keys, such as the token of a Discord bot.
//!
//! The person types a key into a field of the app. It goes from there into the
//! project's `.env` and nowhere else: the model learns that it is there, never
//! what it is. What a program prints is cleaned of it before anybody else gets
//! to see it. Git is kept away from the file before the key is written.

use crate::{files, git, Error, ErrorCode, Project, Result};
use ignore::gitignore::GitignoreBuilder;
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex, MutexGuard,
    },
    time::{Duration, Instant},
};

pub const FILE: &str = ".env";
const IGNORE: &str = ".gitignore";
/// A real one has a few lines.
const MOST_BYTES: usize = 64 * 1024;
const LONGEST: usize = 4_096;
const SHORTEST: usize = 6;
/// Folders in which `.env` files are looked for, so that they can be hidden.
const MOST_FOLDERS: usize = 1_000;

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

/// What the model asks for: the name of a key, and what it is needed for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wish {
    pub name: String,
    pub why: String,
}

impl Wish {
    pub fn new(name: &str, why: &str) -> Result<Self> {
        check_name(name)?;
        crate::connectors::no_cookie(&format!("{name} {why}"))?;
        let why = why.split_whitespace().collect::<Vec<_>>().join(" ");
        if why.is_empty() {
            return Err(invalid("Say in one sentence what the key is needed for."));
        }
        Ok(Self {
            name: name.into(),
            why: why.chars().take(200).collect(),
        })
    }
}

/// Names that change what programs do instead of holding a key.
const STEERS: &[&str] = &[
    "PATH",
    "PATHEXT",
    "COMSPEC",
    "SYSTEMROOT",
    "WINDIR",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "NODE_OPTIONS",
    "NODE_PATH",
    "NODE_TLS_REJECT_UNAUTHORIZED",
    "PERL5OPT",
    "RUBYOPT",
    "JAVA_TOOL_OPTIONS",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
];

pub fn check_name(name: &str) -> Result<()> {
    let good = (2..=64).contains(&name.len())
        && name.starts_with(|c: char| c.is_ascii_uppercase())
        && name
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_');
    if !good {
        return Err(invalid(
            "The name of a key has capital letters, digits and _ only, such as DISCORD_TOKEN.",
        ));
    }
    let steers = ["PYTHON", "LD_", "DYLD_", "GIT_", "NPM_CONFIG_", "PATCHBAY_"];
    if STEERS.contains(&name) || steers.iter().any(|s| name.starts_with(s)) {
        return Err(invalid(format!(
            "{name} changes what programs do; it is not a key."
        )));
    }
    Ok(())
}

/// What was typed or pasted, as a value. Many copy the whole line.
fn tidy(name: &str, typed: &str) -> Result<String> {
    let mut value = typed.trim();
    if let Some(rest) = value.strip_prefix(name) {
        if let Some(rest) = rest.trim_start().strip_prefix('=') {
            value = rest.trim();
        }
    }
    for quote in ['"', '\''] {
        let inner = value
            .strip_prefix(quote)
            .and_then(|v| v.strip_suffix(quote));
        value = inner.unwrap_or(value);
    }
    if value.chars().any(char::is_control) {
        return Err(invalid("A key is one line. Copy only the key itself."));
    }
    if value.len() < SHORTEST {
        return Err(invalid("That is too short to be a key."));
    }
    if value.len() > LONGEST {
        return Err(invalid("That is too long to be a key."));
    }
    Ok(value.into())
}

/// The value as all the usual readers of `.env` files understand it.
fn quoted(value: &str) -> Result<String> {
    let plain = |c: char| c.is_ascii_alphanumeric() || "_-./+:@~%,=!*?&".contains(c);
    if value.chars().all(plain) {
        Ok(value.into())
    } else if !value.contains('\'') {
        Ok(format!("'{value}'"))
    } else if !value.contains(['"', '\\', '$', '`']) {
        Ok(format!("\"{value}\""))
    } else {
        Err(invalid(
            "This key mixes quotes and other special characters, which .env files can't hold. Make a new one, if the service lets you.",
        ))
    }
}

fn name_in(line: &str) -> Option<&str> {
    let line = line.trim_start();
    let line = line.strip_prefix("export ").unwrap_or(line);
    if line.starts_with('#') {
        return None;
    }
    let (name, _) = line.split_once('=')?;
    let name = name.trim();
    (!name.is_empty() && !name.contains(char::is_whitespace)).then_some(name)
}

/// Where something in a folder of the project lies.
fn within(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.into()
    } else {
        format!("{folder}/{name}")
    }
}

/// A file with text in it, or `None` when there is none. A link is refused:
/// what is written there would land somewhere else.
fn own_text(project: &Project, path: &str) -> Result<Option<files::TextFile>> {
    let entry = project.resolve_entry(path)?;
    match std::fs::symlink_metadata(&entry) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
        Ok(meta) if !meta.is_file() => {
            return Err(Error::forbidden(format!(
                "{path} is a link or a folder, so no key is written there."
            )))
        }
        Ok(meta) if meta.len() > MOST_BYTES as u64 => {
            return Err(invalid(format!("{path} is too long to add a key to it.")))
        }
        Ok(_) => {}
    }
    drop(entry);
    files::read_text(project, path).map(Some)
}

/// Swaps the whole file in, so a crash leaves the old one, and another name of
/// the same file (a hard link) keeps what it had.
fn put(project: &Project, path: &str, text: &str, like: Option<&files::TextFile>) -> Result<()> {
    let text = match like {
        Some(f) if f.eol == files::Eol::Crlf => text.replace('\n', "\r\n"),
        _ => text.into(),
    };
    let entry = project.resolve_entry(path)?;
    files::replace_file(&entry, text.as_bytes())
}

/// Whether the project's own rules keep this folder's `.env` out of Git.
fn ignored(project: &Project, folder: &str) -> Result<bool> {
    let mut verdict = false;
    let parts: Vec<&str> = folder.split('/').filter(|p| !p.is_empty()).collect();
    // Rules further down count more, and among them the last one.
    for depth in 0..=parts.len() {
        let here = parts[..depth].join("/");
        let Some(rules) = own_text(project, &within(&here, IGNORE))? else {
            continue;
        };
        let mut builder = GitignoreBuilder::new("");
        for line in rules.text.lines() {
            // A line that is no pattern is none for Git either.
            let _ = builder.add_line(None, line);
        }
        let Ok(rules) = builder.build() else { continue };
        let rest = parts[depth..].join("/");
        let found = rules.matched_path_or_any_parents(within(&rest, FILE), false);
        if !found.is_none() {
            verdict = found.is_ignore();
        }
    }
    Ok(verdict)
}

/// Makes sure that Git leaves the file alone, before there is anything in it.
fn keep_from_git(project: &Project, folder: &str) -> Result<()> {
    if ignored(project, folder)? {
        return Ok(());
    }
    let path = within(folder, IGNORE);
    let old = own_text(project, &path)?;
    let mut text = old.as_ref().map_or(String::new(), |f| f.text.clone());
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str("# Keys stay on this PC\n");
    text.push_str(FILE);
    text.push('\n');
    put(project, &path, &text, old.as_ref())?;
    if ignored(project, folder)? {
        Ok(())
    } else {
        Err(invalid(format!(
            "{path} could not be changed so that Git leaves the key alone, so it was not saved."
        )))
    }
}

const TRACKED: &str = "Git already keeps a copy of .env in this project, so a key in it would stay in its history. Take the file out of Git first, then try again.";

/// Git's list of files has `.env` in it: ignoring it would not help then.
fn in_index(project: &Project, folder: &str) -> bool {
    let path = within(folder, FILE);
    let Ok(index) = project.resolve(".git/index") else {
        return false;
    };
    let Ok(bytes) = std::fs::read(&index) else {
        return false;
    };
    // An entry is: the length of the name in the last byte, the name, a zero.
    let mut entry = vec![path.len().min(255) as u8];
    entry.extend_from_slice(path.as_bytes());
    entry.push(0);
    bytes.windows(entry.len()).any(|w| w == entry)
}

fn shown_by_git(project: &Project, folder: &str) -> bool {
    let path = within(folder, FILE);
    project.resolve(".git").is_ok()
        && matches!(git::state(project), Ok(git::State::Ready(s)) if s.files.iter().any(|f| f.path == path))
}

/// Writes a key into `.env` in this folder of the project ("" is the top).
/// Errors never have the key in them.
pub fn save(project: &Project, folder: &str, name: &str, typed: &str) -> Result<()> {
    check_name(name)?;
    // Whoever has it is that person at Roblox, so no program gets it.
    crate::connectors::no_cookie(&format!("{name} {typed}"))?;
    let value = tidy(name, typed)?;
    let line = format!("{name}={}", quoted(&value)?);
    let folder = folder.replace('\\', "/");
    if !project.resolve_for_write(&folder)?.is_dir() {
        return Err(invalid("That is not a folder of the project."));
    }
    let path = within(&folder, FILE);
    let old = own_text(project, &path)?;
    if in_index(project, &folder) {
        return Err(invalid(TRACKED));
    }
    keep_from_git(project, &folder)?;
    let mut lines: Vec<&str> = old
        .as_ref()
        .map_or(Vec::new(), |f| f.text.lines().collect());
    let at = lines.iter().position(|l| name_in(l) == Some(name));
    // A second line with this name would win in some readers.
    lines.retain(|l| name_in(l) != Some(name));
    lines.insert(at.unwrap_or(lines.len()), &line);
    put(project, &path, &(lines.join("\n") + "\n"), old.as_ref())?;
    SAVED.fetch_add(1, Ordering::SeqCst);
    if shown_by_git(project, &folder) {
        match &old {
            Some(f) => put(project, &path, &f.text, old.as_ref())?,
            None => std::fs::remove_file(project.resolve_entry(&path)?)?,
        }
        return Err(invalid(TRACKED));
    }
    Ok(())
}

/// The names in `.env`, never the values. For the model.
pub fn names(project: &Project, folder: &str) -> Vec<String> {
    let mut all: Vec<String> = read(project, folder, FILE)
        .into_iter()
        .filter(|(_, value)| !value.is_empty())
        .map(|(name, _)| name)
        .collect();
    all.dedup();
    all
}

pub fn has(project: &Project, folder: &str, name: &str) -> bool {
    names(project, folder).iter().any(|n| n == name)
}

fn unquoted(value: &str) -> &str {
    let value = value.trim();
    for quote in ['"', '\'', '`'] {
        if let Some(rest) = value.strip_prefix(quote) {
            if let Some(end) = rest.find(quote) {
                return &rest[..end];
            }
        }
    }
    // Behind a space, # begins a comment.
    value.split(" #").next().unwrap_or("").trim_end()
}

fn read(project: &Project, folder: &str, file: &str) -> Vec<(String, String)> {
    let Ok(Some(text)) = own_text(project, &within(folder, file)) else {
        return Vec::new();
    };
    text.text
        .lines()
        .filter_map(|line| {
            let name = name_in(line)?;
            let (_, value) = line.split_once('=')?;
            Some((name.to_string(), unquoted(value).to_string()))
        })
        .collect()
}

/// A value that is worth hiding. Hiding "production" or a port would only make
/// what a program says hard to read.
fn is_key(name: &str, value: &str) -> bool {
    const WORDS: &[&str] = &[
        "true",
        "false",
        "development",
        "production",
        "staging",
        "localhost",
        "default",
        "disabled",
        "enabled",
        "postgres",
        "changeme",
        "undefined",
    ];
    let name = name.to_uppercase();
    let sounds = [
        "KEY",
        "TOKEN",
        "SECRET",
        "PASS",
        "PWD",
        "CREDENTIAL",
        "PRIVATE",
        "AUTH",
        "WEBHOOK",
        "DSN",
        "SALT",
        "COOKIE",
        "SESSION",
    ]
    .iter()
    .any(|s| name.contains(s));
    if WORDS.contains(&value.to_lowercase().as_str()) {
        return false;
    }
    if sounds {
        return value.len() >= SHORTEST;
    }
    let words = value
        .chars()
        .all(|c| c.is_alphabetic() || " -_./,'!".contains(c));
    let address = value.contains("://")
        && !value.contains(['@', '?'])
        && value
            .split('/')
            .all(|part| part.len() < 20 || part.contains('.'));
    value.len() >= 8 && !words && !address
}

/// Counts the keys saved since the app was started.
static SAVED: AtomicU64 = AtomicU64::new(0);

/// Goes up whenever a key was written.
pub fn saved() -> u64 {
    SAVED.load(Ordering::SeqCst)
}

/// How long what was read from the files counts. A key saved by the app counts at once.
const FRESH: Duration = Duration::from_secs(1);

/// The keys of a project, to take them out of what programs write. Reads the
/// files again each time, because a key may come while a program runs; what was
/// a key once stays hidden.
pub struct Hidden {
    project: Project,
    folder: String,
    known: Mutex<Vec<(String, String)>>,
    /// When the files were read, and how many keys had been saved by then.
    read: Mutex<Option<(Instant, u64)>>,
}

impl Hidden {
    pub fn of(project: &Project, folder: &str) -> Self {
        let hidden = Self {
            project: project.clone(),
            folder: folder.replace('\\', "/"),
            known: Mutex::default(),
            read: Mutex::default(),
        };
        hidden.refresh();
        hidden
    }

    fn known(&self) -> MutexGuard<'_, Vec<(String, String)>> {
        self.known.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Every such file of the project, by its folder and name, the upper ones
    /// first. Links are not followed. What packages bring is left out.
    fn files(&self) -> Vec<(String, String)> {
        const SKIP: [&str; 10] = [
            ".git",
            "node_modules",
            "target",
            ".venv",
            "venv",
            "dist",
            "build",
            ".next",
            "__pycache__",
            "vendor",
        ];
        let mut found = Vec::new();
        let mut open = std::collections::VecDeque::from([String::new()]);
        if !self.folder.is_empty() {
            open.push_back(self.folder.clone());
        }
        let mut seen = 0;
        while let Some(folder) = open.pop_front().filter(|_| seen < MOST_FOLDERS) {
            seen += 1;
            let all = std::fs::read_dir(self.project.root().join(&folder));
            for entry in all.into_iter().flatten().flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                let kind = entry.file_type();
                if kind.as_ref().is_ok_and(|t| t.is_dir()) {
                    let lower = name.to_lowercase();
                    if !SKIP.contains(&lower.as_str()) {
                        open.push_back(within(&folder, &name));
                    }
                } else if is_env(&name) && !found.contains(&(folder.clone(), name.clone())) {
                    found.push((folder.clone(), name));
                }
            }
        }
        found
    }

    /// Reads the files again, also if that was just done.
    pub fn refresh(&self) {
        let now = (Instant::now(), SAVED.load(Ordering::SeqCst));
        *self.read.lock().unwrap_or_else(|e| e.into_inner()) = Some(now);
        let mut found = Vec::new();
        for (folder, name) in self.files() {
            found.extend(read(&self.project, &folder, &name));
        }
        let mut known = self.known();
        for (name, value) in found {
            if is_key(&name, &value) && !known.iter().any(|(_, v)| *v == value) {
                known.push((name, value));
            }
        }
        // A longer one may have a shorter one in it.
        known.sort_by_key(|(_, value)| std::cmp::Reverse(value.len()));
    }

    fn refresh_if_old(&self) {
        let read = *self.read.lock().unwrap_or_else(|e| e.into_inner());
        let saved = SAVED.load(Ordering::SeqCst);
        if !read.is_some_and(|(at, seen)| seen == saved && at.elapsed() < FRESH) {
            self.refresh();
        }
    }

    /// The text without the keys. `starts`, `ends`: it is a piece of something
    /// longer that goes on before or after it, so a part of a key at that end
    /// is hidden too.
    pub fn hide(&self, text: &str, starts: bool, ends: bool) -> String {
        self.refresh_if_old();
        let known = self.known();
        let mut out = text.to_string();
        for (name, value) in known.iter() {
            let mark = format!("[{name} hidden]");
            for way in ways(value) {
                if out.contains(&way) {
                    out = out.replace(&way, &mark);
                }
            }
        }
        for (name, value) in known.iter() {
            let mark = format!("[{name} hidden]");
            let cuts = || (1..value.len()).filter(|i| value.is_char_boundary(*i));
            if starts {
                let part = cuts()
                    .map(|i| &value[i..])
                    .find(|p| p.len() >= PART && out.starts_with(p));
                if let Some(part) = part {
                    out = format!("{mark}{}", &out[part.len()..]);
                }
            }
            if ends {
                let part = cuts()
                    .rev()
                    .map(|i| &value[..i])
                    .find(|p| p.len() >= PART && out.ends_with(p));
                if let Some(part) = part {
                    out.truncate(out.len() - part.len());
                    out.push_str(&mark);
                }
            }
        }
        out
    }

    /// The names of the keys that are in these bytes.
    pub fn inside(&self, bytes: &[u8]) -> Vec<String> {
        self.refresh_if_old();
        let text = String::from_utf8_lossy(bytes);
        self.known()
            .iter()
            .filter(|(_, value)| ways(value).iter().any(|w| text.contains(w)))
            .map(|(name, _)| name.clone())
            .collect()
    }
}

/// This much of a key at the edge of a text is still worth hiding.
const PART: usize = 4;

/// How a program may write a value without meaning any harm.
fn ways(value: &str) -> Vec<String> {
    use base64::{engine::general_purpose as b64, Engine};
    let mut all = vec![value.to_string()];
    let json = serde_json::to_string(value).unwrap_or_default();
    all.push(json.trim_matches('"').to_string());
    let percent: String = value
        .bytes()
        .map(|b| match b {
            b'0'..=b'9' | b'A'..=b'Z' | b'a'..=b'z' | b'-' | b'.' | b'_' | b'~' => {
                char::from(b).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect();
    all.push(percent);
    if value.len() >= 12 {
        all.push(b64::STANDARD_NO_PAD.encode(value));
        all.push(b64::URL_SAFE_NO_PAD.encode(value));
    }
    all.retain(|w| w.len() >= SHORTEST);
    all.dedup();
    all
}

/// Whether a file is one keys are kept in: `.env`, `.env.local`, `prod.env`, but
/// not an example of one.
pub fn is_env(path: &str) -> bool {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let name = name.to_lowercase();
    (name == FILE || name.starts_with(".env.") || name.ends_with(FILE))
        && ![".example", ".sample", ".template"]
            .iter()
            .any(|e| name.ends_with(e))
}

/// What a model may know of such a file: names, and which of them are empty.
pub fn without_values(text: &str) -> String {
    let mut out = String::new();
    for line in text.lines() {
        let bare = line.trim_start_matches(['#', ' ', '\t']);
        let shown = match bare.split_once('=') {
            Some((name, value)) if name_in(bare).is_some() => {
                let mark = if line.trim_start().starts_with('#') {
                    "# "
                } else {
                    ""
                };
                let value = if value.trim().is_empty() {
                    ""
                } else {
                    "[hidden]"
                };
                format!("{mark}{}={value}", name.trim())
            }
            _ if bare.is_empty() => String::new(),
            // A remark may hold an old key, and any other line goes on with one.
            _ => "[hidden]".into(),
        };
        out.push_str(&shown);
        out.push('\n');
    }
    out
}

/// Whether there is a key in it, so that only the person changes it.
pub fn holds_key(text: &[u8]) -> bool {
    String::from_utf8_lossy(text).lines().any(|line| {
        let value = line.split_once('=').map_or("", |(_, v)| unquoted(v));
        name_in(line).is_some_and(|name| is_key(name, value))
    })
}

/// Refuses to let something out of the project that has one of its keys in it:
/// a page for a friend, or a commit.
pub fn refuse_with_key(project: &Project, what: &str, bytes: &[u8]) -> Result<()> {
    let found = Hidden::of(project, "").inside(bytes);
    if found.is_empty() {
        return Ok(());
    }
    Err(Error::forbidden(format!(
        "{what} has your {} in it, so it stays here. A key must not be in a file others get.",
        found.join(" and ")
    )))
}

/// The same for files that are about to be committed.
pub fn refuse_files_with_key(project: &Project, paths: &[String]) -> Result<()> {
    let hidden = Hidden::of(project, "");
    if hidden.known().is_empty() {
        return Ok(());
    }
    for path in paths {
        // One that is gone, or too large to be text, says nothing.
        let Ok(held) = project.resolve(path) else {
            continue;
        };
        let small = held
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= files::MAX_TEXT_BYTES);
        let Some(bytes) = small.then(|| std::fs::read(&held).ok()).flatten() else {
            continue;
        };
        let found = hidden.inside(&bytes);
        if !found.is_empty() {
            return Err(Error::forbidden(format!(
                "{path} has your {} in it. A key in Git stays in its history, so nothing was committed.",
                found.join(" and ")
            )));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const KEY: &str = "MTk4Nj.Gx4-Zz_ab9/cd+ef12345";

    fn project() -> (tempfile::TempDir, Project) {
        let t = tempfile::tempdir().unwrap();
        fs::create_dir(t.path().join("proj")).unwrap();
        let p = Project::open(&t.path().join("proj")).unwrap();
        (t, p)
    }
    fn text(p: &Project, name: &str) -> String {
        fs::read_to_string(p.root().join(name)).unwrap_or_default()
    }

    #[test]
    fn a_key_goes_into_the_file_and_git_is_kept_away_first() {
        let (_t, p) = project();
        fs::write(p.root().join(".gitignore"), "node_modules").unwrap();
        fs::write(
            p.root().join(".env"),
            "# mine\r\nPORT=3000\r\nBOT=old\r\nBOT=older\r\n",
        )
        .unwrap();
        save(&p, "", "BOT", KEY).unwrap();
        assert_eq!(
            text(&p, ".env"),
            format!("# mine\r\nPORT=3000\r\nBOT={KEY}\r\n")
        );
        assert!(text(&p, ".gitignore").starts_with("node_modules\n"));
        assert!(ignored(&p, "").unwrap());
        // A second one changes nothing more there, and replaces the first.
        let rules = text(&p, ".gitignore");
        save(&p, "", "BOT", &format!(" BOT = \"{KEY}x\" ")).unwrap();
        assert_eq!(text(&p, ".gitignore"), rules);
        assert!(text(&p, ".env").ends_with(&format!("BOT={KEY}x\r\n")));
        assert_eq!(names(&p, ""), ["PORT", "BOT"]);
        assert!(has(&p, "", "BOT") && !has(&p, "", "OTHER"));
    }

    #[test]
    fn a_rule_that_opens_the_file_again_does_not_count_as_ignored() {
        let (_t, p) = project();
        fs::create_dir(p.root().join("bot")).unwrap();
        fs::write(p.root().join(".gitignore"), ".env\n!.env\n").unwrap();
        save(&p, "", "BOT", KEY).unwrap();
        assert!(text(&p, ".gitignore").ends_with("\n.env\n"));
        fs::write(p.root().join("bot/.gitignore"), "!.env\n").unwrap();
        assert!(!ignored(&p, "bot").unwrap());
        save(&p, "bot", "BOT", KEY).unwrap();
        assert!(ignored(&p, "bot").unwrap() && has(&p, "bot", "BOT"));
        assert!(save(&p, "..", "BOT", KEY).is_err());
        assert!(save(&p, "missing", "BOT", KEY).is_err());
        assert!(save(&p, ".git", "BOT", KEY).is_err());
    }

    #[test]
    fn what_was_typed_is_looked_at_before_it_is_written() {
        let (_t, p) = project();
        for bad in ["", "abc", "one\ntwo words", "BOT=", "a'b\"c$d-1234"] {
            let e = save(&p, "", "BOT", bad).unwrap_err();
            assert!(bad.len() < 6 || !e.message.contains(bad));
        }
        assert!(save(&p, "", "BOT", &"x".repeat(5_000)).is_err());
        assert!(!p.exists(".env"), "nothing was written");
        for name in [
            "PATH",
            "NODE_OPTIONS",
            "PYTHONSTARTUP",
            "bot",
            "A B",
            "A=B",
            "A\nB",
            "LD_PRELOAD",
            "",
        ] {
            assert!(Wish::new(name, "x").is_err(), "{name:?}");
            assert!(save(&p, "", name, KEY).is_err(), "{name:?}");
        }
        save(&p, "", "ODD", "pass word#1 $x").unwrap();
        assert_eq!(text(&p, ".env"), "ODD='pass word#1 $x'\n");
        assert_eq!(read(&p, "", FILE)[0].1, "pass word#1 $x");
        let wish = Wish::new("DISCORD_TOKEN", " for\n the  bot ").unwrap();
        assert_eq!(wish.why, "for the bot");
    }

    /// A file link needs a right most people don't have; the other two don't.
    #[cfg(windows)]
    #[test]
    fn an_env_file_that_leads_elsewhere_gets_nothing() {
        let (t, p) = project();
        let outside = t.path().join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("own.txt"), "A=1\n").unwrap();
        let link = p.root().join(".env");
        let mk = |how: &str, to: &std::path::Path| {
            let done = std::process::Command::new("cmd")
                .args(["/C", "mklink", how])
                .args([&link, to])
                .output()
                .unwrap();
            assert!(done.status.success());
        };
        mk("/J", &outside);
        assert_eq!(
            save(&p, "", "BOT", KEY).unwrap_err().code,
            ErrorCode::Forbidden
        );
        fs::remove_dir(&link).unwrap();
        // The same file under two names: only the one in the project changes.
        mk("/H", &outside.join("own.txt"));
        save(&p, "", "BOT", KEY).unwrap();
        assert_eq!(
            fs::read_to_string(outside.join("own.txt")).unwrap(),
            "A=1\n"
        );
        fs::remove_file(&link).unwrap();
        if std::os::windows::fs::symlink_file(outside.join("own.txt"), &link).is_ok() {
            assert!(save(&p, "", "BOT", KEY).is_err());
            assert_eq!(
                fs::read_to_string(outside.join("own.txt")).unwrap(),
                "A=1\n"
            );
            fs::remove_file(&link).unwrap();
        }
        // The same for the list of what Git leaves out.
        fs::remove_file(p.root().join(".gitignore")).unwrap();
        let done = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .args([&p.root().join(".gitignore"), &outside])
            .output()
            .unwrap();
        assert!(done.status.success());
        assert!(save(&p, "", "BOT", KEY).is_err());
        assert!(!p.exists(".env"), "Git first, then the key");
    }

    #[test]
    fn a_file_git_already_has_gets_no_key() {
        let (_t, p) = project();
        let git = |args: &[&str]| {
            std::process::Command::new("git")
                .args(args)
                .current_dir(p.root())
                .output()
                .unwrap()
        };
        fs::write(p.root().join(".env"), "A=1\n").unwrap();
        assert!(git(&["init", "-q"]).status.success());
        assert!(git(&["add", "-f", ".env"]).status.success());
        let e = save(&p, "", "BOT", KEY).unwrap_err();
        assert!(e.message.contains("history"));
        assert_eq!(text(&p, ".env"), "A=1\n");
        assert!(in_index(&p, "") && !in_index(&p, "bot"));
        assert!(shown_by_git(&p, ""), "the second way sees it too");
        git(&["rm", "--cached", "-q", ".env"]);
        save(&p, "", "BOT", KEY).unwrap();
        assert!(!shown_by_git(&p, ""));
    }

    #[test]
    fn keys_are_taken_out_of_what_a_program_says() {
        let (_t, p) = project();
        let hidden = Hidden::of(&p, "");
        assert_eq!(hidden.hide(KEY, true, true), KEY, "nothing is known yet");
        // Written by somebody else, so it counts as soon as the files are read again.
        fs::write(p.root().join(".env"), "PORT=3000\nNODE_ENV=development\nAPP_NAME=\"My cool bot\"\nURL=https://api.example.com/v1\nDB=postgres://me:hunter2x@db.example.com/x # main\n").unwrap();
        save(&p, "", "BOT", KEY).unwrap();
        let said = format!(
            "Login with {KEY} in development on 3000 for My cool bot at https://api.example.com/v1"
        );
        assert_eq!(
            hidden.hide(&said, false, false),
            said.replace(KEY, "[BOT hidden]"),
            "found while the program was running"
        );
        let db = hidden.hide("x postgres://me:hunter2x@db.example.com/x", false, false);
        assert_eq!(db, "x [DB hidden]");
        for way in ways(KEY) {
            assert!(!hidden
                .hide(&format!("a{way}b"), false, false)
                .contains(&way));
        }
        // Cut in the middle, as at the edge of a long output.
        assert_eq!(hidden.hide(&KEY[9..], true, false), "[BOT hidden]");
        assert_eq!(
            hidden.hide(&format!("t {}", &KEY[..9]), false, true),
            "t [BOT hidden]"
        );
        // Another key takes its place, and the first stays hidden.
        save(&p, "", "BOT", "completely-new-1").unwrap();
        assert!(!hidden.hide(KEY, false, false).contains(KEY));
        assert_eq!(
            hidden.hide("completely-new-1", false, false),
            "[BOT hidden]"
        );
    }

    #[test]
    fn a_key_deep_in_the_project_is_known_as_well() {
        let (_t, p) = project();
        for dir in ["apps/bot/src", "node_modules/x"] {
            fs::create_dir_all(p.root().join(dir)).unwrap();
        }
        fs::write(p.root().join("apps/bot/.env"), format!("T_KEY={KEY}")).unwrap();
        fs::write(p.root().join("apps/bot/src/prod.env"), "O_KEY=another-one").unwrap();
        fs::write(p.root().join("node_modules/x/.env"), "N_KEY=of-a-package").unwrap();
        let said =
            Hidden::of(&p, "").hide(&format!("{KEY} another-one of-a-package"), false, false);
        assert_eq!(said, "[T_KEY hidden] [O_KEY hidden] of-a-package");
        assert!(refuse_with_key(&p, "This page", KEY.as_bytes()).is_err());
    }

    #[test]
    fn a_sign_in_cookie_is_not_kept_for_a_program() {
        let (_t, p) = project();
        let cookie = "_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this|_ABCDEF";
        for (name, value) in [("MY_KEY", cookie), ("ROBLOSECURITY", "abcdefgh")] {
            let e = save(&p, "", name, value).unwrap_err();
            assert!(e.message.contains("Roblox") && !e.message.contains("ABCDEF"));
        }
        assert!(Wish::new("ROBLOSECURITY", "to sign in").is_err());
        assert!(Wish::new("A_KEY", "the .ROBLOSECURITY cookie").is_err());
        assert!(!p.exists(".env") && !p.exists(".gitignore"));
    }

    #[test]
    fn a_model_gets_names_and_never_values() {
        let text =
            "# my keys\n#OLD=abcdef1\nexport A_TOKEN = \"line one\nline two\"\nPORT=3000\nEMPTY=\n";
        let told = without_values(text);
        assert_eq!(
            told,
            "[hidden]\n# OLD=[hidden]\nexport A_TOKEN=[hidden]\n[hidden]\nPORT=[hidden]\nEMPTY=\n"
        );
        assert!(holds_key(b"PORT=3000\nA_TOKEN='abcdef1'\n"));
        assert!(!holds_key(b"PORT=3000\nA_TOKEN=\n# A_TOKEN=abcdef1\n"));
        for path in [".env", "x/.ENV.local", "prod.env"] {
            assert!(is_env(path), "{path}");
        }
        for path in [".env.example", "env.js", "x/environment.ts"] {
            assert!(!is_env(path), "{path}");
        }
    }

    #[test]
    fn a_key_leaves_neither_with_a_page_nor_with_a_commit() {
        let (_t, p) = project();
        fs::create_dir(p.root().join("bot")).unwrap();
        save(&p, "bot", "BOT", KEY).unwrap();
        let page = format!("<script>const t = '{KEY}'</script>");
        let e = refuse_with_key(&p, "This page", page.as_bytes()).unwrap_err();
        assert!(e.message.contains("BOT") && !e.message.contains(KEY));
        assert!(refuse_with_key(&p, "This page", b"<h1>Hi</h1>").is_ok());
        fs::write(p.root().join("log.txt"), format!("x {KEY}")).unwrap();
        fs::write(p.root().join("a.txt"), "fine").unwrap();
        let files = |all: &[&str]| {
            let all: Vec<String> = all.iter().map(|s| s.to_string()).collect();
            refuse_files_with_key(&p, &all)
        };
        assert!(files(&["a.txt", "gone.txt"]).is_ok());
        let e = files(&["a.txt", "log.txt"]).unwrap_err();
        assert!(e.message.starts_with("log.txt has your BOT"));
    }
}
