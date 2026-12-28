//! Runs one program for the agent: no shell, no window, no input, a time limit,
//! and nothing left running afterwards.

pub use crate::fresh::fresh_path;

use super::provider::Stop;
use crate::{envfile::Hidden, sandbox::Held, Error, ErrorCode, Project, Result};
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard,
    },
    time::{Duration, Instant},
};

/// Kept from the start and again from the end of long output.
const KEEP: usize = 6_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Ending {
    Finished,
    TimedOut,
    Stopped,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Outcome {
    pub ending: Ending,
    /// `None` when the program did not end by itself.
    pub exit: Option<i32>,
    pub output: String,
    pub ms: u64,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

/// Signs nobody sees, that look like a space, or that turn the text around them
/// round: with them a line says something else than it shows.
pub fn hides(c: char) -> bool {
    matches!(c,
        '\u{a0}' | '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}' | '\u{1160}' | '\u{180e}'
        | '\u{2000}'..='\u{200f}' | '\u{2028}'..='\u{202f}' | '\u{205f}'..='\u{206f}'
        | '\u{3000}' | '\u{3164}' | '\u{feff}' | '\u{ffa0}' | '\u{e0000}'..='\u{e007f}')
}

/// A text for a card, with such signs written out. A space that does not break
/// and the joints of an emoji are harmless in a longer text and stay.
pub fn plain_to_see(text: &str) -> String {
    let stays = |c: char| {
        matches!(
            c,
            '\u{a0}' | '\u{200c}' | '\u{200d}' | '\u{202f}' | '\u{3000}'
        )
    };
    if !text.chars().any(|c| hides(c) && !stays(c)) {
        return text.into();
    }
    text.chars()
        .map(|c| {
            if hides(c) && !stays(c) {
                format!("[U+{:04X}]", c as u32)
            } else {
                c.to_string()
            }
        })
        .collect()
}

/// Splits a command line into words. Quotes group; nothing else is special, and
/// what only a shell would understand is refused rather than misread.
///
/// `^` means "the next character is not special" to cmd, and is an ordinary
/// character in `react@^18`. It stays in the word if a letter or digit follows:
/// before those it means nothing to cmd either. Anywhere else (`a ^& b`, at the
/// end of a line) somebody wanted a shell, and it is refused.
pub fn split(line: &str) -> Result<Vec<String>> {
    let line = line.trim();
    if line.is_empty() || line.len() > 2000 {
        return Err(invalid("A command needs between 1 and 2000 characters."));
    }
    let mut words = Vec::new();
    let mut word = String::new();
    let mut open: Option<char> = None;
    let mut started = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match (open, c) {
            (_, c) if c.is_control() && c != '\t' => {
                return Err(invalid("Only one command at a time, on one line."))
            }
            (_, c) if hides(c) => {
                return Err(invalid(format!(
                    "The command has a sign in it that nobody can see (U+{:04X}), so it was not run. Write it with plain letters and spaces.",
                    c as u32
                )))
            }
            (Some(q), c) if c == q => open = None,
            (Some(_), c) => word.push(c),
            (None, '"' | '\'') => {
                open = Some(c);
                started = true;
            }
            (None, ' ' | '\t') => {
                if started || !word.is_empty() {
                    words.push(std::mem::take(&mut word));
                }
                started = false;
            }
            (None, '^') if chars.peek().is_some_and(char::is_ascii_alphanumeric) => word.push(c),
            (None, '&' | '|' | '<' | '>' | ';' | '`' | '^') => {
                return Err(invalid(format!(
                    "Commands run without a shell, so \"{c}\" does not work. Run one program at a time and read its output."
                )))
            }
            (None, c) => word.push(c),
        }
    }
    if open.is_some() {
        return Err(invalid("A quote in the command is not closed."));
    }
    if started || !word.is_empty() {
        words.push(word);
    }
    Ok(words)
}

/// Finds the program to start. Windows would also look in the current folder,
/// where a hostile project could leave its own "npm"; this does not.
///
/// The PATH is read anew each time, so what was installed a moment ago is there.
pub fn find_program(project: &Project, name: &str) -> Result<PathBuf> {
    find_program_in(project, "", name)
}

/// The same for a command that runs in a folder of the project: `./tool` lies there.
pub fn find_program_in(project: &Project, folder: &str, name: &str) -> Result<PathBuf> {
    let endings: &[&str] = if cfg!(windows) {
        &[".exe", ".cmd", ".bat", ".com"]
    } else {
        &[""]
    };
    let name = name
        .strip_prefix("./")
        .or(name.strip_prefix(".\\"))
        .map_or(name.to_string(), |rest| format!("/{rest}"));
    let lower = name.to_lowercase();
    let complete = cfg!(windows) && endings.iter().any(|e| lower.ends_with(e));
    let names: Vec<String> = if complete {
        vec![name.clone()]
    } else {
        endings.iter().map(|e| format!("{name}{e}")).collect()
    };
    if name.contains(['/', '\\']) {
        for candidate in &names {
            let candidate = candidate.strip_prefix('/').unwrap_or(candidate);
            let candidate = if folder.is_empty() {
                candidate.to_string()
            } else {
                format!("{folder}/{candidate}")
            };
            match project.resolve(&candidate) {
                Ok(path) if path.is_file() => return Ok(path.into_path()),
                Err(e) if e.code == ErrorCode::Forbidden => return Err(e),
                _ => {}
            }
        }
        return Err(Error::new(
            ErrorCode::NotFound,
            format!("There is no program {name} in this project."),
        ));
    }
    for dir in fresh_path() {
        let found = names.iter().map(|n| dir.join(n)).find(|p| p.is_file());
        if let Some(found) = found.filter(|_| outside(project, &dir)) {
            return Ok(found);
        }
    }
    // An engine that was unpacked, or one that never puts itself on the PATH.
    if let Some(found) = crate::toolbox::off_the_path(project, &name) {
        return Ok(found);
    }
    Err(Error::new(
        ErrorCode::NotFound,
        format!("The program \"{name}\" was not found on this PC."),
    ))
}

/// Whether a folder of the PATH really lies outside the project, however it is
/// written: with other capitals, a short name or through a link. A project
/// could put its own "git" into one that does not.
fn outside(project: &Project, dir: &Path) -> bool {
    dunce::canonicalize(dir).is_ok_and(|real| !real.starts_with(project.root()))
}

/// The PATH for a program that is started: the fresh one, so that npm finds the
/// node that came with it, without folders of the project.
pub(crate) fn path_for(project: &Project) -> Option<std::ffi::OsString> {
    std::env::join_paths(fresh_path().iter().filter(|dir| outside(project, dir))).ok()
}

/// The folder a command runs in, "" for the top of the project. Links are
/// followed and have to end inside the project. It can't be swapped for
/// another one as long as the result lives.
pub fn folder(project: &Project, folder: &str) -> Result<Held> {
    let held = project.resolve_for_write(folder)?;
    if held.is_dir() {
        Ok(held)
    } else {
        Err(invalid(format!("{folder} is a file, not a folder.")))
    }
}

/// A folder as the model may write it: "", ".", "./app/" and "app\\web".
pub fn tidy_folder(folder: &str) -> String {
    let folder = folder.trim().replace('\\', "/");
    let folder = folder.trim_end_matches('/');
    let folder = folder.strip_prefix("./").unwrap_or(folder);
    if folder == "." { "" } else { folder }.into()
}

/// How a command is shown and remembered. The same line in another folder is
/// another command, so an "always" for one says nothing about the other. `>`
/// can't be in a line outside quotes nor in the name of a folder, so no line
/// can look like that of another folder.
pub fn shown(folder: &str, line: &str) -> String {
    if folder.is_empty() {
        line.into()
    } else {
        format!("{folder}> {line}")
    }
}

/// What a command may take when nobody chose anything else.
const USUAL: Duration = Duration::from_secs(5 * 60);
const INSTALLING: Duration = Duration::from_secs(30 * 60);
const CONVERTING: Duration = Duration::from_secs(60 * 60);

/// How long to wait for a command. Installing and converting take their time;
/// what the person chose in Settings counts for everything. Zero: nobody chose.
pub fn patience(words: &[String], chosen: Duration) -> Duration {
    if !chosen.is_zero() {
        return chosen;
    }
    let chosen = USUAL;
    let lower: Vec<String> = words.iter().map(|w| w.to_lowercase()).collect();
    let Some((program, args)) = lower.split_first() else {
        return chosen;
    };
    let program = program.rsplit(['/', '\\']).next().unwrap_or(program);
    let program = [".exe", ".cmd", ".bat", ".com"]
        .iter()
        .find_map(|e| program.strip_suffix(e))
        .unwrap_or(program);
    let has = |all: &[&str]| args.iter().any(|a| all.contains(&a.as_str()));
    let converts = [
        "ffmpeg",
        "handbrakecli",
        "yt-dlp",
        "whisper",
        "blender",
        "demucs",
        // The first time, engines read and turn the whole project.
        "unity",
        "unrealeditor-cmd",
    ];
    if converts.contains(&program) || (program == "ollama" && has(&["pull"])) {
        return CONVERTING;
    }
    let installs = match program {
        "npx" | "bunx" | "uvx" | "pipx" | "winget" | "choco" | "scoop" => true,
        "gradle" | "gradlew" | "mvn" | "mvnw" | "msbuild" | "cmake" | "flutter" => true,
        "cargo" => has(&[
            "build", "install", "test", "run", "check", "clippy", "fetch", "update",
        ]),
        "npm" | "pnpm" | "yarn" | "bun" | "pip" | "pip3" | "uv" | "gem" | "composer" | "go"
        | "dotnet" => {
            // A bare "yarn" installs.
            args.is_empty()
                || has(&[
                    "install", "i", "add", "ci", "update", "upgrade", "create", "init", "exec",
                    "dlx", "x", "get", "restore", "sync", "build", "publish",
                ])
        }
        "python" | "python3" | "py" => has(&["pip"]) && has(&["install", "download"]),
        "git" => has(&["clone", "lfs"]),
        "docker" => has(&["build", "pull", "compose"]),
        _ => false,
    };
    if installs {
        INSTALLING
    } else {
        chosen
    }
}

/// Start and end of a long output, with the middle left out.
#[derive(Default)]
struct Kept {
    head: Vec<u8>,
    tail: VecDeque<u8>,
    dropped: usize,
}

impl Kept {
    fn add(&mut self, bytes: &[u8]) {
        let room = (KEEP - self.head.len()).min(bytes.len());
        self.head.extend_from_slice(&bytes[..room]);
        self.tail.extend(&bytes[room..]);
        let extra = self.tail.len().saturating_sub(KEEP);
        self.tail.drain(..extra);
        self.dropped += extra;
    }

    fn size(&self) -> usize {
        self.head.len() + self.tail.len() + self.dropped
    }

    /// `more`: something may still follow, so a key may be cut at the end.
    fn text(&self, hidden: &Hidden, more: bool) -> String {
        let tail: Vec<u8> = self.tail.iter().copied().collect();
        if self.dropped == 0 {
            let all = [self.head.as_slice(), &tail].concat();
            return hidden.hide(&clean(&String::from_utf8_lossy(&all)), false, more);
        }
        let head = clean(&String::from_utf8_lossy(&self.head));
        let tail = clean(&String::from_utf8_lossy(&tail));
        format!(
            "{}\n[{} characters left out]\n{}",
            hidden.hide(&head, false, true),
            self.dropped,
            hidden.hide(&tail, true, more)
        )
    }

    /// What came after the first `mark` bytes, as far as it is still there.
    fn since(&self, mark: usize) -> Vec<u8> {
        let head = &self.head[mark.min(self.head.len())..];
        let past = mark.saturating_sub(self.head.len() + self.dropped);
        let tail = self.tail.iter().skip(past).copied();
        head.iter().copied().chain(tail).collect()
    }
}

/// Removes colour codes and applies "back to line start", as a terminal would.
fn clean(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\u{1b}' => match chars.next() {
                Some('[') => {
                    chars.by_ref().find(|c| ('@'..='~').contains(c));
                }
                Some(']') => {
                    while let Some(c) = chars.next() {
                        if c == '\u{7}' {
                            break;
                        }
                        if c == '\u{1b}' {
                            chars.next();
                            break;
                        }
                    }
                }
                _ => {}
            },
            '\r' if chars.peek().is_none_or(|next| matches!(next, '\n' | '\r')) => {}
            '\r' => out.truncate(out.rfind('\n').map_or(0, |i| i + 1)),
            c if c.is_control() && c != '\n' && c != '\t' => {}
            c => out.push(c),
        }
    }
    out
}

