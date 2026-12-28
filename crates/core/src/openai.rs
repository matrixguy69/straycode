//! Talks to services on the internet or on this PC: those that speak the OpenAI
//! chat format, and with `anthropic` and `chatgpt` two formats of their own.
//! Addresses are checked in `providers`; here they are only used.
//!
//! The key goes into headers and nowhere else. Every text a service sends back
//! is cleaned of it before it is shown or saved.

use crate::{
    agent::{
        mend,
        provider::{
            bare, ChatRequest, Delta, Failure, Message, Provider, Reply, Role, Stop, ToolCall,
        },
    },
    anthropic, chatgpt,
    keys::Secret,
    ollama_chat::{error_text, timed_out},
    pace,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read},
    sync::{mpsc, Arc},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use ureq::{http::HeaderMap, tls, RequestBuilder};

type Response = ureq::http::Response<ureq::Body>;

const PATIENCE: Duration = Duration::from_secs(300);
const MAX_LINE: u64 = 8 * 1024 * 1024;
const MAX_ANSWER: usize = 400_000;
/// What a tool call counts at least, so that 200 empty ones are too much.
pub(crate) const PER_CALL: usize = MAX_ANSWER / 200;
const MAX_LIST: u64 = 16 * 1024 * 1024;
const MAX_MODELS: usize = 2_000;

/// A model a service offers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Model {
    pub name: String,
    /// The name for people, when the service has one.
    pub title: Option<String>,
    pub context: Option<u64>,
    /// `None` means the service did not say.
    pub tools: Option<bool>,
    /// True only when every price is zero. `None`: it did not say.
    pub free: Option<bool>,
    /// Dollars for a million tokens, read and written.
    pub price: Option<(f64, f64)>,
    /// Whether it can see pictures. `None`: the service did not say.
    #[serde(default)]
    pub vision: Option<bool>,
}

/// What OpenRouter says about a key. Everything here is reported, not counted.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Account {
    /// Requests to free models today, and how many are allowed.
    pub used: Option<u64>,
    pub limit: Option<u64>,
    /// Dollars the key may still spend, if it has a limit.
    pub credit: Option<f64>,
}

/// What differs from the plain format.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Plain,
    /// Understands wishes about price and data, and knows the use of the day.
    OpenRouter,
    /// Lists its models in a format of its own.
    Cloudflare,
    /// OpenCode Zen. Only its paid models may be used in other apps.
    Zen,
    /// Anthropic's own format, with the person's key.
    Anthropic,
    /// The person's ChatGPT plan, after signing in. Its key is a token that is
    /// renewed every hour.
    ChatGpt,
}

/// An answer while its pieces arrive, in the format of one kind of service.
pub(crate) trait Stream {
    /// Takes the next piece. True: that was the last one.
    fn add(&mut self, part: &Value, on: &mut dyn FnMut(Delta)) -> Result<bool, Failure>;
    fn size(&self) -> usize;
    /// The service said that the answer is complete.
    fn finished(&self) -> bool;
    /// Ends an answer that is far too long. Half-written calls are not used.
    fn cut(&mut self);
    fn done(self: Box<Self>) -> Result<Reply, Failure>;
}

#[derive(Debug, Clone)]
pub struct OpenAi {
    /// What its models are written down under: `id::model`.
    pub id: String,
    pub name: String,
    pub base: String,
    pub secret: Secret,
    /// It runs on this PC.
    pub local: bool,
    pub kind: Kind,
    /// It has free and paid models, and says which is which.
    pub mixed: bool,
    /// The user agreed to models that cost money.
    pub paid: bool,
    /// The user agreed to companies that may train on what they get.
    pub training: bool,
    pub models: Vec<Model>,
    /// Where the token comes from, for a service with a sign-in.
    pub session: Option<chatgpt::Session>,
}

fn number(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str()?.trim().parse().ok())
        .filter(|n| n.is_finite())
}

/// Free only if every price is exactly zero. A negative price means "it varies".
fn pricing(prices: &Value) -> (Option<bool>, Option<(f64, f64)>) {
    let Some(all) = prices.as_object().filter(|p| !p.is_empty()) else {
        return (None, None);
    };
    let free = ["prompt", "completion"]
        .iter()
        .all(|k| all.contains_key(*k))
        && all.values().all(|v| number(v) == Some(0.0));
    let price = |key: &str| number(&prices[key]).filter(|n| *n >= 0.0);
    let per_million = |n: f64| n * 1_000_000.0;
    let both = price("prompt").zip(price("completion"));
    (
        Some(free),
        both.map(|(read, write)| (per_million(read), per_million(write))),
    )
}

fn read_models(reply: &Value) -> Option<Vec<Model>> {
    // Most send {"data": [...]}, a few only the list.
    let all = reply["data"].as_array().or_else(|| reply.as_array())?;
    let usable = |s: &&str| !s.is_empty() && s.len() <= 200 && !s.chars().any(char::is_control);
    Some(
        all.iter()
            .filter_map(|m| {
                let name = m["id"].as_str().filter(usable)?;
                let no_text = |key: &str| {
                    m[key].as_array().is_some_and(|all| {
                        !all.is_empty() && !all.iter().any(|o| o == "text" || o == "chat")
                    })
                };
                // Models that draw or speak are of no use to an agent.
                if no_text("output_modalities")
                    || m["architecture"]["output_modalities"]
                        .as_array()
                        .is_some_and(|all| !all.is_empty() && !all.iter().any(|o| o == "text"))
                {
                    return None;
                }
                let (free, price) = match m["pricing"].is_object() {
                    true => pricing(&m["pricing"]),
                    // Requesty names its prices one by one.
                    false => pricing(&match (&m["input_price"], &m["output_price"]) {
                        (Value::Null, _) | (_, Value::Null) => Value::Null,
                        (read, write) => json!({ "prompt": read, "completion": write }),
                    }),
                };
                // Some give the price for a million tokens, not for one. A price
                // that cannot be right is not shown.
                let price = price.filter(|(read, write)| read.max(*write) <= 1_500.0);
                let says = |keys: [&str; 2]| keys.iter().find_map(|k| m[*k].as_bool());
                Some(Model {
                    name: name.to_string(),
                    title: m["name"]
                        .as_str()
                        .filter(usable)
                        .filter(|t| *t != name)
                        .map(String::from),
                    context: [
                        "context_length",
                        "context_window",
                        "max_model_len",
                        "context_size",
                    ]
                    .iter()
                    .find_map(|k| m[*k].as_u64()),
                    tools: m["supported_parameters"]
                        .as_array()
                        .map(|all| all.iter().any(|p| p == "tools"))
                        .or_else(|| says(["supports_tool_calling", "supports_tools"])),
                    vision: m["architecture"]["input_modalities"]
                        .as_array()
                        .or_else(|| m["input_modalities"].as_array())
                        .map(|all| all.iter().any(|p| p == "image"))
                        .or_else(|| says(["supports_vision", "supports_image_input"])),
                    free,
                    price,
                })
            })
            .take(MAX_MODELS)
            .collect(),
    )
}

