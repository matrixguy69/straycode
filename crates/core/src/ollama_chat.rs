//! Talks to a model through the local Ollama. Same rules as detection: only
//! this PC, no proxy, no redirects.

use crate::{
    agent::provider::{ChatRequest, Delta, Failure, Provider, Reply, Role, Stop, ToolCall},
    fits, ollama,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read},
    time::Duration,
};

/// Loading a model and reading a long question both happen in silence.
const PATIENCE: Duration = Duration::from_secs(600);
/// One line holds one small piece; a longer one is not from Ollama.
const MAX_LINE: u64 = 8 * 1024 * 1024;
/// An answer longer than this is a model that cannot stop.
const MAX_ANSWER: usize = 400_000;

pub struct Ollama {
    base: String,
    patience: Duration,
}

impl Default for Ollama {
    fn default() -> Self {
        Self::at(ollama::local())
    }
}

#[derive(Deserialize)]
struct Line {
    #[serde(default)]
    message: Option<LineMessage>,
    #[serde(default)]
    done: bool,
    #[serde(default)]
    done_reason: Option<String>,
    #[serde(default)]
    prompt_eval_count: Option<u64>,
    #[serde(default)]
    eval_count: Option<u64>,
    #[serde(default)]
    eval_duration: Option<u64>,
    #[serde(default)]
    error: Option<String>,
}

#[derive(Deserialize, Default)]
struct LineMessage {
    #[serde(default)]
    content: String,
    #[serde(default)]
    thinking: Option<String>,
    #[serde(default)]
    tool_calls: Option<Vec<LineCall>>,
}

#[derive(Deserialize)]
struct LineCall {
    function: LineFunction,
}

#[derive(Deserialize)]
struct LineFunction {
    name: String,
    #[serde(default)]
    arguments: Value,
}

fn classify(status: u16, detail: &str) -> Failure {
    let text = detail.to_lowercase();
    if text.contains("does not support tools") {
        Failure::NoTools
    } else if text.contains("context") && (text.contains("exceed") || text.contains("too long")) {
        Failure::ContextTooLong
    } else if text.contains("memory") || text.contains("failed to allocate") {
        Failure::OutOfMemory
    } else if status == 404 {
        Failure::ModelMissing
    } else if text.contains("tool call") || text.contains("parse") || text.contains("unmarshal") {
        Failure::BadAnswer(detail.chars().take(300).collect())
    } else {
        Failure::Other(detail.chars().take(300).collect())
    }
}

pub(crate) fn timed_out(e: &std::io::Error) -> bool {
    e.kind() == std::io::ErrorKind::TimedOut
        || e.get_ref()
            .and_then(|inner| inner.downcast_ref::<ureq::Error>())
            .is_some_and(|inner| matches!(inner, ureq::Error::Timeout(_)))
}

/// The text inside Ollama's `{"error": "..."}`, or the raw text.
pub(crate) fn error_text(body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| match &v["error"] {
            Value::String(s) => Some(s.clone()),
            other => other["message"]
                .as_str()
                .or(v["errors"][0]["message"].as_str())
                .map(str::to_string),
        })
        .unwrap_or_else(|| body.trim().to_string())
}

fn body(request: &ChatRequest) -> Value {
    let messages: Vec<Value> = request
        .messages
        .iter()
        .map(|m| {
            let mut out = json!({ "role": m.role, "content": m.content });
            if !m.calls.is_empty() {
                out["tool_calls"] = m
                    .calls
                    .iter()
                    .map(|c| json!({ "function": { "name": c.name, "arguments": c.args } }))
                    .collect();
            }
            if let (Role::Tool, Some(tool)) = (m.role, &m.tool) {
                out["tool_name"] = json!(tool);
            }
            if !m.images.is_empty() {
                out["images"] = m.images.iter().map(|i| json!(i.base64)).collect();
            }
            out
        })
        .collect();
    let tools: Vec<Value> = request
        .tools
        .iter()
        .map(|t| json!({ "type": "function", "function": t }))
        .collect();
    let mut out = json!({
        "model": request.model,
        "messages": messages,
        "stream": true,
        // Without these Ollama quietly drops the oldest messages when there is
        // no room. The agent must know instead.
        "truncate": false,
        "shift": false,
        "options": { "num_ctx": request.context, "temperature": request.temperature },
        // A plain negative number means "until Ollama closes".
        "keep_alive": if request.keep_minutes < 0 { json!(-1) } else { json!(format!("{}m", request.keep_minutes)) },
    });
    if !tools.is_empty() {
        out["tools"] = json!(tools);
    }
    if let Some(think) = request.think.or(request.brief.then_some(false)) {
        out["think"] = json!(think);
    }
    out
}

