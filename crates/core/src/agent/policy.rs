//! Decides what the agent may do. Every decision comes from the action itself,
//! never from what the model says about it, and nothing a model writes can
//! change these rules.

use serde::{Deserialize, Serialize};

/// Chosen by the user for each run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// Every change waits for the user.
    #[default]
    Ask,
    /// Ordinary changes to files are made at once and can be undone.
    Edits,
    /// Edits, and ordinary commands of the project, as long as commands are held
    /// inside the project (protected commands).
    Auto,
    /// Only looks and plans. Nothing is changed or run, whatever the model asks for.
    Plan,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    Allow,
    /// `always`: the user may also allow exactly this command for the project.
    Ask {
        why: String,
        always: bool,
    },
    Deny(String),
}

fn ask(why: &str) -> Verdict {
    Verdict::Ask {
        why: why.into(),
        always: false,
    }
}

fn name_of(path: &str) -> String {
    path.rsplit('/').next().unwrap_or(path).to_lowercase()
}

/// Files that usually hold passwords or keys.
pub fn is_secret(path: &str) -> bool {
    let name = name_of(path);
    let ends = |all: &[&str]| all.iter().any(|e| name.ends_with(e));
    let env = name == ".env" || name.starts_with(".env.") || name.ends_with(".env");
    (env && !ends(&[".example", ".sample", ".template"]))
        || ends(&[".pem", ".key", ".pfx", ".p12", ".jks", ".kdbx", ".ppk"])
        || [
            "id_rsa",
            "id_ed25519",
            "id_ecdsa",
            ".npmrc",
            ".pypirc",
            ".netrc",
            ".git-credentials",
        ]
        .contains(&name.as_str())
        || ["credentials", "secrets"].iter().any(|s| {
            name.strip_prefix(s)
                .is_some_and(|rest| rest.is_empty() || (rest.starts_with('.') && rest != ".md"))
        })
}

/// Files that start something without anybody running a command: an editor that
/// opens the folder, a commit, a push. These always ask.
fn starts_by_itself(path: &str) -> bool {
    let name = name_of(path);
    [".gitattributes", ".gitmodules"].contains(&name.as_str())
        || path
            .to_lowercase()
            .split('/')
            .any(|part| [".github", ".vscode", ".idea", ".husky", ".cargo"].contains(&part))
}

/// Files that decide what programs do when they are started later.
pub fn steers_programs(path: &str) -> bool {
    let name = name_of(path);
    let lower = path.to_lowercase();
    [".ps1", ".bat", ".cmd", ".sh", ".psm1", ".vbs", ".reg"]
        .iter()
        .any(|e| name.ends_with(e))
        || [
            "package.json",
            "makefile",
            "build.rs",
            "setup.py",
            "pyproject.toml",
            "conftest.py",
            "gemfile",
            "rakefile",
            "dockerfile",
            "justfile",
            ".gitattributes",
            ".gitmodules",
        ]
        .contains(&name.as_str())
        || lower
            .split('/')
            .any(|part| [".github", ".vscode", ".idea", ".husky", ".cargo"].contains(&part))
}

pub fn read(path: &str) -> Verdict {
    if is_secret(path) {
        ask("This kind of file often holds passwords or keys. What the agent reads goes to the model.")
    } else {
        Verdict::Allow
    }
}

/// What the model is told when it tries to act while it should only plan.
pub const PLANNING: &str = "You are only planning now, so nothing was done. Finish the plan and explain it. The user decides whether it is carried out.";

/// `deletes`: the file will be gone afterwards.
pub fn change(mode: Mode, path: &str, deletes: bool) -> Verdict {
    if mode == Mode::Plan {
        Verdict::Deny(PLANNING.into())
    } else if is_secret(path) {
        ask("This kind of file often holds passwords or keys.")
    } else if starts_by_itself(path) {
        ask("This file can start programs by itself, for example when an editor opens the project.")
    } else if mode == Mode::Ask {
        // Undo brings a deleted file back, so it is no more than another change.
        ask(match (deletes, steers_programs(path)) {
            (true, _) => "This removes a file. Undo can bring it back.",
            (_, true) => "This file decides what runs when someone starts or builds the project.",
            _ => "",
        })
    } else {
        Verdict::Allow
    }
}