/// OpenCode's list says what each model costs, for a million tokens. Its free
/// models may only be used in OpenCode itself, so they are never shown here, and
/// neither is one whose price is missing.
fn read_zen(reply: &Value) -> Option<Vec<Model>> {
    let mut models = read_models(reply)?;
    let all = reply["data"].as_array()?;
    models.retain_mut(|model| {
        let Some(m) = all.iter().find(|m| m["id"] == model.name.as_str()) else {
            return false;
        };
        let cost = &m["cost"]["text"];
        let price = |side: &str| number(&cost[side]["price"]).filter(|n| *n > 0.0 && *n <= 1_500.0);
        let Some(both) = price("input").zip(price("output")) else {
            return false;
        };
        if m["type"] != "chat" || model.name.ends_with("-free") {
            return false;
        }
        model.free = Some(false);
        model.price = Some(both);
        model.context = m["limit"]["context"].as_u64().or(model.context);
        model.tools = m["capabilities"]["tools"]["supported"].as_bool();
        model.vision = m["modalities"]["input"].as_array().map(|all| {
            all.iter()
                .filter_map(Value::as_str)
                .any(|kind| kind.starts_with("image"))
        });
        true
    });
    Some(models)
}

fn now() -> Duration {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
}

/// Cloudflare's own list. Only models that can use tools are of use here.
fn read_cloudflare(reply: &Value) -> Option<Vec<Model>> {
    let all: Vec<Model> = reply["result"]
        .as_array()?
        .iter()
        .filter_map(|m| {
            let property = |id: &str| {
                let all = m["properties"].as_array()?;
                let found = all.iter().find(|p| p["property_id"] == id)?;
                Some(&found["value"])
            };
            let name = m["name"].as_str().filter(|n| n.starts_with("@cf/"))?;
            Some(Model {
                name: name.to_string(),
                title: None,
                context: property("context_window")
                    .and_then(number)
                    .map(|n| n as u64),
                tools: property("function_calling")
                    .map(|v| v == "true" || v.as_bool() == Some(true)),
                vision: None,
                free: None,
                price: property("price").and_then(|all| {
                    let part = |unit: &str| {
                        all.as_array()?
                            .iter()
                            .find(|p| p["unit"].as_str().is_some_and(|u| u.contains(unit)))
                            .and_then(|p| number(&p["price"]))
                    };
                    part("input").zip(part("output"))
                }),
            })
        })
        .take(MAX_MODELS)
        .collect();
    let able = |m: &Model| m.tools == Some(true);
    // If none says so, the format has changed, and guessing would hide everything.
    Some(if all.iter().any(able) {
        all.into_iter().filter(able).collect()
    } else {
        all
    })
}

/// How long the service wants us to wait, in seconds.
fn wait(headers: &HeaderMap) -> Option<u64> {
    let read = |name: &str| headers.get(name)?.to_str().ok()?.trim().parse::<f64>().ok();
    let reset = || {
        // Milliseconds since 1970. Anything else is not understood.
        let at = read("x-ratelimit-reset").filter(|at| *at > 1e12)?;
        Some((at / 1000.0 - now().as_secs_f64()).max(0.0))
    };
    read("retry-after")
        .filter(|s| *s >= 0.0)
        .or_else(reset)
        .map(|s| s.ceil() as u64)
        .filter(|s| *s < 40 * 24 * 3600)
}

pub(crate) fn short(text: &str) -> String {
    text.chars().take(300).collect()
}

pub(crate) fn classify(status: u16, detail: &str, wait: Option<u64>) -> Failure {
    let text = detail.to_lowercase();
    let has = |all: &[&str]| all.iter().any(|w| text.contains(w));
    let short = || short(detail);
    if status == 401 || has(&["authentication failed", "authentication error"]) {
        Failure::BadKey
    } else if status == 429 && has(&["daily free", "per-day", "per day"]) {
        // Cloudflare renews at midnight UTC and says so only in its documentation.
        let midnight = || 86_400 - now().as_secs() % 86_400;
        let wait = wait.or_else(|| text.contains("neurons").then(midnight));
        Failure::UsedUp { wait }
    } else if status == 402 {
        Failure::NoCredit
    } else if status == 429 {
        Failure::Busy { wait }
    } else if has(&[
        "support tool",
        "supports tool",
        "tools are not supported",
        "tool use is not",
    ]) {
        Failure::NoTools
    } else if has(&[
        "data policy",
        "no endpoints",
        "no allowed providers",
        "routing requirements",
    ]) {
        Failure::NoRoute(short())
    } else if status == 413
        || has(&[
            "context_length",
            "context length",
            "maximum context",
            "context window",
        ])
    {
        Failure::ContextTooLong
    } else if status == 403 {
        Failure::Refused(short())
    } else if status == 404 {
        Failure::ModelMissing
    } else if status == 503 && wait.is_some() {
        Failure::Busy { wait }
    } else if has(&["tool call", "function arguments", "tool arguments"]) {
        Failure::BadAnswer(short())
    } else if status == 408 || status >= 500 {
        Failure::Down(short())
    } else {
        Failure::Other(short())
    }
}

/// Each call needs a number its result refers to. Our own history has none, so
/// they are given out here: results always follow their calls in order.
fn messages(all: &[Message]) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    let mut open: std::collections::VecDeque<String> = Default::default();
    let close = |out: &mut Vec<Value>, open: &mut std::collections::VecDeque<String>| {
        for id in open.drain(..) {
            out.push(json!({ "role": "tool", "tool_call_id": id, "content": "No result." }));
        }
    };
    for (n, m) in all.iter().enumerate() {
        if m.role != Role::Tool {
            close(&mut out, &mut open);
        }
        match m.role {
            Role::Tool => match open.pop_front() {
                Some(id) => out.push(json!({
                    "role": "tool", "tool_call_id": id, "content": m.content
                })),
                None => out.push(json!({ "role": "user", "content": m.content })),
            },
            Role::Assistant if !m.calls.is_empty() => {
                let calls: Vec<Value> = m
                    .calls
                    .iter()
                    .enumerate()
                    .map(|(i, c)| {
                        let id = format!("call_{n}_{i}");
                        open.push_back(id.clone());
                        json!({
                            "id": id,
                            "type": "function",
                            "function": { "name": c.name, "arguments": c.args.to_string() },
                        })
                    })
                    .collect();
                let content = (!m.content.is_empty()).then_some(&m.content);
                out.push(json!({ "role": "assistant", "content": content, "tool_calls": calls }));
            }
            _ if !m.images.is_empty() => {
                let mut parts = vec![json!({ "type": "text", "text": m.content })];
                parts.extend(m.images.iter().map(|i| {
                    json!({ "type": "image_url", "image_url": { "url": format!("data:{};base64,{}", i.mime, i.base64) } })
                }));
                out.push(json!({ "role": m.role, "content": parts }));
            }
            _ => out.push(json!({ "role": m.role, "content": m.content })),
        }
    }
    close(&mut out, &mut open);
    out
}

