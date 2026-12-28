//! The tools a model may ask for. A call is first turned into an `Action`,
//! which is checked and complete; only then does anything happen. Looking at
//! files happens here, changes and commands are carried out by the loop after
//! the permission rules.

use super::{
    changes::FileChange,
    command,
    options::Closed,
    policy::is_secret,
    provider::{ToolCall, ToolSpec},
    record::HelperKind,
};
use crate::{files, Error, ErrorCode, Project, Result};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap},
    path::Path,
    sync::atomic::{AtomicUsize, Ordering},
};

const READ_LINES: usize = 400;
const READ_CHARS: usize = 14_000;
/// Files in one read_files, and what they may bring together.
const MANY: usize = 8;
const MANY_CHARS: usize = 28_000;
const LIST_MAX: usize = 200;
const MATCH_MAX: usize = 40;
const SEARCH_FILE_BYTES: u64 = 1024 * 1024;

#[derive(Debug)]
pub enum Action {
    List {
        path: String,
    },
    Find {
        name: String,
    },
    Search {
        query: String,
        path: String,
    },
    Read {
        path: String,
        from: usize,
    },
    /// Several whole files at once.
    ReadMany {
        paths: Vec<String>,
    },
    Change(Vec<FileChange>),
    /// `folder` is where in the project it runs, "" for the top.
    Command {
        folder: String,
        line: String,
        words: Vec<String>,
    },
    /// Starts something that keeps running.
    Start {
        folder: String,
        line: String,
        words: Vec<String>,
    },
    CheckPrograms,
    StopPrograms {
        line: Option<String>,
    },
    /// A page of the project, or the address of a program started here, opened
    /// in a browser nobody sees.
    Look {
        page: String,
    },
    /// A web page, read after the user said yes.
    Web {
        url: String,
    },
    /// A note for later tasks in this project.
    Remember {
        note: String,
    },
    Plan {
        steps: Vec<String>,
        done: usize,
    },
    /// Somebody else looks at something and reports.
    Helper {
        kind: HelperKind,
        job: String,
    },
}

pub fn specs() -> Vec<ToolSpec> {
    let spec = |name: &'static str,
                description: &'static str,
                properties: Value,
                required: &[&str]| ToolSpec {
        name: name.into(),
        description: description.into(),
        parameters: json!({ "type": "object", "properties": properties, "required": required }),
    };
    let text = |d: &str| json!({ "type": "string", "description": d });
    let path = || text("Path from the top of the project, for example src/app.js");
    vec![
        spec(
            "update_plan",
            "Show the user your plan as short steps and how many are finished. Call it once before changing files, and again as steps finish.",
            json!({
                "steps": { "type": "array", "items": { "type": "string" } },
                "done": { "type": "integer", "description": "Number of finished steps" }
            }),
            &["steps", "done"],
        ),
        spec(
            "list_files",
            "List the project's files, or one folder's.",
            json!({ "path": text("Folder") }),
            &[],
        ),
        spec(
            "find_files",
            "Find files by a part of their name.",
            json!({ "name": { "type": "string" } }),
            &["name"],
        ),
        spec(
            "search_text",
            "Find exact text in the project's files, with line numbers.",
            json!({ "query": { "type": "string" }, "path": text("Only in this folder or file") }),
            &["query"],
        ),
        spec(
            "read_file",
            "Read a text file. A long one comes in parts, with an outline of the rest.",
            json!({ "path": path(), "from_line": { "type": "integer" } }),
            &["path"],
        ),
        spec(
            "read_files",
            "Read up to 8 files at once. Better than read_file when you need several.",
            json!({ "paths": { "type": "array", "items": { "type": "string" } } }),
            &["paths"],
        ),
        spec(
            "edit_file",
            "Replace one piece of text in a file. Copy old_text exactly from the file; it must appear only once, so include lines around it if needed.",
            json!({ "path": path(), "old_text": { "type": "string" }, "new_text": { "type": "string" } }),
            &["path", "old_text", "new_text"],
        ),
        spec(
            "edit_files",
            "Several edit_file replacements at once, in one file or many: all or none, in order.",
            json!({ "edits": {
                "type": "array",
                                "items": {
                    "type": "object",
                    "properties": { "path": { "type": "string" }, "old_text": { "type": "string" }, "new_text": { "type": "string" } },
                    "required": ["path", "old_text", "new_text"]
                }
            } }),
            &["edits"],
        ),
        spec(
            "write_file",
            "Create a file, or replace all of a file you have read. Give the complete content.",
            json!({ "path": path(), "content": { "type": "string" } }),
            &["path", "content"],
        ),
        spec(
            "rename_file",
            "Rename or move a file.",
            json!({ "path": path(), "new_path": { "type": "string" } }),
            &["path", "new_path"],
        ),
        spec("delete_file", "Delete a file.", json!({ "path": path() }), &["path"]),
        spec(
            "run_command",
            "Run one program in the project folder and read its output, such as npm test. No shell: no &&, pipes or redirects. It has to end by itself; use start_program for servers.",
            json!({ "command": text("The program and its arguments"), "folder": text("Only if not the top") }),
            &["command"],
        ),
        spec(
            "start_program",
            "Start a program that keeps running, such as npm run dev. Returns its first output.",
            json!({ "command": text("The program and its arguments"), "folder": text("Only if not the top") }),
            &["command"],
        ),
        spec(
            LOOK,
            "Open a page of this project, or a running program's address, in a browser and get its errors, buttons that do nothing and whether it fits on a phone.",
            json!({ "path": text("Such as index.html"), "address": text("Such as http://localhost:5173/") }),
            &[],
        ),
        spec(
            "read_web_page",
            "Read a web page as text, such as documentation. The user is asked every time, so only what you really need. https, or http://localhost.",
            json!({ "url": { "type": "string" } }),
            &["url"],
        ),
        spec(
            "remember",
            "Save a short note for later tasks in this project: how to build or test it, or what the user prefers. Only lasting facts, never progress, passwords or keys.",
            json!({ "note": text("One short sentence") }),
            &["note"],
        ),
        spec(
            "send_helper",
            "Send a helper that only looks at files and reports back: a scout to find something across many files, or a reviewer to check your finished changes. It costs several requests, so not for small things. For separate questions send up to 3 in one answer: they work side by side.",
            json!({
                "kind": { "type": "string", "enum": ["scout", "reviewer"] },
                "job": text("What to do, with everything it needs to know")
            }),
            &["kind", "job"],
        ),
        spec(
            "check_programs",
            "See the programs you started and their newest output.",
            json!({}),
            &[],
        ),
        spec(
            "stop_program",
            "Stop a program you started, or all.",
            json!({ "command": text("The command it was started with") }),
            &[],
        ),
    ]
}