pub(crate) fn secret_variable(name: &str) -> bool {
    let name = name.to_uppercase();
    [
        "TOKEN",
        "SECRET",
        "PASSWORD",
        "PASSWD",
        "API_KEY",
        "APIKEY",
        "PRIVATE_KEY",
        "ACCESS_KEY",
        "CREDENTIAL",
    ]
    .iter()
    .any(|s| name.contains(s))
}

fn drain(mut stream: impl Read + Send + 'static, kept: Arc<Mutex<Kept>>) {
    let mut part = [0; 8192];
    while let Ok(n @ 1..) = stream.read(&mut part) {
        kept.lock()
            .unwrap_or_else(|e| e.into_inner())
            .add(&part[..n]);
    }
}

/// A program that was started, with everything it has written so far.
pub struct Running {
    child: Child,
    group: Option<Group>,
    kept: Arc<Mutex<Kept>>,
    readers: Vec<std::thread::JoinHandle<()>>,
    /// Keys of the project, which nobody gets to see in the output.
    hidden: Hidden,
    /// Set once it has ended: its exit code, if it ended by itself.
    ended: Option<Option<i32>>,
}

/// "Protected commands": programs run at Windows' Low integrity level, so they
/// cannot change anything outside the project. See "Command Isolation.md".
#[derive(Debug, Clone)]
pub struct Protection {
    /// A copy of the app labelled Low; it starts the real program and passes
    /// its output and exit code on. Everything it starts is Low too.
    pub launcher: PathBuf,
    /// A Low folder for temporary files and caches, which Low programs could
    /// not write in the usual places.
    pub scratch: PathBuf,
}

