//! Connectors on the internet are in `remote.rs`; both end up as a `Server`.
//!
//! Connectors: programs on this PC that speak the Model Context Protocol and
//! offer tools to the model. The design and its limits are in
//! the comments and tests here.
//!
//! Only what the user added by hand is started, inside a Windows job object,
//! without secret variables. Every tool call goes through the agent's rules
//! like any other action; this file only speaks the protocol.

use crate::{agent::command, agent::provider::Stop, Error, ErrorCode, Project, Result};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};

/// Time to start and list tools.
pub const START_TIME: Duration = Duration::from_secs(30);
/// Time for one tool call.
pub const CALL_TIME: Duration = Duration::from_secs(120);
/// Tools of one connector at most.
pub const MOST_TOOLS: usize = 64;
/// Characters of an answer kept.
pub const MOST_TEXT: usize = 14_000;
const MOST_LINE: u64 = 4 * 1024 * 1024;
const VERSION: &str = "2025-06-18";

fn failed(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Io, message)
}

/// A tool as the connector describes it.
#[derive(Debug, Clone, PartialEq)]
pub struct Tool {
    pub name: String,
    pub description: String,
    /// JSON Schema of its arguments.
    pub schema: Value,
}

type Waiting = Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>>;

/// A connector in use: a program on this PC, or a server on the internet.
pub struct Server {
    name: String,
    link: Link,
}

enum Link {
    Program(Box<Running>),
    Online(crate::remote::Online),
}

/// A program that is running.
struct Running {
    name: String,
    child: Mutex<Child>,
    input: Arc<Mutex<ChildStdin>>,
    waiting: Waiting,
    next: AtomicU64,
    gone: Arc<AtomicBool>,
    /// The end of what it wrote about itself, for error messages.
    said: Arc<Mutex<String>>,
    _group: command::Group,
}

/// The program to start: a full path, a name on PATH, or a program in the project.
fn program(project: &Project, name: &str) -> Result<PathBuf> {
    let path = Path::new(name);
    if path.is_absolute() {
        return if path.is_file() {
            Ok(path.to_path_buf())
        } else {
            Err(Error::new(
                ErrorCode::NotFound,
                format!("{name} does not exist."),
            ))
        };
    }
    command::find_program(project, name)
}

fn send(input: &Mutex<ChildStdin>, message: &Value) -> Result<()> {
    let mut line = message.to_string();
    line.push('\n');
    let mut input = input.lock().unwrap_or_else(|e| e.into_inner());
    input
        .write_all(line.as_bytes())
        .and_then(|()| input.flush())
        .map_err(|_| failed("The connector stopped listening."))
}