/// A call while its pieces arrive.
#[derive(Default)]
struct Piece {
    index: Option<u64>,
    id: Option<String>,
    name: String,
    args: String,
}

#[derive(Default)]
struct Answer {
    reply: Reply,
    pieces: Vec<Piece>,
    finish: Option<String>,
}

impl Stream for Answer {
    fn add(&mut self, part: &Value, on: &mut dyn FnMut(Delta)) -> Result<bool, Failure> {
        if !part["error"].is_null() {
            let code = part["error"]["code"].as_u64().unwrap_or(500) as u16;
            return Err(classify(code, &error_text(&part.to_string()), None));
        }
        if let Some(usage) = part["usage"].as_object() {
            let count = |key: &str| usage.get(key).and_then(Value::as_u64);
            self.reply.tokens_read = count("prompt_tokens").or(self.reply.tokens_read);
            self.reply.tokens_written = count("completion_tokens").or(self.reply.tokens_written);
        }
        let choice = &part["choices"][0];
        let delta = &choice["delta"];
        let thought = delta["reasoning"]
            .as_str()
            .or(delta["reasoning_content"].as_str());
        if let Some(text) = thought.filter(|t| !t.is_empty()) {
            self.reply.thinking.push_str(text);
            on(Delta::Thinking(text.into()));
        }
        if let Some(text) = delta["content"].as_str().filter(|t| !t.is_empty()) {
            self.reply.text.push_str(text);
            on(Delta::Text(text.into()));
        }
        for call in delta["tool_calls"].as_array().into_iter().flatten() {
            let index = call["index"].as_u64();
            let id = call["id"].as_str().filter(|s| !s.is_empty());
            let name = call["function"]["name"].as_str().unwrap_or("");
            // Pieces of one call share an index. Services that leave it out send
            // an id or a name only with the first piece.
            let known = match (index, id) {
                (Some(_), _) => self.pieces.iter().rposition(|p| p.index == index),
                (None, Some(_)) => self.pieces.iter().rposition(|p| p.id.as_deref() == id),
                (None, None) if name.is_empty() => self.pieces.len().checked_sub(1),
                (None, None) => None,
            };
            let at = known.unwrap_or_else(|| {
                self.pieces.push(Piece {
                    index,
                    id: id.map(String::from),
                    ..Piece::default()
                });
                self.pieces.len() - 1
            });
            let piece = &mut self.pieces[at];
            if piece.name.is_empty() {
                piece.name = name.into();
            }
            match &call["function"]["arguments"] {
                Value::String(s) => piece.args.push_str(s),
                Value::Null => {}
                whole => piece.args = whole.to_string(),
            }
        }
        if let Some(why) = choice["finish_reason"].as_str() {
            self.finish = Some(why.into());
        }
        Ok(false)
    }

    fn size(&self) -> usize {
        let calls: usize = self
            .pieces
            .iter()
            .map(|p| PER_CALL + p.name.len() + p.args.len())
            .sum();
        self.reply.text.len() + self.reply.thinking.len() + calls
    }

    fn finished(&self) -> bool {
        self.finish.is_some()
    }

    fn cut(&mut self) {
        self.pieces.clear();
        self.finish = Some("length".into());
    }

    fn done(mut self: Box<Self>) -> Result<Reply, Failure> {
        self.reply.cut_off = self.finish.as_deref() == Some("length");
        for piece in self.pieces {
            let args = match piece.args.trim() {
                "" => json!({}),
                text => mend::json(text)
                    .ok_or_else(|| Failure::BadAnswer("broken tool arguments".into()))?,
            };
            self.reply.calls.push(ToolCall {
                name: piece.name,
                args,
            });
        }
        Ok(self.reply)
    }
}

impl OpenAi {
    fn agent(&self, whole: Option<Duration>) -> ureq::Agent {
        let mut config = ureq::Agent::config_builder()
            .timeout_connect(Some(Duration::from_secs(if self.local { 2 } else { 15 })))
            .timeout_global(whole)
            .timeout_per_read(Some(PATIENCE))
            .max_redirects(0)
            .max_redirects_will_error(true)
            .http_status_as_error(false)
            // Windows decides which certificates are trusted.
            .tls_config(
                tls::TlsConfig::builder()
                    .provider(tls::TlsProvider::NativeTls)
                    .root_certs(tls::RootCerts::PlatformVerifier)
                    .build(),
            );
        if self.local {
            config = config.proxy(None);
        }
        config.build().into()
    }

    /// Puts the key where this service expects it, and nowhere else.
    fn sign<B>(&self, mut request: RequestBuilder<B>, key: &str) -> RequestBuilder<B> {
        match self.kind {
            Kind::Anthropic => {
                return request
                    .header("x-api-key", key)
                    .header("anthropic-version", anthropic::VERSION)
            }
            // What is kept beside this token is not for the service's API.
            Kind::ChatGpt => return request.header("Authorization", format!("Bearer {key}")),
            _ => {}
        }
        if !key.is_empty() {
            request = request.header("Authorization", format!("Bearer {key}"));
        }
        for (name, value) in &self.secret.headers {
            request = request.header(name, value);
        }
        request
    }

    /// Asks with a key that is good now. A token that is turned down is renewed
    /// once; nothing was done with the first question then.
    fn send(
        &self,
        ask: &dyn Fn(&str) -> Result<Response, ureq::Error>,
        stop: Option<&Stop>,
    ) -> Result<Response, Failure> {
        let Some(session) = &self.session else {
            return ask(&self.secret.key).map_err(|e| self.unreachable(e));
        };
        let mut refused: Option<String> = None;
        loop {
            let key = session.token(refused.as_deref())?;
            if stop.is_some_and(Stop::is_set) {
                return Err(Failure::Stopped);
            }
            let answer = ask(&key).map_err(|e| self.unreachable(e))?;
            if answer.status() != 401 || refused.is_some() {
                return Ok(answer);
            }
            refused = Some(key);
        }
    }

    /// Takes keys and tokens out of a text that will be shown or saved.
    fn hide(&self, text: &str) -> String {
        let text = self.secret.hide(text);
        match &self.session {
            Some(session) => session.hide(&text),
            None => text,
        }
    }

    /// The same in every text of an answer, before anything is cut short: half
    /// a key would not be recognised any more.
    fn hidden(&self, value: Value) -> Value {
        match value {
            Value::String(t) => Value::String(self.hide(&t)),
            Value::Array(all) => all.into_iter().map(|v| self.hidden(v)).collect(),
            Value::Object(all) => all.into_iter().map(|(k, v)| (k, self.hidden(v))).collect(),
            other => other,
        }
    }