/// All a model has while it only talks: a way to the others.
pub fn door() -> ToolSpec {
    ToolSpec {
        name: super::intent::DOOR.into(),
        description: "Get the tools for the user's project folder: look at files, change them, run things. Only when the message asks to make, change, check or explain something there. Never for questions, homework, advice, texts or ideas; answer those directly.".into(),
        parameters: json!({ "type": "object", "properties": {} }),
    }
}

/// Everything for talking beside a project: the way to its tools, and the web.
pub fn talk() -> Vec<ToolSpec> {
    let web = specs().into_iter().filter(|t| t.name == "read_web_page");
    std::iter::once(door()).chain(web).collect()
}

/// All a chat without a folder has. None of them can reach a file.
pub fn chat() -> Vec<ToolSpec> {
    let web = specs().into_iter().filter(|t| t.name == "read_web_page");
    let mut all: Vec<ToolSpec> = web.collect();
    all.push(ToolSpec {
        name: SUGGEST.into(),
        description: "Show the user a card to make a project folder for this. Only when they want something built or changed that needs files, such as an app, a game or a website. Say in one sentence what you will build.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "name": { "type": "string", "description": "Short name for the folder, such as Snake game" } },
            "required": ["name"]
        }),
    });
    all
}

pub const LOOK: &str = "look_at_page";
pub const SUGGEST: &str = "suggest_project";

/// All that is left while only a plan is wanted.
pub const LOOKS: [&str; 7] = [
    "update_plan",
    "list_files",
    "find_files",
    "search_text",
    "read_file",
    "read_files",
    "read_web_page",
];

/// Tools that are gone when the user switches off commands.
pub const RUNS_THINGS: [&str; 4] = [
    "run_command",
    "start_program",
    "check_programs",
    "stop_program",
];

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

struct Args<'a>(&'a str, &'a Value);

impl Args<'_> {
    fn opt(&self, key: &str) -> Result<Option<String>> {
        match &self.1[key] {
            Value::Null => Ok(None),
            Value::String(s) => Ok(Some(s.clone())),
            Value::Number(n) => Ok(Some(n.to_string())),
            _ => Err(invalid(format!("{key} must be text."))),
        }
    }

    fn text(&self, key: &str) -> Result<String> {
        self.opt(key)?
            .ok_or_else(|| invalid(format!("{} needs {key}. Nothing was done.", self.0)))
    }

    fn number(&self, key: &str) -> Result<Option<usize>> {
        match &self.1[key] {
            Value::Null => Ok(None),
            v => v
                .as_u64()
                .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
                .or_else(|| v.as_f64().filter(|f| *f >= 0.0).map(|f| f as u64))
                .map(|n| Some(n as usize))
                .ok_or_else(|| invalid(format!("{key} must be a whole number."))),
        }
    }

    /// A command, and the folder it is to run in.
    fn command(&self, project: &Project) -> Result<(String, String, Vec<String>)> {
        let line = self.text("command")?.trim().to_string();
        let words = command::split(&line)?;
        let folder = command::tidy_folder(&self.opt("folder")?.unwrap_or_default());
        command::folder(project, &folder)?;
        Ok((folder, line, words))
    }

    fn path(&self, key: &str) -> Result<String> {
        let path = tidy(&self.text(key)?);
        if path.is_empty() {
            return Err(invalid(format!("{} needs {key}.", self.0)));
        }
        Ok(path)
    }
}

/// Models write the same path in several ways. This only tidies the spelling;
/// whether the path is allowed is decided by the sandbox.
pub(super) fn tidy(path: &str) -> String {
    let mut p = path.trim().replace('\\', "/");
    while let Some(rest) = p.strip_prefix("./") {
        p = rest.to_string();
    }
    if p.starts_with('/') && !p.starts_with("//") {
        p.remove(0);
    }
    let p = p.trim_end_matches('/');
    if p == "." { "" } else { p }.to_string()
}

/// Tools a model with little room does without: their descriptions go with
/// every question, and there is another way to do the same.
pub const NEEDS_ROOM: [&str; 4] = ["read_files", "edit_files", "send_helper", LOOK];
/// All that a helper has.
pub const HELPER: [&str; 4] = ["list_files", "find_files", "search_text", "read_file"];
pub const LITTLE_ROOM: u64 = 8_192;

/// `seen` holds the version of each file the model has read.
pub fn parse(project: &Project, call: &ToolCall, seen: &HashMap<String, String>) -> Result<Action> {
    let action = understand(project, call, seen)?;
    // Every rule that follows goes by names, so there is only one for a file.
    for path in paths(&action) {
        project.ensure_real_name(path)?;
    }
    Ok(action)
}

