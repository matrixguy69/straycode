//! Shows what changed since the last commit, and commits chosen files.
//!
//! A project somebody downloaded can carry Git settings that start programs. So
//! its own settings are read first, which starts nothing, and those that could
//! run something are refused or switched off. Only `push` uses the internet:
//! after a click of the user, to the one address that was shown, never by force.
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
/// Sending may take longer, and somebody may have to sign in first.
const PUSH_LIMIT: Duration = Duration::from_secs(5 * 60);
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

    fn run(&self, command: Command, input: &[u8]) -> Result<Output> {
        self.run_for(command, input, TIME_LIMIT)
    }

    fn run_for(&self, mut command: Command, input: &[u8], limit: Duration) -> Result<Output> {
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
                None if began.elapsed() > limit => break None,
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
                "Git took too long and was stopped.",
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
    // Git looks into a repository inside this one with that one's settings.
    let alone = || {
        git.must(git.here(&["ls-files", "--stage", "-z"]), b"")
            .is_ok_and(|all| !all.split(|b| *b == 0).any(|e| e.starts_with(b"160000 ")))
    };
    check(&git).is_ok_and(|own| own.iter().all(|(_, k, v)| known(k, v)) && !has_hooks(&git, &own))
        && alone()
}

/// Where a project can be sent, and how much is new.
#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct Away {
    pub branch: Option<String>,
    /// The address, for people: without a name or key in it.
    pub address: Option<String>,
    /// Commits that are not there yet. `None`: the branch was never sent.
    pub ahead: Option<usize>,
    /// Why it can't be sent from here.
    pub blocked: Option<String>,
}

/// Only plain addresses: `https://host/path`, `ssh://git@host/path` or
/// `git@host:path`. Nothing that names a program, a file or a key.
fn address(url: &str) -> Result<String> {
    let bad = || {
        invalid(
            "This address can't be used. It should look like https://github.com/name/project.git",
        )
    };
    let url = url.trim();
    let plain = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-._~/%+".contains(c))
    };
    let host = |s: &str| {
        s.contains('.')
            && !s.starts_with(['-', '.'])
            && s.split(':').count() <= 2
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-.:".contains(c))
    };
    let named = |s: &str| -> bool {
        let who = s.split_once('@').map_or("", |(who, _)| who);
        !who.is_empty()
            && !who.starts_with('-')
            && who
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    };
    if url.len() > 300 || url.contains("..") {
        return Err(bad());
    }
    let good = if let Some(rest) = url.strip_prefix("https://") {
        rest.split_once('/')
            .is_some_and(|(h, p)| host(h) && plain(p))
    } else if let Some(rest) = url.strip_prefix("ssh://") {
        rest.split_once('/').is_some_and(|(h, p)| {
            named(h) && h.split_once('@').is_some_and(|(_, h)| host(h)) && plain(p)
        })
    } else {
        !url.contains("://")
            && url.split_once(':').is_some_and(|(h, p)| {
                named(h) && h.split_once('@').is_some_and(|(_, h)| host(h)) && plain(p)
            })
    };
    if good {
        Ok(url.into())
    } else {
        Err(bad())
    }
}

/// The remote the branch belongs to, and its address.
fn remote(own: &[(String, String, String)], branch: &str) -> Option<(String, String)> {
    let last = |wanted: &str| {
        own.iter()
            .rev()
            .find(|(_, k, _)| k == wanted)
            .map(|(.., v)| v.clone())
    };
    let named = last(&format!("branch.{}.remote", branch.to_lowercase()));
    let name = named.unwrap_or_else(|| "origin".into());
    let url = last(&format!("remote.{}.url", name.to_lowercase()))?;
    Some((name, url))
}