impl Running {
    /// Starts the program in the project folder and introduces the app. env
    /// is the connector's own key, given by the user for this connector only.
    fn start(
        name: &str,
        project: &Project,
        words: &[String],
        env: &[(String, String)],
    ) -> Result<Self> {
        let (first, args) = words
            .split_first()
            .ok_or_else(|| Error::new(ErrorCode::Invalid, "The command is empty."))?;
        let program = program(project, first)?;
        let mut cmd = Command::new(&program);
        cmd.args(args)
            .current_dir(project.root())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("NoDefaultCurrentDirectoryInExePath", "1");
        for (key, _) in std::env::vars_os() {
            if command::secret_variable(&key.to_string_lossy()) {
                cmd.env_remove(key);
            }
        }
        cmd.envs(env.iter().map(|(k, v)| (k, v)));
        let (mut child, group) = command::start(&mut cmd, &program)?;
        let input = Arc::new(Mutex::new(
            child.stdin.take().ok_or_else(|| failed("No input"))?,
        ));
        let output = child.stdout.take().ok_or_else(|| failed("No output"))?;
        let said = Arc::new(Mutex::new(String::new()));
        if let Some(mut errors) = child.stderr.take() {
            let said = said.clone();
            std::thread::spawn(move || {
                let mut part = [0; 4096];
                while let Ok(n @ 1..) = errors.read(&mut part) {
                    let mut all = said.lock().unwrap_or_else(|e| e.into_inner());
                    all.push_str(&String::from_utf8_lossy(&part[..n]));
                    if all.len() > 2000 {
                        let cut = all.len() - 2000;
                        let cut = (cut..all.len())
                            .find(|i| all.is_char_boundary(*i))
                            .unwrap_or(0);
                        all.drain(..cut);
                    }
                }
            });
        }
        let waiting: Waiting = Arc::default();
        let gone = Arc::new(AtomicBool::new(false));
        {
            let (waiting, gone, input) = (waiting.clone(), gone.clone(), input.clone());
            std::thread::spawn(move || {
                let mut lines = BufReader::new(output);
                let mut line = Vec::new();
                loop {
                    line.clear();
                    match (&mut lines).take(MOST_LINE).read_until(b'\n', &mut line) {
                        Ok(0) | Err(_) => break,
                        Ok(_) if !line.ends_with(b"\n") => break,
                        Ok(_) => {}
                    }
                    let Ok(message) = serde_json::from_slice::<Value>(&line) else {
                        continue;
                    };
                    let id = message.get("id").and_then(Value::as_u64);
                    if message.get("method").is_some() {
                        // The connector asks something of the app. It gets no
                        // more than the protocol requires.
                        if let Some(id) = message.get("id") {
                            let reply = match message["method"].as_str() {
                                Some("ping") => json!({"jsonrpc": "2.0", "id": id, "result": {}}),
                                _ => {
                                    json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": "Not offered by this app"}})
                                }
                            };
                            let _ = send(&input, &reply);
                        }
                        continue;
                    }
                    if let Some(id) = id {
                        let to = waiting
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .remove(&id);
                        if let Some(to) = to {
                            let _ = to.send(message);
                        }
                    }
                }
                gone.store(true, Ordering::SeqCst);
                waiting.lock().unwrap_or_else(|e| e.into_inner()).clear();
            });
        }
        let server = Self {
            name: name.to_owned(),
            child: Mutex::new(child),
            input,
            waiting,
            next: AtomicU64::new(1),
            gone,
            said,
            _group: group,
        };
        server.request(
            "initialize",
            json!({
                "protocolVersion": VERSION,
                "capabilities": {},
                "clientInfo": { "name": "Straycode", "version": env!("CARGO_PKG_VERSION") },
            }),
            START_TIME,
            None,
        )?;
        send(
            &server.input,
            &json!({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        )?;
        Ok(server)
    }

    fn alive(&self) -> bool {
        !self.gone.load(Ordering::SeqCst)
    }

    fn trouble(&self, what: &str) -> Error {
        let said = self.said.lock().unwrap_or_else(|e| e.into_inner());
        let last = said.trim().lines().last().unwrap_or("").trim();
        let last: String = last.chars().take(300).collect();
        failed(if last.is_empty() {
            format!("{} {what}", self.name)
        } else {
            format!("{} {what}. It said: {last}", self.name)
        })
    }

    fn request(
        &self,
        method: &str,
        params: Value,
        limit: Duration,
        stop: Option<&Stop>,
    ) -> Result<Value> {
        if !self.alive() {
            return Err(self.trouble("is no longer running"));
        }
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let (tell, told) = mpsc::channel();
        self.waiting
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id, tell);
        send(
            &self.input,
            &json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}),
        )?;
        let started = Instant::now();
        let answer = loop {
            match told.recv_timeout(Duration::from_millis(50)) {
                Ok(answer) => break answer,
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    return Err(self.trouble("stopped before it answered"))
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
            if stop.is_some_and(Stop::is_set) {
                self.forget(id);
                return Err(Error::new(ErrorCode::Stopped, "Stopped."));
            }
            if started.elapsed() > limit {
                self.forget(id);
                return Err(self.trouble(&format!(
                    "did not answer within {} seconds",
                    limit.as_secs()
                )));
            }
        };
        result_of(&self.name, &answer)
    }

    fn forget(&self, id: u64) {
        self.waiting
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id);
        let _ = send(
            &self.input,
            &json!({"jsonrpc": "2.0", "method": "notifications/cancelled", "params": {"requestId": id}}),
        );
    }
}

/// The result in an answer, or the problem it reports.
fn result_of(name: &str, answer: &Value) -> Result<Value> {
    if let Some(error) = answer.get("error") {
        let text = error["message"].as_str().unwrap_or("an unknown problem");
        return Err(failed(format!(
            "{name} refused: {}",
            text.chars().take(300).collect::<String>()
        )));
    }
    Ok(answer.get("result").cloned().unwrap_or(Value::Null))
}

impl Server {
    /// Starts a program as a connector, see `Running`.
    pub fn start(
        name: &str,
        project: &Project,
        words: &[String],
        env: &[(String, String)],
    ) -> Result<Self> {
        Ok(Self {
            name: name.to_owned(),
            link: Link::Program(Box::new(Running::start(name, project, words, env)?)),
        })
    }

    /// Greets a connector on the internet.
    pub fn online(
        name: &str,
        url: &str,
        keys: Option<(crate::keys::Keys, String)>,
    ) -> Result<Self> {
        Ok(Self {
            name: name.to_owned(),
            link: Link::Online(crate::remote::Online::start(name, url, keys)?),
        })
    }