impl Ollama {
    pub fn at(base: &str) -> Self {
        Self {
            base: base.into(),
            patience: PATIENCE,
        }
    }

    #[cfg(test)]
    fn with_patience(mut self, patience: Duration) -> Self {
        self.patience = patience;
        self
    }

    fn agent(&self) -> ureq::Agent {
        ureq::Agent::config_builder()
            .timeout_connect(Some(Duration::from_secs(2)))
            .timeout_per_read(Some(self.patience))
            .proxy(None)
            .max_redirects(0)
            .max_redirects_will_error(true)
            .http_status_as_error(false)
            .build()
            .into()
    }

    fn read(
        &self,
        agent: &ureq::Agent,
        request: &ChatRequest,
        on: &mut dyn FnMut(Delta),
        stop: &Stop,
    ) -> Result<Reply, Failure> {
        let sent = agent
            .post(format!("{}/api/chat", self.base))
            .content_type("application/json")
            .send(body(request).to_string());
        let mut answer = match sent {
            Ok(answer) => answer,
            Err(ureq::Error::ConnectionFailed | ureq::Error::HostNotFound) => {
                return Err(Failure::NotRunning)
            }
            Err(ureq::Error::Io(e)) if e.kind() == std::io::ErrorKind::ConnectionRefused => {
                return Err(Failure::NotRunning)
            }
            Err(ureq::Error::Timeout(ureq::Timeout::Connect)) => return Err(Failure::NotRunning),
            Err(ureq::Error::Timeout(_)) => return Err(Failure::Silent),
            Err(ureq::Error::Io(_)) => return Err(Failure::Interrupted),
            Err(e) => return Err(Failure::Other(e.to_string())),
        };
        let status = answer.status().as_u16();
        if status != 200 {
            let text = answer
                .body_mut()
                .with_config()
                .limit(64 * 1024)
                .read_to_string()
                .unwrap_or_default();
            return Err(classify(status, &error_text(&text)));
        }
        let mut lines = BufReader::new(answer.body_mut().as_reader());
        let mut reply = Reply::default();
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
            // The last line says "done". Ending without it means the connection broke.
            if n == 0 {
                return Err(Failure::Interrupted);
            }
            if line.iter().all(u8::is_ascii_whitespace) {
                continue;
            }
            let Ok(part) = serde_json::from_slice::<Line>(&line) else {
                return Err(Failure::Interrupted);
            };
            if let Some(error) = part.error {
                return Err(classify(200, &error));
            }
            if let Some(message) = part.message {
                if let Some(thinking) = message.thinking.filter(|t| !t.is_empty()) {
                    reply.thinking.push_str(&thinking);
                    on(Delta::Thinking(thinking));
                }
                if !message.content.is_empty() {
                    reply.text.push_str(&message.content);
                    on(Delta::Text(message.content));
                }
                for call in message.tool_calls.unwrap_or_default() {
                    reply.calls.push(ToolCall {
                        name: call.function.name,
                        args: call.function.arguments,
                    });
                }
            }
            if reply.text.len() + reply.thinking.len() > MAX_ANSWER {
                reply.cut_off = true;
                return Ok(reply);
            }
            if part.done {
                reply.tokens_read = part.prompt_eval_count;
                reply.tokens_written = part.eval_count;
                reply.write_ms = part.eval_duration.map(|ns| ns / 1_000_000);
                reply.cut_off = part.done_reason.as_deref() == Some("length");
                return Ok(reply);
            }
        }
    }
}