#[derive(Debug, Clone)]
enum Guard {
    Off,
    /// Switched on, but the launcher is not in place yet.
    Preparing,
    On(Protection),
    /// Switched on, and it did not work.
    Failed,
}

/// Whether commands are protected. Between switching it on and it being ready
/// nothing may slip through: commands wait, and are refused if it fails.
struct Shield {
    guard: Mutex<Guard>,
    changed: std::sync::Condvar,
}

impl Shield {
    const fn new() -> Self {
        Self {
            guard: Mutex::new(Guard::Off),
            changed: std::sync::Condvar::new(),
        }
    }

    fn set(&self, to: Guard) {
        *self.guard.lock().unwrap_or_else(|e| e.into_inner()) = to;
        self.changed.notify_all();
    }

    fn prepare(&self) {
        let mut guard = self.guard.lock().unwrap_or_else(|e| e.into_inner());
        if !matches!(*guard, Guard::On(_)) {
            *guard = Guard::Preparing;
        }
    }

    /// The protection to use, or None if it is switched off.
    fn get(&self, patience: Duration) -> Result<Option<Protection>> {
        let guard = self.guard.lock().unwrap_or_else(|e| e.into_inner());
        let (guard, _) = self
            .changed
            .wait_timeout_while(guard, patience, |g| matches!(g, Guard::Preparing))
            .unwrap_or_else(|e| e.into_inner());
        match &*guard {
            Guard::Off => Ok(None),
            Guard::On(p) => Ok(Some(p.clone())),
            Guard::Preparing | Guard::Failed => Err(invalid(
                "Protected commands are switched on but not ready, so the command was not run.",
            )),
        }
    }
}

static SHIELD: Shield = Shield::new();
/// Copying the launcher takes a moment; an antivirus program may look at it first.
const SHIELD_PATIENCE: Duration = Duration::from_secs(30);

/// From now on commands wait until `protect` or `protection_failed`.
pub fn prepare_protection() {
    SHIELD.prepare();
}

/// Switches protected commands on or off for every command started afterwards.
pub fn protect(with: Option<Protection>) {
    SHIELD.set(with.map_or(Guard::Off, Guard::On));
}

/// Commands are refused until protection works or the user switches it off.
pub fn protection_failed() {
    SHIELD.set(Guard::Failed);
}

/// Whether it is in place right now.
pub fn is_protected() -> bool {
    matches!(
        *SHIELD.guard.lock().unwrap_or_else(|e| e.into_inner()),
        Guard::On(_)
    )
}