    pub fn alive(&self) -> bool {
        match &self.link {
            Link::Program(p) => p.alive(),
            Link::Online(_) => true,
        }
    }

    fn request(
        &self,
        method: &str,
        params: Value,
        limit: Duration,
        stop: Option<&Stop>,
    ) -> Result<Value> {
        match &self.link {
            Link::Program(p) => p.request(method, params, limit, stop),
            Link::Online(o) => result_of(&self.name, &o.request(method, params, limit, stop)?),
        }
    }

    /// The tools it offers, at most [`MOST_TOOLS`].
    pub fn tools(&self) -> Result<Vec<Tool>> {
        let mut out = Vec::new();
        let mut cursor: Option<String> = None;
        for _ in 0..8 {
            let params = match &cursor {
                Some(c) => json!({ "cursor": c }),
                None => json!({}),
            };
            let page = self.request("tools/list", params, START_TIME, None)?;
            for t in page["tools"].as_array().into_iter().flatten() {
                let Some(name) = t["name"].as_str().filter(|n| !n.is_empty()) else {
                    continue;
                };
                let schema = match &t["inputSchema"] {
                    Value::Object(o) if o.get("type").and_then(Value::as_str) == Some("object") => {
                        Value::Object(o.clone())
                    }
                    _ => json!({ "type": "object", "properties": {} }),
                };
                out.push(Tool {
                    name: name.chars().take(128).collect(),
                    description: t["description"]
                        .as_str()
                        .unwrap_or("")
                        .chars()
                        .take(1000)
                        .collect(),
                    schema,
                });
                if out.len() == MOST_TOOLS {
                    return Ok(out);
                }
            }
            cursor = page["nextCursor"].as_str().map(str::to_owned);
            if cursor.is_none() {
                break;
            }
        }
        Ok(out)
    }

    /// Calls a tool and returns its answer as text for the model.
    pub fn call(&self, tool: &str, args: &Value, stop: &Stop) -> Result<String> {
        let args = if args.is_object() {
            args.clone()
        } else {
            json!({})
        };
        let result = self.request(
            "tools/call",
            json!({ "name": tool, "arguments": args }),
            CALL_TIME,
            Some(stop),
        )?;
        let mut text = String::new();
        let mut other = 0;
        for part in result["content"].as_array().into_iter().flatten() {
            match part["type"].as_str() {
                Some("text") => {
                    if !text.is_empty() {
                        text.push('\n');
                    }
                    text.push_str(part["text"].as_str().unwrap_or(""));
                }
                _ => other += 1,
            }
        }
        if text.chars().count() > MOST_TEXT {
            text = text.chars().take(MOST_TEXT).collect();
            text.push_str("\n[The rest was left out because it is long.]");
        }
        if other > 0 {
            text.push_str(&format!(
                "\n[{other} part(s) that are not text, such as pictures, were left out.]"
            ));
        }
        if text.trim().is_empty() {
            text = "The tool gave no text back.".into();
        }
        if result["isError"].as_bool() == Some(true) {
            text = format!("The tool reported a problem: {text}");
        }
        Ok(text)
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let mut child = self.child.lock().unwrap_or_else(|e| e.into_inner());
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// A tool name the model can use: `c_<connector>_<tool>`, letters, digits,
/// `_` and `-`, at most 64 characters.
pub fn tool_name(connector: &str, tool: &str) -> String {
    let clean = |s: &str| -> String {
        s.chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '-' {
                    c
                } else {
                    '_'
                }
            })
            .collect()
    };
    let mut name = format!("c_{}_{}", clean(connector).to_lowercase(), clean(tool));
    name.truncate(64);
    name
}

#[cfg(test)]
mod tests {
    use super::*;

    /// This test program, started again as a fake connector: see `fake_connector`.
    fn fake() -> Vec<String> {
        let exe = std::env::current_exe()
            .unwrap()
            .to_string_lossy()
            .to_string();
        vec![
            exe,
            "--exact".into(),
            "mcp::tests::fake_connector".into(),
            "--nocapture".into(),
        ]
    }