/// Saving a note for later tasks. It goes with every later task in the
/// project, so it counts like a change: the user decides unless edits are allowed.
pub fn remember(mode: Mode) -> Verdict {
    match mode {
        Mode::Plan => Verdict::Deny(PLANNING.into()),
        Mode::Ask => ask(REMEMBER),
        Mode::Edits | Mode::Auto => Verdict::Allow,
    }
}

/// Using a tool of a connector the user added. It is another program, so it
/// asks unless the user always allowed exactly this tool in this project.
pub fn connector(mode: Mode, allowed: bool) -> Verdict {
    match mode {
        Mode::Plan => Verdict::Deny(PLANNING.into()),
        _ if allowed => Verdict::Allow,
        _ => Verdict::Ask {
            why: CONNECTOR.into(),
            always: true,
        },
    }
}

pub const CONNECTOR: &str = "This is a tool of a connector you added. It runs outside this app and may reach the internet. Check its input above.";

/// Helpers only look at files, but each one takes several requests to the model.
pub fn helper(wish: super::options::Helpers) -> Verdict {
    use super::options::Helpers;
    match wish {
        Helpers::Always => Verdict::Allow,
        Helpers::Never => {
            Verdict::Deny("The user has switched off helpers. Do it yourself.".into())
        }
        Helpers::Ask => Verdict::Ask {
            why: HELPER.into(),
            always: false,
        },
    }
}

pub const HELPER: &str = "A helper only looks at files and reports back. It can take up to 8 requests to the model, which count towards a daily limit.";

/// Reading a web page: every time, because the address itself can carry what
/// the agent read in the project.
pub fn web() -> Verdict {
    Verdict::Ask {
        why: WEB.into(),
        always: false,
    }
}

pub const WEB: &str = "The agent wants to read this web page. The site sees your PC's address and the page address, which could contain something from your project. What the page says goes to the model.";

pub const REMEMBER: &str = "The agent wants to keep this note. It goes with every later task in this project. You can change or delete it in Settings.";

const SHELL: &str = "This starts a shell, which can do anything you can do on this PC. The app cannot tell what the rest of the line will do.";
const INLINE: &str =
    "This runs code the agent just wrote, which is not saved in a file you can look at later.";
const INSTALL: &str = "This can download and run software from the internet.";
const NETWORK: &str = "This uses the internet and could send files from this project away.";
const GIT: &str = "This changes the project's Git history or files. Undo does not cover that.";
const DELETE: &str = "This can delete or overwrite files. Undo does not cover that.";
const PROJECT: &str = "This runs code from this project on your PC, including what the agent wrote. It could change files or use the internet. Undo does not cover that.";

const SHELLS: &[&str] = &[
    "powershell",
    "pwsh",
    "cmd",
    "bash",
    "sh",
    "wsl",
    "zsh",
    "cscript",
    "wscript",
];
const INTERPRETERS: &[&str] = &[
    "node", "python", "python3", "py", "deno", "bun", "ruby", "perl", "php",
];
const MANAGERS: &[&str] = &[
    "npm", "pnpm", "yarn", "bun", "pip", "pip3", "cargo", "gem", "go", "dotnet", "composer", "uv",
];
const FETCHES: &[&str] = &[
    "install", "i", "add", "ci", "update", "upgrade", "exec", "x", "dlx", "create", "init", "get",
    "restore", "sync",
];
const INSTALLERS: &[&str] = &[
    "npx", "bunx", "uvx", "pipx", "winget", "choco", "scoop", "msiexec",
];
const ONLINE: &[&str] = &["curl", "wget", "ssh", "scp", "sftp", "ftp", "rsync", "gh"];
const GIT_READS: &[&str] = &[
    "status", "diff", "log", "show", "branch", "blame", "ls-files",
];
const REMOVERS: &[&str] = &[
    "del", "rm", "rmdir", "erase", "rimraf", "robocopy", "xcopy", "move", "mv",
];
const WINDOWS_TOOLS: &[&str] = &[
    "format",
    "diskpart",
    "bcdedit",
    "vssadmin",
    "wbadmin",
    "reg",
    "regedit",
    "shutdown",
    "schtasks",
    "sc",
    "net",
    "netsh",
    "takeown",
    "icacls",
    "cipher",
    "wmic",
    "mshta",
    "rundll32",
    "regsvr32",
    "certutil",
    "bitsadmin",
];