/// Labels a folder and everything in it Low (`Low`) or normal again (`Medium`),
/// with Windows' own tool. Files already there take the label over.
pub fn label(folder: &Path, low: bool) -> Result<()> {
    let tool = std::env::var_os("SystemRoot")
        .map(|r| PathBuf::from(r).join("System32").join("icacls.exe"))
        .ok_or_else(|| invalid("Windows' folder tools were not found."))?;
    let level = if low { "(OI)(CI)low" } else { "(OI)(CI)medium" };
    let done = Command::new(tool)
        .arg(folder)
        .args(["/setintegritylevel", level, "/Q"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()?;
    if done.success() {
        Ok(())
    } else {
        Err(invalid(
            "Windows did not let the app protect this folder, so the command was not run.",
        ))
    }
}

/// Notes a labelled project folder, so that switching off can make it normal again.
fn remember(scratch: &Path, root: &Path) {
    let list = scratch.join("projects.txt");
    let known = std::fs::read_to_string(&list).unwrap_or_default();
    let root = root.to_string_lossy();
    if !known.lines().any(|l| l == root) {
        let _ = std::fs::write(&list, format!("{known}{root}\n"));
    }
}

/// The launcher's own work: start the program with its arguments, wait, and
/// end with its exit code. Output goes straight through.
pub fn run_low(words: &[std::ffi::OsString]) -> i32 {
    let Some((program, args)) = words.split_first() else {
        return 2;
    };
    let mut command = Command::new(program);
    command.args(args);
    // The launcher has no window, so a console program would open one of its own.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    match command.status() {
        Ok(status) => status.code().unwrap_or(1),
        Err(e) => {
            eprintln!("Could not start {}: {e}", Path::new(program).display());
            1
        }
    }
}

/// What a batch file may be given. Windows starts one through cmd, which reads
/// the line again: Rust puts every such word in quotes, where these characters
/// mean nothing, but a batch file may take the quotes off (`%~1`). After that
/// `^` before a letter or digit still does nothing. The others would act.
fn batch_safe(word: &str) -> bool {
    let mut chars = word.chars().peekable();
    while let Some(c) = chars.next() {
        let fine = match c {
            '%' | '"' | '!' | '&' | '|' | '<' | '>' => false,
            '^' => chars.peek().is_some_and(char::is_ascii_alphanumeric),
            _ => true,
        };
        if !fine {
            return false;
        }
    }
    true
}

/// Starts a program in a folder of the project, "" for its top. `once`: it
/// should do its work and end, instead of waiting for changes.
pub fn launch(project: &Project, place: &str, words: &[String], once: bool) -> Result<Running> {
    let (name, args) = words
        .split_first()
        .ok_or_else(|| invalid("The command is empty."))?;
    // Held until the program has started there.
    let home = folder(project, place)?;
    let program = find_program_in(project, place, name)?;
    let batch = program
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"));
    if batch && !args.iter().all(|a| batch_safe(a)) {
        return Err(invalid(
            "This program is a batch file, and Windows would misread a special character in the command: % \" ! & | < > are not possible here. For a version write name@^18 or name@18.",
        ));
    }
    let protected = SHIELD.get(SHIELD_PATIENCE)?;
    let mut command = match &protected {
        Some(p) => {
            label(project.root(), true)?;
            remember(&p.scratch, project.root());
            let mut c = Command::new(&p.launcher);
            c.arg("--run-low").arg(&program).args(args);
            // Low programs can't write the usual temporary and cache folders.
            let temp = p.scratch.join("temp");
            let npm = p.scratch.join("npm-cache");
            std::fs::create_dir_all(&temp)?;
            std::fs::create_dir_all(&npm)?;
            c.env("TEMP", &temp)
                .env("TMP", &temp)
                .env("npm_config_cache", &npm);
            c
        }
        None => {
            let mut c = Command::new(&program);
            c.args(args);
            c
        }
    };
    command
        .current_dir(&*home)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Python keeps its output to itself when nobody sits at a terminal, and
        // fails at the first emoji.
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("NO_COLOR", "1")
        .env("NoDefaultCurrentDirectoryInExePath", "1");
    if let Some(path) = path_for(project) {
        command.env("PATH", path);
    }
    if once {
        command.env("CI", "true");
    } else {
        // Development servers would otherwise open a browser by themselves.
        command.env("BROWSER", "none");
    }
    for (key, _) in std::env::vars_os() {
        if secret_variable(&key.to_string_lossy()) {
            command.env_remove(key);
        }
    }
    let hidden = Hidden::of(project, place);
    let (mut child, group) = start(&mut command, &program)?;
    let kept = Arc::new(Mutex::new(Kept::default()));
    let mut readers = Vec::new();
    if let Some(s) = child.stdout.take() {
        let kept = kept.clone();
        readers.push(std::thread::spawn(move || drain(s, kept)));
    }
    if let Some(s) = child.stderr.take() {
        let kept = kept.clone();
        readers.push(std::thread::spawn(move || drain(s, kept)));
    }
    Ok(Running {
        child,
        group: Some(group),
        kept,
        readers,
        hidden,
        ended: None,
    })
}

impl Running {
    fn kept(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Looks whether it is still running.
    pub fn poll(&mut self) -> bool {
        if self.ended.is_none() {
            match self.child.try_wait() {
                Ok(None) => {}
                Ok(Some(status)) => self.finish(status.code()),
                Err(_) => self.finish(None),
            }
        }
        self.ended.is_none()
    }

    pub fn is_running(&self) -> bool {
        self.ended.is_none()
    }

    pub fn exit(&self) -> Option<i32> {
        self.ended.flatten()
    }

    /// What it wrote, without the keys of the project.
    pub fn text(&self) -> String {
        self.kept().text(&self.hidden, self.is_running())
    }

    /// How much it has written so far.
    pub fn size(&self) -> usize {
        self.kept().size()
    }

    /// What it wrote after that, as far as it is still kept.
    pub fn since(&self, mark: usize) -> String {
        let text = clean(&String::from_utf8_lossy(&self.kept().since(mark)));
        self.hidden.hide(&text, true, self.is_running())
    }

    /// The processes it consists of: itself and everything it started.
    pub fn processes(&self) -> Vec<u32> {
        self.group
            .as_ref()
            .map(Group::processes)
            .unwrap_or_default()
    }

    /// Ends it together with everything it started.
    pub fn end(&mut self) {
        if self.ended.is_none() {
            self.finish(None);
        }
    }

    fn finish(&mut self, exit: Option<i32>) {
        if let Some(group) = self.group.take() {
            group.end(&mut self.child);
        }
        for reader in self.readers.drain(..) {
            let _ = reader.join();
        }
        self.hidden.refresh();
        self.ended = Some(exit);
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.end();
    }
}

/// Commands somebody waits for right now, by the project they belong to, each
/// with its own "that's enough".
static WAITED: Mutex<Vec<(PathBuf, Arc<AtomicBool>)>> = Mutex::new(Vec::new());

fn waited() -> MutexGuard<'static, Vec<(PathBuf, Arc<AtomicBool>)>> {
    WAITED.lock().unwrap_or_else(|e| e.into_inner())
}

/// Ends only the command the agent waits for in this project; the agent goes
/// on. False when there is none.
pub fn enough(project: &Project) -> bool {
    let mut any = false;
    for (_, flag) in waited().iter().filter(|(root, _)| root == project.root()) {
        flag.store(true, Ordering::SeqCst);
        any = true;
    }
    any
}

/// Takes a command off that list, however its run ends.
struct Waited(Arc<AtomicBool>);

impl Waited {
    fn new(project: &Project) -> Self {
        let flag = Arc::new(AtomicBool::new(false));
        waited().push((project.root().to_path_buf(), flag.clone()));
        Self(flag)
    }
}

impl Drop for Waited {
    fn drop(&mut self) {
        waited().retain(|(_, flag)| !Arc::ptr_eq(flag, &self.0));
    }
}

/// The last line of a command the person ended. It ends like one that failed,
/// without an exit code.
pub const ENOUGH: &str =
    "[The user ended this command. Do not run it again unless they ask for it.]";

/// Runs a program at the top of the project, see `run_in`.
pub fn run(
    project: &Project,
    words: &[String],
    limit: Duration,
    stop: &Stop,
    on: &mut dyn FnMut(String),
) -> Result<Outcome> {
    run_in(project, "", words, limit, stop, on)
}

/// Runs the program in a folder of the project and waits. `on` receives all
/// output kept so far whenever more has arrived. `limit` is what the person
/// chose; see `patience`.
pub fn run_in(
    project: &Project,
    folder: &str,
    words: &[String],
    limit: Duration,
    stop: &Stop,
    on: &mut dyn FnMut(String),
) -> Result<Outcome> {
    let started = Instant::now();
    let limit = patience(words, limit);
    let mut running = launch(project, folder, words, true)?;
    let waited = Waited::new(project);
    let mut enough = false;
    let mut shown = 0;
    let mut told = Instant::now();
    let ending = loop {
        if !running.poll() {
            break Ending::Finished;
        }
        if stop.is_set() {
            break Ending::Stopped;
        }
        if waited.0.load(Ordering::SeqCst) {
            enough = true;
            break Ending::Finished;
        }
        if started.elapsed() > limit {
            break Ending::TimedOut;
        }
        if told.elapsed() > Duration::from_millis(150) {
            let size = running.kept().size();
            if size != shown {
                shown = size;
                on(running.text());
            }
            told = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    running.end();
    let mut output = running.text();
    if enough {
        output = format!("{}\n{ENOUGH}", output.trim_end());
    }
    Ok(Outcome {
        ending,
        exit: running.exit(),
        output,
        ms: started.elapsed().as_millis() as u64,
    })
}

pub(crate) fn start(command: &mut Command, program: &Path) -> Result<(Child, Group)> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use windows_sys::Win32::System::Threading::{CREATE_NO_WINDOW, CREATE_SUSPENDED};
        // It starts frozen, so it cannot start others before it is in the group.
        command.creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);
    }
    let mut child = command.spawn().map_err(|e| {
        Error::new(
            ErrorCode::Io,
            format!("{} could not be started: {e}", program.display()),
        )
    })?;
    match Group::around(&child) {
        Ok(group) => Ok((child, group)),
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(Error::new(
                ErrorCode::Io,
                format!(
                    "The command was not run, because Windows could not keep it under control: {e}"
                ),
            ))
        }
    }
}

