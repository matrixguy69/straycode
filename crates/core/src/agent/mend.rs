//! Small damage in tool calls, repaired before anything is checked or shown.
//!
//! Smaller models mean the right thing and write it slightly wrong: another
//! name for a tool or an argument, a comma too many, text in place of a list.
//! Only the form is repaired, and only where there is one way to read it. What
//! is missing stays missing: half a file is never written. The result goes
//! through the same checks and permission rules as every other call, and is
//! what the user sees.

use super::provider::ToolCall;
use serde_json::{Map, Value};

/// Reads JSON with common slips in it. `None` when it is cut off or unclear.
pub fn json(text: &str) -> Option<Value> {
    let text = text.trim();
    if let Ok(value) = serde_json::from_str(text) {
        return Some(value);
    }
    let mut text = text;
    if let Some(inner) = text.strip_prefix("```") {
        text = inner.strip_prefix("json").unwrap_or(inner);
        text = text.trim_end().strip_suffix("```").unwrap_or(text);
    }
    // An empty object in front of the real one.
    if let Some(rest) = text.trim_start().strip_prefix("{}") {
        text = rest;
    }
    let clean = clean(text.trim());
    let mut all = serde_json::Deserializer::from_str(&clean).into_iter::<Value>();
    let first = all.next()?.ok()?;
    let rest = clean[all.byte_offset()..].trim();
    // Closing marks too many are harmless; anything else could be a second call.
    let over = rest.is_empty()
        || rest
            .chars()
            .all(|c| "}])\"`".contains(c) || c.is_whitespace())
        || rest.starts_with("<|") && !rest.contains('{')
        || rest.starts_with("</") && !rest.contains('{');
    (over && first.is_object()).then_some(first)
}

/// Escapes raw line breaks and wrong escapes in texts, and outside of them
/// drops commas before a closing mark and turns Python's words into JSON's.
fn clean(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 16);
    let mut chars = text.chars().peekable();
    let mut inside = false;
    while let Some(c) = chars.next() {
        if inside {
            match c {
                '"' => {
                    inside = false;
                    out.push(c);
                }
                '\\' => match chars.next() {
                    Some('\'') => out.push('\''),
                    Some(e) if "\"\\/bfnrtu".contains(e) => {
                        out.push('\\');
                        out.push(e);
                    }
                    Some(e) => {
                        out.push_str("\\\\");
                        out.push(e);
                    }
                    None => out.push('\\'),
                },
                '\n' => out.push_str("\\n"),
                '\r' => out.push_str("\\r"),
                '\t' => out.push_str("\\t"),
                c => out.push(c),
            }
            continue;
        }
        match c {
            '"' => {
                inside = true;
                out.push(c);
            }
            ',' => {
                while chars.peek().is_some_and(|c| c.is_whitespace()) {
                    chars.next();
                }
                if !matches!(chars.peek(), Some('}' | ']')) {
                    out.push(',');
                }
            }
            c if c.is_ascii_alphabetic() => {
                let mut word = String::from(c);
                while let Some(c) = chars.next_if(|c| c.is_ascii_alphanumeric()) {
                    word.push(c);
                }
                out.push_str(match word.as_str() {
                    "True" => "true",
                    "False" => "false",
                    "None" => "null",
                    other => other,
                });
            }
            c => out.push(c),
        }
    }
    out
}

