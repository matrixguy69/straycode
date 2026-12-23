//! Finds a local Ollama and lists its models. This module only reads status;
//! it never sends project content.
//!
//! The address is always on this PC (see local). Proxies and redirects are off, so a request
//! cannot leave the machine by accident.

use crate::fits::{self, Pc};
use serde::{Deserialize, Serialize};
use std::time::Duration;

const DEFAULT: &str = "http://127.0.0.1:11434";

/// Where Ollama listens: Ollama's own `OLLAMA_HOST`, but only an address on
/// this PC (the server's "0.0.0.0" means this PC too). Anything else is ignored,
/// so the setting can never send project text elsewhere.
pub fn local() -> &'static str {
    static AT: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    AT.get_or_init(|| {
        std::env::var("OLLAMA_HOST")
            .ok()
            .and_then(|v| from_setting(&v))
            .unwrap_or_else(|| DEFAULT.to_string())
    })
}

fn from_setting(value: &str) -> Option<String> {
    let rest = value.trim().trim_end_matches('/');
    let rest = rest.strip_prefix("http://").unwrap_or(rest);
    let (host, port) = match rest.rsplit_once(':') {
        Some((h, p)) if !h.is_empty() && !h.ends_with(':') => (h, p.parse::<u16>().ok()?),
        _ => (rest, 11434),
    };
    let host = match host {
        "127.0.0.1" | "localhost" | "0.0.0.0" | "" => "127.0.0.1",
        _ => return None,
    };
    (port > 0).then(|| format!("http://{host}:{port}"))
}
const MAX_REPLY: u64 = 4 * 1024 * 1024;
/// Details are asked for one model at a time, so very long lists are cut off.
const MAX_DETAILS: usize = 40;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Model {
    pub name: String,
    pub size: u64,
    /// Runs on remote servers even though it is listed locally.
    pub remote: bool,
    /// Whether it can call tools, which an agent needs. `None` means unknown.
    pub tools: Option<bool>,
    /// Longest context the model states, in tokens.
    pub context: Option<u64>,
    /// Whether it can see pictures. `None` means unknown.
    pub vision: Option<bool>,
    /// Bytes of memory for each token it may hold.
    #[serde(skip)]
    pub per_token: Option<u64>,
    /// Could never fit into this PC's memory.
    pub too_big: bool,
}

#[derive(Default)]
struct Details {
    tools: Option<bool>,
    context: Option<u64>,
    vision: Option<bool>,
    per_token: Option<u64>,
}

impl Model {
    fn learn(&mut self, d: Details, pc: Option<Pc>) {
        (self.tools, self.context, self.vision) = (d.tools, d.context, d.vision);
        self.per_token = d.per_token;
        self.too_big = pc.is_some_and(|pc| fits::too_big(pc, self.size, d.per_token));
    }
}

/// What the model keeps for each token: a key and a value in every layer.
fn per_token(info: &serde_json::Map<String, serde_json::Value>) -> Option<u64> {
    let n = |end: &str| {
        info.iter()
            .find(|(key, _)| key.ends_with(end))
            .and_then(|(_, v)| v.as_u64())
    };
    let heads = n(".attention.head_count")?;
    let shared = n(".attention.head_count_kv").unwrap_or(heads);
    let usual = || Some(n(".embedding_length")? / heads.max(1));
    let key = n(".attention.key_length").or_else(usual)?;
    let value = n(".attention.value_length").or_else(usual)?;
    // Two bytes for each number.
    let all = n(".block_count")?
        .checked_mul(shared)?
        .checked_mul(key.checked_add(value)?)?
        .checked_mul(2)?;
    // Anything else is a mistake in the file, and unknown is better.
    (1_000..100_000_000).contains(&all).then_some(all)
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Status {
    /// Nothing answered. Ollama is closed or not installed; we cannot tell which.
    NotFound,
    Running {
        models: Vec<Model>,
    },
    /// Something answered, but not like Ollama.
    Unexpected {
        detail: String,
    },
}

#[derive(Deserialize)]
struct Tags {
    models: Vec<Tag>,
}

#[derive(Deserialize)]
struct Tag {
    name: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    remote_host: Option<String>,
    #[serde(default)]
    remote_model: Option<String>,
}

/// Asks for one model's abilities. Unknown on any trouble; never a guess.
fn details(agent: &ureq::Agent, base: &str, name: &str) -> Details {
    let body = serde_json::json!({ "model": name }).to_string();
    let reply = agent
        .post(format!("{base}/api/show"))
        .content_type("application/json")
        .send(body)
        .ok()
        .and_then(|mut r| {
            r.body_mut()
                .with_config()
                .limit(MAX_REPLY)
                .read_to_string()
                .ok()
        })
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
    let Some(reply) = reply else {
        return Details::default();
    };
    let has = |what: &str| {
        reply["capabilities"]
            .as_array()
            .map(|all| all.iter().any(|c| c == what))
    };
    let (tools, vision) = (has("tools"), has("vision"));
    // The key starts with the model family, for example "qwen2.context_length".
    let context = reply["model_info"].as_object().and_then(|info| {
        info.iter()
            .find(|(key, _)| key.ends_with(".context_length"))
            .and_then(|(_, value)| value.as_u64())
    });
    Details {
        tools,
        context,
        vision,
        per_token: reply["model_info"].as_object().and_then(per_token),
    }
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_millis(800)))
        .timeout_global(Some(Duration::from_secs(4)))
        .proxy(None)
        .max_redirects(0)
        .max_redirects_will_error(true)
        .build()
        .into()
}

