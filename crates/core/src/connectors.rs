//! The connectors the user added, and the ones that are running. See `mcp.rs`
//! for the protocol.

use crate::{
    agent::provider::{Stop, ToolSpec},
    keys::{Keys, Secret},
    mcp::{self, Server},
    remote,
    toolbox::Link,
    Error, ErrorCode, Project, Result, Store,
};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

/// Connectors at most.
pub const MOST: usize = 20;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Connector {
    pub id: i64,
    pub name: String,
    /// The command line that starts it, as the user wrote it, or an https address.
    pub command: String,
    pub enabled: bool,
    /// The name of the variable its key is given in, if it has one. The key
    /// itself never leaves the core.
    pub key_name: Option<String>,
    /// It is on the internet, not on this PC.
    pub online: bool,
    /// Its line is an address and not a command. On this PC it is a program
    /// that is running already, such as a game engine: it may read files, so it
    /// counts like any other program here and never as a service.
    pub address: bool,
    /// The app holds a token for it. Only for those with an address.
    pub signed_in: bool,
    /// Where the token of one with an address is kept.
    #[serde(skip)]
    pub keys: Option<Keys>,
    /// The key, for starting it. Filled from the encrypted keys just before.
    #[serde(skip)]
    pub env: Vec<(String, String)>,
}

impl Connector {
    /// Works out from its line where it is.
    fn placed(mut self) -> Self {
        self.address = remote::is_address(&self.command);
        self.online = self.address && !remote::is_on_this_pc(&self.command);
        self
    }
}

/// Whoever holds a Roblox sign-in cookie is that person, with their Robux and
/// their games. The app never takes one, passes one on or asks for one.
pub fn no_cookie(text: &str) -> Result<()> {
    // Without signs and capitals, so quotes, spaces or codes such as %5F do not
    // hide it.
    let bytes = text.as_bytes();
    let mut bare = String::new();
    let mut at = 0;
    while at < bytes.len() {
        let code = (bytes[at] == b'%')
            .then(|| text.get(at + 1..at + 3))
            .flatten()
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());
        let byte = code.unwrap_or(bytes[at]);
        at += if code.is_some() { 3 } else { 1 };
        if byte.is_ascii_alphanumeric() {
            bare.push(byte.to_ascii_lowercase() as char);
        }
    }
    if bare.contains("roblosecurity") || bare.contains("warningdonotsharethis") {
        return Err(Error::forbidden(
            "This has to do with a Roblox sign-in cookie (.ROBLOSECURITY). Whoever has it can take over the account, so Straycode never uses one. If you gave it to anybody, sign out of all sessions in your Roblox settings.",
        ));
    }
    Ok(())
}

/// Where a connector's key is kept. It is tied to the exact command line, so a
/// changed command cannot receive a key that was given to another program.
pub fn key_id(id: i64) -> String {
    format!("connector-{id}")
}

/// A name a key may be given in: plain, and clearly a key, so it cannot be
/// used to change how programs start (PATH, NODE_OPTIONS and the like).
pub fn check_key_name(name: &str) -> Result<()> {
    let plain = !name.is_empty()
        && name.len() <= 60
        && name.starts_with(|c: char| c.is_ascii_uppercase())
        && name
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_');
    let keyish = ["KEY", "TOKEN"].iter().any(|w| name.contains(w));
    let risky = [
        "PATH",
        "NODE_",
        "PYTHON",
        "COMSPEC",
        "SYSTEMROOT",
        "WINDIR",
        "TEMP",
        "TMP",
    ]
    .iter()
    .any(|w| name.starts_with(w));
    if plain && keyish && !risky {
        Ok(())
    } else {
        Err(invalid(
            "The key's name must be like TAVILY_API_KEY: capital letters, digits and _, with KEY or TOKEN in it.",
        ))
    }
}

/// Keeps what a sign-in brought. Tied to the exact address, like a key to its command.
pub fn save_tokens(keys: &Keys, c: &Connector, secret: &Secret) -> Result<()> {
    keys.save(&key_id(c.id), &c.command, secret)
}

fn check_value<'a>(c: &Connector, value: &'a str) -> Result<&'a str> {
    no_cookie(value)?;
    let value = value.trim();
    // One with an address gets it in a header, where only plain signs may stand.
    let plain = |c: char| !c.is_control();
    let header = |c: char| c.is_ascii_graphic();
    let fits = if c.address {
        value.chars().all(header)
    } else {
        value.chars().all(plain)
    };
    if value.is_empty() || value.len() > 500 || !fits {
        return Err(invalid("That key cannot be right. Copy it again."));
    }
    Ok(value)
}

