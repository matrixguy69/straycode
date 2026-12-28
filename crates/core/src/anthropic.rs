//! The format of Anthropic's own API, with the person's own key. Sending,
//! reading and Stop are in `openai`; here is only what differs.
//!
//! Facts from platform.claude.com, read on 2026-12-28.

use crate::{
    agent::{
        mend,
        provider::{bare, ChatRequest, Delta, Failure, Message, Reply, Role, ToolCall},
    },
    openai::{classify, short, Model, Stream, PER_CALL},
};
use serde_json::{json, Value};

/// This version takes no `temperature`, so none is sent.
pub(crate) const VERSION: &str = "2026-10-21";
/// The API wants a limit for one answer, thoughts included. Every model on
/// offer can write at least this much.
const MOST: u64 = 32_000;

/// One page of the list, and where the next one starts.
pub(crate) fn read_models(reply: &Value) -> Option<(Vec<Model>, Option<String>)> {
    let plain = |s: &&str| {
        !s.is_empty()
            && s.len() <= 200
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.:".contains(c))
    };
    let models = reply["data"]
        .as_array()?
        .iter()
        .filter_map(|m| {
            let name = m["id"].as_str().filter(plain)?;
            Some(Model {
                name: name.into(),
                title: m["display_name"]
                    .as_str()
                    .filter(|t| t.len() <= 200 && !t.chars().any(char::is_control))
                    .map(String::from),
                context: m["max_input_tokens"].as_u64().filter(|n| *n > 0),
                tools: Some(true),
                // It never is. The list names no prices.
                free: Some(false),
                price: None,
                vision: m["capabilities"]["image_input"]["supported"].as_bool(),
            })
        })
        .collect();
    let next = (reply["has_more"] == true)
        .then(|| reply["last_id"].as_str().filter(plain).map(String::from))
        .flatten();
    Some((models, next))
}

fn add(out: &mut Vec<Value>, role: &str, block: Value) {
    match out.last_mut() {
        Some(last) if last["role"] == role => {
            if let Some(all) = last["content"].as_array_mut() {
                all.push(block);
            }
        }
        _ => out.push(json!({ "role": role, "content": [block] })),
    }
}

/// The rules, and the conversation in turns. Results have to follow their calls
/// at once, and a turn may not be empty.
fn messages(all: &[Message]) -> (String, Vec<Value>) {
    let mut rules: Vec<&str> = Vec::new();
    let mut out: Vec<Value> = Vec::new();
    let mut open: std::collections::VecDeque<String> = Default::default();
    let result = |id: String, text: &str| json!({ "type": "tool_result", "tool_use_id": id, "content": text });
    let text = |t: &str| json!({ "type": "text", "text": t });
    for (n, m) in all.iter().enumerate() {
        if !matches!(m.role, Role::Tool | Role::System) {
            for id in open.drain(..) {
                add(&mut out, "user", result(id, "No result."));
            }
        }
        let says = !m.content.trim().is_empty();
        match m.role {
            Role::System => rules.push(&m.content),
            Role::Tool => match open.pop_front() {
                Some(id) => add(&mut out, "user", result(id, &m.content)),
                None if says => add(&mut out, "user", text(&m.content)),
                None => {}
            },
            Role::User => {
                for i in &m.images {
                    add(
                        &mut out,
                        "user",
                        json!({ "type": "image", "source":
                            { "type": "base64", "media_type": i.mime, "data": i.base64 } }),
                    );
                }
                if says {
                    add(&mut out, "user", text(&m.content));
                }
            }
            Role::Assistant => {
                if says {
                    add(&mut out, "assistant", text(&m.content));
                }
                for (i, c) in m.calls.iter().enumerate() {
                    let id = format!("call_{n}_{i}");
                    open.push_back(id.clone());
                    let input = if c.args.is_object() {
                        c.args.clone()
                    } else {
                        json!({})
                    };
                    add(
                        &mut out,
                        "assistant",
                        json!({ "type": "tool_use", "id": id, "name": c.name, "input": input }),
                    );
                }
            }
        }
    }
    for id in open.drain(..) {
        add(&mut out, "user", result(id, "No result."));
    }
    // It begins and ends with the user.
    if out.first().is_some_and(|m| m["role"] != "user") {
        out.insert(0, json!({ "role": "user", "content": [text("Go on.")] }));
    }
    if out.last().is_none_or(|m| m["role"] != "user") {
        add(&mut out, "user", text("Go on."));
    }
    (rules.join("\n\n"), out)
}