/// Names other programs give to the same tool.
const NAMES: &[(&str, &[&str])] = &[
    (
        "read_file",
        &[
            "read",
            "cat",
            "view",
            "view_file",
            "open_file",
            "get_file",
            "file_read",
        ],
    ),
    ("read_files", &["read_many_files", "read_multiple_files"]),
    (
        "write_file",
        &[
            "write",
            "create_file",
            "save_file",
            "new_file",
            "file_write",
            "write_to_file",
        ],
    ),
    (
        "edit_file",
        &[
            "edit",
            "str_replace",
            "replace",
            "replace_in_file",
            "search_replace",
            "file_edit",
            "modify_file",
            "update_file",
        ],
    ),
    ("edit_files", &["multi_edit", "multiedit"]),
    ("delete_file", &["remove_file", "rm"]),
    ("rename_file", &["move_file", "mv"]),
    (
        "list_files",
        &[
            "ls",
            "list",
            "list_dir",
            "list_directory",
            "dir",
            "list_folder",
        ],
    ),
    ("find_files", &["glob", "find", "find_file", "search_files"]),
    (
        "search_text",
        &[
            "grep",
            "search",
            "grep_search",
            "search_code",
            "search_file_content",
        ],
    ),
    (
        "run_command",
        &[
            "bash",
            "shell",
            "exec",
            "execute",
            "execute_command",
            "run",
            "run_shell_command",
            "run_terminal_cmd",
            "terminal",
        ],
    ),
    ("start_program", &["start_server", "run_in_background"]),
    (
        "update_plan",
        &[
            "todowrite",
            "todo_write",
            "plan",
            "write_todos",
            "update_todos",
        ],
    ),
    (
        "read_web_page",
        &["webfetch", "web_fetch", "fetch", "fetch_url"],
    ),
    ("send_helper", &["task", "agent", "subagent"]),
];

/// Other names of an argument, by our own.
const KEYS: &[(&str, &[&str])] = &[
    (
        "path",
        &[
            "file_path",
            "filepath",
            "file",
            "filename",
            "file_name",
            "target_file",
            "dir",
            "directory",
            "folder",
        ],
    ),
    (
        "old_text",
        &["old_string", "old_str", "old", "search", "find"],
    ),
    (
        "new_text",
        &["new_string", "new_str", "new", "replace", "replacement"],
    ),
    (
        "content",
        &[
            "contents",
            "text",
            "code",
            "file_text",
            "file_content",
            "data",
        ],
    ),
    ("command", &["cmd", "command_line", "script"]),
    (
        "query",
        &["pattern", "q", "text", "search", "regex", "term"],
    ),
    ("name", &["pattern", "query", "glob"]),
    ("paths", &["files", "file_paths", "path"]),
    ("edits", &["changes", "replacements"]),
    ("new_path", &["to", "destination", "new_name", "target"]),
    ("url", &["link", "address", "uri"]),
    ("steps", &["todos", "plan", "tasks", "items"]),
    ("done", &["completed", "finished"]),
    ("from_line", &["offset", "start_line", "line", "start"]),
    ("job", &["prompt", "task", "description"]),
    ("note", &["text", "content", "memory"]),
];

fn plain(name: &str) -> String {
    let mut out = String::new();
    let mut small = false;
    for c in name.trim().chars() {
        if c.is_ascii_uppercase() {
            if small {
                out.push('_');
            }
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(if c == '-' || c == ' ' { '_' } else { c });
        }
        small = c.is_ascii_lowercase() || c.is_ascii_digit();
    }
    out
}

/// The name of an offered tool that this one stands for.
fn name(said: &str, offered: &[&str]) -> Option<String> {
    let last = said.rsplit(['.', ':', '/']).next().unwrap_or(said);
    let said = plain(last.split(['<', '(', '|']).next().unwrap_or(last));
    let has = |n: &str| offered.contains(&n).then(|| n.to_string());
    has(&said).or_else(|| {
        let (ours, _) = NAMES.iter().find(|(_, all)| all.contains(&said.as_str()))?;
        has(ours)
    })
}

/// Puts each argument under the name the tool knows. An argument that is there
/// already is never touched.
fn keys(args: &mut Map<String, Value>, wanted: &[String]) {
    for want in wanted {
        if args.contains_key(want) {
            continue;
        }
        let Some((_, others)) = KEYS.iter().find(|(k, _)| k == want) else {
            continue;
        };
        let found = others
            .iter()
            .find(|o| args.contains_key(**o) && !wanted.iter().any(|w| w == *o));
        if let Some(value) = found.and_then(|o| args.remove(*o)) {
            args.insert(want.clone(), value);
        }
    }
}

