//! Shows what changed since the last commit, and commits chosen files.
//!
//! A project somebody downloaded can carry Git settings that start programs. So
//! its own settings are read first, which starts nothing, and those that could
//! run something are refused or switched off. Nothing here uses the internet.
//!
//! Commits are put together with Git's basic commands instead of `git commit`:
//! exactly the chosen files go in, and what else was staged stays staged.

use crate::{
    agent::{
        changes::FileChange,
        command::{find_program, start},
        policy::is_secret,
        record::FileDiff,
    },
    files, Error, ErrorCode, Project, Result,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    io::{Read, Write},
    path::Path,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

const TIME_LIMIT: Duration = Duration::from_secs(60);
const MAX_OUTPUT: u64 = 32 * 1024 * 1024;
/// More changed files than this is nearly always a missing .gitignore.
const MAX_FILES: usize = 2000;
const MAX_MESSAGE: usize = 20_000;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum State {
    /// Git is not on this PC.
    Missing,
    /// The project is not tracked by Git yet.
    None,
    /// It belongs to a repository in a folder above.
    Inside {
        folder: String,
    },
    Ready(Status),
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Status {
    /// `None` when no branch is checked out.
    pub branch: Option<String>,
    pub files: Vec<Changed>,
    /// There are more than fit into the list.
    pub more: bool,
    /// Changes that are not listed: other repositories inside this one, names
    /// Windows cannot use, and whatever lies outside the project.
    pub skipped: usize,
    /// Why nothing can be committed right now.
    pub blocked: Option<String>,
    /// The project has scripts that Git would run. The app does not run them.
    pub hooks: bool,
    pub who: Option<Who>,
    pub recent: Vec<Commit>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Does {
    Create,
    Edit,
    Delete,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Changed {
    pub path: String,
    pub does: Does,
    /// It may hold passwords or keys.
    pub secret: bool,
}

/// The name and address written into each commit.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Who {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Commit {
    pub id: String,
    pub subject: String,
    pub author: String,
    /// Milliseconds since 1970.
    pub at: i64,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

struct Output {
    ok: bool,
    out: Vec<u8>,
    problem: String,
}

struct Git<'a> {
    project: &'a Project,
    program: std::path::PathBuf,
    /// An empty folder of our own: the hooks "of this project", and room for
    /// a temporary index.
    own: tempfile::TempDir,
}

impl<'a> Git<'a> {
    /// `None` when Git is not installed.
    fn find(project: &'a Project) -> Result<Option<Self>> {
        match find_program(project, "git") {
            Ok(program) => {
                let own = tempfile::Builder::new().prefix("patchbay-git-").tempdir()?;
                fs::create_dir(own.path().join("hooks"))?;
                Ok(Some(Self {
                    project,
                    program,
                    own,
                }))
            }
            Err(e) if e.code == ErrorCode::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    fn command(&self, args: &[&str]) -> Command {
        let mut command = Command::new(&self.program);
        let hooks = self.own.path().join("hooks");
        command
            .args([
                "--no-pager",
                "--no-optional-locks",
                "--literal-pathspecs",
                "-c",
                "core.fsmonitor=false",
                "-c",
                "i18n.commitEncoding=UTF-8",
                "-c",
                "i18n.logOutputEncoding=UTF-8",
                "-c",
            ])
            .arg(format!("core.hooksPath={}", hooks.to_string_lossy()))
            .args(args)
            .current_dir(self.project.root());
        // Variables from outside could point Git somewhere else or name programs.
        for (key, _) in std::env::vars_os() {
            let name = key.to_string_lossy().to_uppercase();
            let wanted = ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM"].contains(&name.as_str());
            if name.starts_with("GIT_") && !wanted {
                command.env_remove(key);
            }
        }
        command
            .env("LC_ALL", "C")
            .env("NoDefaultCurrentDirectoryInExePath", "1")
            // No protocol is allowed, so nothing can be fetched, not even to
            // fill in missing parts of a repository.
            .env("GIT_ALLOW_PROTOCOL", "none")
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_TERMINAL_PROMPT", "0")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        command
    }

    /// For this project's repository, whatever its settings say about where
    /// the files are.
    fn here(&self, args: &[&str]) -> Command {
        let root = self.project.root();
        let mut command = self.command(args);
        command
            .env("GIT_DIR", root.join(".git"))
            .env("GIT_WORK_TREE", root);
        command
    }

    fn run(&self, mut command: Command, input: &[u8]) -> Result<Output> {
        command.stdin(if input.is_empty() {
            Stdio::null()
        } else {
            Stdio::piped()
        });
        let (mut child, group) = start(&mut command, &self.program)?;
        let writer = child.stdin.take().map(|mut to| {
            let input = input.to_vec();
            std::thread::spawn(move || {
                let _ = to.write_all(&input);
            })
        });
        fn all(from: Option<impl Read + Send + 'static>) -> std::thread::JoinHandle<Vec<u8>> {
            std::thread::spawn(move || {
                let mut bytes = Vec::new();
                if let Some(mut from) = from {
                    let _ = from.by_ref().take(MAX_OUTPUT + 1).read_to_end(&mut bytes);
                }
                // Closing the pipe here ends a Git that has still more to say.
                bytes
            })
        }
        let (out, problem) = (all(child.stdout.take()), all(child.stderr.take()));
        let began = Instant::now();
        let status = loop {
            match child.try_wait()? {
                Some(status) => break Some(status),
                None if began.elapsed() > TIME_LIMIT => break None,
                None => std::thread::sleep(Duration::from_millis(4)),
            }
        };
        group.end(&mut child);
        if let Some(writer) = writer {
            let _ = writer.join();
        }
        let out = out.join().unwrap_or_default();
        let problem = String::from_utf8_lossy(&problem.join().unwrap_or_default()).into_owned();
        let Some(status) = status else {
            return Err(Error::new(
                ErrorCode::Io,
                "Git took longer than a minute and was stopped.",
            ));
        };
        if out.len() as u64 > MAX_OUTPUT {
            return Err(Error::new(
                ErrorCode::TooLarge,
                "Git had more to say than the app can handle.",
            ));
        }
        Ok(Output {
            ok: status.success(),
            out,
            problem,
        })
    }

    /// Runs it and expects it to work.
    fn must(&self, command: Command, input: &[u8]) -> Result<Vec<u8>> {
        let done = self.run(command, input)?;
        if done.ok {
            return Ok(done.out);
        }
        let said = done
            .problem
            .lines()
            .find_map(|l| l.strip_prefix("fatal: ").or(l.strip_prefix("error: ")))
            .or(done.problem.lines().next())
            .unwrap_or("nothing")
            .chars()
            .take(300)
            .collect::<String>();
        Err(Error::new(ErrorCode::Io, format!("Git said: {said}")))
    }

    fn word(&self, command: Command, input: &[u8]) -> Result<String> {
        let out = self.must(command, input)?;
        Ok(String::from_utf8_lossy(&out).trim().to_string())
    }
}

/// `git config --list -z --show-scope`: scope, then "key\nvalue", each ended by NUL.
fn settings(raw: &[u8]) -> Vec<(String, String, String)> {
    let mut parts = raw.split(|b| *b == 0).map(String::from_utf8_lossy);
    let mut all = Vec::new();
    while let (Some(scope), Some(entry)) = (parts.next(), parts.next()) {
        let (key, value) = entry.split_once('\n').unwrap_or((&entry, ""));
        all.push((scope.into_owned(), key.to_lowercase(), value.to_string()));
    }
    all
}

/// The usual values that `git lfs install` writes.
fn plain_lfs(key: &str, value: &str) -> bool {
    match key {
        "filter.lfs.clean" => value == "git-lfs clean -- %f",
        "filter.lfs.smudge" => {
            ["git-lfs smudge -- %f", "git-lfs smudge --skip -- %f"].contains(&value)
        }
        "filter.lfs.process" => {
            ["git-lfs filter-process", "git-lfs filter-process --skip"].contains(&value)
        }
        "filter.lfs.required" => true,
        _ => false,
    }
}

/// A setting of the project that could start a program or reach another PC
/// with the commands used here.
fn dangerous(key: &str, value: &str) -> bool {
    let remote = value.starts_with("\\\\") || value.starts_with("//");
    (key.starts_with("filter.") && !plain_lfs(key, value))
        || ["include.", "includeif.", "hook.", "lfs.extension."]
            .iter()
            .any(|start| key.starts_with(start))
        || (remote && !key.starts_with("remote."))
}

/// The repository must be an ordinary one, and its settings harmless. Returns
/// the project's own settings.
fn check(git: &Git) -> Result<Vec<(String, String, String)>> {
    let dir = git.project.root().join(".git");
    if !fs::symlink_metadata(&dir)?.is_dir() || dir.join("commondir").exists() {
        return Err(invalid(
            "This project shares its Git data with another folder. The app cannot commit here yet; use Git in a terminal.",
        ));
    }
    let shared = dir.join("objects/info/alternates");
    if fs::read_to_string(shared).is_ok_and(|text| {
        text.lines()
            .any(|l| l.starts_with("\\\\") || l.starts_with("//"))
    }) {
        return Err(Error::forbidden(
            "This project's Git data is on another computer. To be safe, the app does not use Git here.",
        ));
    }
    let raw = git.must(
        git.here(&["config", "--list", "--no-includes", "--show-scope", "-z"]),
        b"",
    )?;
    let own: Vec<_> = settings(&raw)
        .into_iter()
        .filter(|(scope, ..)| scope == "local" || scope == "worktree")
        .collect();
    if let Some((_, key, _)) = own.iter().find(|(_, k, v)| dangerous(k, v)) {
        return Err(Error::forbidden(format!(
            "This project's Git settings could start other programs ({key} in .git/config). To be safe, the app does not use Git here. If the setting is yours, use Git in a terminal."
        )));
    }
    Ok(own)
}

fn has_hooks(git: &Git, own: &[(String, String, String)]) -> bool {
    own.iter().any(|(_, key, _)| key == "core.hookspath")
        || fs::read_dir(git.project.root().join(".git/hooks")).is_ok_and(|dir| {
            dir.flatten()
                .any(|e| !e.file_name().to_string_lossy().ends_with(".sample"))
        })
}

fn who(git: &Git) -> Result<Option<Who>> {
    let raw = git.must(git.here(&["config", "--list", "--show-scope", "-z"]), b"")?;
    let all = settings(&raw);
    // Git takes the last one.
    let last = |wanted: &str| {
        all.iter()
            .rev()
            .find(|(_, key, _)| key == wanted)
            .map(|(.., value)| value.trim().to_string())
            .filter(|v| !v.is_empty())
    };
    Ok(last("user.name")
        .zip(last("user.email"))
        .map(|(name, email)| Who { name, email }))
}

fn busy(root: &Path) -> Option<&'static str> {
    let dir = root.join(".git");
    let has = |name: &str| dir.join(name).exists();
    if has("MERGE_HEAD") {
        Some("A merge is not finished yet. Finish it in a terminal first.")
    } else if has("rebase-merge") || has("rebase-apply") {
        Some("A rebase is not finished yet. Finish it in a terminal first.")
    } else if has("CHERRY_PICK_HEAD") || has("REVERT_HEAD") {
        Some("Git is in the middle of copying or reverting a commit. Finish that in a terminal first.")
    } else if has("index.lock") {
        Some("Another program is using Git here right now. If none is, delete the file .git/index.lock.")
    } else {
        None
    }
}

#[derive(Default)]
struct Found {
    branch: Option<String>,
    /// `None` before the first commit.
    head: Option<String>,
    files: BTreeMap<String, Does>,
    skipped: usize,
    conflict: bool,
}

/// Compares the last commit with what is on the disk. Whether something is
/// staged does not matter here.
fn look(git: &Git) -> Result<Found> {
    let raw = git.must(
        git.here(&[
            "status",
            "--porcelain=v2",
            "--branch",
            "-z",
            "--untracked-files=all",
            "--no-renames",
            "--ignore-submodules=all",
        ]),
        b"",
    )?;
    let mut found = Found::default();
    for entry in raw.split(|b| *b == 0).filter(|e| !e.is_empty()) {
        let Ok(entry) = std::str::from_utf8(entry) else {
            found.skipped += 1;
            continue;
        };
        let (kind, rest) = entry.split_once(' ').unwrap_or((entry, ""));
        match kind {
            "#" => {
                if let Some(name) = rest.strip_prefix("branch.head ") {
                    found.branch = (name != "(detached)").then(|| name.to_string());
                } else if let Some(id) = rest.strip_prefix("branch.oid ") {
                    found.head = (id != "(initial)").then(|| id.to_string());
                }
            }
            // XY sub mH mI mW hH hI path
            "1" => {
                let f: Vec<&str> = rest.splitn(8, ' ').collect();
                let &[_, _, head, index, disk, _, _, path] = f.as_slice() else {
                    continue;
                };
                const NOTHING: &str = "000000";
                if [head, index, disk].contains(&"160000") {
                    found.skipped += 1;
                    continue;
                }
                let does = match (head == NOTHING, disk == NOTHING) {
                    (true, true) => continue,
                    (true, false) => Does::Create,
                    (false, true) => Does::Delete,
                    (false, false) => Does::Edit,
                };
                found.files.insert(path.to_string(), does);
            }
            "u" => found.conflict = true,
            // Another repository inside this one is listed as "folder/".
            "?" if rest.ends_with('/') => found.skipped += 1,
            "?" => {
                // Taken out of the index, but still there: the same file, edited.
                let known = found.files.contains_key(rest);
                let does = if known { Does::Edit } else { Does::Create };
                found.files.insert(rest.to_string(), does);
            }
            _ => {}
        }
    }
    Ok(found)
}

/// Whether the path really lies in the project. Remembers folders, because a
/// list can be long.
fn inside(project: &Project, path: &str, does: Does, seen: &mut HashMap<String, bool>) -> bool {
    if does == Does::Delete {
        return project.check_new(path).is_ok();
    }
    let (folder, name) = path.rsplit_once('/').unwrap_or(("", path));
    let good = *seen
        .entry(folder.to_string())
        .or_insert_with(|| project.resolve_entry(path).is_ok());
    good && crate::sandbox::check_name(name).is_ok()
}

fn recent(git: &Git) -> Result<Vec<Commit>> {
    let raw = git.must(
        git.here(&[
            "log",
            "-5",
            "-z",
            "--no-show-signature",
            "--no-notes",
            "--no-patch",
            "--format=%h%x1f%s%x1f%an%x1f%at",
        ]),
        b"",
    )?;
    let text = String::from_utf8_lossy(&raw);
    Ok(text
        .split('\0')
        .filter_map(|entry| {
            let mut f = entry.split('\u{1f}');
            Some(Commit {
                id: f.next()?.trim().to_string(),
                subject: f.next()?.chars().take(300).collect(),
                author: f.next()?.chars().take(100).collect(),
                at: f.next()?.trim().parse::<i64>().ok()?.saturating_mul(1000),
            })
        })
        .collect())
}

fn repository(project: &Project) -> Result<Option<State>> {
    let root = project.root();
    if fs::symlink_metadata(root.join(".git")).is_ok() {
        return Ok(None);
    }
    Ok(Some(
        root.ancestors()
            .skip(1)
            .find(|above| above.join(".git").exists())
            .map_or(State::None, |above| State::Inside {
                folder: above.to_string_lossy().into_owned(),
            }),
    ))
}

pub fn state(project: &Project) -> Result<State> {
    let Some(git) = Git::find(project)? else {
        return Ok(State::Missing);
    };
    if let Some(other) = repository(project)? {
        return Ok(other);
    }
    let own = check(&git)?;
    let found = look(&git)?;
    let mut skipped = found.skipped;
    let mut seen = HashMap::new();
    let mut files: Vec<Changed> = Vec::new();
    let mut more = false;
    for (path, does) in found.files {
        if files.len() == MAX_FILES {
            more = true;
            break;
        }
        if !inside(project, &path, does, &mut seen) {
            skipped += 1;
            continue;
        }
        files.push(Changed {
            secret: is_secret(&path),
            path,
            does,
        });
    }
    let blocked = if found.conflict {
        Some("Some files have conflicts from a merge. Solve them in a terminal first.")
    } else if let Some(why) = busy(project.root()) {
        Some(why)
    } else if found.branch.is_none() {
        Some("No branch is checked out, so a commit here would be easy to lose. Switch to a branch in a terminal first.")
    } else {
        None
    };
    Ok(State::Ready(Status {
        branch: found.branch,
        files,
        more,
        skipped,
        blocked: blocked.map(String::from),
        hooks: has_hooks(&git, &own),
        who: who(&git)?,
        recent: match found.head {
            Some(_) => recent(&git)?,
            None => Vec::new(),
        },
    }))
}

/// The branches on this PC, the one used last first.
pub fn branches(project: &Project) -> Result<Vec<String>> {
    let git = ready(project)?;
    let out = git.must(
        git.here(&[
            "for-each-ref",
            "--sort=-committerdate",
            "--count=100",
            "--format=%(refname:lstrip=2)",
            "refs/heads",
        ]),
        b"",
    )?;
    Ok(String::from_utf8_lossy(&out)
        .lines()
        .map(String::from)
        .collect())
}

/// Goes to another branch, or starts one from here. Nothing is lost: with
/// changes that are not committed, only a new branch is possible, which takes
/// them along.
pub fn switch(project: &Project, name: &str, make: bool) -> Result<()> {
    let git = ready(project)?;
    if let Some(why) = busy(project.root()) {
        return Err(invalid(why));
    }
    let name = name.trim();
    let fine = !name.is_empty()
        && name.len() <= 100
        && !name.starts_with('-')
        && git
            .run(git.here(&["check-ref-format", "--branch", name]), b"")?
            .ok;
    if !fine {
        return Err(invalid(
            "That can't be the name of a branch. Use letters, digits and dashes.",
        ));
    }
    let known = branches(project)?.iter().any(|b| b == name);
    if make {
        if known {
            return Err(invalid(format!("There is a branch {name} already.")));
        }
        git.must(
            git.here(&["switch", "--quiet", "--no-track", "-c", name]),
            b"",
        )?;
        return Ok(());
    }
    if !known {
        return Err(Error::new(
            ErrorCode::NotFound,
            format!("There is no branch {name} any more."),
        ));
    }
    let open = look(&git)?;
    if open.conflict || open.files.iter().any(|(_, does)| *does != Does::Create) {
        return Err(invalid(
            "You have changes that are not committed. Commit them first, so they stay with this branch.",
        ));
    }
    git.must(
        git.here(&[
            "switch",
            "--quiet",
            "--no-guess",
            "--no-recurse-submodules",
            name,
        ]),
        b"",
    )?;
    Ok(())
}

/// Whether plain Git may look at this project without starting anything else.
/// Stricter than for the app's own calls, which switch things off themselves:
/// only settings known to be harmless, and no hooks at all.
pub fn harmless(project: &Project) -> bool {
    const KNOWN: [&str; 9] = [
        "core.repositoryformatversion",
        "core.filemode",
        "core.bare",
        "core.logallrefupdates",
        "core.symlinks",
        "core.ignorecase",
        "core.autocrlf",
        "core.eol",
        "core.longpaths",
    ];
    let known = |key: &str, value: &str| {
        KNOWN.contains(&key)
            || plain_lfs(key, value)
            || ["user.name", "user.email"].contains(&key)
            || key.starts_with("branch.")
            || (key.starts_with("remote.") && (key.ends_with(".url") || key.ends_with(".fetch")))
    };
    let Ok(git) = ready(project) else {
        return false;
    };
    check(&git).is_ok_and(|own| own.iter().all(|(_, k, v)| known(k, v)) && !has_hooks(&git, &own))
}

fn ready(project: &Project) -> Result<Git<'_>> {
    let git = Git::find(project)?
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "Git is not installed on this PC."))?;
    if repository(project)?.is_some() {
        return Err(invalid("This project is not tracked by Git."));
    }
    check(&git)?;
    Ok(git)
}

/// What changed in one file since the last commit.
pub fn change(project: &Project, path: &str) -> Result<FileDiff> {
    let git = ready(project)?;
    let found = look(&git)?;
    let Some(does) = found.files.get(path).copied() else {
        return Err(Error::new(
            ErrorCode::NotFound,
            "This file has no changes any more.",
        ));
    };
    let before = match does {
        Does::Create => None,
        _ => Some(git.must(
            git.here(&["cat-file", "blob", &format!("HEAD:{path}")]),
            b"",
        )?),
    };
    let after = match does {
        Does::Delete => None,
        _ => {
            let real = project.resolve(path)?;
            if fs::metadata(&real)?.len() > files::MAX_TEXT_BYTES {
                return Err(Error::new(
                    ErrorCode::TooLarge,
                    "This file is too large to show here.",
                ));
            }
            Some(fs::read(real)?)
        }
    };
    let text = |b: &Option<Vec<u8>>| b.as_ref().is_none_or(|b| !b.contains(&0));
    let shown = text(&before) && text(&after);
    let whole = FileChange {
        path: path.to_string(),
        before,
        after,
    };
    let mut described = whole.describe();
    if !shown {
        described.diff = Default::default();
    }
    Ok(described)
}

fn one_line(what: &str, value: &str) -> Result<()> {
    let bad = |c: char| c.is_control() || c == '<' || c == '>';
    if value.trim().is_empty() || value.len() > 200 || value.contains(bad) {
        return Err(invalid(format!(
            "{what} is missing, or has characters Git cannot use."
        )));
    }
    Ok(())
}

/// Puts paths, each ended by NUL, into one input.
fn listed<'p>(paths: impl Iterator<Item = &'p String>) -> Vec<u8> {
    paths.flat_map(|p| p.bytes().chain([0])).collect()
}