/// Git commands that only look, such as `git status`.
pub fn only_looks(words: &[String]) -> bool {
    matches!(words, [git, command, ..]
        if git.eq_ignore_ascii_case("git") && GIT_READS.contains(&command.as_str()))
}

fn risk(program: &str, args: &[String]) -> Option<&'static str> {
    let has = |word: &str| args.iter().any(|a| a == word);
    let first = args
        .iter()
        .find(|a| !a.starts_with('-'))
        .map_or("", String::as_str);
    let inline = |a: &String| {
        ["-e", "-c", "-p", "-pe", "-", "eval"].contains(&a.as_str())
            || a.starts_with("--eval")
            || a.starts_with("--print")
    };
    if SHELLS.contains(&program) {
        return Some(SHELL);
    }
    if INTERPRETERS.contains(&program) && args.iter().any(inline) {
        return Some(INLINE);
    }
    if INSTALLERS.contains(&program)
        || (MANAGERS.contains(&program) && FETCHES.contains(&first))
        || (has("pip") && has("install"))
    {
        return Some(INSTALL);
    }
    if ONLINE.contains(&program) || ["publish", "deploy"].contains(&first) {
        return Some(NETWORK);
    }
    if program == "git" {
        if ["push", "pull", "fetch", "clone", "remote", "submodule"].contains(&first) {
            return Some(NETWORK);
        }
        // The Git command must come first: options before it can start other programs.
        let command = args.first().map_or("", String::as_str);
        let writes = args
            .iter()
            .any(|a| a.starts_with("--output") || a.starts_with("--ext-diff"));
        if !GIT_READS.contains(&command) || writes || (command == "branch" && args.len() > 1) {
            return Some(GIT);
        }
    }
    REMOVERS.contains(&program).then_some(DELETE)
}