pub(crate) fn body(request: &ChatRequest, plain: bool) -> Value {
    let (rules, mut turns) = messages(request.messages);
    // Reading the same text again costs the person a fraction this way.
    let keep = json!({ "type": "ephemeral" });
    if let Some(block) = turns
        .last_mut()
        .and_then(|t| t["content"].as_array_mut()?.last_mut())
    {
        block["cache_control"] = keep.clone();
    }
    let mut out = json!({
        "model": bare(request.model),
        "max_tokens": (request.context / 2).clamp(4_096, MOST),
        "messages": turns,
        "stream": true,
    });
    if !rules.trim().is_empty() {
        out["system"] = json!([{ "type": "text", "text": rules, "cache_control": keep }]);
    }
    if !request.tools.is_empty() {
        out["tools"] = request
            .tools
            .iter()
            .map(|t| {
                json!({ "name": t.name, "description": t.description, "input_schema": t.parameters })
            })
            .collect();
    }
    // Thinking can't be switched off everywhere, only kept short.
    if !plain && (request.think == Some(false) || (request.think.is_none() && request.brief)) {
        out["output_config"] = json!({ "effort": "low" });
    }
    out
}

/// What an error means, from its type, its code and what it says.
pub(crate) fn failure(status: u16, body: &Value, wait: Option<u64>) -> Failure {
    let error = &body["error"];
    let text = error["message"].as_str().unwrap_or("");
    let said = if text.is_empty() {
        format!("error {status}")
    } else {
        short(text)
    };
    let low = text.to_lowercase();
    // A limit on money comes as 400 or 429, not only as 402.
    if error["details"]["error_code"] == "enforced_spend_limit_reached"
        || low.contains("credit balance")
        || low.contains("api usage limits")
    {
        return Failure::NoCredit;
    }
    if low.contains("prompt is too long") {
        return Failure::ContextTooLong;
    }
    match error["type"].as_str().unwrap_or("") {
        "authentication_error" => Failure::BadKey,
        "billing_error" => Failure::NoCredit,
        "permission_error" => Failure::Refused(said),
        "not_found_error" => Failure::ModelMissing,
        "request_too_large" => Failure::ContextTooLong,
        "rate_limit_error" => Failure::Busy { wait },
        "overloaded_error" | "api_error" | "timeout_error" => Failure::Down(said),
        _ => classify(status, &said, wait),
    }
}

struct Call {
    index: u64,
    name: String,
    args: String,
}

#[derive(Default)]
pub(crate) struct Answer {
    reply: Reply,
    calls: Vec<Call>,
    size: usize,
    stop: Option<String>,
}

impl Answer {
    fn usage(&mut self, usage: &Value) {
        let count = |key: &str| usage[key].as_u64();
        if let Some(fresh) = count("input_tokens") {
            // What was read from the store of earlier questions counts too.
            let kept = ["cache_creation_input_tokens", "cache_read_input_tokens"]
                .iter()
                .filter_map(|k| count(k))
                .fold(0, u64::saturating_add);
            self.reply.tokens_read = Some(fresh.saturating_add(kept));
        }
        self.reply.tokens_written = count("output_tokens").or(self.reply.tokens_written);
    }
}

impl Stream for Answer {
    fn add(&mut self, part: &Value, on: &mut dyn FnMut(Delta)) -> Result<bool, Failure> {
        match part["type"].as_str().unwrap_or("") {
            "message_start" => self.usage(&part["message"]["usage"]),
            "content_block_start" if part["content_block"]["type"] == "tool_use" => {
                let block = &part["content_block"];
                let whole = block["input"].as_object().filter(|o| !o.is_empty());
                let call = Call {
                    index: part["index"].as_u64().unwrap_or(u64::MAX),
                    name: block["name"].as_str().unwrap_or("").into(),
                    args: whole
                        .map(|_| block["input"].to_string())
                        .unwrap_or_default(),
                };
                self.size += PER_CALL + call.name.len() + call.args.len();
                self.calls.push(call);
            }
            "content_block_delta" => {
                let delta = &part["delta"];
                let text = |key: &str| delta[key].as_str().filter(|t| !t.is_empty());
                match delta["type"].as_str().unwrap_or("") {
                    "text_delta" => {
                        if let Some(t) = text("text") {
                            self.size += t.len();
                            self.reply.text.push_str(t);
                            on(Delta::Text(t.into()));
                        }
                    }
                    "thinking_delta" => {
                        if let Some(t) = text("thinking") {
                            self.size += t.len();
                            self.reply.thinking.push_str(t);
                            on(Delta::Thinking(t.into()));
                        }
                    }
                    "input_json_delta" => {
                        let index = part["index"].as_u64();
                        let call = self.calls.iter_mut().rfind(|c| Some(c.index) == index);
                        if let (Some(call), Some(t)) = (call, text("partial_json")) {
                            self.size += t.len();
                            call.args.push_str(t);
                        }
                    }
                    _ => {}
                }
            }
            "message_delta" => {
                self.usage(&part["usage"]);
                if let Some(why) = part["delta"]["stop_reason"].as_str() {
                    self.stop = Some(why.into());
                }
            }
            "message_stop" => return Ok(true),
            "error" => return Err(failure(500, part, None)),
            // New kinds of events may come at any time.
            _ => {}
        }
        Ok(false)
    }