/// Commits exactly these files as they are on the disk now. `new_who` is saved
/// in this project's Git settings first. Returns the new commit's short id.
pub fn commit(
    project: &Project,
    message: &str,
    paths: &[String],
    new_who: Option<&Who>,
) -> Result<String> {
    let lines: Vec<&str> = message.lines().map(str::trim_end).collect();
    let message = lines.join("\n");
    let message = message.trim();
    if message.is_empty() || message.len() > MAX_MESSAGE || message.contains('\0') {
        return Err(invalid("Write a short message that says what changed."));
    }
    if paths.is_empty() {
        return Err(invalid("Choose at least one file."));
    }
    let git = ready(project)?;
    if let Some(why) = busy(project.root()) {
        return Err(invalid(why));
    }
    let found = look(&git)?;
    if found.conflict || found.branch.is_none() {
        return Err(invalid(
            "This cannot be committed now. Open the window again to see why.",
        ));
    }
    let (mut gone, mut there) = (Vec::new(), Vec::new());
    for path in paths {
        let does = found.files.get(path).copied().ok_or_else(|| {
            Error::new(
                ErrorCode::Conflict,
                format!("{path} has no changes any more. Nothing was committed."),
            )
        })?;
        if does == Does::Delete {
            project.check_new(path)?;
            gone.push(path.clone());
        } else {
            project.resolve_entry(path)?;
            there.push(path.clone());
        }
    }
    if let Some(who) = new_who {
        one_line("The name", &who.name)?;
        one_line("The email", &who.email)?;
        for (key, value) in [("user.name", &who.name), ("user.email", &who.email)] {
            git.must(git.here(&["config", "--local", key, value.trim()]), b"")?;
        }
    }
    if who(&git)?.is_none() {
        return Err(invalid(
            "Git needs your name and email for the commit. Fill them in first.",
        ));
    }

    // Built in an index of its own, so a failure leaves the project untouched.
    let index = git.own.path().join("index");
    let with = |args: &[&str], own: bool| {
        let mut command = git.here(args);
        if own {
            command.env("GIT_INDEX_FILE", &index);
        }
        command
    };
    let take = |own: bool| -> Result<()> {
        if !gone.is_empty() {
            git.must(
                with(&["update-index", "--force-remove", "-z", "--stdin"], own),
                &listed(gone.iter()),
            )?;
        }
        if !there.is_empty() {
            git.must(
                with(
                    &[
                        "update-index",
                        "--add",
                        "--remove",
                        "--replace",
                        "-z",
                        "--stdin",
                    ],
                    own,
                ),
                &listed(there.iter()),
            )?;
        }
        Ok(())
    };
    git.must(
        with(
            &["read-tree", found.head.as_deref().unwrap_or("--empty")],
            true,
        ),
        b"",
    )?;
    take(true)?;
    let tree = git.word(with(&["write-tree"], true), b"")?;
    let mut args = vec!["commit-tree", "--no-gpg-sign", &tree];
    if let Some(head) = &found.head {
        if git.word(git.here(&["rev-parse", &format!("{head}^{{tree}}")]), b"")? == tree {
            return Err(invalid(
                "There is nothing to commit in these files. Their text is the same as in the last commit.",
            ));
        }
        args.extend(["-p", head]);
    }
    args.extend(["-F", "-"]);
    let id = git.word(git.here(&args), format!("{message}\n").as_bytes())?;
    // The real index first: if the last step fails, the files are only staged.
    take(false)?;
    let note = format!("commit: {}", message.lines().next().unwrap_or_default());
    // Only if nobody else committed in the meantime.
    let old = found.head.as_deref().unwrap_or("");
    git.must(
        git.here(&["update-ref", "-m", &note, "HEAD", &id, old]),
        b"",
    )
    .map_err(|e| {
        Error::new(
            ErrorCode::Conflict,
            format!("Nothing was committed, because the branch could not be moved. {e}"),
        )
    })?;
    Ok(id.chars().take(7).collect())
}