    fn clean(&self, failure: Failure) -> Failure {
        match failure {
            Failure::NoRoute(t) => Failure::NoRoute(self.hide(&t)),
            Failure::Refused(t) => Failure::Refused(self.hide(&t)),
            Failure::Down(t) => Failure::Down(self.hide(&t)),
            Failure::BadAnswer(t) => Failure::BadAnswer(self.hide(&t)),
            Failure::Other(t) => Failure::Other(self.hide(&t)),
            other => other,
        }
    }

    /// Where questions go.
    fn door(&self) -> String {
        let path = match self.kind {
            Kind::Anthropic => "messages",
            Kind::ChatGpt => "responses",
            _ => "chat/completions",
        };
        format!("{}/{path}", self.base)
    }

    fn unreachable(&self, e: ureq::Error) -> Failure {
        let gone = if self.local {
            Failure::NotRunning
        } else {
            Failure::Unreachable
        };
        match e {
            ureq::Error::ConnectionFailed | ureq::Error::HostNotFound => gone,
            ureq::Error::Timeout(ureq::Timeout::Connect | ureq::Timeout::Resolve) => gone,
            ureq::Error::Timeout(_) => Failure::Silent,
            ureq::Error::Io(e) if e.kind() == std::io::ErrorKind::ConnectionRefused => gone,
            ureq::Error::Io(_) => Failure::Interrupted,
            e => Failure::Other(self.hide(&e.to_string())),
        }
    }

    fn refused(&self, answer: &mut Response) -> Failure {
        let status = answer.status().as_u16();
        let wait = wait(answer.headers());
        let text = answer
            .body_mut()
            .with_config()
            .limit(64 * 1024)
            .read_to_string()
            .unwrap_or_default();
        if status == 429 && text.contains("PROMOTION_MODEL_LIMIT_REACHED") {
            // Kilo's free allowance for one internet connection.
            return Failure::UsedUp { wait };
        }
        if matches!(self.kind, Kind::Anthropic | Kind::ChatGpt) {
            let body = self.hidden(serde_json::from_str(&text).unwrap_or(Value::Null));
            return self.clean(match self.kind {
                Kind::Anthropic => anthropic::failure(status, &body, wait),
                _ => chatgpt::failure(status, &body, wait),
            });
        }
        // A web page instead of an answer says nothing to the user.
        let text = match error_text(&text) {
            page if page.starts_with('<') => format!("error {status}"),
            text => self.hide(&text),
        };
        classify(status, &text, wait)
    }

    fn get(&self, path: &str) -> Result<Value, Failure> {
        self.get_at(&format!("{}{path}", self.base))
    }

    fn get_at(&self, address: &str) -> Result<Value, Failure> {
        let agent = self.agent(Some(Duration::from_secs(30)));
        let mut answer = self.send(&|key| self.sign(agent.get(address), key).call(), None)?;
        if answer.status() != 200 {
            return Err(self.refused(&mut answer));
        }
        let text = answer
            .body_mut()
            .with_config()
            .limit(MAX_LIST)
            .read_to_string()
            .map_err(|_| Failure::Interrupted)?;
        serde_json::from_str(&text)
            .map_err(|_| Failure::Other("the answer was not in the expected format".into()))
    }

    /// Asks which models there are. Sends nothing about the user's work.
    pub fn list(&self) -> Result<Vec<Model>, Failure> {
        let no_list = || Failure::Other("it did not send a list of models".into());
        match self.kind {
            Kind::Anthropic => {
                let mut all: Vec<Model> = Vec::new();
                let mut from = String::new();
                // More pages than it can have means that something is wrong.
                for _ in 0..20 {
                    let page = self.get(&format!("/models?limit=1000{from}"))?;
                    let (models, next) = anthropic::read_models(&page).ok_or_else(no_list)?;
                    all.extend(models);
                    match next {
                        Some(id) if all.len() < MAX_MODELS => from = format!("&after_id={id}"),
                        _ => break,
                    }
                }
                all.truncate(MAX_MODELS);
                return Ok(all);
            }
            Kind::ChatGpt => {
                return chatgpt::read_models(&self.get("/models")?).ok_or_else(no_list)
            }
            Kind::Zen => {
                // One list for all the formats it speaks.
                let host = self.base.find("://").map_or(0, |at| at + 3);
                let end = self.base[host..].find('/').map(|at| host + at);
                let origin = &self.base[..end.unwrap_or(self.base.len())];
                let list = self.get_at(&format!("{origin}/inference/v1/models"))?;
                return read_zen(&list).ok_or_else(no_list);
            }
            _ => {}
        }
        if self.kind == Kind::Cloudflare {
            let base = self.base.trim_end_matches("/v1");
            let path = "models/search?task=Text%20Generation&per_page=200";
            return read_cloudflare(&self.get_at(&format!("{base}/{path}"))?)
                .ok_or_else(|| Failure::Other("it did not send a list of models".into()));
        }
        let path = if self.kind == Kind::OpenRouter {
            "/models?supported_parameters=tools"
        } else {
            "/models"
        };
        read_models(&self.get(path)?)
            .ok_or_else(|| Failure::Other("it did not send a list of models".into()))
    }

    /// OpenRouter only. Also tells whether the key is good, which its public
    /// list of models does not.
    pub fn account(&self) -> Result<Account, Failure> {
        let reply = self.get("/key")?;
        let data = &reply["data"];
        if !data.is_object() {
            return Err(Failure::Other("it did not describe the key".into()));
        }
        let free = &data["free_model_daily_requests"];
        Ok(Account {
            used: free["used"].as_u64(),
            limit: free["limit"].as_u64(),
            credit: number(&data["limit_remaining"]),
        })
    }