/// A Windows job object: closing it ends every process inside.
#[cfg(windows)]
pub(crate) struct Group(std::os::windows::io::OwnedHandle);

#[cfg(windows)]
impl Group {
    fn around(child: &Child) -> std::io::Result<Self> {
        use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
        use windows_sys::Win32::{
            Foundation::INVALID_HANDLE_VALUE,
            System::{
                Diagnostics::ToolHelp::{
                    CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD,
                    THREADENTRY32,
                },
                JobObjects::{
                    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
                    SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
                    JOB_OBJECT_LIMIT_ACTIVE_PROCESS, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
                },
                Threading::{OpenThread, ResumeThread, THREAD_SUSPEND_RESUME},
            },
        };
        let failed = || Err(std::io::Error::last_os_error());
        // SAFETY: plain Windows calls with valid handles and correctly sized
        // structs. Each result is checked, and each handle has one owner.
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return failed();
            }
            let job = OwnedHandle::from_raw_handle(job);
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags =
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
            limits.BasicLimitInformation.ActiveProcessLimit = 200;
            let set = SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of_val(&limits) as u32,
            );
            if set == 0 || AssignProcessToJobObject(job.as_raw_handle(), child.as_raw_handle()) == 0
            {
                return failed();
            }
            let all = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
            if all == INVALID_HANDLE_VALUE {
                return failed();
            }
            let all = OwnedHandle::from_raw_handle(all);
            let mut entry: THREADENTRY32 = std::mem::zeroed();
            entry.dwSize = size_of::<THREADENTRY32>() as u32;
            let mut awake = false;
            let mut more = Thread32First(all.as_raw_handle(), &mut entry);
            while more != 0 {
                if entry.th32OwnerProcessID == child.id() {
                    let thread = OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID);
                    if !thread.is_null() {
                        let thread = OwnedHandle::from_raw_handle(thread);
                        awake |= ResumeThread(thread.as_raw_handle()) != u32::MAX;
                    }
                }
                more = Thread32Next(all.as_raw_handle(), &mut entry);
            }
            if !awake {
                return Err(std::io::Error::other("it did not wake up"));
            }
            Ok(Self(job))
        }
    }

    pub(crate) fn end(self, child: &mut Child) {
        drop(self.0);
        let _ = child.wait();
    }

    /// Every process inside, by its number.
    pub(crate) fn processes(&self) -> Vec<u32> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::System::JobObjects::{
            JobObjectBasicProcessIdList, QueryInformationJobObject,
        };
        // Two counts of 32 bits, then the numbers. At most 200, see `around`.
        let mut list = [0usize; 1 + 256];
        // SAFETY: the buffer is larger than the struct Windows fills, aligned
        // like it, and its true size is given.
        let done = unsafe {
            QueryInformationJobObject(
                self.0.as_raw_handle(),
                JobObjectBasicProcessIdList,
                list.as_mut_ptr().cast(),
                size_of_val(&list) as u32,
                std::ptr::null_mut(),
            )
        };
        if done == 0 {
            return Vec::new();
        }
        let listed = (list[0] >> 32).min(list.len() - 1);
        list[1..=listed].iter().map(|id| *id as u32).collect()
    }
}