/// Starts tracking the project. Only after the user asked for it.
pub fn init(project: &Project) -> Result<()> {
    let git = Git::find(project)?
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "Git is not installed on this PC."))?;
    if repository(project)? != Some(State::None) {
        return Err(invalid("This project is already part of a Git repository."));
    }
    git.must(git.command(&["init", "--quiet", "-b", "main"]), b"")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Once;

    /// The PC's own Git settings must not decide how these tests end.
    fn quiet() {
        static ONCE: Once = Once::new();
        ONCE.call_once(|| {
            std::env::set_var("GIT_CONFIG_GLOBAL", "NUL");
            std::env::set_var("GIT_CONFIG_SYSTEM", "NUL");
            std::env::set_var("GIT_EXTERNAL_DIFF", "never");
        });
    }

    struct T {
        dir: tempfile::TempDir,
        p: Project,
    }

    impl T {
        fn empty() -> T {
            quiet();
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path().join("my project");
            fs::create_dir(&root).unwrap();
            let p = Project::open(&root).unwrap();
            T { dir, p }
        }

        /// With one commit: a.txt, b.txt and gone.txt.
        fn new() -> T {
            let t = T::empty();
            init(&t.p).unwrap();
            for name in ["a.txt", "b.txt", "gone.txt"] {
                t.write(name, "one\n");
            }
            let all = ["a.txt", "b.txt", "gone.txt"].map(String::from);
            commit(&t.p, "Start", &all, Some(&me())).unwrap();
            t
        }

        fn write(&self, path: &str, text: &str) {
            let to = self.p.root().join(path);
            fs::create_dir_all(to.parent().unwrap()).unwrap();
            fs::write(to, text).unwrap();
        }

        /// Plain Git, to set things up and to check the result.
        fn git(&self, args: &[&str]) -> String {
            let done = Command::new("git")
                .args(args)
                .current_dir(self.p.root())
                .output()
                .unwrap();
            assert!(done.status.success(), "{args:?}: {done:?}");
            String::from_utf8_lossy(&done.stdout).trim().to_string()
        }

        fn status(&self) -> Status {
            match state(&self.p).unwrap() {
                State::Ready(s) => s,
                other => panic!("{other:?}"),
            }
        }

        fn files(&self) -> Vec<(String, Does)> {
            let files = self.status().files;
            files.into_iter().map(|f| (f.path, f.does)).collect()
        }
    }

    fn me() -> Who {
        Who {
            name: "Test Person".into(),
            email: "test@example.com".into(),
        }
    }

    fn paths(all: &[&str]) -> Vec<String> {
        all.iter().map(|p| p.to_string()).collect()
    }

    #[test]
    fn switches_branches_and_never_loses_changes() {
        let t = T::new();
        switch(&t.p, "try-it", true).unwrap();
        assert_eq!(t.status().branch.as_deref(), Some("try-it"));
        // A new branch takes open changes along.
        t.write("a.txt", "two\n");
        switch(&t.p, "more", true).unwrap();
        assert_eq!(
            fs::read_to_string(t.p.root().join("a.txt")).unwrap(),
            "two\n"
        );
        // Going to another one with open changes is refused, and nothing moves.
        assert!(switch(&t.p, "main", false).is_err());
        assert_eq!(t.status().branch.as_deref(), Some("more"));
        commit(&t.p, "Two", &paths(&["a.txt"]), None).unwrap();
        // A file Git does not know yet is no obstacle, and stays.
        t.write("new.txt", "mine\n");
        switch(&t.p, "main", false).unwrap();
        assert_eq!(
            fs::read_to_string(t.p.root().join("a.txt")).unwrap(),
            "one\n"
        );
        assert!(t.p.root().join("new.txt").exists());
        let mut all = branches(&t.p).unwrap();
        all.sort();
        assert_eq!(all, ["main", "more", "try-it"]);
        for odd in ["", "-f", "--orphan=x", "a b", "..", "x~1", "main", "@{-1}"] {
            assert!(switch(&t.p, odd, true).is_err(), "{odd}");
        }
        assert!(switch(&t.p, "nowhere", false).is_err());
    }

    #[test]
    fn switching_runs_no_scripts_of_the_project() {
        let t = T::new();
        t.write(".git/hooks/post-checkout", "#!/bin/sh\ntouch ran.txt\n");
        switch(&t.p, "other", true).unwrap();
        switch(&t.p, "main", false).unwrap();
        assert!(!t.p.root().join("ran.txt").exists());
        t.git(&["config", "filter.evil.smudge", "touch ran.txt"]);
        assert!(switch(&t.p, "other", false).is_err());
        assert!(!t.p.root().join("ran.txt").exists());
    }

    #[test]
    fn starts_tracking_and_makes_the_first_commit() {
        let t = T::empty();
        assert_eq!(state(&t.p).unwrap(), State::None);
        init(&t.p).unwrap();
        assert!(init(&t.p).is_err());
        t.write("a.txt", "one\n");
        let s = t.status();
        assert_eq!((s.branch.as_deref(), s.who), (Some("main"), None));
        assert!(s.recent.is_empty() && s.blocked.is_none() && !s.hooks);
        // Without a name nothing happens.
        assert!(commit(&t.p, "x", &paths(&["a.txt"]), None).is_err());
        let id = commit(&t.p, " Start \n\nwhy\n", &paths(&["a.txt"]), Some(&me())).unwrap();
        let s = t.status();
        assert!(s.files.is_empty());
        assert_eq!(s.who, Some(me()));
        assert_eq!(s.recent[0].subject, "Start");
        assert!(s.recent[0].id.starts_with(&id[..4]));
        assert_eq!(t.git(&["log", "-1", "--format=%B"]), "Start\n\nwhy");
        assert_eq!(t.git(&["status", "--porcelain"]), "");
        t.git(&["fsck", "--strict"]);
    }

    #[test]
    fn commits_exactly_the_chosen_files() {
        let t = T::new();
        t.write("a.txt", "two\n");
        t.write("b.txt", "two\n");
        t.write("ünï cödé/-x [1] 'q'.txt", "new\n");
        t.write("staged.txt", "new\n");
        fs::remove_file(t.p.root().join("gone.txt")).unwrap();
        t.git(&["add", "staged.txt", "b.txt"]);
        t.write("b.txt", "three\n");
        assert_eq!(
            t.files(),
            [
                ("a.txt".into(), Does::Edit),
                ("b.txt".into(), Does::Edit),
                ("gone.txt".into(), Does::Delete),
                ("staged.txt".into(), Does::Create),
                ("ünï cödé/-x [1] 'q'.txt".into(), Does::Create),
            ]
        );
        let some = paths(&["a.txt", "gone.txt", "ünï cödé/-x [1] 'q'.txt"]);
        commit(&t.p, "Some", &some, None).unwrap();
        let tree = t.git(&[
            "-c",
            "core.quotePath=false",
            "ls-tree",
            "-r",
            "--name-only",
            "HEAD",
        ]);
        assert_eq!(tree, "a.txt\nb.txt\nünï cödé/-x [1] 'q'.txt");
        assert_eq!(t.git(&["show", "HEAD:a.txt"]), "two");
        assert_eq!(t.git(&["show", "HEAD:b.txt"]), "one");
        // What was staged before is still staged, in the state it was staged in.
        assert_eq!(
            t.git(&["diff", "--cached", "--name-only"]),
            "b.txt\nstaged.txt"
        );
        assert_eq!(t.git(&["show", ":b.txt"]), "two");
        // A name with a star is a name, not a pattern, and unknown names are refused.
        for bad in ["*", "missing.txt", ".git/config", "../x", "gone.txt"] {
            assert!(commit(&t.p, "x", &paths(&[bad]), None).is_err(), "{bad}");
        }
        assert_eq!(t.git(&["rev-list", "--count", "HEAD"]), "2");
    }

    #[test]
    fn understands_files_taken_out_of_the_index_and_folders_that_became_files() {
        let t = T::new();
        t.git(&["rm", "--cached", "-q", "a.txt"]);
        let same = commit(&t.p, "x", &paths(&["a.txt"]), None).unwrap_err();
        assert!(same.message.contains("nothing to commit"));
        t.write("a.txt", "two\n");
        assert_eq!(t.files(), [("a.txt".into(), Does::Edit)]);
        fs::remove_file(t.p.root().join("b.txt")).unwrap();
        t.write("b.txt/inner.txt", "x\n");
        let all = paths(&["b.txt", "b.txt/inner.txt"]);
        assert_eq!(t.files().len(), 3);
        commit(&t.p, "Folder", &all, None).unwrap();
        assert_eq!(t.files(), [("a.txt".into(), Does::Edit)]);
    }

    #[test]
    fn shows_what_changed_in_a_file() {
        let t = T::new();
        t.write("a.txt", "one\r\ntwo\r\n");
        t.write("image.bin", "\0\0");
        let d = change(&t.p, "a.txt").unwrap().diff;
        assert_eq!((d.added, d.removed), (1, 0));
        assert!(change(&t.p, "image.bin").unwrap().diff.hunks.is_empty());
        for bad in ["b.txt", "../x", ".git/config", "--help"] {
            assert!(change(&t.p, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn marks_files_that_may_hold_passwords_and_notices_hooks() {
        let t = T::new();
        t.write(".env", "KEY=1\n");
        t.write(".git/hooks/pre-commit", "#!/bin/sh\nexit 1\n");
        let s = t.status();
        assert!(s.hooks && s.files[0].secret);
    }

    #[test]
    fn says_why_it_cannot_commit() {
        let t = T::new();
        t.git(&["checkout", "-q", "--detach"]);
        assert!(t.status().blocked.unwrap().contains("No branch"));
        t.git(&["checkout", "-q", "main"]);
        t.write("a.txt", "two\n");
        t.write(".git/MERGE_HEAD", "x");
        assert!(t.status().blocked.unwrap().contains("merge"));
        assert!(commit(&t.p, "x", &paths(&["a.txt"]), None).is_err());
        fs::remove_file(t.p.root().join(".git/MERGE_HEAD")).unwrap();
        for bad in ["", "  \n", "a\0b"] {
            assert!(commit(&t.p, bad, &paths(&["a.txt"]), None).is_err());
        }
        let who = Who {
            name: "x\n[core]".into(),
            email: "e".into(),
        };
        assert!(commit(&t.p, "x", &paths(&["a.txt"]), Some(&who)).is_err());
        assert!(commit(&t.p, "x", &[], None).is_err());
    }

    #[test]
    fn a_project_inside_another_repository_is_left_alone() {
        let t = T::new();
        fs::create_dir(t.p.root().join("part")).unwrap();
        let part = Project::open(&t.p.root().join("part")).unwrap();
        assert!(matches!(state(&part).unwrap(), State::Inside { .. }));
        assert!(init(&part).is_err());
        assert!(commit(&part, "x", &paths(&["a"]), None).is_err());
        // And another repository inside this one is not swallowed.
        t.write("other/x.txt", "x");
        Command::new("git")
            .args(["init", "-q"])
            .current_dir(t.p.root().join("other"))
            .status()
            .unwrap();
        let s = t.status();
        assert_eq!((s.files.len(), s.skipped), (0, 1));
    }

    /// Everything a downloaded project could use to run a program. Each would
    /// leave a file behind.
    #[test]
    fn only_a_harmless_project_is_called_so() {
        let d = tempfile::tempdir().unwrap();
        let project = Project::open(d.path()).unwrap();
        assert!(!harmless(&project), "not a repository");
        init(&project).unwrap();
        assert!(harmless(&project));
        let config = d.path().join(".git/config");
        let own = fs::read_to_string(&config).unwrap();
        for bad in [
            "[core]\n\tfsmonitor = evil.exe",
            "[core]\n\tpager = evil.exe",
            "[diff]\n\texternal = evil.exe",
            "[diff \"x\"]\n\ttextconv = evil.exe",
            "[alias]\n\tstatus = !evil.exe",
            "[include]\n\tpath = other",
        ] {
            fs::write(&config, format!("{own}\n{bad}\n")).unwrap();
            assert!(!harmless(&project), "{bad}");
        }
        fs::write(&config, own).unwrap();
        fs::create_dir_all(d.path().join(".git/hooks")).unwrap();
        fs::write(d.path().join(".git/hooks/post-index-change"), "evil").unwrap();
        assert!(!harmless(&project), "a hook");
    }

    #[test]
    fn a_hostile_project_starts_nothing() {
        let t = T::new();
        let trap = t.dir.path().join("ran.txt");
        let run = format!("echo ran > '{}'", trap.to_string_lossy().replace('\\', "/"));
        let script = format!("#!/bin/sh\n{run}\n");
        t.write("trap.sh", &script);
        let traps = t.p.root().join("traps");
        for hook in [
            "pre-commit",
            "post-commit",
            "commit-msg",
            "prepare-commit-msg",
            "post-index-change",
            "reference-transaction",
            "fsmonitor-watchman",
            "pre-auto-gc",
        ] {
            t.write(&format!(".git/hooks/{hook}"), &script);
            t.write(&format!("traps/{hook}"), &script);
        }
        t.write(".gitattributes", "*.txt diff=evil merge=evil\n");
        for (key, value) in [
            ("core.hooksPath", traps.to_str().unwrap()),
            ("core.fsmonitor", "./trap.sh"),
            ("core.pager", "./trap.sh"),
            ("core.editor", "./trap.sh"),
            ("core.sshCommand", "./trap.sh"),
            ("core.worktree", t.dir.path().to_str().unwrap()),
            ("diff.external", "./trap.sh"),
            ("diff.evil.command", "./trap.sh"),
            ("diff.evil.textconv", "./trap.sh"),
            ("merge.evil.driver", "./trap.sh"),
            ("gpg.program", "./trap.sh"),
            ("commit.gpgSign", "true"),
            ("log.showSignature", "true"),
            ("credential.helper", "!./trap.sh"),
            ("protocol.ext.allow", "always"),
            ("alias.status", "!./trap.sh"),
            ("alias.commit-tree", "!./trap.sh"),
        ] {
            t.git(&["config", key, value]);
        }
        // Setting the trap may have sprung it.
        let _ = fs::remove_file(&trap);
        t.write("a.txt", "two\n");
        assert_eq!(t.status().branch.as_deref(), Some("main"));
        change(&t.p, "a.txt").unwrap();
        commit(&t.p, "Safe", &paths(&["a.txt", ".gitattributes"]), None).unwrap();
        assert_eq!(t.status().recent[0].subject, "Safe");
        assert!(!trap.exists(), "something was started");

        // The trap does work: plain Git walks into it.
        let _ = Command::new("git")
            .arg("status")
            .current_dir(t.p.root())
            .output();
        assert!(trap.exists(), "this test would not notice anything");
        t.git(&["config", "core.fsmonitor", "false"]);
        fs::remove_file(&trap).unwrap();

        // These work only by running a program, so Git is not used at all.
        for (key, value) in [
            ("filter.evil.clean", "./trap.sh"),
            ("filter.lfs.process", "./trap.sh"),
            ("hook.evil.command", "./trap.sh"),
            ("lfs.extension.evil.clean", "./trap.sh"),
            ("include.path", "../traps/more"),
            ("core.excludesFile", "//server.invalid/share/x"),
        ] {
            t.git(&["config", "-f", ".git/config", key, value]);
            let e = state(&t.p).unwrap_err();
            assert_eq!(e.code, ErrorCode::Forbidden, "{key}");
            assert!(e.message.contains(&key.to_lowercase()), "{key}");
            assert!(commit(&t.p, "x", &paths(&["b.txt"]), None).is_err());
            t.git(&["config", "-f", ".git/config", "--unset", key]);
        }
        assert!(!trap.exists(), "something was started");
        for (key, value) in [
            ("filter.lfs.clean", "git-lfs clean -- %f"),
            ("filter.lfs.required", "true"),
        ] {
            t.git(&["config", "-f", ".git/config", key, value]);
        }
        assert!(state(&t.p).is_ok(), "ordinary Git LFS is fine");
    }

    #[test]
    fn a_link_out_of_the_project_is_not_followed() {
        let t = T::new();
        let outside = t.dir.path().join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("private.txt"), "x").unwrap();
        #[cfg(windows)]
        let made = Command::new("cmd")
            .args(["/c", "mklink", "/J", "link"])
            .arg(&outside)
            .current_dir(t.p.root())
            .output()
            .unwrap()
            .status
            .success();
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(&outside, t.p.root().join("link")).is_ok();
        assert!(made);
        assert!(!t.files().iter().any(|(p, _)| p.contains("private")));
        let private = paths(&["link/private.txt"]);
        assert!(commit(&t.p, "x", &private, None).is_err());
        // A repository that is itself somewhere else is not used.
        let t = T::empty();
        t.write(".git", "gitdir: ../elsewhere");
        assert!(state(&t.p).is_err());
    }
}