pub enum Found {
    Model(Model),
    Missing,
    NotRunning,
}

/// Looks for one model, right before it is used.
pub fn find(base: &str, name: &str) -> Found {
    let agent = agent();
    match list(&agent, base) {
        Status::Running { models } => match models.into_iter().find(|m| m.name == name) {
            Some(mut model) => {
                if !model.remote {
                    model.learn(details(&agent, base, name), fits::pc());
                }
                Found::Model(model)
            }
            None => Found::Missing,
        },
        _ => Found::NotRunning,
    }
}

/// Only whether something answers. Cheap enough to ask every few seconds.
pub fn alive(base: &str) -> bool {
    agent().get(format!("{base}/api/version")).call().is_ok()
}

/// A model that is in memory right now.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Loaded {
    pub name: String,
    /// Bytes in total, and how many of them are on the graphics card.
    pub size: u64,
    pub gpu: u64,
}

pub fn loaded(base: &str) -> Vec<Loaded> {
    let reply = agent()
        .get(format!("{base}/api/ps"))
        .call()
        .ok()
        .and_then(|mut r| {
            r.body_mut()
                .with_config()
                .limit(MAX_REPLY)
                .read_to_string()
                .ok()
        })
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
    let models = reply.as_ref().and_then(|r| r["models"].as_array());
    models
        .into_iter()
        .flatten()
        .filter_map(|m| {
            Some(Loaded {
                name: m["name"].as_str()?.to_string(),
                size: m["size"].as_u64().unwrap_or(0),
                gpu: m["size_vram"].as_u64().unwrap_or(0),
            })
        })
        .collect()
}

/// This PC's memory, as if `model` were not loaded: starting it again takes no more.
pub fn room_without(base: &str, model: &str) -> Option<Pc> {
    let mut pc = fits::pc()?;
    if let Some(l) = loaded(base).into_iter().find(|l| l.name == model) {
        pc.free = (pc.free + l.size.saturating_sub(l.gpu)).min(pc.total);
    }
    Some(pc)
}

/// Takes a model out of memory. It is loaded again when it is needed.
pub fn unload(base: &str, name: &str) -> bool {
    let body = serde_json::json!({ "model": name, "keep_alive": 0 }).to_string();
    agent()
        .post(format!("{base}/api/generate"))
        .content_type("application/json")
        .send(body)
        .is_ok()
}

pub fn status(base: &str) -> Status {
    let agent = agent();
    let mut status = list(&agent, base);
    if let Status::Running { models } = &mut status {
        let pc = fits::pc();
        for model in models.iter_mut().filter(|m| !m.remote).take(MAX_DETAILS) {
            model.learn(details(&agent, base, &model.name), pc);
        }
    }
    status
}