    /// Whether the key is accepted, asked with an empty question: it names no
    /// model, so nothing runs and nothing is charged. Doubt counts as yes.
    pub fn key_works(&self) -> Result<(), Failure> {
        let request = self
            .agent(Some(Duration::from_secs(20)))
            .post(format!("{}/chat/completions", self.base));
        let Ok(mut answer) = self
            .sign(request, &self.secret.key)
            .content_type("application/json")
            .send(r#"{"messages":[],"model":""}"#)
        else {
            return Ok(());
        };
        let status = answer.status().as_u16();
        let text = answer
            .body_mut()
            .with_config()
            .limit(64 * 1024)
            .read_to_string()
            .unwrap_or_default()
            .to_lowercase();
        let about_the_key = ["api key", "api_key", "token", "authenticat", "authoriz"]
            .iter()
            .any(|w| text.contains(w));
        if status == 401 || (status == 403 && about_the_key) {
            return Err(Failure::BadKey);
        }
        Ok(())
    }

    /// One tiny question, for services that have no list of models.
    pub fn try_out(&self, model: &str) -> Result<(), Failure> {
        let body = json!({
            "model": model,
            "messages": [{ "role": "user", "content": "Say OK." }],
        });
        let request = self
            .agent(Some(Duration::from_secs(90)))
            .post(format!("{}/chat/completions", self.base));
        let mut answer = self
            .sign(request, &self.secret.key)
            .content_type("application/json")
            .send(body.to_string())
            .map_err(|e| self.unreachable(e))?;
        if answer.status() != 200 {
            return Err(self.refused(&mut answer));
        }
        Ok(())
    }

    fn find(&self, model: &str) -> Option<&Model> {
        self.models.iter().find(|m| m.name == bare(model))
    }

    fn body(&self, request: &ChatRequest, plain: bool) -> Value {
        match self.kind {
            Kind::Anthropic => return anthropic::body(request, plain),
            Kind::ChatGpt => return chatgpt::body(request, plain),
            _ => {}
        }
        let mut out = json!({
            "model": bare(request.model),
            "messages": messages(request.messages),
            "stream": true,
        });
        if !plain {
            out["temperature"] = json!(request.temperature);
            out["stream_options"] = json!({ "include_usage": true });
        }
        if !request.tools.is_empty() {
            out["tools"] = request
                .tools
                .iter()
                .map(|t| json!({ "type": "function", "function": t }))
                .collect();
        }
        if self.kind == Kind::OpenRouter {
            let collection = if self.training { "allow" } else { "deny" };
            let mut rules = json!({ "data_collection": collection });
            // Checked again by OpenRouter itself, in case a price changed.
            let free = self
                .find(request.model)
                .is_some_and(|m| m.free == Some(true));
            if free || !self.paid {
                rules["max_price"] = json!({ "prompt": 0, "completion": 0, "request": 0 });
            }
            out["provider"] = rules;
            if let Some(think) = request.think {
                out["reasoning"] = json!({ "enabled": think });
            } else if request.brief {
                // Not switched off: some models refuse that.
                out["reasoning"] = json!({ "effort": "low" });
            }
        }
        out
    }

    /// The limit per minute for this model, if the service publishes one.
    fn per_minute(&self, model: &str) -> Option<u32> {
        let name = bare(model);
        let free = name.ends_with(":free")
            || self
                .models
                .iter()
                .any(|m| m.name == name && m.free == Some(true));
        pace::limit(&self.id, free)
    }

    /// Waits until one more request fits into the limit per minute, and says
    /// why while it does. False if Stop came first.
    fn pace(&self, model: &str, on: &mut dyn FnMut(Delta), stop: &Stop) -> bool {
        let Some(most) = self.per_minute(model) else {
            return true;
        };
        let mut waited = false;
        let went = pace::take(&self.id, most, stop, |left| {
            waited = true;
            on(Delta::Waiting {
                ms: left.as_millis() as u64,
                why: format!("{} allows {most} requests a minute", self.name),
            });
        });
        if waited {
            on(Delta::Waiting {
                ms: 0,
                why: String::new(),
            });
        }
        went
    }

    /// Reads on a thread of its own, so Stop works at once. Closing our side is
    /// not enough: a waiting read only wakes up when the service hangs up too.
    fn read_aside(
        &self,
        body: Value,
        on: &mut dyn FnMut(Delta),
        stop: &Stop,
    ) -> Result<Reply, Failure> {
        enum Event {
            Piece(Delta),
            End(Result<Reply, Failure>),
        }
        let agent = self.agent(None);
        let closer = agent.clone();
        let ended = Arc::new(Stop::default());
        let (tell, told) = mpsc::channel();
        let (service, over) = (self.clone(), ended.clone());
        std::thread::spawn(move || {
            let mut piece = |d| {
                let _ = tell.send(Event::Piece(d));
            };
            let end = service.read(&agent, body, &mut piece, &over);
            let _ = tell.send(Event::End(end));
        });
        loop {
            match told.recv_timeout(Duration::from_millis(40)) {
                _ if stop.is_set() => {
                    ended.stop();
                    closer.shutdown();
                    return Err(Failure::Stopped);
                }
                Ok(Event::Piece(d)) => on(d),
                Ok(Event::End(end)) => return end,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return Err(Failure::Interrupted),
            }
        }
    }

    fn read(
        &self,
        agent: &ureq::Agent,
        body: Value,
        on: &mut dyn FnMut(Delta),
        stop: &Stop,
    ) -> Result<Reply, Failure> {
        let body = body.to_string();
        let mut answer = self.send(
            &|key| {
                self.sign(agent.post(self.door()), key)
                    .content_type("application/json")
                    .send(&body)
            },
            Some(stop),
        )?;
        if answer.status() != 200 {
            return Err(self.refused(&mut answer));
        }
        let mut lines = BufReader::new(answer.body_mut().as_reader());
        let mut so_far: Box<dyn Stream> = match self.kind {
            Kind::Anthropic => Box::<anthropic::Answer>::default(),
            Kind::ChatGpt => Box::<chatgpt::Answer>::default(),
            _ => Box::<Answer>::default(),
        };
        let mut line = Vec::new();
        loop {
            if stop.is_set() {
                return Err(Failure::Stopped);
            }
            line.clear();
            let n = match (&mut lines).take(MAX_LINE).read_until(b'\n', &mut line) {
                Ok(n) => n,
                Err(e) if timed_out(&e) => return Err(Failure::Silent),
                Err(_) => return Err(Failure::Interrupted),
            };
            if n == 0 {
                // Some services hang up without the last word.
                return if so_far.finished() {
                    so_far.done().map_err(|f| self.clean(f))
                } else {
                    Err(Failure::Interrupted)
                };
            }
            // Other lines are comments that keep the connection open.
            let Some(data) = line.strip_prefix(b"data:") else {
                continue;
            };
            let data = data.trim_ascii();
            if data == b"[DONE]" {
                return so_far.done().map_err(|f| self.clean(f));
            }
            let Ok(mut part) = serde_json::from_slice::<Value>(data) else {
                return Err(Failure::Interrupted);
            };
            let trouble = part["type"] == "error" || part["type"] == "response.failed";
            if trouble || !part["error"].is_null() {
                part = self.hidden(part);
            }
            let ended = so_far.add(&part, on).map_err(|f| self.clean(f))?;
            if so_far.size() > MAX_ANSWER {
                // A model that cannot stop.
                so_far.cut();
                return so_far.done();
            }
            if ended {
                return so_far.done().map_err(|f| self.clean(f));
            }
        }
    }
}

impl Provider for OpenAi {
    fn name(&self) -> &str {
        &self.name
    }

    fn wait(&self, model: &str) -> Duration {
        self.per_minute(model)
            .map_or(Duration::ZERO, |most| pace::wait(&self.id, most))
    }

    fn local(&self) -> bool {
        self.local
    }

    fn price(&self, model: &str) -> Option<(f64, f64)> {
        self.find(model)?.price
    }