fn step_text(step: &Value) -> Option<String> {
    match step {
        Value::String(s) => Some(s.clone()),
        Value::Object(o) => [
            "step",
            "content",
            "title",
            "text",
            "task",
            "description",
            "name",
        ]
        .iter()
        .find_map(|k| o.get(*k)?.as_str())
        .map(String::from),
        _ => None,
    }
}

fn finished(step: &Value) -> bool {
    step["done"] == true
        || ["status", "state"]
            .iter()
            .any(|k| matches!(step[*k].as_str(), Some("completed" | "done" | "complete")))
}

/// The call as it was meant. `offered`: name and parameters of every tool the
/// model has right now.
pub fn call(mut call: ToolCall, offered: &[(&str, &Value)]) -> ToolCall {
    let names: Vec<&str> = offered.iter().map(|(n, _)| *n).collect();
    if !names.contains(&call.name.as_str()) {
        if let Some(name) = name(&call.name, &names) {
            call.name = name;
        }
    }
    let Some((_, schema)) = offered.iter().find(|(n, _)| *n == call.name) else {
        return call;
    };
    if let Value::String(text) = &call.args {
        if let Some(value) = json(text) {
            call.args = value;
        }
    }
    let wanted: Vec<String> = schema["properties"]
        .as_object()
        .map(|p| p.keys().cloned().collect())
        .unwrap_or_default();
    // {"arguments": {...}} around the real ones.
    for around in ["arguments", "parameters", "args", "input"] {
        let alone = call.args.as_object().is_some_and(|o| o.len() == 1);
        if alone && !wanted.iter().any(|w| w == around) && call.args[around].is_object() {
            call.args = call.args[around].take();
        }
    }
    // Connector tools have their own words; only ours are known here.
    if !super::tools::specs().iter().any(|t| *t.name == *call.name) {
        return call;
    }
    let Value::Object(args) = &mut call.args else {
        return call;
    };
    keys(args, &wanted);
    if call.name == "update_plan" {
        if let Some(Value::String(text)) = args.get("steps") {
            let steps: Vec<Value> = text
                .lines()
                .map(|l| {
                    l.trim()
                        .trim_start_matches(|c: char| "-*•.)".contains(c) || c.is_ascii_digit())
                })
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(Value::from)
                .collect();
            args.insert("steps".into(), steps.into());
        }
        if let Some(Value::Array(steps)) = args.get("steps") {
            if steps.iter().any(Value::is_object) {
                let done = steps.iter().take_while(|s| finished(s)).count();
                let texts: Vec<Value> = steps
                    .iter()
                    .filter_map(step_text)
                    .map(Value::from)
                    .collect();
                args.entry("done").or_insert(done.into());
                args.insert("steps".into(), texts.into());
            }
        }
    }
    if let Some(one @ Value::String(_)) = args.get("paths").cloned() {
        args.insert("paths".into(), Value::Array(vec![one]));
    }
    if let Some(Value::Object(_)) = args.get("edits") {
        let one = args.remove("edits").unwrap_or_default();
        args.insert("edits".into(), Value::Array(vec![one]));
    }
    if let Some(Value::Array(edits)) = args.get_mut("edits") {
        let wanted = ["path", "old_text", "new_text"].map(String::from);
        for edit in edits.iter_mut().filter_map(Value::as_object_mut) {
            keys(edit, &wanted);
        }
    }
    // ["npm", "test"] is the same as "npm test" when no part holds a space.
    if let Some(Value::Array(words)) = args.get("command") {
        let words: Option<Vec<&str>> = words
            .iter()
            .map(|w| {
                w.as_str()
                    .filter(|w| !w.is_empty() && !w.contains(char::is_whitespace))
            })
            .collect();
        if let Some(line) = words.map(|w| w.join(" ")) {
            args.insert("command".into(), line.into());
        }
    }
    call
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::tools;
    use serde_json::json;

    fn fix(name: &str, args: Value) -> (String, Value) {
        let specs = tools::specs();
        let offered: Vec<_> = specs.iter().map(|s| (&*s.name, &s.parameters)).collect();
        let out = call(
            ToolCall {
                name: name.into(),
                args,
            },
            &offered,
        );
        (out.name, out.args)
    }

    #[test]
    fn other_names_for_the_same_thing_are_understood() {
        for (name, args, ours, fixed) in [
            (
                "Read",
                json!({ "file_path": "a.js", "offset": 4 }),
                "read_file",
                json!({ "path": "a.js", "from_line": 4 }),
            ),
            (
                "functions.readFile",
                json!({ "path": "a.js" }),
                "read_file",
                json!({ "path": "a.js" }),
            ),
            (
                "str_replace",
                json!({ "path": "a", "old_str": "1", "new_str": "2" }),
                "edit_file",
                json!({ "path": "a", "old_text": "1", "new_text": "2" }),
            ),
            (
                "bash",
                json!({ "cmd": ["npm", "test"] }),
                "run_command",
                json!({ "command": "npm test" }),
            ),
            (
                "write_file",
                json!({ "arguments": { "filename": "a", "contents": "x" } }),
                "write_file",
                json!({ "path": "a", "content": "x" }),
            ),
            (
                "read_files",
                json!({ "paths": "a.js" }),
                "read_files",
                json!({ "paths": ["a.js"] }),
            ),
            (
                "TodoWrite",
                json!({ "todos": [{ "content": "Look", "status": "completed" }, { "content": "Do", "status": "pending" }] }),
                "update_plan",
                json!({ "steps": ["Look", "Do"], "done": 1 }),
            ),
            (
                "update_plan",
                json!({ "steps": "1. Look\n2. Do", "done": 0 }),
                "update_plan",
                json!({ "steps": ["Look", "Do"], "done": 0 }),
            ),
            (
                "edit_file",
                json!("{\"path\": \"a\", \"old_text\": \"1\", \"new_text\": \"2\",}"),
                "edit_file",
                json!({ "path": "a", "old_text": "1", "new_text": "2" }),
            ),
        ] {
            assert_eq!(fix(name, args), (ours.to_string(), fixed), "{name}");
        }
    }

    #[test]
    fn what_is_right_or_unknown_stays_as_it_is() {
        for (name, args) in [
            ("read_file", json!({ "path": "a", "file": "b" })),
            ("launch_missiles", json!({ "file": "b" })),
            (
                "write_file",
                json!({ "path": "a", "content": "{\"arguments\": {}}" }),
            ),
        ] {
            assert_eq!(fix(name, args.clone()), (name.to_string(), args));
        }
        // A tool that is not offered does not come back under another name.
        let out = call(
            ToolCall {
                name: "bash".into(),
                args: json!({}),
            },
            &[("read_file", &json!({}))],
        );
        assert_eq!(out.name, "bash");
    }

    #[test]
    fn slips_in_json_are_read_and_cut_off_texts_are_not() {
        for (text, value) in [
            ("```json\n{\"a\": 1}\n```", json!({ "a": 1 })),
            ("{\"a\": [1, 2,], }", json!({ "a": [1, 2] })),
            ("{\"a\": \"x\ny\"}", json!({ "a": "x\ny" })),
            (
                "{\"a\": True, \"b\": None}",
                json!({ "a": true, "b": null }),
            ),
            ("{}{\"a\": 1}", json!({ "a": 1 })),
            ("{\"a\": 1}}", json!({ "a": 1 })),
            ("{\"a\": 1}<|call|>", json!({ "a": 1 })),
            (
                "{\"a\": \"it\\'s, \\d True\"}",
                json!({ "a": "it's, \\d True" }),
            ),
        ] {
            assert_eq!(json(text), Some(value), "{text}");
        }
        for text in [
            "{\"path\": \"a.js\", \"content\": \"half of",
            "{\"path\": \"a.js\", \"content\": \"half\"",
            "{\"a\": 1}{\"b\": 2}",
            "{\"a\" 1}",
            "[1]x",
            "",
        ] {
            assert_eq!(json(text), None, "{text}");
        }
    }
}