fn list(agent: &ureq::Agent, base: &str) -> Status {
    let mut reply = match agent.get(format!("{base}/api/tags")).call() {
        Ok(reply) => reply,
        Err(ureq::Error::StatusCode(code)) => {
            return Status::Unexpected {
                detail: format!("It answered with error {code}."),
            }
        }
        Err(ureq::Error::Io(_) | ureq::Error::ConnectionFailed | ureq::Error::HostNotFound) => {
            return Status::NotFound
        }
        Err(ureq::Error::Timeout(ureq::Timeout::Connect)) => return Status::NotFound,
        Err(e) => {
            return Status::Unexpected {
                detail: e.to_string(),
            }
        }
    };
    let parsed = reply
        .body_mut()
        .with_config()
        .limit(MAX_REPLY)
        .read_to_string()
        .ok()
        .and_then(|text| serde_json::from_str::<Tags>(&text).ok());
    match parsed {
        Some(tags) => {
            let models: Vec<Model> = tags
                .models
                .into_iter()
                .map(|t| Model {
                    remote: t.remote_host.is_some_and(|h| !h.is_empty())
                        || t.remote_model.is_some_and(|m| !m.is_empty()),
                    name: t.name,
                    size: t.size,
                    tools: None,
                    context: None,
                    vision: None,
                    per_token: None,
                    too_big: false,
                })
                .collect();
            Status::Running { models }
        }
        None => Status::Unexpected {
            detail: "The reply was not a model list.".into(),
        },
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn ollamas_own_address_setting_is_used_only_on_this_pc() {
        for (setting, at) in [
            ("127.0.0.1:11501", Some("http://127.0.0.1:11501")),
            ("http://localhost:8080/", Some("http://127.0.0.1:8080")),
            ("0.0.0.0", Some("http://127.0.0.1:11434")),
            ("0.0.0.0:11434", Some("http://127.0.0.1:11434")),
            ("192.168.1.5:11434", None),
            ("evil.example", None),
            ("https://127.0.0.1:11434", None),
            ("127.0.0.1:99999", None),
        ] {
            assert_eq!(from_setting(setting).as_deref(), at, "{setting}");
        }
    }

    /// Reads a whole request: closing a socket with unread data would reset it.
    pub(crate) fn read_request(socket: &mut std::net::TcpStream) {
        let mut seen = Vec::new();
        let mut part = [0; 4096];
        loop {
            let n = socket.read(&mut part).unwrap_or(0);
            seen.extend_from_slice(&part[..n]);
            let text = String::from_utf8_lossy(&seen).to_lowercase();
            let Some((head, body)) = text.split_once("\r\n\r\n") else {
                if n == 0 {
                    return;
                }
                continue;
            };
            let length = head
                .lines()
                .find_map(|l| l.strip_prefix("content-length:"))
                .and_then(|v| v.trim().parse().ok())
                .unwrap_or(0);
            if n == 0 || body.len() >= length {
                return;
            }
        }
    }

    /// Answers requests in order with the given responses and returns its address.
    pub(crate) fn serve_all(replies: Vec<(&'static str, &'static str, &'static str)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for (status, headers, body) in replies {
                let (mut socket, _) = listener.accept().unwrap();
                read_request(&mut socket);
                let _ = write!(
                    socket,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n{headers}\r\n{body}",
                    body.len()
                );
            }
        });
        address
    }

    fn serve(status: &'static str, headers: &'static str, body: &'static str) -> String {
        serve_all(vec![(status, headers, body)])
    }

    #[test]
    fn lists_models_and_marks_remote_ones() {
        let body = r#"{"models":[{"name":"qwen3:4b","size":2500000000},
            {"name":"big:cloud","size":300,"remote_host":"https://ollama.com:443"}]}"#;
        let show = r#"{"capabilities":["completion","tools"],
            "model_info":{"general.architecture":"qwen3","qwen3.context_length":40960,
            "qwen3.block_count":36,"qwen3.attention.head_count":20,"qwen3.attention.head_count_kv":8,
            "qwen3.attention.key_length":128,"qwen3.attention.value_length":128}}"#;
        let address = serve_all(vec![("200 OK", "", body), ("200 OK", "", show)]);
        let Status::Running { models } = status(&address) else {
            panic!("expected a running server");
        };
        assert_eq!(models[0].name, "qwen3:4b");
        assert!(!models[0].remote);
        assert_eq!(
            (models[0].tools, models[0].context),
            (Some(true), Some(40960))
        );
        assert_eq!(models[0].per_token, Some(147_456));
        assert!(models[1].remote);
        assert_eq!(models[1].tools, None, "remote models are not asked");
    }

    #[test]
    fn lists_models_in_memory() {
        let body = r#"{"models":[{"name":"a:1b","size":10,"size_vram":7},{"size":1}]}"#;
        let got = loaded(&serve("200 OK", "", body));
        let a = Loaded {
            name: "a:1b".into(),
            size: 10,
            gpu: 7,
        };
        assert_eq!(got, [a]);
        assert!(loaded(&serve("500 Oops", "", "")).is_empty());
    }

    #[test]
    fn missing_details_stay_unknown() {
        let body = r#"{"models":[{"name":"odd"}]}"#;
        let address = serve_all(vec![("200 OK", "", body), ("500 Oops", "", "")]);
        let Status::Running { models } = status(&address) else {
            panic!("expected a running server");
        };
        assert_eq!((models[0].tools, models[0].context), (None, None));
    }

    #[test]
    fn nothing_listening_is_not_found() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        drop(listener);
        assert_eq!(status(&address), Status::NotFound);
        assert!(!alive(&address));
        assert!(alive(&serve("200 OK", "", "{}")));
    }

    #[test]
    fn other_servers_are_not_mistaken_for_ollama() {
        for (code, body) in [("200 OK", "<html></html>"), ("404 Not Found", "")] {
            let got = status(&serve(code, "", body));
            assert!(matches!(got, Status::Unexpected { .. }), "{got:?}");
        }
    }

    #[test]
    fn redirects_are_not_followed() {
        let target = TcpListener::bind("127.0.0.1:0").unwrap();
        target.set_nonblocking(true).unwrap();
        let to: &'static str = Box::leak(
            format!("Location: http://{}/\r\n", target.local_addr().unwrap()).into_boxed_str(),
        );
        let got = status(&serve("302 Found", to, ""));
        assert!(matches!(got, Status::Unexpected { .. }), "{got:?}");
        assert!(target.accept().is_err(), "the redirect was followed");
    }
}