    fn check(&self, model: &str) -> Result<Option<u64>, Failure> {
        let found = self.find(model).ok_or(Failure::ModelMissing)?;
        if found.tools == Some(false) {
            return Err(Failure::NoTools);
        }
        if (self.mixed || self.kind == Kind::OpenRouter) && found.free != Some(true) && !self.paid {
            return Err(Failure::Costs);
        }
        Ok(found.context)
    }

    fn chat(
        &self,
        request: &ChatRequest,
        on: &mut dyn FnMut(Delta),
        stop: &Stop,
    ) -> Result<Reply, Failure> {
        let mut plain = false;
        loop {
            if !self.pace(request.model, on, stop) {
                return Err(Failure::Stopped);
            }
            match self.read_aside(self.body(request, plain), on, stop) {
                // Some services refuse these wishes. They are not needed.
                Err(Failure::Other(why))
                    if !plain
                        && ["temperature", "stream_options", "effort"]
                            .iter()
                            .any(|w| why.contains(w)) =>
                {
                    plain = true;
                }
                other => return other,
            }
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    #[test]
    fn pictures_go_as_parts_of_the_message() {
        let mut m = Message::new(Role::User, "look");
        m.images = vec![crate::pictures::Image {
            mime: "image/png",
            base64: "AAAA".into(),
        }];
        let out = messages(&[m]);
        assert_eq!(
            out[0]["content"],
            json!([
                { "type": "text", "text": "look" },
                { "type": "image_url", "image_url": { "url": "data:image/png;base64,AAAA" } }
            ])
        );
    }

    use super::*;
    use crate::agent::tools;
    use std::{io::Write, net::TcpListener};

    /// Answers requests in order and hands over what was asked, word for word.
    pub(crate) fn serve(replies: Vec<(&'static str, String)>) -> (String, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/v1", listener.local_addr().unwrap());
        let (tell, told) = mpsc::channel();
        std::thread::spawn(move || {
            for (head, body) in replies {
                let (mut socket, _) = listener.accept().unwrap();
                let mut seen = Vec::new();
                let mut part = [0; 4096];
                let text = loop {
                    let n = socket.read(&mut part).unwrap_or(0);
                    seen.extend_from_slice(&part[..n]);
                    let text = String::from_utf8_lossy(&seen).into_owned();
                    let whole = text.split_once("\r\n\r\n").is_some_and(|(head, body)| {
                        let length = head
                            .to_lowercase()
                            .lines()
                            .find_map(|l| l.strip_prefix("content-length:")?.trim().parse().ok())
                            .unwrap_or(0);
                        body.len() >= length
                    });
                    if n == 0 || whole {
                        break text;
                    }
                };
                let _ = tell.send(text);
                let _ = write!(
                    socket,
                    "HTTP/1.1 {head}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (address, told)
    }

    const KEY: &str = "sk-test-hunter2";

    pub(crate) fn service(base: &str) -> OpenAi {
        OpenAi {
            id: "own-1".into(),
            name: "Testbox".into(),
            base: base.into(),
            secret: Secret {
                key: KEY.into(),
                headers: vec![("X-Team".into(), "red-team".into())],
            },
            local: true,
            kind: Kind::Plain,
            mixed: false,
            paid: false,
            training: false,
            models: Vec::new(),
            session: None,
        }
    }

    #[test]
    fn free_models_of_openrouter_keep_to_its_limit_per_minute() {
        let mut s = service("http://127.0.0.1:9/v1");
        assert_eq!(
            s.per_minute("own-1::maker/m:free"),
            None,
            "no published limit"
        );
        s.id = "openrouter".into();
        s.models = vec![Model {
            name: "maker/zero".into(),
            title: None,
            context: None,
            tools: Some(true),
            free: Some(true),
            price: Some((0.0, 0.0)),
            vision: None,
        }];
        assert_eq!(s.per_minute("openrouter::maker/m:free"), Some(20));
        assert_eq!(s.per_minute("openrouter::maker/zero"), Some(20));
        assert_eq!(s.per_minute("openrouter::maker/paid"), None);
        s.id = "cloudflare".into();
        assert_eq!(s.per_minute("cloudflare::@cf/meta/llama"), Some(300));
    }

    fn ask(s: &OpenAi, messages: &[Message], on: &mut dyn FnMut(Delta)) -> Result<Reply, Failure> {
        let request = ChatRequest {
            model: "own-1::maker/m:free",
            messages,
            tools: &tools::specs(),
            context: 8192,
            think: Some(true),
            brief: false,
            temperature: 0.1,
            keep_minutes: 5,
        };
        s.chat(&request, on, &Stop::default())
    }

    fn one(head: &'static str, body: &str) -> Result<Reply, Failure> {
        let (address, _told) = serve(vec![(head, body.to_string())]);
        ask(
            &service(&address),
            &[Message::new(Role::User, "hi")],
            &mut |_| {},
        )
    }

    fn sse(parts: &[Value]) -> String {
        let lines: String = parts.iter().map(|p| format!("data: {p}\n\n")).collect();
        format!(": OPENROUTER PROCESSING\n\n{lines}data: [DONE]\n\n")
    }

    fn delta(delta: Value) -> Value {
        json!({ "choices": [{ "delta": delta, "finish_reason": null }] })
    }

    #[test]
    fn puts_a_streamed_answer_together() {
        let body = sse(&[
            delta(json!({ "role": "assistant", "content": "", "reasoning": "hm" })),
            delta(json!({ "content": "Hel" })),
            delta(json!({ "content": "lo" })),
            delta(
                json!({ "tool_calls": [{ "index": 0, "id": "a", "function": { "name": "read_file", "arguments": "" } }] }),
            ),
            delta(
                json!({ "tool_calls": [{ "index": 0, "function": { "arguments": "{\"path\"" } }] }),
            ),
            delta(
                json!({ "tool_calls": [{ "index": 1, "id": "b", "function": { "name": "list_files", "arguments": "" } }] }),
            ),
            delta(
                json!({ "tool_calls": [{ "index": 0, "function": { "arguments": ":\"a\"}" } }] }),
            ),
            json!({ "choices": [{ "delta": {}, "finish_reason": "tool_calls" }] }),
            json!({ "choices": [], "usage": { "prompt_tokens": 12, "completion_tokens": 3 } }),
        ]);
        let (address, told) = serve(vec![("200 OK", body)]);
        let mut seen = Vec::new();
        let user = [Message::new(Role::User, "hi")];
        let reply = ask(&service(&address), &user, &mut |d| seen.push(d)).unwrap();
        assert_eq!(
            (reply.text.as_str(), reply.thinking.as_str()),
            ("Hello", "hm")
        );
        assert_eq!((reply.calls.len(), seen.len()), (2, 3));
        assert_eq!(reply.calls[0].args, json!({ "path": "a" }));
        assert_eq!(reply.calls[1].args, json!({}));
        assert_eq!(
            (reply.tokens_read, reply.tokens_written),
            (Some(12), Some(3))
        );
        let asked = told.recv().unwrap();
        assert!(asked.starts_with("POST /v1/chat/completions "));
        let (head, body) = asked.split_once("\r\n\r\n").unwrap();
        let head = head.to_lowercase();
        assert!(head.contains(&format!("authorization: bearer {KEY}")));
        assert!(head.contains("x-team: red-team"));
        assert!(!body.contains(KEY), "the key is only in the headers");
        let body: Value = serde_json::from_str(body).unwrap();
        assert_eq!(body["model"], "maker/m:free");
        assert!(body.get("provider").is_none() && body.get("reasoning").is_none());
    }

    #[test]
    fn services_without_an_index_work_too() {
        let body = sse(&[
            delta(
                json!({ "tool_calls": [{ "id": "a", "function": { "name": "x", "arguments": "{\"n\"" } }] }),
            ),
            delta(json!({ "tool_calls": [{ "function": { "arguments": ":1}" } }] })),
            delta(
                json!({ "tool_calls": [{ "id": "b", "function": { "name": "y", "arguments": { "n": 2 } } }] }),
            ),
        ]);
        let calls = one("200 OK", &body).unwrap().calls;
        assert_eq!(calls[0].args, json!({ "n": 1 }));
        assert_eq!(calls[1].args, json!({ "n": 2 }));
    }

    #[test]
    fn every_call_gets_exactly_one_result() {
        let call = |name: &str| ToolCall {
            name: name.into(),
            args: json!({ "a": 1 }),
        };
        let mut asks = Message::new(Role::Assistant, "");
        asks.calls = vec![call("x"), call("y")];
        let out = messages(&[
            Message::new(Role::System, "s"),
            asks.clone(),
            Message::new(Role::Tool, "one"),
            Message::new(Role::User, "stop"),
            Message::new(Role::Tool, "lost"),
            asks,
        ]);
        let roles: Vec<&str> = out.iter().map(|m| m["role"].as_str().unwrap()).collect();
        assert_eq!(
            roles,
            [
                "system",
                "assistant",
                "tool",
                "tool",
                "user",
                "user",
                "assistant",
                "tool",
                "tool"
            ]
        );
        assert_eq!(out[1]["tool_calls"][1]["id"], out[3]["tool_call_id"]);
        assert_eq!(
            out[1]["tool_calls"][0]["function"]["arguments"],
            "{\"a\":1}"
        );
        assert!(out[1]["content"].is_null());
    }

    #[test]
    fn problems_get_the_right_name() {
        let error = |head, body: &str| one(head, body).unwrap_err();
        let said = |m: &str| json!({ "error": { "message": m } }).to_string();
        assert_eq!(error("401 No", ""), Failure::BadKey);
        assert_eq!(error("402 No", &said("credits")), Failure::NoCredit);
        assert_eq!(error("404 No", &said("no model")), Failure::ModelMissing);
        assert_eq!(
            error(
                "404 No",
                &said("No endpoints found matching your data policy")
            ),
            Failure::NoRoute("No endpoints found matching your data policy".into())
        );
        assert_eq!(
            error("400 Bad", &said("maximum context length is 8192 tokens")),
            Failure::ContextTooLong
        );
        assert_eq!(
            error("404 No", &said("No endpoints found that support tool use")),
            Failure::NoTools
        );
        assert!(matches!(
            error("502 Bad", "<html>"),
            Failure::Down(why) if why == "error 502"
        ));
        assert_eq!(
            error("429 Slow\r\nRetry-After: 7", ""),
            Failure::Busy { wait: Some(7) }
        );
        assert_eq!(error("429 Slow", ""), Failure::Busy { wait: None });
        // Broken off, or not the expected format.
        let half = format!("data: {}\n\n", delta(json!({ "content": "Hel" })));
        assert_eq!(error("200 OK", &half), Failure::Interrupted);
        assert_eq!(error("200 OK", "<html>"), Failure::Interrupted);
        let late = sse(&[json!({ "error": { "code": 429, "message": "slow down" } })]);
        assert_eq!(error("200 OK", &late), Failure::Busy { wait: None });
        let broken = sse(&[delta(
            json!({ "tool_calls": [{ "index": 0, "function": { "name": "x", "arguments": "{\"a" } }] }),
        )]);
        assert!(matches!(error("200 OK", &broken), Failure::BadAnswer(_)));
        let moved = "302 Found\r\nLocation: http://127.0.0.1:9/";
        assert!(matches!(error(moved, ""), Failure::Other(_)));
    }

    #[test]
    fn a_flood_of_empty_calls_is_cut_off() {
        let call = |n: u64| {
            delta(
                json!({ "tool_calls": [{ "index": n, "function": { "name": "x", "arguments": "" } }] }),
            )
        };
        let got = one("200 OK", &sse(&(0..5000).map(call).collect::<Vec<_>>())).unwrap();
        assert!(got.cut_off && got.calls.is_empty(), "{}", got.calls.len());
    }

    #[test]
    fn a_key_at_the_edge_of_a_long_error_in_a_stream_is_hidden() {
        let long = format!("{} {KEY}", "x".repeat(290));
        let late = sse(&[json!({ "error": { "code": 500, "message": long } })]);
        let shown = format!("{:?}", one("200 OK", &late).unwrap_err());
        assert!(!shown.contains("sk-"), "{shown}");
    }

    #[test]
    fn a_key_in_an_error_is_never_shown() {
        for head in ["400 Bad", "403 No", "500 Oops"] {
            let body = json!({ "error": format!("key {KEY} of red-team is wrong") }).to_string();
            let shown = one(head, &body).unwrap_err().explain("m", "Testbox");
            assert!(
                !shown.contains("hunter") && !shown.contains("red-team"),
                "{shown}"
            );
        }
    }

    #[test]
    fn reset_times_are_read_as_milliseconds() {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        let at = |value: String| {
            let mut h = HeaderMap::new();
            h.insert("x-ratelimit-reset", value.parse().unwrap());
            wait(&h)
        };
        let soon = at((now.as_millis() + 30_000).to_string()).unwrap();
        assert!((28..=31).contains(&soon), "{soon}");
        assert_eq!(at("60".into()), None, "not a point in time we understand");
    }

    #[test]
    fn asks_again_without_wishes_a_service_refuses() {
        let no = json!({ "error": { "message": "Unsupported value: 'temperature'" } });
        let (address, told) = serve(vec![
            ("400 Bad", no.to_string()),
            ("200 OK", sse(&[delta(json!({ "content": "ok" }))])),
        ]);
        let user = [Message::new(Role::User, "hi")];
        assert_eq!(
            ask(&service(&address), &user, &mut |_| {}).unwrap().text,
            "ok"
        );
        assert!(told.recv().unwrap().contains("temperature"));
        assert!(!told.recv().unwrap().contains("temperature"));
    }

    #[test]
    fn free_means_every_price_is_zero() {
        let list = json!({ "data": [
            { "id": "a:free", "name": "A", "context_length": 64000, "supported_parameters": ["tools"],
              "pricing": { "prompt": "0", "completion": "0", "request": "0" } },
            { "id": "b", "pricing": { "prompt": "0.000001", "completion": "0.000002" } },
            { "id": "sneaky", "pricing": { "prompt": "0", "completion": "0", "request": "0.01" } },
            { "id": "varies", "pricing": { "prompt": "-1", "completion": "-1" } },
            { "id": "unsaid", "pricing": {} },
            { "id": "half", "pricing": { "prompt": "0" } },
            { "name": "no id" }, { "id": "bad\nname" }
        ]});
        let models = read_models(&list).unwrap();
        let free: Vec<_> = models.iter().map(|m| (m.name.as_str(), m.free)).collect();
        assert_eq!(
            free,
            [
                ("a:free", Some(true)),
                ("b", Some(false)),
                ("sneaky", Some(false)),
                ("varies", Some(false)),
                ("unsaid", None),
                ("half", Some(false)),
            ]
        );
        assert_eq!(
            (models[0].tools, models[0].context),
            (Some(true), Some(64000))
        );
        assert_eq!(models[1].price, Some((1.0, 2.0)));
        assert_eq!(models[3].price, None);

        let mut s = service("http://127.0.0.1:9");
        (s.kind, s.models) = (Kind::OpenRouter, models);
        assert_eq!(s.check("openrouter::a:free").unwrap(), Some(64000));
        for costs in ["b", "sneaky", "varies", "unsaid", "half"] {
            assert_eq!(s.check(costs).unwrap_err(), Failure::Costs, "{costs}");
        }
        assert_eq!(s.check("gone").unwrap_err(), Failure::ModelMissing);

        // The wish is also sent along, so a price that changes meanwhile is no trap.
        let body = |s: &OpenAi, model| {
            let request = ChatRequest {
                model,
                messages: &[],
                tools: &[],
                context: 1,
                think: None,
                brief: false,
                temperature: 0.0,
                keep_minutes: 0,
            };
            s.body(&request, false)["provider"].clone()
        };
        let none = json!({ "prompt": 0, "completion": 0, "request": 0 });
        assert_eq!(body(&s, "x::b")["max_price"], none);
        assert_eq!(body(&s, "x::b")["data_collection"], "deny");
        (s.paid, s.training) = (true, true);
        assert!(s.check("b").is_ok());
        assert!(body(&s, "x::b").get("max_price").is_none());
        assert_eq!(body(&s, "x::a:free")["max_price"], none);
        assert_eq!(body(&s, "x::b")["data_collection"], "allow");
    }

    #[test]
    fn cloudflare_is_understood() {
        let p = |id: &str, v: Value| json!({ "property_id": id, "value": v });
        let list = json!({ "success": true, "result": [
            { "name": "@cf/a/able", "properties": [
                p("context_window", json!("131072")), p("function_calling", json!("true")),
                p("price", json!([
                    { "unit": "per M input tokens", "price": 0.06, "currency": "USD" },
                    { "unit": "per M output tokens", "price": 0.4, "currency": "USD" },
                ]))] },
            { "name": "@cf/b/not", "properties": [p("context_window", json!("8000"))] },
            { "name": "odd" },
        ]});
        let (address, told) = serve(vec![
            ("200 OK", list.to_string()),
            (
                "400 Bad",
                json!({ "success": false, "errors": [{ "code": 9106,
                    "message": "Authentication failed (status: 400)" }] })
                .to_string(),
            ),
        ]);
        let mut s = service(&address);
        s.kind = Kind::Cloudflare;
        let models = s.list().unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!((models[0].context, models[0].free), (Some(131_072), None));
        assert_eq!(models[0].price, Some((0.06, 0.4)));
        assert!(told
            .recv()
            .unwrap()
            .starts_with("GET /models/search?task=Text%20Gen"));
        assert_eq!(s.list().unwrap_err(), Failure::BadKey);

        let used = json!({ "errors": [{ "code": 3036, "message":
            "You have used up your daily free allocation of 10,000 neurons." }] });
        let Failure::UsedUp { wait: Some(wait) } = one("429 Slow", &used.to_string()).unwrap_err()
        else {
            panic!("the free amount is used up");
        };
        assert!((1..=86_400).contains(&wait));
        let full = json!({ "errors": [{ "code": 3040, "message":
            "Capacity temporarily exceeded, please try again." }] });
        assert_eq!(
            one("429 Slow", &full.to_string()).unwrap_err(),
            Failure::Busy { wait: None }
        );
        let day = json!({ "error": { "message": "Rate limit exceeded: free-models-per-day" } });
        assert_eq!(
            one("429 Slow", &day.to_string()).unwrap_err(),
            Failure::UsedUp { wait: None }
        );
    }

    #[test]
    fn reads_the_account() {
        let body = json!({ "data": { "limit_remaining": null, "is_free_tier": true,
            "free_model_daily_requests": { "used": 12, "limit": 50, "remaining": 38 } } });
        let (address, told) = serve(vec![("200 OK", body.to_string()), ("401 No", "".into())]);
        let s = service(&address);
        let account = s.account().unwrap();
        assert_eq!((account.used, account.limit), (Some(12), Some(50)));
        assert_eq!(account.credit, None);
        assert!(told.recv().unwrap().starts_with("GET /v1/key "));
        assert_eq!(s.account().unwrap_err(), Failure::BadKey);
    }

    #[test]
    fn stop_cuts_the_connection_at_once() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let s = service(&format!("http://{}", listener.local_addr().unwrap()));
        let stop = Arc::new(Stop::default());
        let other = stop.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            other.stop();
        });
        let began = std::time::Instant::now();
        let request = ChatRequest {
            model: "m",
            messages: &[],
            tools: &[],
            context: 1,
            think: None,
            brief: false,
            temperature: 0.0,
            keep_minutes: 0,
        };
        let got = s.chat(&request, &mut |_| {}, &stop);
        assert_eq!(got.unwrap_err(), Failure::Stopped);
        assert!(began.elapsed() < Duration::from_secs(2));
    }

    /// Uses the internet, so it only runs when asked for:
    /// cargo test -p patchbay-core real_list -- --ignored --nocapture
    #[test]
    #[ignore = "uses the internet"]
    fn real_list_of_openrouter() {
        let mut s = service("https://openrouter.ai/api/v1");
        (s.local, s.kind, s.secret) = (false, Kind::OpenRouter, Secret::default());
        let models = s.list().unwrap();
        let free = models.iter().filter(|m| m.free == Some(true)).count();
        println!("{} models with tools, {free} free", models.len());
        assert!(models.iter().all(|m| m.tools == Some(true)));
        assert!(models
            .iter()
            .all(|m| m.free.is_some() && m.context.is_some()));
        // Encryption works, and a missing key is noticed.
        assert_eq!(s.account().unwrap_err(), Failure::BadKey);
    }
}