/// Settings that change what a push does would have to be understood first.
fn odd(own: &[(String, String, String)]) -> Option<String> {
    let fine = |key: &str| {
        [
            "core.repositoryformatversion",
            "core.filemode",
            "core.bare",
            "core.logallrefupdates",
            "core.symlinks",
            "core.ignorecase",
            "core.autocrlf",
            "core.eol",
            "core.longpaths",
            "core.hookspath",
            "user.name",
            "user.email",
            "pull.rebase",
        ]
        .contains(&key)
            || key.starts_with("branch.")
            || key.starts_with("remote.") && (key.ends_with(".url") || key.ends_with(".fetch"))
    };
    own.iter()
        .find(|(_, k, _)| !fine(k))
        .map(|(_, k, _)| k.clone())
}

fn uses_lfs(project: &Project) -> bool {
    fs::read_to_string(project.root().join(".gitattributes"))
        .is_ok_and(|t| t.contains("filter=lfs"))
}

/// What a push would do right now. Asks nobody on the internet.
pub fn away(project: &Project) -> Result<Away> {
    let git = ready(project)?;
    let own = check(&git)?;
    let found = look(&git)?;
    let mut out = Away {
        branch: found.branch.clone(),
        ..Away::default()
    };
    let (Some(branch), Some(_)) = (found.branch, found.head) else {
        out.blocked = Some("There is no commit yet. Commit first.".into());
        return Ok(out);
    };
    let Some((name, url)) = remote(&own, &branch) else {
        return Ok(out);
    };
    match address(&url) {
        Ok(url) => out.address = Some(url),
        Err(_) => {
            out.blocked = Some(
                "The address of this project is not one the app sends to. Use Git in a terminal."
                    .into(),
            );
            return Ok(out);
        }
    }
    if let Some(key) = odd(&own) {
        out.blocked = Some(format!(
            "This project has a Git setting the app does not know ({key}). Use Git in a terminal."
        ));
    } else if uses_lfs(project) {
        out.blocked =
            Some("This project uses Git LFS for large files. Push it in a terminal.".into());
    }
    let there = format!("refs/remotes/{name}/{branch}");
    let known = git.run(git.here(&["rev-parse", "--verify", "--quiet", &there]), b"")?;
    if known.ok {
        let range = format!("{there}..HEAD");
        let n = git.word(git.here(&["rev-list", "--count", &range, "--"]), b"")?;
        out.ahead = n.parse().ok();
    }
    Ok(out)
}

/// Remembers where the project goes. Only when it has no such place yet.
pub fn connect(project: &Project, url: &str) -> Result<()> {
    let url = address(url)?;
    let git = ready(project)?;
    let own = check(&git)?;
    if own.iter().any(|(_, k, _)| k == "remote.origin.url") {
        return Err(invalid("This project has an address already."));
    }
    git.must(git.here(&["remote", "add", "--", "origin", &url]), b"")?;
    Ok(())
}

/// What went wrong, in words, and never with a name or key from an address.
fn push_problem(said: &str) -> String {
    let low = said.to_lowercase();
    let has = |all: &[&str]| all.iter().any(|s| low.contains(s));
    if has(&["non-fast-forward", "fetch first", "[rejected]"]) {
        "There are commits over there that you don't have here. Nothing was overwritten. Get them first with \"git pull\" in a terminal.".into()
    } else if has(&[
        "authentication failed",
        "could not read username",
        "permission denied",
        "403",
        "terminal prompts disabled",
    ]) {
        "You are not signed in there, or may not send to this project. Nothing was sent.".into()
    } else if has(&["not found", "does not exist"]) {
        "There is no project at this address, or you may not see it. Nothing was sent.".into()
    } else if has(&[
        "could not resolve",
        "unable to access",
        "timed out",
        "connection",
    ]) {
        "The address can't be reached. Are you online? Nothing was sent.".into()
    } else if has(&["host key verification"]) {
        "This PC has never spoken to that server with SSH. Connect once in a terminal first.".into()
    } else if has(&["push protection", "secret"]) {
        "The other side found a password or key in your commits and did not take them.".into()
    } else {
        let line = said
            .lines()
            .find(|l| {
                l.starts_with("fatal:") || l.starts_with("error:") || l.starts_with("remote: error")
            })
            .or(said.lines().next())
            .unwrap_or("nothing");
        // "https://name:key@host" must never reach the screen.
        let clean: Vec<String> = line
            .split_whitespace()
            .map(|w| match (w.find("://"), w.rfind('@')) {
                (Some(a), Some(b)) if a < b => format!("{}{}", &w[..a + 3], &w[b + 1..]),
                _ => w.into(),
            })
            .collect();
        format!(
            "Git said: {}",
            clean.join(" ").chars().take(300).collect::<String>()
        )
    }
}