impl Provider for Ollama {
    fn name(&self) -> &str {
        "Ollama"
    }

    fn sees(&self, model: &str) -> Option<bool> {
        match ollama::find(&self.base, model) {
            ollama::Found::Model(m) => m.vision,
            _ => None,
        }
    }

    fn room(&self, model: &str, wished: u64) -> crate::Result<u64> {
        let (ollama::Found::Model(m), Some(pc)) = (
            ollama::find(&self.base, model),
            ollama::room_without(&self.base, model),
        ) else {
            return Ok(wished);
        };
        fits::context(pc, m.size, m.per_token, wished).ok_or_else(|| {
            crate::Error::new(
                crate::ErrorCode::Memory,
                fits::warning(pc, model, m.size, m.per_token),
            )
        })
    }

    fn check(&self, model: &str) -> Result<Option<u64>, Failure> {
        match ollama::find(&self.base, model) {
            ollama::Found::Model(m) if m.remote => Err(Failure::Other(format!(
                "{model} runs on remote servers, and the app uses Ollama only for models on this PC."
            ))),
            ollama::Found::Model(m) if m.tools == Some(false) => Err(Failure::NoTools),
            ollama::Found::Model(m) => Ok(m.context),
            ollama::Found::Missing => Err(Failure::ModelMissing),
            ollama::Found::NotRunning => Err(Failure::NotRunning),
        }
    }