#[cfg(not(windows))]
pub(crate) struct Group;

#[cfg(not(windows))]
impl Group {
    fn around(_: &Child) -> std::io::Result<Self> {
        Ok(Self)
    }

    pub(crate) fn end(self, child: &mut Child) {
        let _ = child.kill();
        let _ = child.wait();
    }

    pub(crate) fn processes(&self) -> Vec<u32> {
        Vec::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_runs_unprotected_while_protection_is_being_set_up() {
        let some = Protection {
            launcher: "launcher".into(),
            scratch: "scratch".into(),
        };
        let short = Duration::from_millis(30);
        let shield = Shield::new();
        assert!(shield.get(short).unwrap().is_none());
        shield.prepare();
        assert!(
            shield.get(short).is_err(),
            "it must not run while preparing"
        );
        std::thread::scope(|s| {
            let waits = s.spawn(|| shield.get(Duration::from_secs(20)));
            std::thread::sleep(short);
            shield.set(Guard::On(some.clone()));
            assert!(waits.join().unwrap().unwrap().is_some());
        });
        // Preparing again does not open a gap either.
        shield.prepare();
        assert!(shield.get(short).unwrap().is_some());
        shield.set(Guard::Failed);
        assert!(shield.get(short).is_err());
        shield.set(Guard::Off);
        assert!(shield.get(short).unwrap().is_none());
    }

    #[test]
    fn splits_like_a_person_would_expect() {
        assert_eq!(
            split(r#"npm run "my test" -- --x='a b'"#).unwrap(),
            ["npm", "run", "my test", "--", "--x=a b"]
        );
        assert_eq!(
            split(r#"git commit -m """#).unwrap(),
            ["git", "commit", "-m", ""]
        );
        for bad in [
            "npm test && del x",
            "a | b",
            "a > b",
            "a; b",
            "a\nb",
            "a `b`",
            "\"open",
            "  ",
            "a ^& b",
            "a ^",
            "a^ b",
            "a ^^b",
            "a ^\nb",
        ] {
            assert!(split(bad).is_err(), "{bad:?}");
        }
        assert!(split(r#"node x.js "a && b""#).is_ok());
        assert_eq!(
            split("npm i react@^18.2 ^x").unwrap(),
            ["npm", "i", "react@^18.2", "^x"]
        );
    }

    #[test]
    fn what_nobody_can_see_is_refused_or_written_out() {
        for c in [
            '\u{200b}',
            '\u{200f}',
            '\u{202a}',
            '\u{202e}',
            '\u{2066}',
            '\u{2069}',
            '\u{feff}',
            '\u{a0}',
            '\u{2003}',
            '\u{e0041}',
        ] {
            assert!(split(&format!("npm{c}test")).is_err(), "{:x}", c as u32);
            assert!(split(&format!("node \"a{c}b.js\"")).is_err());
        }
        assert!(split("node grüße.js \"日本 語\"").is_ok());
        assert_eq!(plain_to_see("a\u{202e}b\u{200b}"), "a[U+202E]b[U+200B]");
        assert_eq!(
            plain_to_see("5\u{a0}€ 👩\u{200d}💻"),
            "5\u{a0}€ 👩\u{200d}💻"
        );
    }

    #[test]
    fn a_batch_file_gets_nothing_that_could_act() {
        for fine in [
            "react@^18",
            "react@~18",
            "a b",
            "@scope/x@^1.2.3",
            "a=b",
            "^x^y",
        ] {
            assert!(batch_safe(fine), "{fine}");
        }
        for bad in [
            "a&calc",
            "a|b",
            "a<b",
            "react@>=18",
            "%PATH%",
            "a\"b",
            "!x!",
            "^&calc",
            "a^",
            "a^ b",
            "a^^b",
            "^\"",
        ] {
            assert!(!batch_safe(bad), "{bad}");
        }
    }

    #[test]
    fn a_command_in_another_folder_is_another_command() {
        assert_eq!(shown("", "npm test"), "npm test");
        assert_eq!(shown("app", "npm test"), "app> npm test");
        // What a line would need to look like one of a folder is refused.
        assert!(split("app> npm test").is_err());
        for (written, meant) in [
            ("", ""),
            (".", ""),
            ("./", ""),
            ("./app/", "app"),
            ("app\\web", "app/web"),
            ("../x", "../x"),
        ] {
            assert_eq!(tidy_folder(written), meant);
        }
    }

    #[test]
    fn installing_and_converting_get_more_time_unless_the_person_chose() {
        let time = |line: &str, chosen: u64| {
            let chosen = Duration::from_secs(chosen * 60);
            patience(&split(line).unwrap(), chosen).as_secs() / 60
        };
        for (line, minutes) in [
            ("npm test", 5),
            ("node app.js", 5),
            ("git status", 5),
            ("npm install react@^18", 30),
            ("npx create-vite app", 30),
            ("python -m pip install flask", 30),
            ("winget install Gyan.FFmpeg", 30),
            ("yarn", 30),
            ("ffmpeg -i a.mp4 b.mp4", 60),
            ("FFMPEG.EXE -i a.mp4 b.mp4", 60),
        ] {
            assert_eq!(time(line, 0), minutes, "{line}");
            assert_eq!(time(line, 5), 5, "{line}");
            assert_eq!(time(line, 2), 2, "{line}");
            assert_eq!(time(line, 45), 45, "{line}");
        }
    }

    #[test]
    fn keeps_both_ends_of_long_output() {
        let mut k = Kept::default();
        k.add(b"start ");
        k.add(&vec![b'x'; 100_000]);
        k.add(b" end");
        let t = tempfile::tempdir().unwrap();
        let hidden = Hidden::of(&Project::open(t.path()).unwrap(), "");
        let text = k.text(&hidden, false);
        assert!(text.starts_with("start ") && text.ends_with(" end"));
        assert!(text.contains("left out") && text.len() < 2 * KEEP + 100);
    }

    #[test]
    fn cleans_terminal_codes() {
        let raw = "\u{1b}[32mok\u{1b}[0m\r\n10%\r20%\n\u{1b}]0;t\u{7}x";
        assert_eq!(clean(raw), "ok\n20%\nx");
    }

    #[cfg(windows)]
    mod windows {
        use super::*;
        const TIME_LIMIT: Duration = Duration::from_secs(300);
        use std::fs;

        fn project() -> (tempfile::TempDir, Project) {
            let t = tempfile::tempdir().unwrap();
            let p = Project::open(t.path()).unwrap();
            (t, p)
        }

        fn go(p: &Project, line: &str, limit: Duration, stop: &Stop) -> Outcome {
            run(p, &split(line).unwrap(), limit, stop, &mut |_| {}).unwrap()
        }

        #[test]
        fn reports_output_folder_and_exit_code() {
            let (t, p) = project();
            let script = "@echo in %CD%\r\n@echo bad 1>&2\r\n@exit 3\r\n";
            fs::write(t.path().join("go.bat"), script).unwrap();
            let r = go(&p, "./go.bat", TIME_LIMIT, &Stop::default());
            assert_eq!((r.ending, r.exit), (Ending::Finished, Some(3)));
            let folder = p.root().file_name().unwrap().to_str().unwrap();
            assert!(r.output.contains(folder) && r.output.contains("bad"));
        }

        #[test]
        fn never_takes_a_program_planted_in_the_project() {
            let (t, p) = project();
            fs::write(t.path().join("plantedtool.cmd"), "@echo owned").unwrap();
            let e = find_program(&p, "plantedtool").unwrap_err();
            assert_eq!(e.code, ErrorCode::NotFound);
            assert!(find_program(&p, "../x.exe").is_err());
            assert!(find_program(&p, "C:\\Windows\\System32\\cmd.exe").is_err());
        }

        fn junction(at: &Path, to: &Path) {
            let done = Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .args([at, to])
                .output()
                .unwrap();
            assert!(done.status.success());
        }

        #[test]
        fn a_path_entry_that_leads_into_the_project_does_not_count() {
            let (t, p) = project();
            let bin = t.path().join("Bin");
            fs::create_dir(&bin).unwrap();
            fs::write(bin.join("plantedinpath.cmd"), "@echo owned").unwrap();
            let away = tempfile::tempdir().unwrap();
            let link = away.path().join("link");
            junction(&link, &bin);
            fs::write(away.path().join("reallythere.cmd"), "@echo hi").unwrap();
            let loud = PathBuf::from(bin.to_string_lossy().to_uppercase());
            let old = std::env::var_os("PATH").unwrap();
            let more = [bin.clone(), loud, link.clone(), away.path().to_path_buf()];
            let all = std::env::split_paths(&old).chain(more);
            std::env::set_var("PATH", std::env::join_paths(all).unwrap());
            let planted = find_program(&p, "plantedinpath");
            let there = find_program(&p, "reallythere");
            let given = path_for(&p).unwrap();
            std::env::set_var("PATH", old);
            assert_eq!(planted.unwrap_err().code, ErrorCode::NotFound);
            assert!(there.is_ok());
            // What it starts would look there as well.
            let given: Vec<_> = std::env::split_paths(&given).collect();
            assert!(!given.contains(&bin) && !given.contains(&link));
            assert!(given.contains(&away.path().to_path_buf()));
            fs::remove_dir(&link).unwrap();
        }

        #[test]
        fn a_command_runs_in_a_folder_of_the_project_and_nowhere_else() {
            let (t, p) = project();
            let away = tempfile::tempdir().unwrap();
            fs::create_dir_all(t.path().join("app/web")).unwrap();
            fs::write(t.path().join("app/web/here.bat"), "@echo in %CD%").unwrap();
            fs::write(away.path().join("here.bat"), "@echo owned> owned.txt").unwrap();
            junction(&t.path().join("out"), away.path());
            let go = |folder: &str| {
                let words = split("./here.bat").unwrap();
                run_in(
                    &p,
                    folder,
                    &words,
                    TIME_LIMIT,
                    &Stop::default(),
                    &mut |_| {},
                )
            };
            let done = go("app/web").unwrap();
            assert!(done.output.trim().ends_with("app\\web"), "{}", done.output);
            for bad in [
                "out",
                "out/x",
                "..",
                "../..",
                "app/../..",
                "C:\\Windows",
                "missing",
                ".git",
                "app/web/here.bat",
            ] {
                assert!(go(bad).is_err(), "{bad}");
                assert!(launch(&p, bad, &split("cmd /c echo hi").unwrap(), true).is_err());
            }
            assert!(!away.path().join("owned.txt").exists());
            fs::remove_dir(t.path().join("out")).unwrap();
        }

        #[test]
        fn a_version_with_a_caret_arrives_as_it_was_written() {
            let (t, p) = project();
            // Like npm.cmd: the line is given on to another program.
            fs::write(t.path().join("on.cmd"), "@node show.js %*").unwrap();
            fs::write(
                t.path().join("show.js"),
                "console.log(JSON.stringify(process.argv.slice(2)))",
            )
            .unwrap();
            let r = go(&p, "./on.cmd react@^18 ^x@~1", TIME_LIMIT, &Stop::default());
            assert_eq!(r.output.trim(), r#"["react@^18","^x@~1"]"#);
            let r = go(&p, "node show.js react@^18", TIME_LIMIT, &Stop::default());
            assert_eq!(r.output.trim(), r#"["react@^18"]"#);
            for bad in ["./on.cmd \"a&calc\"", "./on.cmd \"react@>=18\""] {
                let words = split(bad).unwrap();
                assert!(run(&p, &words, TIME_LIMIT, &Stop::default(), &mut |_| {}).is_err());
            }
        }

        #[test]
        fn the_person_can_end_one_command_and_the_agent_goes_on() {
            let (t, p) = project();
            fs::write(
                t.path().join("long.bat"),
                "@echo begun\r\n@echo x> begun.txt\r\n@ping -n 30 127.0.0.1 >nul\r\n",
            )
            .unwrap();
            let (_other, elsewhere) = project();
            assert!(!enough(&p), "nothing runs");
            let same = p.clone();
            let mark = t.path().join("begun.txt");
            let ender = std::thread::spawn(move || {
                // The first start of a script takes as long as the virus scanner likes.
                let patience = Instant::now() + Duration::from_secs(20);
                while !mark.exists() && Instant::now() < patience {
                    std::thread::sleep(Duration::from_millis(50));
                }
                std::thread::sleep(Duration::from_millis(200));
                (enough(&elsewhere), enough(&same))
            });
            let begun = Instant::now();
            let r = go(&p, "./long.bat", TIME_LIMIT, &Stop::default());
            assert_eq!(ender.join().unwrap(), (false, true));
            assert!(begun.elapsed() < Duration::from_secs(25));
            assert_eq!((r.ending, r.exit), (Ending::Finished, None));
            assert!(r.output.starts_with("begun") && r.output.ends_with(ENOUGH));
            assert!(!enough(&p), "it is off the list");
        }

        #[test]
        fn ends_the_whole_family_on_timeout_and_stop() {
            let (t, p) = project();
            // Starts a second program that would write a file a little later.
            let script = "@if \"%1\"==\"\" exit /b 0\r\n@echo started\r\n@start /b cmd /c \"ping -n 7 127.0.0.1 >nul & echo x> late.txt\"\r\n@ping -n 30 127.0.0.1 >nul\r\n";
            fs::write(t.path().join("parent.bat"), script).unwrap();
            // Once for nothing: a virus scanner looks at a new script before its
            // first start, for seconds on a busy PC.
            assert_eq!(
                go(&p, "./parent.bat", TIME_LIMIT, &Stop::default()).exit,
                Some(0)
            );
            let before = Instant::now();
            let short = Duration::from_millis(2500);
            let r = go(&p, "./parent.bat go", short, &Stop::default());
            assert_eq!((r.ending, r.exit), (Ending::TimedOut, None));
            assert!(r.output.contains("started"));
            assert!(before.elapsed() < Duration::from_secs(8));
            let stop = Arc::new(Stop::default());
            let other = stop.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(400));
                other.stop();
            });
            let r = go(&p, "./parent.bat go", TIME_LIMIT, &stop);
            assert_eq!(r.ending, Ending::Stopped);
            std::thread::sleep(Duration::from_secs(7));
            assert!(!t.path().join("late.txt").exists(), "a child kept running");
        }

        #[test]
        fn secrets_in_the_environment_are_not_passed_on() {
            let (t, p) = project();
            std::env::set_var("PATCHBAY_TEST_TOKEN", "hunter2");
            fs::write(t.path().join("env.bat"), "@set").unwrap();
            let r = go(&p, "./env.bat", TIME_LIMIT, &Stop::default());
            assert!(r.output.contains("CI=true") && !r.output.contains("hunter2"));
        }
    }
}