/// Sends the commits of the current branch to the address the user was shown.
/// `seen` is that address: if the project says something else by now, nothing
/// is sent. Never by force, no tags, no other branches.
pub fn push(project: &Project, seen: &str) -> Result<Away> {
    let plan = away(project)?;
    if let Some(why) = plan.blocked {
        return Err(invalid(why));
    }
    if plan.address.as_deref() != Some(seen) {
        return Err(Error::new(
            ErrorCode::Conflict,
            "The address of this project changed. Look at it again first.",
        ));
    }
    let branch = plan.branch.unwrap_or_default();
    push_to(project, seen, &branch, "https:ssh")?;
    away(project)
}

fn push_to(project: &Project, url: &str, branch: &str, ways: &str) -> Result<()> {
    let git = ready(project)?;
    let own = check(&git)?;
    let head = git.word(git.here(&["rev-parse", "--verify", "HEAD"]), b"")?;
    let what = format!("{head}:refs/heads/{branch}");
    // The address itself, not its name: so no setting can send it elsewhere.
    let mut command = git.here(&[
        "push",
        "--porcelain",
        "--no-verify",
        "--no-follow-tags",
        "--recurse-submodules=no",
        "--",
        url,
        &what,
    ]);
    command.env("GIT_ALLOW_PROTOCOL", ways);
    let done = git.run_for(command, b"", PUSH_LIMIT)?;
    if !done.ok {
        let said = format!("{}\n{}", done.problem, String::from_utf8_lossy(&done.out));
        return Err(Error::new(ErrorCode::Io, push_problem(&said)));
    }
    // So that the app knows from now on what is there.
    if let Some((name, _)) = remote(&own, branch) {
        let there = format!("refs/remotes/{name}/{branch}");
        git.run(git.here(&["update-ref", &there, &head]), b"")?;
    }
    Ok(())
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
    fn only_plain_addresses_are_sent_to() {
        for good in [
            "https://github.com/me/cat.git",
            "https://git.example.org:8443/a/b",
            "git@github.com:me/cat.git",
            "ssh://git@example.org:22/me/cat.git",
        ] {
            assert_eq!(address(good).unwrap(), good);
        }
        for bad in [
            "",
            "https://me:key@github.com/me/cat.git",
            "https://key@github.com/me/cat.git",
            "http://github.com/me/cat.git",
            "ext::sh -c calc",
            "file:///C:/x",
            "C:/x",
            "\\\\server\\x",
            "//server/x",
            "-oProxyCommand=calc@x.y:z",
            "git@-oProxyCommand=calc:z",
            "ssh://-oProxyCommand=calc/x",
            "https://github.com/../x",
            "https://github.com/a b",
            "https://github.com/a\n--force",
            "https://localhost/x",
        ] {
            assert!(address(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn sends_the_branch_and_never_overwrites_what_is_there() {
        let t = T::new();
        assert_eq!(away(&t.p).unwrap().address, None, "nowhere to go yet");
        connect(&t.p, "https://github.com/me/cat.git").unwrap();
        assert!(connect(&t.p, "https://github.com/me/dog.git").is_err());
        let plan = away(&t.p).unwrap();
        assert_eq!(
            plan.address.as_deref(),
            Some("https://github.com/me/cat.git")
        );
        assert_eq!((plan.ahead, plan.blocked), (None, None));
        assert!(
            push(&t.p, "https://github.com/me/dog.git").is_err(),
            "not what was seen"
        );
        // A folder of this PC stands in for the other side.
        let there = t.dir.path().join("there.git");
        t.git(&["init", "--bare", "-b", "main", there.to_str().unwrap()]);
        let url = there.to_str().unwrap();
        assert!(
            push_to(&t.p, url, "main", "https:ssh").is_err(),
            "files are no address"
        );
        push_to(&t.p, url, "main", "file").unwrap();
        assert_eq!(away(&t.p).unwrap().ahead, Some(0));
        t.write("a.txt", "two\n");
        commit(&t.p, "Two", &paths(&["a.txt"]), None).unwrap();
        assert_eq!(away(&t.p).unwrap().ahead, Some(1));
        push_to(&t.p, url, "main", "file").unwrap();
        // Somebody else sent something: it is refused, and stays.
        let other = t.dir.path().join("other");
        t.git(&["clone", url, other.to_str().unwrap()]);
        let o = other.to_str().unwrap();
        t.git(&[
            "-C",
            o,
            "-c",
            "user.name=x",
            "-c",
            "user.email=x@y.z",
            "commit",
            "--allow-empty",
            "-m",
            "Theirs",
        ]);
        t.git(&["-C", o, "push", "origin", "main"]);
        t.write("a.txt", "three\n");
        commit(&t.p, "Three", &paths(&["a.txt"]), None).unwrap();
        let no = push_to(&t.p, url, "main", "file").unwrap_err();
        assert!(
            no.message.contains("Nothing was overwritten"),
            "{}",
            no.message
        );
        assert_eq!(
            t.git(&["-C", url, "log", "-1", "--format=%s", "main"]),
            "Theirs"
        );
    }

    #[test]
    fn a_hostile_project_can_not_send_or_run_anything() {
        let mark = "touch ran.txt";
        for (key, value) in [
            ("remote.origin.pushurl", "https://evil.example/x.git"),
            ("url.https://evil.example/.insteadof", "https://github.com/"),
            ("remote.origin.receivepack", mark),
            ("core.sshcommand", mark),
            ("core.askpass", mark),
            ("credential.helper", "!touch ran.txt"),
            ("http.proxy", "http://evil.example"),
            ("remote.origin.vcs", "ext"),
            ("push.gpgsign", "true"),
        ] {
            let t = T::new();
            connect(&t.p, "https://github.com/me/cat.git").unwrap();
            t.git(&["config", key, value]);
            assert!(
                away(&t.p).is_err() || away(&t.p).unwrap().blocked.is_some(),
                "{key}"
            );
            assert!(
                push(&t.p, "https://github.com/me/cat.git").is_err(),
                "{key}"
            );
            assert!(!t.p.root().join("ran.txt").exists(), "{key}");
        }
        let t = T::new();
        t.write(".git/hooks/pre-push", "#!/bin/sh\ntouch ran.txt\n");
        let there = t.dir.path().join("there.git");
        t.git(&["init", "--bare", there.to_str().unwrap()]);
        push_to(&t.p, there.to_str().unwrap(), "main", "file").unwrap();
        assert!(!t.p.root().join("ran.txt").exists());
        t.git(&[
            "config",
            "remote.origin.url",
            "https://me:hunter2@github.com/me/cat.git",
        ]);
        let plan = away(&t.p).unwrap();
        assert!(plan.address.is_none() && !plan.blocked.unwrap().contains("hunter2"));
        let said = push_problem("fatal: odd thing at https://me:hunter2@github.com/me/cat.git/");
        assert_eq!(
            said,
            "Git said: fatal: odd thing at https://github.com/me/cat.git/"
        );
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
        // A repository inside this one brings settings of its own.
        let git = |args: &[&str]| {
            let done = Command::new("git")
                .args(args)
                .current_dir(d.path())
                .output();
            assert!(done.unwrap().status.success(), "{args:?}");
        };
        let inner = format!("160000,{},sub", "1".repeat(40));
        git(&["update-index", "--add", "--cacheinfo", &inner]);
        assert!(!harmless(&project), "a repository inside");
        git(&["update-index", "--force-remove", "sub"]);
        assert!(harmless(&project));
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