/// `words` is the command split into the program and its arguments.
/// `allowed`: the user allowed exactly this command before. `tampered`: the
/// agent has since changed a file that decides what such commands do.
/// `held`: the user chose Auto, and the command can't change anything outside
/// the project. Installing, the internet, shells and deleting still ask.
pub fn command(words: &[String], allowed: bool, tampered: bool, held: bool) -> Verdict {
    let lower: Vec<String> = words.iter().map(|w| w.to_lowercase()).collect();
    let Some((program, args)) = lower.split_first() else {
        return Verdict::Deny("The command is empty.".into());
    };
    let program = program.rsplit(['/', '\\']).next().unwrap_or(program);
    let program = [".exe", ".cmd", ".bat", ".com"]
        .iter()
        .find_map(|e| program.strip_suffix(e))
        .unwrap_or(program);

    if ["sudo", "gsudo", "runas", "psexec"].contains(&program)
        || args.iter().any(|a| a == "runas" || a == "-verb")
    {
        return Verdict::Deny(
            "Commands with administrator rights are never run by the agent.".into(),
        );
    }
    if WINDOWS_TOOLS.contains(&program) {
        return Verdict::Deny(format!(
            "{program} changes Windows itself, not this project, so the agent never runs it."
        ));
    }
    if let Some(why) = risk(program, args) {
        return ask(why);
    }
    if held {
        return Verdict::Allow;
    }
    match (allowed, tampered) {
        (true, false) => Verdict::Allow,
        (true, true) => Verdict::Ask {
            why: "You always allow this command, but the agent has changed a file that decides what it does. Look at that change first.".into(),
            always: true,
        },
        (false, _) => Verdict::Ask {
            why: PROJECT.into(),
            always: true,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(line: &str, allowed: bool, tampered: bool) -> Verdict {
        let words: Vec<String> = line.split(' ').map(str::to_string).collect();
        command(&words, allowed, tampered, false)
    }

    #[test]
    fn auto_runs_ordinary_commands_and_nothing_else() {
        let held = |line: &str| {
            let words: Vec<String> = line.split(' ').map(str::to_string).collect();
            command(&words, false, true, true)
        };
        for line in ["npm test", "node app.js", "git status", "cargo build"] {
            assert_eq!(held(line), Verdict::Allow, "{line}");
        }
        for line in [
            "npm install x",
            "curl http://x",
            "git push",
            "rm -rf src",
            "powershell -File x.ps1",
            "node -e 1",
        ] {
            assert!(matches!(held(line), Verdict::Ask { .. }), "{line}");
        }
        assert!(matches!(held("reg add x"), Verdict::Deny(_)));
        // What only looks still goes through the same list of risks.
        let looks =
            |line: &str| only_looks(&line.split(' ').map(str::to_string).collect::<Vec<_>>());
        assert!(looks("git status") && looks("git diff --output=x"));
        assert!(!looks("git push") && !looks("git -c a=b log") && !looks("x status"));
        assert!(matches!(held("git diff --output=x"), Verdict::Ask { .. }));
    }

    #[test]
    fn elevation_and_windows_tools_are_never_run() {
        for line in [
            "sudo npm test",
            "runas /user:admin x",
            "REG.EXE delete HKCU",
            "shutdown /s",
            "C:\\Windows\\System32\\diskpart.exe",
            "powershell Start-Process x -Verb RunAs",
            "schtasks /create",
            "certutil -urlcache",
        ] {
            assert!(matches!(run(line, true, false), Verdict::Deny(_)), "{line}");
        }
    }

    #[test]
    fn risky_commands_ask_even_when_allowed_before() {
        for line in [
            "npm install left-pad",
            "npx cowsay",
            "python -m pip install x",
            "git push",
            "git reset --hard",
            "git clean -fd",
            "git -c core.pager=evil log",
            "git diff --output=x",
            "git branch -D main",
            "powershell -File x.ps1",
            "cmd /c del x",
            "node -e 1",
            "node --eval=1",
            "curl http://x",
            "rm -rf src",
            "npm publish",
            "pnpm dlx x",
        ] {
            let got = run(line, true, false);
            assert!(matches!(got, Verdict::Ask { always: false, .. }), "{line}");
        }
    }

    #[test]
    fn project_commands_ask_once_or_always() {
        assert!(matches!(
            run("npm test", false, false),
            Verdict::Ask { always: true, .. }
        ));
        assert_eq!(run("npm test", true, false), Verdict::Allow);
        assert_eq!(run("git status", true, false), Verdict::Allow);
        // The agent may not prepare package.json and then use an old permission.
        assert!(matches!(run("npm test", true, true), Verdict::Ask { .. }));
    }

    #[test]
    fn changes_follow_the_mode_but_dangerous_files_always_ask() {
        let asks = |mode, path, deletes| matches!(change(mode, path, deletes), Verdict::Ask { .. });
        assert!(asks(Mode::Ask, "src/a.js", false));
        assert_eq!(change(Mode::Edits, "src/a.js", false), Verdict::Allow);
        assert!(asks(Mode::Ask, "src/a.js", true));
        for mode in [Mode::Edits, Mode::Auto] {
            for path in ["src/a.js", "package.json", "build.rs", "tools/run.PS1"] {
                assert_eq!(change(mode, path, false), Verdict::Allow, "{path}");
            }
            assert_eq!(change(mode, "src/a.js", true), Verdict::Allow);
        }
        for (path, deletes) in [("src/a.js", false), ("a.js", true), (".env", false)] {
            let got = change(Mode::Plan, path, deletes);
            assert!(matches!(got, Verdict::Deny(_)), "{path}");
        }
        for path in [
            ".env",
            "app/.ENV.local",
            "keys/server.pem",
            ".github/workflows/ci.yml",
            ".vscode/tasks.json",
            ".gitattributes",
        ] {
            assert!(asks(Mode::Edits, path, false), "{path}");
        }
    }

    #[test]
    fn secrets_are_not_read_without_asking() {
        for path in [
            ".env",
            "x/.env.production",
            "id_rsa",
            "credentials.json",
            ".npmrc",
        ] {
            assert!(matches!(read(path), Verdict::Ask { .. }), "{path}");
        }
        for path in [
            ".env.example",
            "src/environment.ts",
            "docs/secrets.md",
            "keyboard.js",
        ] {
            assert_eq!(read(path), Verdict::Allow, "{path}");
        }
    }
}