    fn size(&self) -> usize {
        self.size
    }

    fn finished(&self) -> bool {
        self.stop.is_some()
    }

    fn cut(&mut self) {
        self.stop = Some("max_tokens".into());
    }

    fn done(mut self: Box<Self>) -> Result<Reply, Failure> {
        match self.stop.as_deref() {
            None => return Err(Failure::Interrupted),
            Some("refusal") => {
                return Err(Failure::Refused(
                    "the model does not want to answer this.".into(),
                ))
            }
            Some("max_tokens" | "model_context_window_exceeded") => self.reply.cut_off = true,
            // Only then is a call meant to be carried out.
            Some("tool_use") => {
                for call in self.calls {
                    let args = match call.args.trim() {
                        "" => json!({}),
                        text => mend::json(text)
                            .ok_or_else(|| Failure::BadAnswer("broken tool arguments".into()))?,
                    };
                    self.reply.calls.push(ToolCall {
                        name: call.name,
                        args,
                    });
                }
            }
            Some(_) => {}
        }
        Ok(self.reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        agent::provider::{Provider, Stop, ToolSpec},
        openai::{
            tests::{serve, service},
            Kind, OpenAi,
        },
    };

    fn here(address: &str) -> OpenAi {
        let mut s = service(address);
        s.kind = Kind::Anthropic;
        s
    }

    fn ask(s: &OpenAi, messages: &[Message]) -> Result<Reply, Failure> {
        let tools = [ToolSpec {
            name: "read_file".into(),
            description: "Reads.".into(),
            parameters: json!({ "type": "object" }),
        }];
        let request = ChatRequest {
            model: "anthropic::claude-x",
            messages,
            tools: &tools,
            context: 200_000,
            think: None,
            brief: true,
            temperature: 0.1,
            keep_minutes: 5,
        };
        s.chat(&request, &mut |_| {}, &Stop::default())
    }

    fn sse(parts: &[Value]) -> String {
        parts
            .iter()
            .map(|p| format!("event: {}\ndata: {p}\n\n", p["type"].as_str().unwrap()))
            .collect()
    }

    fn start(index: u64, name: &str) -> Value {
        json!({ "type": "content_block_start", "index": index,
            "content_block": { "type": "tool_use", "id": "t", "name": name, "input": {} } })
    }

    fn delta(index: u64, delta: Value) -> Value {
        json!({ "type": "content_block_delta", "index": index, "delta": delta })
    }

    fn end(why: &str) -> Vec<Value> {
        vec![
            json!({ "type": "message_delta", "delta": { "stop_reason": why }, "usage": { "output_tokens": 9 } }),
            json!({ "type": "message_stop" }),
        ]
    }

    fn one(head: &'static str, body: String) -> Result<Reply, Failure> {
        let (address, _told) = serve(vec![(head, body)]);
        ask(&here(&address), &[Message::new(Role::User, "hi")])
    }

    #[test]
    fn a_streamed_answer_with_calls_is_put_together() {
        let mut parts = vec![
            json!({ "type": "message_start", "message": { "usage":
                { "input_tokens": 5, "cache_read_input_tokens": 100, "output_tokens": 1 } } }),
            json!({ "type": "ping" }),
            delta(0, json!({ "type": "thinking_delta", "thinking": "hm" })),
            delta(0, json!({ "type": "signature_delta", "signature": "x" })),
            delta(1, json!({ "type": "text_delta", "text": "I look." })),
            start(2, "read_file"),
            delta(
                2,
                json!({ "type": "input_json_delta", "partial_json": "{\"path\"" }),
            ),
            json!({ "type": "something_new" }),
            delta(
                2,
                json!({ "type": "input_json_delta", "partial_json": ":\"a\"}" }),
            ),
            start(3, "list_files"),
        ];
        parts.extend(end("tool_use"));
        let (address, told) = serve(vec![("200 OK", sse(&parts))]);
        let mut called = Message::new(Role::Assistant, "");
        called.calls = vec![ToolCall {
            name: "read_file".into(),
            args: json!({ "path": "b" }),
        }];
        let all = [
            Message::new(Role::System, "Be kind."),
            Message::new(Role::User, "hi"),
            called,
            Message::new(Role::Tool, "text of b"),
        ];
        let reply = ask(&here(&address), &all).unwrap();
        assert_eq!(
            (reply.text.as_str(), reply.thinking.as_str()),
            ("I look.", "hm")
        );
        assert_eq!(reply.calls.len(), 2);
        assert_eq!(reply.calls[0].args, json!({ "path": "a" }));
        assert_eq!(
            (reply.tokens_read, reply.tokens_written),
            (Some(105), Some(9))
        );

        let asked = told.recv().unwrap();
        let (head, body) = asked.split_once("\r\n\r\n").unwrap();
        let head = head.to_lowercase();
        assert!(head.starts_with("post /v1/messages "));
        assert!(head.contains("x-api-key: sk-test-hunter2") && head.contains(VERSION));
        assert!(!head.contains("authorization") && !head.contains("x-team"));
        assert!(!body.contains("hunter2") && !body.contains("temperature"));
        let body: Value = serde_json::from_str(body).unwrap();
        assert_eq!(body["system"][0]["text"], "Be kind.");
        assert_eq!(body["max_tokens"], MOST);
        assert!(body["tools"][0]["input_schema"].is_object());
        let turns = body["messages"].as_array().unwrap();
        assert_eq!(turns.len(), 3);
        assert_eq!(
            turns[1]["content"][0]["id"],
            turns[2]["content"][0]["tool_use_id"]
        );
    }

    #[test]
    fn turns_are_always_in_an_order_the_service_takes() {
        let mut calls = Message::new(Role::Assistant, "");
        calls.calls = vec![
            ToolCall {
                name: "x".into(),
                args: json!(null),
            },
            ToolCall {
                name: "y".into(),
                args: json!({}),
            },
        ];
        let (_, turns) = messages(&[
            calls.clone(),
            Message::new(Role::Tool, "one"),
            Message::new(Role::User, "stop"),
            Message::new(Role::User, "  "),
            Message::new(Role::Tool, "lost"),
            calls,
        ]);
        let roles: Vec<_> = turns.iter().map(|t| t["role"].as_str().unwrap()).collect();
        assert_eq!(roles, ["user", "assistant", "user", "assistant", "user"]);
        let kinds = |t: &Value| -> Vec<String> {
            let all = t["content"].as_array().unwrap();
            all.iter()
                .map(|b| b["type"].as_str().unwrap().into())
                .collect()
        };
        assert_eq!(
            kinds(&turns[2]),
            ["tool_result", "tool_result", "text", "text"]
        );
        assert_eq!(kinds(&turns[4]), ["tool_result", "tool_result"]);
        assert!(turns[1]["content"][0]["input"].is_object());
        let (_, last) = messages(&[
            Message::new(Role::User, "a"),
            Message::new(Role::Assistant, "b"),
        ]);
        assert_eq!(last.last().unwrap()["role"], "user");
        assert_eq!(messages(&[]).1.len(), 1);
    }

    #[test]
    fn a_half_answer_is_never_carried_out() {
        let half = vec![
            start(0, "delete_file"),
            delta(
                0,
                json!({ "type": "input_json_delta", "partial_json": "{\"path\":\"a\"}" }),
            ),
        ];
        assert_eq!(one("200 OK", sse(&half)).unwrap_err(), Failure::Interrupted);
        let ended = |why: &str| {
            let mut parts = half.clone();
            parts.extend(end(why));
            one("200 OK", sse(&parts))
        };
        let cut = ended("max_tokens").unwrap();
        assert!(cut.cut_off && cut.calls.is_empty());
        assert!(ended("end_turn").unwrap().calls.is_empty());
        assert!(matches!(ended("refusal"), Err(Failure::Refused(_))));
        assert_eq!(ended("tool_use").unwrap().calls.len(), 1);
        assert_eq!(
            one("200 OK", "<html>".into()).unwrap_err(),
            Failure::Interrupted
        );
        assert_eq!(
            one("200 OK", "data: {nonsense\n\n".into()).unwrap_err(),
            Failure::Interrupted
        );
    }

    #[test]
    fn problems_get_the_right_name_and_no_key() {
        let said = |kind: &str, text: &str| {
            json!({ "type": "error", "error": { "type": kind, "message": text } }).to_string()
        };
        let no = |head, body| one(head, body).unwrap_err();
        assert_eq!(
            no("401 No", said("authentication_error", "x")),
            Failure::BadKey
        );
        assert_eq!(
            no("429 Slow\r\nRetry-After: 7", said("rate_limit_error", "x")),
            Failure::Busy { wait: Some(7) }
        );
        let spent = json!({ "error": { "type": "rate_limit_error", "message": "x",
            "details": { "error_code": "enforced_spend_limit_reached" } } });
        assert_eq!(no("429 Slow", spent.to_string()), Failure::NoCredit);
        assert_eq!(
            no(
                "400 Bad",
                said("invalid_request_error", "Your credit balance is too low")
            ),
            Failure::NoCredit
        );
        assert_eq!(
            no(
                "400 Bad",
                said("invalid_request_error", "prompt is too long: 9 tokens")
            ),
            Failure::ContextTooLong
        );
        assert!(matches!(
            no("529 Full", said("overloaded_error", "x")),
            Failure::Down(_)
        ));
        assert!(matches!(no("502 Bad", "<html>".into()), Failure::Down(t) if t == "error 502"));
        let late =
            json!({ "type": "error", "error": { "type": "overloaded_error", "message": "x" } });
        assert!(matches!(no("200 OK", sse(&[late])), Failure::Down(_)));
        let leak = no(
            "403 No",
            said("permission_error", "key sk-test-hunter2 may not"),
        );
        assert_eq!(leak, Failure::Refused("key [key] may not".into()));
        // A redirect would carry the key elsewhere.
        assert!(matches!(
            no("302 Found\r\nLocation: http://127.0.0.1:9/", String::new()),
            Failure::Other(_)
        ));
    }

    #[test]
    fn a_flood_of_empty_calls_is_cut_off() {
        let mut parts: Vec<Value> = (0..5000).map(|n| start(n, "x")).collect();
        parts.extend(end("tool_use"));
        let got = one("200 OK", sse(&parts)).unwrap();
        assert!(got.cut_off && got.calls.is_empty(), "{}", got.calls.len());
    }

    #[test]
    fn a_key_at_the_edge_of_a_long_error_is_hidden_too() {
        let long = format!("{} sk-test-hunter2", "x".repeat(290));
        let error = json!({ "type": "error", "error": { "type": "api_error", "message": long } });
        for (head, body) in [("500 Oops", error.to_string()), ("200 OK", sse(&[error]))] {
            let shown = format!("{:?}", one(head, body).unwrap_err());
            assert!(!shown.contains("sk-"), "{shown}");
        }
    }

    #[test]
    fn asks_again_without_effort_for_models_that_have_none() {
        let no = json!({ "error": { "type": "invalid_request_error",
            "message": "output_config.effort is not supported" } });
        let (address, told) = serve(vec![
            ("400 Bad", no.to_string()),
            ("200 OK", sse(&end("end_turn"))),
        ]);
        assert!(ask(&here(&address), &[Message::new(Role::User, "hi")]).is_ok());
        assert!(told.recv().unwrap().contains("effort"));
        assert!(!told.recv().unwrap().contains("effort"));
    }

    #[test]
    fn the_list_is_read_page_by_page() {
        let page = |id: &str, more: bool| {
            json!({ "data": [{ "id": id, "display_name": "Claude", "max_input_tokens": 1_000_000,
                "capabilities": { "image_input": { "supported": true } } }, { "id": "bad id" }],
                "has_more": more, "last_id": id })
            .to_string()
        };
        let (address, told) = serve(vec![
            ("200 OK", page("claude-a", true)),
            ("200 OK", page("claude-b", false)),
        ]);
        let models = here(&address).list().unwrap();
        let names: Vec<_> = models.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(names, ["claude-a", "claude-b"]);
        assert_eq!(
            (models[0].free, models[0].context),
            (Some(false), Some(1_000_000))
        );
        assert!(told
            .recv()
            .unwrap()
            .starts_with("GET /v1/models?limit=1000 "));
        assert!(told.recv().unwrap().contains("&after_id=claude-a "));
        // A name that would change the address ends the reading.
        let trick = json!({ "data": [], "has_more": true, "last_id": "x&y=1" });
        assert_eq!(read_models(&trick).unwrap().1, None);
    }
}
