//! Runs one program for the agent: no shell, no window, no input, a time limit,
//! and nothing left running afterwards.

use super::provider::Stop;
use crate::{Error, ErrorCode, Project, Result};
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, MutexGuard},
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

/// Splits a command line into words. Quotes group; nothing else is special, and
/// what only a shell would understand is refused rather than misread.
pub fn split(line: &str) -> Result<Vec<String>> {
    let line = line.trim();
    if line.is_empty() || line.len() > 2000 {
        return Err(invalid("A command needs between 1 and 2000 characters."));
    }
    let mut words = Vec::new();
    let mut word = String::new();
    let mut open: Option<char> = None;
    let mut started = false;
    for c in line.chars() {
        match (open, c) {
            (_, c) if c.is_control() && c != '\t' => {
                return Err(invalid("Only one command at a time, on one line."))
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
pub fn find_program(project: &Project, name: &str) -> Result<PathBuf> {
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
            match project.resolve(candidate.strip_prefix('/').unwrap_or(candidate)) {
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
    for dir in std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()) {
        if !dir.is_absolute() || dir.starts_with(project.root()) {
            continue;
        }
        if let Some(found) = names.iter().map(|n| dir.join(n)).find(|p| p.is_file()) {
            return Ok(found);
        }
    }
    Err(Error::new(
        ErrorCode::NotFound,
        format!("The program \"{name}\" was not found on this PC."),
    ))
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

    fn text(&self) -> String {
        let mut bytes = self.head.clone();
        if self.dropped > 0 {
            let note = format!("\n[{} characters left out]\n", self.dropped);
            bytes.extend_from_slice(note.as_bytes());
        }
        bytes.extend(&self.tail);
        clean(&String::from_utf8_lossy(&bytes))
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

/// Starts a program in the project folder. `once`: it should do its work and
/// end, instead of waiting for changes.
pub fn launch(project: &Project, words: &[String], once: bool) -> Result<Running> {
    let (name, args) = words
        .split_first()
        .ok_or_else(|| invalid("The command is empty."))?;
    let program = find_program(project, name)?;
    let batch = program
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"));
    if batch
        && args
            .iter()
            .any(|a| a.contains(['%', '"', '!', '&', '|', '<', '>', '^']))
    {
        return Err(invalid(
            "This program is a batch file, and Windows would misread a special character in the command.",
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
        .current_dir(project.root())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("NO_COLOR", "1")
        .env("NoDefaultCurrentDirectoryInExePath", "1");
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

    pub fn text(&self) -> String {
        self.kept().text()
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
        self.ended = Some(exit);
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.end();
    }
}

/// Runs the program and waits. `on` receives all output kept so far whenever
/// more has arrived.
pub fn run(
    project: &Project,
    words: &[String],
    limit: Duration,
    stop: &Stop,
    on: &mut dyn FnMut(String),
) -> Result<Outcome> {
    let started = Instant::now();
    let mut running = launch(project, words, true)?;
    let mut shown = 0;
    let mut told = Instant::now();
    let ending = loop {
        if !running.poll() {
            break Ending::Finished;
        }
        if stop.is_set() {
            break Ending::Stopped;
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
    Ok(Outcome {
        ending,
        exit: running.exit(),
        output: running.text(),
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
        ] {
            assert!(split(bad).is_err(), "{bad:?}");
        }
        assert!(split(r#"node x.js "a && b""#).is_ok());
    }

    #[test]
    fn keeps_both_ends_of_long_output() {
        let mut k = Kept::default();
        k.add(b"start ");
        k.add(&vec![b'x'; 100_000]);
        k.add(b" end");
        let text = k.text();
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

        #[test]
        fn ends_the_whole_family_on_timeout_and_stop() {
            let (t, p) = project();
            // Starts a second program that would write a file a little later.
            let script = "@echo started\r\n@start /b cmd /c \"ping -n 4 127.0.0.1 >nul & echo x> late.txt\"\r\n@ping -n 30 127.0.0.1 >nul\r\n";
            fs::write(t.path().join("parent.bat"), script).unwrap();
            let before = Instant::now();
            let short = Duration::from_millis(1200);
            let r = go(&p, "./parent.bat", short, &Stop::default());
            assert_eq!((r.ending, r.exit), (Ending::TimedOut, None));
            assert!(r.output.contains("started"));
            assert!(before.elapsed() < Duration::from_secs(5));
            let stop = Arc::new(Stop::default());
            let other = stop.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(400));
                other.stop();
            });
            let r = go(&p, "./parent.bat", TIME_LIMIT, &stop);
            assert_eq!(r.ending, Ending::Stopped);
            std::thread::sleep(Duration::from_secs(4));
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