fn understand(
    project: &Project,
    call: &ToolCall,
    seen: &HashMap<String, String>,
) -> Result<Action> {
    // Some models send the arguments as text that contains JSON.
    let decoded = call
        .args
        .as_str()
        .and_then(|s| serde_json::from_str(s).ok());
    let value: &Value = decoded.as_ref().unwrap_or(&call.args);
    if !value.is_object() && !value.is_null() {
        return Err(invalid(
            "The arguments could not be read. Nothing was done.",
        ));
    }
    let a = Args(&call.name, value);
    Ok(match call.name.as_str() {
        "list_files" => Action::List {
            path: tidy(&a.opt("path")?.unwrap_or_default()),
        },
        "find_files" => Action::Find {
            name: a.text("name")?,
        },
        "search_text" => {
            let query = a.text("query")?;
            if query.trim().is_empty() || query.contains('\n') {
                return Err(invalid("query must be a piece of text from one line."));
            }
            Action::Search {
                query,
                path: tidy(&a.opt("path")?.unwrap_or_default()),
            }
        }
        "read_file" => Action::Read {
            path: a.path("path")?,
            from: a.number("from_line")?.unwrap_or(1).max(1),
        },
        "read_files" => {
            let mut paths: Vec<String> = Vec::new();
            for path in value["paths"].as_array().into_iter().flatten() {
                let path = tidy(path.as_str().unwrap_or(""));
                if !path.is_empty() && !paths.contains(&path) {
                    paths.push(path);
                }
            }
            if paths.is_empty() || paths.len() > MANY {
                return Err(invalid(format!(
                    "paths must be a list of 1 to {MANY} files. Nothing was read."
                )));
            }
            Action::ReadMany { paths }
        }
        "edit_file" => Action::Change(vec![edit(
            project,
            &a.path("path")?,
            &a.text("old_text")?,
            &a.text("new_text")?,
        )?]),
        "edit_files" => {
            let list = value["edits"]
                .as_array()
                .filter(|l| !l.is_empty())
                .ok_or_else(|| invalid("edits must be a list of edits. Nothing was changed."))?;
            if list.len() > 30 {
                return Err(invalid(
                    "At most 30 edits at once. Nothing was changed; split them up.",
                ));
            }
            let mut edits = Vec::new();
            for (i, one) in list.iter().enumerate() {
                let e = Args(&call.name, one);
                let field = |r: Result<String>| {
                    r.map_err(|err| invalid(format!("Edit {}: {}", i + 1, err.message)))
                };
                edits.push((
                    field(e.path("path"))?,
                    field(e.text("old_text"))?,
                    field(e.text("new_text"))?,
                ));
            }
            Action::Change(edit_many(project, &edits)?)
        }
        "write_file" => Action::Change(vec![write(
            project,
            &a.path("path")?,
            &a.text("content")?,
            seen,
        )?]),
        "send_helper" => Action::Helper {
            kind: match a.text("kind")?.as_str() {
                "scout" => HelperKind::Scout,
                "reviewer" => HelperKind::Reviewer,
                _ => return Err(invalid("kind must be scout or reviewer.")),
            },
            job: a.text("job")?,
        },
        "rename_file" => {
            let (from, to) = (a.path("path")?, a.path("new_path")?);
            let before = read_whole(project, &from)?;
            project.check_new(&to)?;
            if project.exists(&to) {
                return Err(Error::new(
                    ErrorCode::AlreadyExists,
                    format!("{to} already exists. Nothing was done."),
                ));
            }
            // The new file comes first, so a crash in between loses nothing.
            Action::Change(vec![
                FileChange {
                    path: to,
                    before: None,
                    after: Some(before.clone()),
                },
                FileChange {
                    path: from,
                    before: Some(before),
                    after: None,
                },
            ])
        }
        "delete_file" => {
            let path = a.path("path")?;
            let before = read_whole(project, &path)?;
            Action::Change(vec![FileChange {
                path,
                before: Some(before),
                after: None,
            }])
        }
        "run_command" => {
            let (folder, line, words) = a.command(project)?;
            Action::Command {
                folder,
                line,
                words,
            }
        }
        "start_program" => {
            let (folder, line, words) = a.command(project)?;
            Action::Start {
                folder,
                line,
                words,
            }
        }
        LOOK => Action::Look {
            page: {
                let said = a.opt("address")?.or(a.opt("path")?).unwrap_or_default();
                if said.contains("://") {
                    crate::running::check(said.trim())?;
                    said.trim().to_string()
                } else {
                    let page = a.path("path")?;
                    project.resolve(&page)?;
                    page
                }
            },
        },
        "check_programs" => Action::CheckPrograms,
        "stop_program" => Action::StopPrograms {
            line: a.opt("command")?.map(|l| l.trim().to_string()),
        },
        "read_web_page" => Action::Web {
            url: crate::web::check(&a.text("url")?)
                .map_err(|e| invalid(format!("{} Nothing was read.", e.message)))?,
        },
        "remember" => Action::Remember {
            note: crate::memory::tidy(&a.text("note")?)
                .map_err(|e| invalid(format!("{} Nothing was saved.", e.message)))?,
        },
        "update_plan" => {
            let steps: Vec<String> = value["steps"]
                .as_array()
                .map(|all| {
                    all.iter()
                        .filter_map(Value::as_str)
                        .map(|s| s.trim().chars().take(200).collect::<String>())
                        .filter(|s| !s.is_empty())
                        .take(12)
                        .collect()
                })
                .unwrap_or_default();
            if steps.is_empty() {
                return Err(invalid("steps must be a list of short texts."));
            }
            let done = a.number("done")?.unwrap_or(0).min(steps.len());
            Action::Plan { steps, done }
        }
        other => {
            let names: Vec<_> = specs().into_iter().map(|s| s.name).collect();
            return Err(invalid(format!(
                "There is no tool called {other}. The tools are: {}.",
                names.join(", ")
            )));
        }
    })
}

/// Every file an action is about.
pub fn paths(action: &Action) -> Vec<&str> {
    match action {
        Action::Look { page } if !page.contains("://") => vec![page],
        Action::Read { path, .. } | Action::List { path } | Action::Search { path, .. } => {
            vec![path]
        }
        Action::ReadMany { paths } => paths.iter().map(String::as_str).collect(),
        Action::Change(files) => files.iter().map(|f| f.path.as_str()).collect(),
        _ => Vec::new(),
    }
}

/// The exact bytes of a file the agent wants to move or delete.
fn read_whole(project: &Project, path: &str) -> Result<Vec<u8>> {
    let entry = project.resolve_entry(path)?;
    let meta = std::fs::symlink_metadata(&entry)?;
    if !meta.is_file() {
        return Err(invalid(format!(
            "{path} is not an ordinary file. The agent only moves and deletes single files."
        )));
    }
    if meta.len() > files::MAX_TEXT_BYTES {
        return Err(Error::new(
            ErrorCode::TooLarge,
            format!("{path} is too large to keep a copy for undo, so it was left alone."),
        ));
    }
    Ok(std::fs::read(entry)?)
}

/// One replacement in a text. `which` names it in messages, for edit_files.
fn replace_once(text: &str, path: &str, old: &str, new: &str, which: &str) -> Result<String> {
    let old = old.replace("\r\n", "\n");
    let new = new.replace("\r\n", "\n");
    if old == new {
        return Err(invalid(format!(
            "{which}old_text and new_text are the same. Nothing was done."
        )));
    }
    no_gaps(&new, text)?;
    let (start, end, new) = locate(text, &old, &new).map_err(|e| match e {
        Miss::Nowhere => invalid(format!(
            "{which}old_text was not found in {path}, so nothing was changed. Read the file again and copy the text exactly."
        )),
        Miss::Many(n) => invalid(format!(
            "{which}old_text appears {n} times in {path}, so nothing was changed. Include more of the lines around it."
        )),
    })?;
    Ok(format!("{}{new}{}", &text[..start], &text[end..]))
}