    /// Only does something when started by `fake()`: then it speaks the
    /// protocol on standard input and output, with four tools. Lines the test
    /// runner prints around it are not JSON, and a connector skips those.
    #[test]
    fn fake_connector() {
        // Both are needed: the whole test run sees the variable too, but only
        // the started copy was asked for this one test by name.
        let asked = std::env::args().any(|a| a == "mcp::tests::fake_connector");
        if std::env::var("PATCHBAY_FAKE_CONNECTOR").is_err() || !asked {
            return;
        }
        use std::io::{BufRead, Write};

        let stdin = std::io::stdin();
        let mut out = std::io::stdout();
        for line in stdin.lock().lines() {
            let Ok(line) = line else { break };
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let Some(id) = message.get("id").cloned() else {
                continue;
            };
            let result = match message["method"].as_str() {
                Some("initialize") => json!({
                    "protocolVersion": "2025-06-18",
                    "capabilities": { "tools": {} },
                    "serverInfo": { "name": "fake", "version": "1" }
                }),
                Some("tools/list") => json!({ "tools": [
                    { "name": "echo", "description": "Says the text back", "inputSchema": {
                        "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] } },
                    { "name": "fail", "description": "Always fails", "inputSchema": { "type": "object" } },
                    { "name": "slow", "description": "Takes a minute", "inputSchema": { "type": "object" } },
                    { "name": "secret", "description": "Looks for a secret", "inputSchema": { "type": "object" } }
                ]}),
                Some("tools/call") => {
                    let args = &message["params"]["arguments"];
                    match message["params"]["name"].as_str() {
                        Some("echo") => json!({ "content": [
                            { "type": "text", "text": args["text"].as_str().unwrap_or("") },
                            { "type": "image", "data": "AAAA", "mimeType": "image/png" }
                        ]}),
                        Some("fail") => {
                            json!({ "isError": true, "content": [{ "type": "text", "text": "it broke" }] })
                        }
                        Some("slow") => {
                            std::thread::sleep(std::time::Duration::from_secs(60));
                            json!({ "content": [] })
                        }
                        Some("secret") => {
                            let seen = |n: &str| std::env::var(n).unwrap_or_else(|_| "none".into());
                            let found = format!(
                                "{},{}",
                                seen("PATCHBAY_TEST_API_KEY"),
                                seen("FAKE_SERVICE_KEY")
                            );
                            json!({ "content": [{ "type": "text", "text": found }] })
                        }
                        _ => json!({ "isError": true, "content": [] }),
                    }
                }
                _ => {
                    let reply = json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": "unknown"}});
                    let _ = writeln!(out, "{reply}");
                    let _ = out.flush();
                    continue;
                }
            };
            let reply = json!({"jsonrpc": "2.0", "id": id, "result": result});
            let _ = writeln!(out, "{reply}");
            let _ = out.flush();
        }
        std::process::exit(0);
    }

    #[test]
    fn names_for_the_model_are_clean_and_short() {
        assert_eq!(tool_name("My DB", "run query!"), "c_my_db_run_query_");
        assert_eq!(tool_name("x", &"y".repeat(100)).len(), 64);
    }

    #[test]
    fn lists_and_calls_tools_of_a_real_program() {
        let t = tempfile::tempdir().unwrap();
        let project = Project::open(t.path()).unwrap();
        let words = fake();
        std::env::set_var("PATCHBAY_FAKE_CONNECTOR", "1");
        // A secret of the app's own: the connector must not see it.
        std::env::set_var("PATCHBAY_TEST_API_KEY", "hunter2");
        let given = [("FAKE_SERVICE_KEY".to_string(), "given".to_string())];
        let server = Server::start("Fake", &project, &words, &given).unwrap();
        let tools = server.tools().unwrap();
        let names: Vec<&str> = tools.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, ["echo", "fail", "slow", "secret"]);
        let stop = Stop::default();
        let said = server
            .call("echo", &json!({"text": "hello"}), &stop)
            .unwrap();
        assert_eq!(
            said,
            "hello\n[1 part(s) that are not text, such as pictures, were left out.]"
        );
        let bad = server.call("fail", &json!({}), &stop).unwrap();
        assert!(bad.starts_with("The tool reported a problem: "), "{bad}");
        // Secrets of the app's own environment are not passed on; the
        // connector's own key is.
        let env = server.call("secret", &json!({}), &stop).unwrap();
        assert_eq!(env, "none,given");
        // Stop ends a slow call at once.
        let stopping = Stop::default();
        let began = Instant::now();
        std::thread::scope(|s| {
            s.spawn(|| {
                std::thread::sleep(Duration::from_millis(200));
                stopping.stop();
            });
            let e = server.call("slow", &json!({}), &stopping).unwrap_err();
            assert_eq!(e.code, ErrorCode::Stopped);
        });
        assert!(began.elapsed() < Duration::from_secs(5));
        drop(server);
    }

    #[test]
    fn a_missing_program_is_explained() {
        let t = tempfile::tempdir().unwrap();
        let project = Project::open(t.path()).unwrap();
        let e = Server::start("Nope", &project, &["surely-not-a-program-here".into()], &[])
            .err()
            .unwrap();
        assert!(!e.message.is_empty());
    }
}