    fn chat(
        &self,
        request: &ChatRequest,
        on: &mut dyn FnMut(Delta),
        stop: &Stop,
    ) -> Result<Reply, Failure> {
        let agent = self.agent();
        let closer = agent.clone();
        // Closing the connection also makes Ollama stop computing.
        let result = stop.interruptible(
            move || closer.shutdown(),
            || self.read(&agent, request, on, stop),
        );
        if stop.is_set() {
            return Err(Failure::Stopped);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn pictures_go_as_a_list_of_base64() {
        let mut m = crate::agent::provider::Message::new(Role::User, "look");
        m.images = vec![crate::pictures::Image {
            mime: "image/png",
            base64: "AAAA".into(),
        }];
        let request = ChatRequest {
            model: "m",
            messages: &[m],
            tools: &[],
            context: 4096,
            think: None,
            brief: false,
            temperature: 0.1,
            keep_minutes: 5,
        };
        let out = body(&request);
        assert_eq!(out["messages"][0]["images"], serde_json::json!(["AAAA"]));
        assert_eq!(out["messages"][0]["content"], "look");
    }

    use super::*;
    use crate::{
        agent::{provider::Message, tools},
        ollama::tests::{read_request, serve_all},
    };
    use std::{io::Write, net::TcpListener, sync::Arc, time::Instant};

    fn chat(server: &Ollama, stop: &Stop, on: &mut dyn FnMut(Delta)) -> Result<Reply, Failure> {
        let request = ChatRequest {
            model: "m",
            messages: &[Message::new(Role::User, "hi")],
            tools: &tools::specs(),
            context: 8192,
            think: None,
            brief: false,
            temperature: 0.1,
            keep_minutes: 5,
        };
        server.chat(&request, on, stop)
    }

    fn one(status: &'static str, body: &'static str) -> Result<Reply, Failure> {
        let server = Ollama::at(&serve_all(vec![(status, "", body)]));
        chat(&server, &Stop::default(), &mut |_| {})
    }

    #[test]
    fn puts_a_streamed_answer_together() {
        let body = concat!(
            r#"{"message":{"role":"assistant","content":"","thinking":"hm"},"done":false}"#,
            "\n",
            r#"{"message":{"role":"assistant","content":"Hel"},"done":false}"#,
            "\n",
            r#"{"message":{"role":"assistant","content":"lo","tool_calls":[{"function":{"name":"read_file","arguments":{"path":"a"}}}]},"done":false}"#,
            "\n",
            r#"{"message":{"role":"assistant","content":""},"done":true,"done_reason":"stop","prompt_eval_count":12,"eval_count":3,"eval_duration":1500000000}"#,
            "\n",
        );
        let server = Ollama::at(&serve_all(vec![("200 OK", "", body)]));
        let mut seen = Vec::new();
        let reply = chat(&server, &Stop::default(), &mut |d| seen.push(d)).unwrap();
        assert_eq!(
            (reply.text.as_str(), reply.thinking.as_str()),
            ("Hello", "hm")
        );
        assert_eq!(reply.calls[0].args["path"], "a");
        assert_eq!(
            (reply.tokens_read, reply.tokens_written),
            (Some(12), Some(3))
        );
        assert_eq!(reply.write_ms, Some(1500));
        assert_eq!(seen.len(), 3);
    }

    #[test]
    fn problems_get_the_right_name() {
        let error = |status, body| one(status, body).unwrap_err();
        assert_eq!(
            error("404 Not Found", r#"{"error":"model 'm' not found"}"#),
            Failure::ModelMissing
        );
        assert_eq!(
            error("400 Bad Request", r#"{"error":"m does not support tools"}"#),
            Failure::NoTools
        );
        assert_eq!(
            error(
                "400 Bad Request",
                r#"{"error":"the input exceeds the context length"}"#
            ),
            Failure::ContextTooLong
        );
        assert_eq!(
            error(
                "500 Oops",
                r#"{"error":"model requires more system memory"}"#
            ),
            Failure::OutOfMemory
        );
        assert!(matches!(
            error("500 Oops", r#"{"error":"error parsing tool call"}"#),
            Failure::BadAnswer(_)
        ));
        assert!(matches!(error("500 Oops", "weird"), Failure::Other(_)));
        // An answer that ends without "done" was broken off.
        let half = r#"{"message":{"content":"Hel"},"done":false}"#;
        assert_eq!(error("200 OK", half), Failure::Interrupted);
        assert_eq!(error("200 OK", "<html>"), Failure::Interrupted);
        let late = r#"{"error":"llama runner process no longer running"}"#;
        assert!(matches!(error("200 OK", late), Failure::Other(_)));
    }

    #[test]
    fn nothing_listening_is_not_running() {
        let free = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap();
        let server = Ollama::at(&format!("http://{free}"));
        let got = chat(&server, &Stop::default(), &mut |_| {});
        assert_eq!(got.unwrap_err(), Failure::NotRunning);
    }

    /// A server that reads the question and then says nothing, or only a little.
    fn silent(start: &'static str) -> (Ollama, std::thread::JoinHandle<bool>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let closed = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            read_request(&mut socket);
            socket.write_all(start.as_bytes()).unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(8)))
                .unwrap();
            // True when the app hung up.
            !matches!(socket.read(&mut [0; 16]), Err(e) if e.kind() == std::io::ErrorKind::TimedOut
                || e.kind() == std::io::ErrorKind::WouldBlock)
        });
        (Ollama::at(&address), closed)
    }

    const HALF: &str = "HTTP/1.1 200 OK\r\nContent-Length: 9999\r\n\r\n{\"message\":{\"content\":\"Hel\"},\"done\":false}\n";

    #[test]
    fn stop_cuts_the_connection_at_once() {
        for start in ["", HALF] {
            let (server, closed) = silent(start);
            let stop = Arc::new(Stop::default());
            let other = stop.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(300));
                other.stop();
            });
            let started = Instant::now();
            let got = chat(&server, &stop, &mut |_| {});
            assert_eq!(got.unwrap_err(), Failure::Stopped);
            assert!(
                started.elapsed() < Duration::from_secs(1),
                "{:?}",
                started.elapsed()
            );
            assert!(closed.join().unwrap(), "the server was left working");
        }
    }

    #[test]
    fn endless_silence_ends() {
        for start in ["", HALF] {
            let (server, _closed) = silent(start);
            let server = server.with_patience(Duration::from_millis(400));
            let got = chat(&server, &Stop::default(), &mut |_| {});
            assert_eq!(got.unwrap_err(), Failure::Silent);
        }
    }
}