fn edit(project: &Project, path: &str, old: &str, new: &str) -> Result<FileChange> {
    let mut all = edit_many(
        project,
        &[(path.to_string(), old.to_string(), new.to_string())],
    )?;
    Ok(all.remove(0))
}

/// Several replacements, file by file in the order given, each on the result
/// of the one before. One change per file, so each keeps its own diff; any
/// edit that does not fit stops them all, and nothing is changed.
fn edit_many(project: &Project, edits: &[(String, String, String)]) -> Result<Vec<FileChange>> {
    let many = edits.len() > 1;
    let mut order: Vec<&str> = Vec::new();
    for (path, _, _) in edits {
        if !order.contains(&path.as_str()) {
            order.push(path);
        }
    }
    let mut out = Vec::new();
    for path in order {
        let file = files::read_text(project, path)?;
        project.resolve_for_write(path)?;
        let mut text = file.text.clone();
        for (i, (_, old, new)) in edits.iter().enumerate().filter(|(_, e)| e.0 == path) {
            let which = if many {
                format!("Edit {} of {}: ", i + 1, edits.len())
            } else {
                String::new()
            };
            text = replace_once(&text, path, old, new, &which)?;
        }
        if text == file.text {
            return Err(invalid(format!(
                "That would not change {path}. Nothing was done."
            )));
        }
        out.push(FileChange {
            path: path.into(),
            before: Some(std::fs::read(project.resolve(path)?)?),
            after: Some(files::encode(&text, file.eol, file.bom).into_bytes()),
        });
    }
    Ok(out)
}

fn write(
    project: &Project,
    path: &str,
    content: &str,
    seen: &HashMap<String, String>,
) -> Result<FileChange> {
    project.check_new(path)?;
    let text = content.replace("\r\n", "\n");
    if !project.exists(path) {
        no_gaps(&text, "")?;
        return Ok(FileChange {
            path: path.into(),
            before: None,
            after: Some(text.into_bytes()),
        });
    }
    let file = files::read_text(project, path)?;
    project.resolve_for_write(path)?;
    // Replacing a whole file unseen would destroy what the model doesn't know about.
    if seen.get(path) != Some(&file.version) {
        return Err(invalid(format!(
            "{path} already exists and you have not read its current content. Read it first, or use edit_file. Nothing was changed."
        )));
    }
    no_gaps(&text, &file.text)?;
    if text == file.text {
        return Err(invalid("The file already has exactly this content."));
    }
    Ok(FileChange {
        path: path.into(),
        before: Some(std::fs::read(project.resolve(path)?)?),
        after: Some(files::encode(&text, file.eol, file.bom).into_bytes()),
    })
}

/// Models sometimes write "rest of the code stays the same" instead of the code.
fn no_gaps(new: &str, before: &str) -> Result<()> {
    let gap = new.lines().find(|line| {
        let l = line.trim().to_lowercase();
        let comment = ["//", "#", "/*", "<!--", "--", "{/*", "..."]
            .iter()
            .any(|c| l.starts_with(c));
        let says = [
            "existing code",
            "rest of the",
            "rest of your",
            "remaining code",
            "unchanged",
            "same as before",
        ]
        .iter()
        .any(|s| l.contains(s));
        (comment && says && (l.contains("...") || l.contains('…')) || l.contains("[left out"))
            && !before.contains(line.trim())
    });
    match gap {
        Some(line) => Err(invalid(format!(
            "The text has a gap: \"{}\". Nothing was changed. Write the complete text, or use edit_file for a small change.",
            line.trim()
        ))),
        None => Ok(()),
    }
}

enum Miss {
    Nowhere,
    Many(usize),
}

/// Where `old` is in `text`, and the new text to put there. Exact text first;
/// otherwise whole lines that differ only in the spaces around them.
fn locate(text: &str, old: &str, new: &str) -> std::result::Result<(usize, usize, String), Miss> {
    if old.trim().is_empty() {
        return Err(Miss::Nowhere);
    }
    match text.matches(old).count() {
        1 => {
            let start = text.find(old).unwrap_or(0);
            return Ok((start, start + old.len(), new.into()));
        }
        0 => {}
        n => return Err(Miss::Many(n)),
    }
    let wanted: Vec<&str> = old.trim_matches('\n').lines().collect();
    let mut lines = Vec::new();
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        lines.push((at, line.trim_end_matches('\n')));
        at += line.len();
    }
    let found: Vec<usize> = lines
        .windows(wanted.len())
        .enumerate()
        .filter(|(_, w)| {
            w.iter()
                .zip(&wanted)
                .all(|((_, a), b)| a.trim() == b.trim())
        })
        .map(|(i, _)| i)
        .collect();
    let [first] = found[..] else {
        return Err(if found.is_empty() {
            Miss::Nowhere
        } else {
            Miss::Many(found.len())
        });
    };
    let last = lines[first + wanted.len() - 1];
    // Move the new text to where the old text really stands.
    let indent = |l: &str| l[..l.len() - l.trim_start().len()].to_string();
    let key = wanted
        .iter()
        .position(|l| !l.trim().is_empty())
        .unwrap_or(0);
    let (said, real) = (indent(wanted[key]), indent(lines[first + key].1));
    let moved: Vec<String> = new
        .trim_matches('\n')
        .lines()
        .map(|l| match l.strip_prefix(said.as_str()) {
            Some(rest) if !l.trim().is_empty() => format!("{real}{rest}"),
            _ => l.to_string(),
        })
        .collect();
    Ok((lines[first].0, last.0 + last.1.len(), moved.join("\n")))
}

/// What looking returned: a few words for the user, and the text for the model.
pub struct Looked {
    pub summary: String,
    pub text: String,
}

fn all_files(project: &Project, under: &str, closed: &Closed) -> Result<Vec<String>> {
    if !under.is_empty() {
        project.resolve(under)?;
    }
    let inside = format!("{under}/");
    Ok(files::index(project)?
        .files
        .into_iter()
        .filter(|f| under.is_empty() || f == under || f.starts_with(&inside))
        .filter(|f| !closed.covers(f))
        .collect())
}