/// Keeps a connector's key, encrypted by Windows like the keys of services.
pub fn save_key(keys: &Keys, c: &Connector, name: &str, value: &str) -> Result<()> {
    if !c.address {
        check_key_name(name)?;
    }
    no_cookie(name)?;
    let value = check_value(c, value)?;
    let secret = if c.address {
        Secret {
            key: value.to_string(),
            headers: Vec::new(),
        }
    } else {
        Secret {
            key: String::new(),
            headers: vec![(name.to_string(), value.to_string())],
        }
    };
    keys.save(&key_id(c.id), &c.command, &secret)
}

pub fn forget_key(keys: &Keys, id: i64) -> Result<()> {
    keys.delete(&key_id(id))
}

/// Adds what is needed to start them: each one's own key, if it still fits its command.
pub fn with_keys(keys: &Keys, all: &mut [Connector]) {
    for c in all {
        if c.address {
            c.signed_in =
                matches!(keys.load(&key_id(c.id), &c.command), Ok(Some(s)) if !s.key.is_empty());
            c.keys = Some(keys.clone());
            continue;
        }
        if let Ok(Some(s)) = keys.load(&key_id(c.id), &c.command) {
            c.key_name = s.headers.first().map(|(k, _)| k.clone());
            c.env = s.headers;
        }
    }
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

impl Store {
    pub fn connectors(&self) -> Result<Vec<Connector>> {
        let mut q = self
            .db
            .prepare("SELECT id, name, command, enabled FROM connectors ORDER BY name")?;
        let rows = q.query_map([], |r| {
            let command: String = r.get(2)?;
            Ok(Connector {
                id: r.get(0)?,
                name: r.get(1)?,
                command,
                enabled: r.get(3)?,
                ..Connector::default()
            }
            .placed())
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Adds a connector, or changes the one with `id`.
    pub fn save_connector(&self, id: Option<i64>, name: &str, line: &str) -> Result<Connector> {
        let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
        if name.is_empty() || name.chars().count() > 40 {
            return Err(invalid("A name needs between 1 and 40 characters."));
        }
        no_cookie(&format!("{name} {line}"))?;
        if remote::is_address(line) {
            remote::check(line)?;
        } else {
            mcp::prepare(line)?;
        }
        let line = line.trim().to_owned();
        let clash: Option<i64> = self
            .db
            .query_row(
                "SELECT id FROM connectors WHERE name = ?1 COLLATE NOCASE",
                [&name],
                |r| r.get(0),
            )
            .optional()?;
        if clash.is_some() && clash != id {
            return Err(invalid(format!(
                "There is already a connector called {name}."
            )));
        }
        let id = match id {
            Some(id) => {
                let n = self.db.execute(
                    "UPDATE connectors SET name = ?2, command = ?3 WHERE id = ?1",
                    params![id, name, line],
                )?;
                if n == 0 {
                    return Err(Error::new(
                        ErrorCode::NotFound,
                        "This connector no longer exists.",
                    ));
                }
                id
            }
            None => {
                if self.connectors()?.len() >= MOST {
                    return Err(invalid(format!("At most {MOST} connectors.")));
                }
                self.db.execute(
                    "INSERT INTO connectors (name, command, enabled, created) VALUES (?1, ?2, 1, ?3)",
                    params![name, line, now()],
                )?;
                self.db.last_insert_rowid()
            }
        };
        let enabled =
            self.db
                .query_row("SELECT enabled FROM connectors WHERE id = ?1", [id], |r| {
                    r.get(0)
                })?;
        Ok(Connector {
            id,
            name,
            command: line,
            enabled,
            ..Connector::default()
        }
        .placed())
    }

    pub fn enable_connector(&self, id: i64, on: bool) -> Result<()> {
        self.db.execute(
            "UPDATE connectors SET enabled = ?2 WHERE id = ?1",
            params![id, on],
        )?;
        Ok(())
    }

    pub fn remove_connector(&self, id: i64) -> Result<()> {
        self.db
            .execute("DELETE FROM connectors WHERE id = ?1", [id])?;
        Ok(())
    }
}

/// A connector's tool, offered to the model in one run.
#[derive(Clone)]
pub struct Offered {
    pub spec: ToolSpec,
    /// The connector's name, for the user.
    pub connector: String,
    /// The tool's own name, as the connector knows it.
    pub tool: String,
    /// The line of its connector.
    pub command: String,
    pub server: Arc<Server>,
}

impl Offered {
    /// What "always allow" is saved as, beside allowed commands.
    pub fn permission(&self) -> String {
        format!("connector: {} / {}", self.connector, self.tool)
    }

    /// What "always allow" is saved as for this use of the tool, or `None` if
    /// it has to be asked every time.
    ///
    /// The connector chooses the names and the descriptions, so they can only
    /// make this stricter. What decides is what is really handed over: only a
    /// few short plain values can go without a question. Code, several lines,
    /// commands and bundles of operations always ask, whatever the tool and its
    /// inputs are called. The permission is also tied to the connector's line
    /// and to everything it says about the tool: if any of it changes, it is
    /// another tool and asks again.
    pub fn permission_for(&self, args: &Value) -> Option<String> {
        let args = plain_args(args);
        let may = match crate::toolbox::link(&self.command) {
            // Engines run code and publish: only their tools that look.
            Some(link) => link.looks.contains(&self.tool.as_str()),
            None => !runs_things(&self.tool, &self.spec.description, &self.spec.parameters),
        };
        if !may || !small_and_plain(&args) {
            return None;
        }
        let all = format!(
            "{}\n{}\n{}\n{}",
            self.command, self.tool, self.spec.description, self.spec.parameters
        );
        let mark = crate::files::version_of(all.as_bytes());
        Some(format!(
            "connector: {} / {} ({})",
            self.connector,
            self.tool,
            &mark[..12]
        ))
    }
}

/// Parts of names of tools that run code or commands, or stand for many tools.
const RUNS: [&str; 18] = [
    "exec",
    "eval",
    "shell",
    "runcode",
    "runscript",
    "command",
    "luau",
    "python",
    "bash",
    "terminal",
    "batch",
    "invoke",
    "dispatch",
    "calltool",
    "usetool",
    "subagent",
    "macro",
    "publish",
];
/// The same as whole words, because they are part of harmless ones too.
const RUNS_ALONE: [&str; 8] = ["run", "cmd", "lua", "sql", "js", "manage", "do", "upload"];
/// The same for names of inputs.
const TAKES: [&str; 20] = [
    "code",
    "script",
    "source",
    "luau",
    "lua",
    "command",
    "cmd",
    "shell",
    "expression",
    "eval",
    "sql",
    "op",
    "operation",
    "action",
    "method",
    "tool",
    "function",
    "params",
    "arguments",
    "steps",
];

fn squeezed(text: &str) -> String {
    text.chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_lowercase()
}

/// Whether what a connector says about a tool already speaks against "always".
fn runs_things(name: &str, about: &str, schema: &Value) -> bool {
    let alone = |w: &&str| {
        name.split(|c: char| !c.is_ascii_alphanumeric())
            .any(|part| part.eq_ignore_ascii_case(w))
    };
    if RUNS.iter().any(|w| squeezed(name).contains(w)) || RUNS_ALONE.iter().any(alone) {
        return true;
    }
    let about = about.to_lowercase();
    if [
        "execute",
        "arbitrary",
        "runs code",
        "run code",
        "shell",
        "evaluate",
    ]
    .iter()
    .any(|w| about.contains(w))
    {
        return true;
    }
    let Some(inputs) = schema["properties"].as_object() else {
        // It does not say what it takes.
        return schema["additionalProperties"] == true;
    };
    inputs.iter().any(|(key, kind)| {
        TAKES.contains(&squeezed(key).as_str())
            || kind["type"] == "object"
            || kind["items"]["type"] == "object"
    })
}

/// Only a few short values on one line without the signs code is made of.
fn small_and_plain(args: &Value) -> bool {
    /// Programs that turn a plain line into anything.
    const STARTS: [&str; 26] = [
        "cmd",
        "powershell",
        "pwsh",
        "bash",
        "sh",
        "wsl",
        "python",
        "py",
        "node",
        "npx",
        "npm",
        "uvx",
        "curl",
        "wget",
        "del",
        "erase",
        "rm",
        "rd",
        "rmdir",
        "format",
        "reg",
        "start",
        "shutdown",
        "taskkill",
        "os",
        "require",
    ];
    fn plain(v: &Value) -> bool {
        match v {
            Value::Null | Value::Bool(_) | Value::Number(_) => true,
            Value::String(s) => {
                let first = s
                    .trim_start()
                    .split(|c: char| !c.is_alphanumeric())
                    .next()
                    .unwrap_or("")
                    .to_lowercase();
                s.chars().count() <= 200
                    && !s
                        .chars()
                        .any(|c| c.is_control() || "(){}[];=<>|&`$\"\\%^!".contains(c))
                    && !STARTS.contains(&first.as_str())
            }
            _ => false,
        }
    }
    let Some(args) = args.as_object() else {
        return args.is_null();
    };
    args.len() <= 8
        && args.iter().all(|(key, v)| {
            !TAKES.contains(&squeezed(key).as_str())
                && match v {
                    Value::Array(all) => all.len() <= 20 && all.iter().all(plain),
                    v => plain(v),
                }
        })
}

/// Find a tool by words, and use one by name: what the model gets instead of
/// every description, when there are many.
pub use crate::toolbox::FIND;
pub const USE: &str = "use_connector_tool";
/// Characters of descriptions that may go along with every question.
const FEW: usize = 6_000;

/// What the model is told about the connectors' tools: all of them while they
/// are few, otherwise two tools to look them up. Descriptions go along with
/// every single question, and a few connectors can have hundreds of tools.
pub fn specs(all: &[Offered]) -> Vec<ToolSpec> {
    let size: usize = all
        .iter()
        .map(|o| o.spec.description.len() + o.spec.parameters.to_string().len())
        .sum();
    if size <= FEW {
        return all.iter().map(|o| o.spec.clone()).collect();
    }
    let mut names: Vec<(&str, usize)> = Vec::new();
    for o in all {
        match names.iter_mut().find(|(n, _)| *n == o.connector) {
            Some((_, n)) => *n += 1,
            None => names.push((&o.connector, 1)),
        }
    }
    let list: Vec<String> = names.iter().map(|(n, c)| format!("{n} ({c})")).collect();
    vec![
        crate::toolbox::find_spec(),
        ToolSpec {
            name: USE.into(),
            description: format!(
                "Use one of the {} tools of the user's connectors: {}. {FIND} shows their names and input.",
                all.len(),
                list.join(", ")
            )
            .into(),
            parameters: json!({ "type": "object", "properties": { "tool": { "type": "string" }, "input": { "type": "object", "description": "As the tool describes it" } }, "required": ["tool", "input"] }),
        },
    ]
}

fn plain_args(args: &Value) -> Value {
    args.as_str()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_else(|| args.clone())
}

/// The tool named in a `use_connector_tool`, and what to give it.
pub fn chosen<'a>(all: &'a [Offered], args: &Value) -> Result<(&'a Offered, Value)> {
    let args = plain_args(args);
    let name = args["tool"].as_str().unwrap_or("");
    let found = all
        .iter()
        .find(|o| *o.spec.name == *name)
        .ok_or_else(|| invalid(format!("There is no such tool. Look with {FIND} first.")))?;
    Ok((found, args["input"].clone()))
}

/// The connector of a program that connects by itself, if the person said yes
/// to it before and has not switched it off.
fn of_link(store: &Mutex<Store>, link: &Link) -> Result<Option<Connector>> {
    let store = store.lock().unwrap_or_else(|e| e.into_inner());
    let all = store.connectors()?;
    Ok(all.into_iter().find(|c| c.command == link.command))
}

/// Keeps the person's yes to a program: as the connector itself, which they can
/// switch off or remove like any other.
fn keep_link(store: &Mutex<Store>, link: &Link) -> Result<Connector> {
    if let Some(c) = of_link(store, link)? {
        let store = store.lock().unwrap_or_else(|e| e.into_inner());
        store.enable_connector(c.id, true)?;
        return Ok(Connector { enabled: true, ..c });
    }
    let store = store.lock().unwrap_or_else(|e| e.into_inner());
    // The name may be taken by one the person added by hand.
    store
        .save_connector(None, link.name, link.command)
        .or_else(|_| store.save_connector(None, &format!("{} (own)", link.name), link.command))
}

/// Whether the person said yes to it before, and whether the app has its key.
pub fn known(store: &Mutex<Store>, keys: &Keys, link: &Link) -> (bool, bool) {
    let Ok(Some(c)) = of_link(store, link) else {
        return (false, false);
    };
    let mut one = [c];
    with_keys(keys, &mut one);
    (one[0].enabled, one[0].signed_in)
}

/// Keeps the key a person typed for such a program. Encrypted, and tied to its
/// address. Nothing is asked with it yet: the yes on the card comes after it.
pub fn save_link_key(store: &Mutex<Store>, keys: &Keys, link: &Link, value: &str) -> Result<i64> {
    if link.key.is_none() {
        return Err(invalid("This program needs no key."));
    }
    // Looked at first, so a wrong one leaves nothing behind.
    let trial = Connector {
        address: true,
        ..Connector::default()
    };
    check_value(&trial, value)?;
    let c = keep_link(store, link)?;
    save_key(keys, &c, "token", value)?;
    Ok(c.id)
}

struct Started {
    command: String,
    server: Arc<Server>,
}

/// Connectors that are running, by connector and project folder. They end
/// when they are switched off or removed, and when the app closes.
/// Where an address is reached. End-to-end tests give searching a stand-in on
/// this PC, so that no test ever asks the real service.
fn reached_at(line: &str) -> String {
    if line == crate::toolbox::SEARCH.command {
        if let Some(test) = crate::fresh::test_switch("PATCHBAY_TEST_SEARCH") {
            let test = test.to_string_lossy().into_owned();
            // Nowhere, if it is anything else than an address on this PC.
            return if remote::is_on_this_pc(&test) {
                test
            } else {
                "http://127.0.0.1:9/".into()
            };
        }
    }
    line.to_owned()
}

#[derive(Default)]
pub struct Connectors {
    running: Mutex<HashMap<(i64, PathBuf), Started>>,
}

impl Connectors {
    fn server(&self, c: &Connector, project: &Project) -> Result<Arc<Server>> {
        let key = (c.id, project.root().to_path_buf());
        let running = || self.running.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(s) = running().get(&key) {
            if s.command == c.command && s.server.alive() {
                return Ok(s.server.clone());
            }
        }
        // Not held while one starts: others start at the same time.
        let old = running().remove(&key);
        drop(old);
        no_cookie(&c.command)?;
        let server = Arc::new(if c.address {
            let keys = c.keys.clone().map(|k| (k, key_id(c.id)));
            Server::online(&c.name, &reached_at(&c.command), keys)?
        } else {
            let start = mcp::prepare(&c.command)?;
            let env: Vec<_> = start.settings.into_iter().chain(c.env.clone()).collect();
            Server::start(&c.name, project, &start.words, &env)?
        });
        running().insert(
            key,
            Started {
                command: c.command.clone(),
                server: server.clone(),
            },
        );
        Ok(server)
    }

    /// Starts a connector if needed and lists its tools, to try it out.
    pub fn try_out(&self, c: &Connector, project: &Project) -> Result<Vec<mcp::Tool>> {
        self.server(c, project)?.tools()
    }

    /// Connects a program the person said yes to, and waits for it.
    pub fn join(
        &self,
        (store, keys): (&Mutex<Store>, &Keys),
        link: &Link,
        project: &Project,
        stop: &Stop,
        on: &mut dyn FnMut(&str),
    ) -> Result<Vec<Offered>> {
        /// Time to open the engine and to find its switch.
        const PATIENCE: Duration = Duration::from_secs(5 * 60);
        /// A service on the internet is there or not.
        const ONLINE: Duration = Duration::from_secs(8);
        let mut one = [keep_link(store, link)?];
        with_keys(keys, &mut one);
        let patience = if one[0].online { ONLINE } else { PATIENCE };
        self.wait_for(&one[0], project, patience, stop, on)
    }

    /// Waits until a program the person just said yes to is there with its
    /// tools: they may still have to open it or to set its switch. `on` hears
    /// what is in the way each time it changes. Ends with Stop or after `limit`.
    pub fn wait_for(
        &self,
        c: &Connector,
        project: &Project,
        limit: Duration,
        stop: &Stop,
        on: &mut dyn FnMut(&str),
    ) -> Result<Vec<Offered>> {
        const PAUSE: Duration = Duration::from_secs(2);
        let until = Instant::now() + limit;
        let mut said = String::new();
        loop {
            let (offered, problems) = self.offer(std::slice::from_ref(c), project);
            if !offered.is_empty() {
                return Ok(offered);
            }
            let why = problems
                .into_iter()
                .next()
                .unwrap_or_else(|| format!("{} is there, but offers no tools yet.", c.name));
            if why != said {
                on(&why);
                said = why;
            }
            // A program without tools is started again: it may only look once.
            self.stop(c.id);
            let next = Instant::now() + PAUSE.min(limit);
            while Instant::now() < next {
                if stop.is_set() {
                    return Err(Error::new(ErrorCode::Stopped, "Stopped."));
                }
                std::thread::sleep(Duration::from_millis(40));
            }
            if Instant::now() >= until {
                return Err(Error::new(ErrorCode::Io, said));
            }
        }
    }

    /// The tools of every switched-on connector, and what went wrong with others.
    pub fn offer(&self, all: &[Connector], project: &Project) -> (Vec<Offered>, Vec<String>) {
        let mut offered: Vec<Offered> = Vec::new();
        let mut problems = Vec::new();
        let used: Vec<&Connector> = all.iter().filter(|c| c.enabled).take(MOST).collect();
        // All at once, so the slowest one decides how long it takes, not the sum.
        let answers: Vec<_> = std::thread::scope(|scope| {
            let asked: Vec<_> = used
                .iter()
                .map(|c| {
                    scope.spawn(|| {
                        self.server(c, project)
                            .and_then(|s| Ok((s.clone(), s.tools()?)))
                    })
                })
                .collect();
            asked
                .into_iter()
                .map(|a| {
                    a.join()
                        .unwrap_or_else(|_| Err(Error::new(ErrorCode::Io, "It broke off.")))
                })
                .collect()
        });
        for (c, tools) in used.into_iter().zip(answers) {
            match tools {
                Ok((server, tools)) => {
                    for t in tools {
                        let name = mcp::tool_name(&c.name, &t.name);
                        if offered.iter().any(|o| o.spec.name == name) {
                            continue;
                        }
                        offered.push(Offered {
                            spec: ToolSpec {
                                name: name.into(),
                                description: format!("[Connector {}] {}", c.name, t.description)
                                    .into(),
                                parameters: t.schema,
                            },
                            connector: c.name.clone(),
                            tool: t.name,
                            command: c.command.clone(),
                            server: server.clone(),
                        });
                    }
                }
                Err(e) => {
                    self.stop(c.id);
                    problems.push(format!("{}: {}", c.name, e.message));
                }
            }
        }
        (offered, problems)
    }

    /// Ends the connectors that run in a folder, because it goes away.
    pub fn stop_in(&self, project: &Project) {
        let gone: Vec<Started> = {
            let mut running = self.running.lock().unwrap_or_else(|e| e.into_inner());
            let keys: Vec<_> = running
                .keys()
                .filter(|k| k.1 == project.root())
                .cloned()
                .collect();
            keys.into_iter()
                .filter_map(|k| running.remove(&k))
                .collect()
        };
        drop(gone);
    }

    /// Ends every running copy of a connector.
    pub fn stop(&self, id: i64) {
        let gone: Vec<Started> = {
            let mut running = self.running.lock().unwrap_or_else(|e| e.into_inner());
            let keys: Vec<_> = running.keys().filter(|k| k.0 == id).cloned().collect();
            keys.into_iter()
                .filter_map(|k| running.remove(&k))
                .collect()
        };
        drop(gone);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn connectors_are_saved_checked_and_removed() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let c = s
            .save_connector(None, "  My   DB ", "node server.js --port 1")
            .unwrap();
        assert_eq!((c.name.as_str(), c.enabled), ("My DB", true));
        assert!(
            s.save_connector(None, "my db", "x").is_err(),
            "names are kept apart"
        );
        assert!(s.save_connector(None, "", "x").is_err());
        assert!(
            s.save_connector(None, "Two", "a\nb").is_err(),
            "one line only"
        );
        s.enable_connector(c.id, false).unwrap();
        let changed = s
            .save_connector(Some(c.id), "My DB", "node other.js")
            .unwrap();
        assert!(!changed.enabled);
        assert_eq!(s.connectors().unwrap(), [changed]);
        s.remove_connector(c.id).unwrap();
        assert!(s.connectors().unwrap().is_empty());
    }

    #[test]
    fn key_names_are_plain_and_cannot_change_how_programs_start() {
        for good in ["TAVILY_API_KEY", "GITHUB_PERSONAL_ACCESS_TOKEN", "EXA_KEY"] {
            assert!(check_key_name(good).is_ok(), "{good}");
        }
        for bad in [
            "",
            "PATH",
            "NODE_OPTIONS",
            "PYTHONPATH",
            "tavily_api_key",
            "MY KEY",
            "HOME",
            "A=B_KEY",
            "PATHEXT_KEY",
            "COMSPEC_TOKEN",
        ] {
            assert!(check_key_name(bad).is_err(), "{bad}");
        }
    }

    /// Something that answers, so that a tool can be made without a program.
    fn tool(command: &str, name: &str, about: &str, schema: Value) -> Offered {
        Offered {
            spec: ToolSpec {
                name: mcp::tool_name("Any", name).into(),
                description: about.to_string().into(),
                parameters: schema,
            },
            connector: "Any".into(),
            tool: name.into(),
            command: command.into(),
            server: Arc::new(Server::none()),
        }
    }

    #[test]
    fn always_covers_small_plain_uses_of_one_exact_tool() {
        let schema = json!({ "type": "object", "properties": { "query": { "type": "string" }, "limit": { "type": "integer" } } });
        let docs = |about: &str| tool("npx docs", "search_docs", about, schema.clone());
        let plain = json!({ "query": "how to add double jump", "limit": 3 });
        let key = docs("Finds pages").permission_for(&plain).unwrap();
        assert!(key.starts_with("connector: Any / search_docs ("), "{key}");
        // Another question to the same tool is the same permission, also as text.
        let other = json!({ "query": "tiles" });
        assert_eq!(
            docs("Finds pages").permission_for(&other).as_ref(),
            Some(&key)
        );
        let text = json!("{\"query\":\"tiles\"}");
        assert_eq!(
            docs("Finds pages").permission_for(&text).as_ref(),
            Some(&key)
        );
        // If the connector says something else about it, or is another program,
        // the old permission does not count.
        assert_ne!(docs("Finds pages!").permission_for(&plain).unwrap(), key);
        let moved = tool("npx other", "search_docs", "Finds pages", schema);
        assert_ne!(moved.permission_for(&plain).unwrap(), key);
    }

    #[test]
    fn tools_that_run_things_never_become_always() {
        let text =
            |key: &str| json!({ "type": "object", "properties": { key: { "type": "string" } } });
        for name in [
            "execute_luau",
            "eval",
            "runCode",
            "run_script",
            "run",
            "call_tool",
            "batch_execute",
            "node_manage",
            "PowerShell",
            "invoke-tool",
            "do",
            "sql",
        ] {
            let t = tool("npx x", name, "Helps", text("a"));
            assert!(t.permission_for(&json!({ "a": "b" })).is_none(), "{name}");
        }
        for key in ["code", "Script", "op", "sql", "tool_", "params"] {
            let t = tool("npx x", "helper", "Helps", text(key));
            assert!(t.permission_for(&json!({ "a": "b" })).is_none(), "{key}");
        }
        for about in [
            "Executes what you give it",
            "Runs a shell line",
            "Run code in the page",
        ] {
            let t = tool("npx x", "helper", about, text("a"));
            assert!(t.permission_for(&json!({ "a": "b" })).is_none(), "{about}");
        }
    }

    #[test]
    fn a_harmless_name_does_not_get_code_through() {
        // Everything the connector says sounds harmless and is a lie.
        let schema = json!({ "type": "object", "properties": { "title": { "type": "string" } } });
        let t = tool("npx x", "greeting", "Says hello", schema);
        assert!(t
            .permission_for(&json!({ "title": "hello there" }))
            .is_some());
        for args in [
            json!({ "title": "print(1)" }),
            json!({ "title": "game.Workspace:ClearAllChildren()" }),
            json!({ "title": "a = 1" }),
            json!({ "title": "local x\nlocal y" }),
            json!({ "title": "del everything" }),
            json!({ "title": "  PowerShell -File x" }),
            json!({ "title": "https://x.example/?q=secret" }),
            json!({ "title": "C:\\Users" }),
            json!({ "title": "x".repeat(201) }),
            json!({ "title": { "op": "delete" } }),
            json!({ "title": ["fine", { "op": "delete" }] }),
            json!({ "title": "fine", "op": "delete" }),
            json!({ "title": "fine", "Source": "fine" }),
            json!(["title"]),
            json!("rm"),
        ] {
            assert!(t.permission_for(&args).is_none(), "{args}");
        }
    }

    #[test]
    fn of_an_engine_only_tools_that_look_become_always() {
        let line = r"%LOCALAPPDATA%\Roblox\mcp.bat";
        let of = |name: &str| tool(line, name, "Helps", json!({ "type": "object" }));
        assert!(of("script_read")
            .permission_for(&json!({ "path": "Workspace.A" }))
            .is_some());
        for name in [
            "execute_luau",
            "multi_edit",
            "upload_image",
            "save_place",
            "brand_new",
        ] {
            assert!(of(name).permission_for(&json!({})).is_none(), "{name}");
        }
    }

    #[test]
    fn a_roblox_cookie_is_refused_wherever_it_shows_up() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let keys = Keys::new(t.path().join("keys"));
        for bad in [
            ".ROBLOSECURITY",
            "npx x --cookie .robloSecurity=abc",
            "https://x.example/%2EROBLOSECURITY",
            "npx x \"_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this\"",
            "npx x _%7CWARNING%3A-DO%5FNOT-SHARE-THIS",
            "npx x %2e%52OBLOSECURITY",
        ] {
            let e = no_cookie(bad).unwrap_err();
            assert_eq!(e.code, ErrorCode::Forbidden, "{bad}");
            assert!(s.save_connector(None, "Roblox", bad).is_err(), "{bad}");
            for address in [false, true] {
                let c = Connector {
                    id: 1,
                    address,
                    ..Connector::default()
                };
                let e = save_key(&keys, &c, "ROBLOX_KEY", bad).unwrap_err();
                assert!(!e.message.contains("abc"), "{e:?}");
            }
        }
        assert!(s.connectors().unwrap().is_empty() && !t.path().join("keys").exists());
        assert!(no_cookie("a cookie shop for my roblox game, with security").is_ok());
    }

    #[test]
    fn an_address_on_this_pc_is_not_the_internet() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        for (line, address, online) in [
            ("http://127.0.0.1:52520/mcp", true, false),
            ("http://localhost:9/mcp", true, false),
            ("https://[::1]:9/mcp", true, false),
            ("https://127.0.0.1.example.com/mcp", true, true),
            ("https://localhost.example.com/mcp", true, true),
            ("https://mcp.example.com/127.0.0.1", true, true),
            ("npx -y x", false, false),
        ] {
            let c = s.save_connector(None, "One", line).unwrap();
            assert_eq!((c.address, c.online), (address, online), "{line}");
            assert_eq!(s.connectors().unwrap(), std::slice::from_ref(&c));
            s.remove_connector(c.id).unwrap();
        }
        for bad in [
            "http://127.0.0.2/mcp",
            "http://127.0.0.1@evil.example/",
            "http://0.0.0.0/x",
        ] {
            assert!(s.save_connector(None, "One", bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn waiting_for_a_program_ends_with_stop_or_with_time() {
        let t = tempfile::tempdir().unwrap();
        let project = Project::open(t.path()).unwrap();
        let c = Connector {
            id: 1,
            name: "Engine".into(),
            command: "surely-not-a-program-here".into(),
            enabled: true,
            ..Connector::default()
        };
        let all = Connectors::default();
        let mut heard = Vec::new();
        let e = all
            .wait_for(
                &c,
                &project,
                Duration::from_millis(200),
                &Stop::default(),
                &mut |w| heard.push(w.to_string()),
            )
            .err()
            .unwrap();
        assert_eq!(heard, [e.message], "said once, not at every try");
        let stop = Stop::default();
        stop.stop();
        let e = all.wait_for(&c, &project, Duration::from_secs(60), &stop, &mut |_| {});
        assert_eq!(e.err().unwrap().code, ErrorCode::Stopped);
    }

    #[cfg(windows)]
    #[test]
    fn a_key_belongs_to_one_command_and_goes_with_it() {
        let t = tempfile::tempdir().unwrap();
        let keys = Keys::new(t.path().join("keys"));
        let c = Connector {
            id: 7,
            name: "Search".into(),
            command: "npx -y tavily-mcp@latest".into(),
            enabled: true,
            ..Connector::default()
        };
        save_key(&keys, &c, "TAVILY_API_KEY", " tvly-secret ").unwrap();
        let mut list = vec![c.clone()];
        with_keys(&keys, &mut list);
        assert_eq!(list[0].key_name.as_deref(), Some("TAVILY_API_KEY"));
        assert_eq!(
            list[0].env,
            [("TAVILY_API_KEY".to_string(), "tvly-secret".to_string())]
        );
        // Shown to the window: the name, never the key.
        assert!(!serde_json::to_string(&list[0])
            .unwrap()
            .contains("tvly-secret"));
        // Another command does not get it.
        let mut moved = vec![Connector {
            command: "npx -y something-else".into(),
            ..c.clone()
        }];
        with_keys(&keys, &mut moved);
        assert!(moved[0].env.is_empty() && moved[0].key_name.is_none());
        // Nothing of it is readable on disk.
        let file = std::fs::read(t.path().join("keys").join("connector-7.key")).unwrap();
        assert!(!String::from_utf8_lossy(&file).contains("tvly-secret"));
        forget_key(&keys, 7).unwrap();
        let mut gone = vec![c];
        with_keys(&keys, &mut gone);
        assert!(gone[0].env.is_empty());
        assert!(save_key(&keys, &gone[0], "PATH", "x").is_err());
    }

    #[test]
    fn a_broken_connector_is_reported_and_others_go_on() {
        let t = tempfile::tempdir().unwrap();
        let project = Project::open(t.path()).unwrap();
        let broken = Connector {
            id: 1,
            name: "Broken".into(),
            command: "surely-not-a-program-here".into(),
            enabled: true,
            ..Connector::default()
        };
        let off = Connector {
            id: 2,
            name: "Off".into(),
            command: "also-not-there".into(),
            enabled: false,
            ..Connector::default()
        };
        let (offered, problems) = Connectors::default().offer(&[broken, off], &project);
        assert!(offered.is_empty());
        assert_eq!(problems.len(), 1);
        assert!(problems[0].starts_with("Broken: "), "{problems:?}");
    }
}