fn count(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

pub fn list(project: &Project, path: &str, closed: &Closed) -> Result<Looked> {
    let files = all_files(project, path, closed)?;
    let place = if path.is_empty() { "the project" } else { path };
    let summary = format!("Listed {place}, {}", count(files.len(), "file", "files"));
    if files.is_empty() {
        return Ok(Looked {
            summary,
            text: "There are no files here.".into(),
        });
    }
    let text = if files.len() <= LIST_MAX {
        files.join("\n")
    } else {
        // Too many to name: say how much is in each folder instead.
        let skip = if path.is_empty() { 0 } else { path.len() + 1 };
        let mut folders: BTreeMap<String, usize> = BTreeMap::new();
        let mut here = Vec::new();
        for f in &files {
            match f[skip..].split_once('/') {
                Some((folder, _)) => {
                    *folders
                        .entry(format!("{}{folder}/", &f[..skip]))
                        .or_default() += 1
                }
                None => here.push(f.as_str()),
            }
        }
        let mut out: Vec<String> = folders
            .iter()
            .map(|(f, n)| format!("{f} ({})", count(*n, "file", "files")))
            .collect();
        out.extend(here.iter().take(LIST_MAX).map(|f| f.to_string()));
        out.push(format!(
            "{} files in total. List a folder to see its files.",
            files.len()
        ));
        out.join("\n")
    };
    Ok(Looked { summary, text })
}

pub fn find(project: &Project, name: &str, closed: &Closed) -> Result<Looked> {
    let wanted = tidy(name).replace('*', "").to_lowercase();
    let hits: Vec<String> = all_files(project, "", closed)?
        .into_iter()
        .filter(|f| f.to_lowercase().contains(&wanted))
        .collect();
    let mut text = hits.iter().take(60).cloned().collect::<Vec<_>>().join("\n");
    if hits.len() > 60 {
        text.push_str(&format!("\nand {} more", hits.len() - 60));
    }
    if hits.is_empty() {
        text = format!("No file name contains \"{name}\".");
    }
    Ok(Looked {
        summary: format!("Looked for files named \"{name}\", found {}", hits.len()),
        text,
    })
}

/// What one file holds of the wanted text.
enum Scan {
    Hits(Vec<String>, usize),
    Nothing,
    TooLarge,
}

fn scan(project: &Project, file: &str, wanted: &str) -> Scan {
    let Ok(real) = project.resolve(file) else {
        return Scan::Nothing;
    };
    match std::fs::metadata(&real) {
        Ok(meta) if meta.len() > SEARCH_FILE_BYTES => return Scan::TooLarge,
        Ok(_) => {}
        Err(_) => return Scan::Nothing,
    }
    let Some(text) = text_of(&real) else {
        return Scan::Nothing;
    };
    // Most files do not have it, so the whole text is looked at once first.
    if !text.to_lowercase().contains(wanted) {
        return Scan::Nothing;
    }
    let mut lines = Vec::new();
    let mut hits = 0;
    for (i, line) in text.lines().enumerate() {
        if line.to_lowercase().contains(wanted) {
            hits += 1;
            if lines.len() < MATCH_MAX {
                let short: String = line.trim().chars().take(200).collect();
                lines.push(format!("{file}:{}: {short}", i + 1));
            }
        }
    }
    Scan::Hits(lines, hits)
}

pub fn search(project: &Project, query: &str, path: &str, closed: &Closed) -> Result<Looked> {
    let wanted = query.trim().to_lowercase();
    let (secret, files): (Vec<String>, Vec<String>) = all_files(project, path, closed)?
        .into_iter()
        .partition(|f| is_secret(f));
    let hidden = secret.len();
    // Opening files is mostly waiting, so a few at a time are much faster. Not
    // all cores: the user is doing something else meanwhile.
    let workers = std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(1, 6));
    let next = AtomicUsize::new(0);
    let mut scans: Vec<(usize, Scan)> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                scope.spawn(|| {
                    let mut found = Vec::new();
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some(file) = files.get(i) else {
                            return found;
                        };
                        match scan(project, file, &wanted) {
                            Scan::Nothing => {}
                            scan => found.push((i, scan)),
                        }
                    }
                })
            })
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    });
    scans.sort_by_key(|(i, _)| *i);
    let mut out = Vec::new();
    let (mut hits, mut places, mut large) = (0, 0, 0);
    for (_, scan) in scans {
        match scan {
            Scan::Hits(lines, n) => {
                hits += n;
                places += usize::from(n > 0);
                let room = MATCH_MAX - out.len();
                out.extend(lines.into_iter().take(room));
            }
            Scan::TooLarge => large += 1,
            Scan::Nothing => {}
        }
    }
    if hits > out.len() {
        out.push(format!("and {} more", hits - out.len()));
    }
    if hits == 0 {
        out.push(format!("\"{query}\" was not found."));
    }
    if hidden > 0 {
        out.push(format!(
            "{} with passwords or keys not searched.",
            count(hidden, "file", "files")
        ));
    }
    if large > 0 {
        out.push(format!(
            "{} over 1 MB not searched.",
            count(large, "file", "files")
        ));
    }
    Ok(Looked {
        summary: if hits == 0 {
            format!("Searched for \"{query}\", found nothing")
        } else {
            format!(
                "Searched for \"{query}\", found in {}",
                count(places, "file", "files")
            )
        },
        text: out.join("\n"),
    })
}

fn text_of(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    if bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

/// Reads part of a file. Also returns its version when all of it was shown.
pub fn read(project: &Project, path: &str, from: usize) -> Result<(Looked, Option<String>)> {
    let file = files::read_text(project, path).map_err(|e| {
        if e.code == ErrorCode::NotFound {
            Error::new(
                e.code,
                format!(
                    "There is no file {path}. Use list_files or find_files to see what exists."
                ),
            )
        } else {
            e
        }
    })?;
    let total = file.text.lines().count();
    if total == 0 {
        return Ok((
            Looked {
                summary: format!("Read {path}, empty"),
                text: format!("{path} is empty."),
            },
            Some(file.version),
        ));
    }
    if from > total {
        return Err(invalid(format!("{path} has only {total} lines.")));
    }
    let mut body = String::new();
    let mut shown = 0;
    for line in file.text.lines().skip(from - 1).take(READ_LINES) {
        if body.len() + line.len() > READ_CHARS {
            if shown == 0 {
                body.extend(line.chars().take(READ_CHARS));
                body.push_str(" [line cut]\n");
                shown = 1;
            }
            break;
        }
        body.push_str(line);
        body.push('\n');
        shown += 1;
    }
    let to = from + shown - 1;
    let whole = from == 1 && to == total && !body.ends_with(" [line cut]\n");
    let head = if whole {
        format!("{path}, {}:\n", count(total, "line", "lines"))
    } else {
        format!("{path}, lines {from} to {to} of {total}:\n")
    };
    let tail = if to < total {
        format!(
            "[{} more lines. Read on with from_line {}]\n{}",
            total - to,
            to + 1,
            outline(&file.text, to)
        )
    } else {
        String::new()
    };
    Ok((
        Looked {
            summary: if whole {
                format!("Read {path}, {}", count(total, "line", "lines"))
            } else {
                format!("Read {path}, lines {from} to {to} of {total}")
            },
            text: format!("{head}{body}{tail}"),
        },
        whole.then_some(file.version),
    ))
}

/// What a long file holds after line `from`, by line number, so the model can
/// go straight to the part it needs. Only a hint: read from how lines begin.
fn outline(text: &str, from: usize) -> String {
    const MOST: usize = 60;
    let named: Vec<String> = text
        .lines()
        .enumerate()
        .skip(from)
        .filter(|(_, l)| declares(l))
        .map(|(i, l)| {
            let short: String = l.trim().chars().take(90).collect();
            format!("{}: {}", i + 1, short.trim_end_matches(['{', ' ']))
        })
        .collect();
    if named.is_empty() {
        return String::new();
    }
    // Spread over the whole rest if there are too many.
    let step = named.len().div_ceil(MOST);
    let shown: Vec<&str> = named.iter().step_by(step).map(String::as_str).collect();
    format!("Outline of the rest:\n{}\n", shown.join("\n"))
}

/// Whether a line starts something with a name: a function, a type, a heading.
fn declares(line: &str) -> bool {
    if line.starts_with('#') {
        let level = line.chars().take_while(|c| *c == '#').count();
        return level <= 4 && line[level..].starts_with(' ');
    }
    // Deep inside something else it is rarely what one looks for.
    if line.chars().take_while(|c| c.is_whitespace()).count() > 8 {
        return false;
    }
    let mut words = line.split_whitespace();
    let mut exported = false;
    for word in words.by_ref() {
        let word = word.split(['(', '<', ':']).next().unwrap_or("");
        match word {
            "export" | "pub" | "public" | "module.exports" => exported = true,
            "default" | "async" | "static" | "private" | "protected" | "internal" | "abstract"
            | "final" | "unsafe" | "override" | "sealed" | "partial" | "declare" | "inline"
            | "virtual" => {}
            "fn" | "function" | "function*" | "class" | "struct" | "enum" | "trait" | "impl"
            | "interface" | "def" | "func" | "mod" | "module" | "namespace" | "macro_rules!"
            | "record" => return true,
            "const" | "let" | "var" | "type" | "static_assert" => {
                return exported || line.contains("=> {") || line.contains("function")
            }
            _ => return false,
        }
    }
    false
}

/// Reads several files. What does not fit is named, so nothing goes missing
/// quietly. Also returns the versions of those shown whole.
pub fn read_many(project: &Project, paths: &[String]) -> (Looked, Vec<(String, String)>) {
    let (mut text, mut seen, mut left, mut good) = (String::new(), Vec::new(), Vec::new(), 0);
    for path in paths {
        if is_secret(path) {
            text.push_str(&format!(
                "{path} may hold passwords or keys, so it was not read. Ask for it alone with read_file; the user decides.\n\n"
            ));
            continue;
        }
        match read(project, path, 1) {
            Ok((l, _)) if !text.is_empty() && text.len() + l.text.len() > MANY_CHARS => {
                left.push(path.as_str())
            }
            Ok((l, version)) => {
                good += 1;
                text.push_str(&l.text);
                text.push('\n');
                seen.extend(version.map(|v| (path.clone(), v)));
            }
            Err(e) => text.push_str(&format!("{path}: {}\n\n", e.message)),
        }
    }
    if !left.is_empty() {
        text.push_str(&format!(
            "No room was left for: {}. Read them next.\n",
            left.join(", ")
        ));
    }
    let summary = if good == paths.len() {
        format!("Read {}", count(good, "file", "files"))
    } else {
        format!("Read {good} of {}", count(paths.len(), "file", "files"))
    };
    (Looked { summary, text }, seen)
}

/// The command that most likely tests this project, from its own files.
pub fn test_command(project: &Project) -> Option<String> {
    let has = |f: &str| project.root().join(f).is_file();
    if let Ok(file) = files::read_text(project, "package.json") {
        let test = serde_json::from_str::<Value>(&file.text).ok()?["scripts"]["test"]
            .as_str()
            .unwrap_or_default()
            .to_string();
        if !test.is_empty() && !test.contains("no test specified") {
            let manager = if has("pnpm-lock.yaml") {
                "pnpm"
            } else if has("yarn.lock") {
                "yarn"
            } else {
                "npm"
            };
            return Some(format!("{manager} test"));
        }
    }
    if has("Cargo.toml") {
        return Some("cargo test".into());
    }
    if has("go.mod") {
        return Some("go test ./...".into());
    }
    if has("pytest.ini") || has("conftest.py") || has("tests/conftest.py") {
        return Some("python -m pytest".into());
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn project() -> (tempfile::TempDir, Project) {
        let t = tempfile::tempdir().unwrap();
        let p = Project::open(t.path()).unwrap();
        fs::create_dir(t.path().join("src")).unwrap();
        fs::write(
            t.path().join("src/a.js"),
            "function a() {\n  if (x) {\n    go();\n  }\n}\n",
        )
        .unwrap();
        (t, p)
    }

    fn call(p: &Project, name: &str, args: Value) -> Result<Action> {
        let call = ToolCall {
            name: name.into(),
            args,
        };
        parse(p, &call, &HashMap::new())
    }

    fn after(action: Action) -> String {
        let Action::Change(mut c) = action else {
            panic!("not a change")
        };
        String::from_utf8(c.remove(0).after.unwrap()).unwrap()
    }

    #[test]
    fn broken_calls_are_explained_and_do_nothing() {
        let (_t, p) = project();
        for (name, args) in [
            ("read_file", json!({})),
            ("read_file", json!({ "path": 5.5, "from_line": "x" })),
            ("read_file", json!({ "path": "" })),
            ("read_file", json!([1])),
            (
                "edit_file",
                json!({ "path": "src/a.js", "old_text": "go();" }),
            ),
            ("format_disk", json!({})),
            ("update_plan", json!({ "steps": "one" })),
            ("run_command", json!({ "command": "a && b" })),
            ("search_text", json!({ "query": " " })),
        ] {
            assert!(call(&p, name, args.clone()).is_err(), "{name} {args}");
        }
        let e = call(&p, "format_disk", json!({})).unwrap_err();
        assert!(e.message.contains("read_file"));
        // Arguments sent as text are understood.
        let a = call(&p, "read_file", json!("{\"path\":\"./src/a.js\"}")).unwrap();
        assert!(matches!(a, Action::Read { path, from: 1 } if path == "src/a.js"));
    }

    #[test]
    fn no_tool_reaches_outside_the_project() {
        let (t, _) = project();
        let root = t.path().join("inner");
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join(".git/config"), "x").unwrap();
        fs::write(t.path().join("secret.txt"), "s").unwrap();
        let p = Project::open(&root).unwrap();
        for bad in [
            "../secret.txt",
            "..\\secret.txt",
            "C:\\Windows\\win.ini",
            "//server/x",
            ".git/config",
            "a/../../x",
        ] {
            for (name, args) in [
                (
                    "edit_file",
                    json!({ "path": bad, "old_text": "s", "new_text": "t" }),
                ),
                (
                    "edit_files",
                    json!({ "edits": [{ "path": "src/a.js", "old_text": "go();", "new_text": "x();" }, { "path": bad, "old_text": "s", "new_text": "t" }] }),
                ),
                ("write_file", json!({ "path": bad, "content": "t" })),
                ("delete_file", json!({ "path": bad })),
                ("rename_file", json!({ "path": bad, "new_path": "x" })),
            ] {
                assert!(call(&p, name, args).is_err(), "{name} {bad}");
            }
            if !bad.starts_with(".git") {
                assert!(read(&p, &tidy(bad), 1).is_err(), "{bad}");
                assert!(list(&p, &tidy(bad), &Closed::new(&[])).is_err(), "{bad}");
            }
        }
    }

    #[test]
    fn several_edits_at_once_all_or_none() {
        let (t, p) = project();
        fs::write(t.path().join("b.txt"), "one\ntwo\n").unwrap();
        let p = Project::open(t.path()).unwrap_or(p);
        let edits = |list: Value| call(&p, "edit_files", json!({ "edits": list }));
        // Two in one file, in order, and one in another file: one change per file.
        let Action::Change(files) = edits(json!([
            { "path": "src/a.js", "old_text": "go();", "new_text": "stop();" },
            { "path": "src/a.js", "old_text": "stop();", "new_text": "halt();" },
            { "path": "b.txt", "old_text": "two", "new_text": "three" },
        ]))
        .unwrap() else {
            panic!("not a change");
        };
        assert_eq!(files.len(), 2);
        let text = |f: &FileChange| String::from_utf8(f.after.clone().unwrap()).unwrap();
        assert!(text(&files[0]).contains("halt();") && !text(&files[0]).contains("go();"));
        assert_eq!(text(&files[1]), "one\nthree\n");
        // One that does not fit stops them all, and says which.
        let e = edits(json!([
            { "path": "b.txt", "old_text": "one", "new_text": "1" },
            { "path": "b.txt", "old_text": "missing", "new_text": "x" },
        ]))
        .unwrap_err();
        assert!(e.message.starts_with("Edit 2 of 2:"), "{}", e.message);
        assert_eq!(
            fs::read_to_string(t.path().join("b.txt")).unwrap(),
            "one\ntwo\n"
        );
        // Edits that cancel each other out change nothing.
        assert!(edits(json!([
            { "path": "b.txt", "old_text": "one", "new_text": "1" },
            { "path": "b.txt", "old_text": "1", "new_text": "one" },
        ]))
        .is_err());
        assert!(edits(json!([])).is_err());
        let many: Vec<Value> = (0..31)
            .map(|_| json!({ "path": "b.txt", "old_text": "one", "new_text": "1" }))
            .collect();
        assert!(edits(json!(many)).unwrap_err().message.contains("30"));
        // A missing field names the edit.
        assert!(edits(json!([{ "path": "b.txt" }]))
            .unwrap_err()
            .message
            .starts_with("Edit 1:"));
    }

    #[test]
    fn edits_need_one_clear_place() {
        let (t, p) = project();
        let edit = |old: &str, new: &str| {
            call(
                &p,
                "edit_file",
                json!({ "path": "src/a.js", "old_text": old, "new_text": new }),
            )
        };
        assert!(after(edit("go();", "stop();").unwrap()).contains("    stop();\n"));
        assert!(edit("missing", "x")
            .unwrap_err()
            .message
            .contains("not found"));
        assert!(edit("}", "x").unwrap_err().message.contains("2 times"));
        assert!(edit("go();", "go();").is_err());
        assert!(edit("", "x").is_err());
        // Wrong indentation is put right.
        let fixed = after(edit("if (x) {\n  go();\n}", "if (y) {\n  go();\n}").unwrap());
        assert_eq!(fixed, "function a() {\n  if (y) {\n    go();\n  }\n}\n");
        // Windows line endings survive.
        fs::write(t.path().join("src/a.js"), "one\r\ntwo\r\n").unwrap();
        assert_eq!(after(edit("one\ntwo", "1\n2").unwrap()), "1\r\n2\r\n");
    }

    #[test]
    fn whole_files_are_only_replaced_after_reading() {
        let (_t, p) = project();
        let args = json!({ "path": "src/a.js", "content": "new\n" });
        assert!(call(&p, "write_file", args.clone())
            .unwrap_err()
            .message
            .contains("not read"));
        let (_, version) = read(&p, "src/a.js", 1).unwrap();
        let seen = HashMap::from([("src/a.js".to_string(), version.unwrap())]);
        let c = ToolCall {
            name: "write_file".into(),
            args,
        };
        assert_eq!(after(parse(&p, &c, &seen).unwrap()), "new\n");
        fs::write(p.root().join("src/a.js"), "someone else\n").unwrap();
        assert!(parse(&p, &c, &seen).is_err(), "the file changed since");
        for gap in [
            "a\n// ... rest of the code ...\n",
            "# ... existing code ...",
            "x\n[left out]",
        ] {
            assert!(
                call(&p, "write_file", json!({ "path": "n.js", "content": gap })).is_err(),
                "{gap}"
            );
        }
    }

    #[test]
    fn long_files_are_read_in_parts() {
        let (t, p) = project();
        let text: String = (1..=1000).map(|i| format!("l{i}\n")).collect();
        fs::write(t.path().join("long.txt"), text).unwrap();
        let (first, version) = read(&p, "long.txt", 1).unwrap();
        assert!(version.is_none() && first.text.contains("from_line 401"));
        let (last, _) = read(&p, "long.txt", 801).unwrap();
        assert!(last.text.ends_with("l1000\n") && last.summary.contains("801 to 1000 of 1000"));
        assert!(read(&p, "long.txt", 5000).is_err());
        fs::write(t.path().join("wide.txt"), "x".repeat(50_000)).unwrap();
        let (wide, version) = read(&p, "wide.txt", 1).unwrap();
        assert!(wide.text.len() < READ_CHARS + 200 && version.is_none());
    }

    #[test]
    fn several_files_are_read_at_once_but_never_secrets() {
        let (_t, p) = project();
        std::fs::write(p.root().join("one.txt"), "first").unwrap();
        std::fs::write(p.root().join("two.txt"), "second").unwrap();
        std::fs::write(p.root().join(".env"), "TOKEN=hush").unwrap();
        std::fs::write(p.root().join("big1.txt"), "x\n".repeat(6000)).unwrap();
        for n in 1..=4 {
            std::fs::write(
                p.root().join(format!("w{n}.txt")),
                "wide line\n".repeat(1300),
            )
            .unwrap();
        }
        let a = call(
            &p,
            "read_files",
            json!({ "paths": ["one.txt", "./two.txt", "one.txt", ".env", "no.txt"] }),
        )
        .unwrap();
        let Action::ReadMany { paths } = &a else {
            panic!()
        };
        assert_eq!(paths.len(), 4);
        assert_eq!(
            super::paths(&a).len(),
            4,
            "closed files are checked by the loop"
        );
        let (l, seen) = read_many(&p, paths);
        assert!(l.text.contains("first") && l.text.contains("second"));
        assert!(!l.text.contains("hush") && l.text.contains("no file no.txt"));
        assert_eq!((l.summary.as_str(), seen.len()), ("Read 2 of 4 files", 2));
        let wide: Vec<String> = (1..=4).map(|n| format!("w{n}.txt")).collect();
        let (l, seen) = read_many(&p, &wide);
        assert!(l.text.len() < MANY_CHARS + READ_CHARS, "{}", l.text.len());
        assert!(seen.is_empty(), "only parts were shown");
        for bad in [
            json!([]),
            json!("one.txt"),
            json!((0..9).map(|n| format!("{n}")).collect::<Vec<_>>()),
        ] {
            assert!(call(&p, "read_files", json!({ "paths": bad })).is_err());
        }
        assert!(read_many(&p, &["../out.txt".into()])
            .0
            .text
            .contains("out.txt: "));
    }

    #[test]
    fn a_long_file_comes_with_an_outline_of_the_rest() {
        let (_t, p) = project();
        let mut text = "// filler\n".repeat(500);
        text.push_str("pub async fn save_all(x: u8) {\n    let a = 1;\n}\nexport const Page = () => {\nclass Cat extends Pet {\n# Heading\nif (function) {\n");
        std::fs::write(p.root().join("long.rs"), &text).unwrap();
        let (l, version) = read(&p, "long.rs", 1).unwrap();
        assert!(version.is_none());
        let outline = l.text.split("Outline of the rest:\n").nth(1).unwrap();
        assert_eq!(
            outline.trim(),
            "501: pub async fn save_all(x: u8)\n504: export const Page = () =>\n505: class Cat extends Pet\n506: # Heading"
        );
    }

    #[test]
    fn tool_descriptions_stay_short() {
        let size: usize = specs()
            .iter()
            .map(|s| s.name.len() + s.description.len() + s.parameters.to_string().len())
            .sum();
        // They go along with every single question.
        assert!(size < 5_500, "{size} characters");
    }

    #[test]
    fn search_skips_secrets_and_says_so() {
        let (t, p) = project();
        fs::write(t.path().join(".env"), "PASSWORD=go").unwrap();
        let r = search(&p, "GO", "", &Closed::new(&[])).unwrap();
        assert!(r.text.contains("src/a.js:3: go();") && !r.text.contains("PASSWORD"));
        assert!(r.text.contains("not searched") && r.summary.contains("1 file"));
        for i in 0..300 {
            fs::write(t.path().join(format!("src/f{i:03}.txt")), "x\nGO here\n").unwrap();
        }
        fs::write(t.path().join("huge.txt"), "go\n".repeat(400_000)).unwrap();
        let many = search(&p, "go", "", &Closed::new(&[])).unwrap();
        let shown: Vec<&str> = many.text.lines().take(MATCH_MAX).collect();
        assert_eq!(shown[1], "src/f000.txt:2: GO here");
        assert!(shown.is_sorted(), "always in the same order");
        assert!(many.summary.contains("301 files") && many.text.contains("and 261 more"));
        assert!(many.text.contains("1 file over 1 MB not searched"));
        assert!(search(&p, "zzz", "src", &Closed::new(&[]))
            .unwrap()
            .text
            .contains("was not found"));
    }

    #[test]
    fn big_projects_are_listed_by_folder() {
        let (t, p) = project();
        fs::create_dir(t.path().join("many")).unwrap();
        for i in 0..250 {
            fs::write(t.path().join(format!("many/{i}.txt")), "").unwrap();
        }
        let r = list(&p, "", &Closed::new(&[])).unwrap();
        assert!(r.text.contains("many/ (250 files)") && r.text.len() < 300);
        assert!(list(&p, "src", &Closed::new(&[]))
            .unwrap()
            .text
            .contains("src/a.js"));
        assert!(find(&p, "A.JS", &Closed::new(&[]))
            .unwrap()
            .text
            .contains("src/a.js"));
    }

    #[test]
    fn finds_the_test_command() {
        let (t, p) = project();
        assert_eq!(test_command(&p), None);
        fs::write(
            t.path().join("package.json"),
            r#"{"scripts":{"test":"node --test"}}"#,
        )
        .unwrap();
        assert_eq!(test_command(&p).as_deref(), Some("npm test"));
    }
}
