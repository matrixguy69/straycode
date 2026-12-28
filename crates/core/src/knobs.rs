//! What the user can change in a small game or page by hand, without a model.
//!
//! A page keeps these values in `knobs.js`: `window.KNOBS = { … };`. The file is
//! written by a model, so it is only ever read as text and never run. Changing a
//! value replaces exactly that value and leaves every other character alone.
//!
//! Before them the file may hold `window.MOODS = { … };`: names of moods, each
//! with the values some of the knobs have in it.

use crate::{agent::options::Closed, files, preview::may_show, Error, ErrorCode, Project, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{ops::Range, sync::Mutex};

pub const FILE: &str = "knobs.js";
const MOST_BYTES: usize = 64 * 1024;
/// The moods the app knows, from easy to hard.
pub const MOODS: [&str; 3] = ["chill", "normal", "insane"];
const MOST: usize = 12;
const MOST_OPTIONS: usize = 24;
const MOST_COLUMNS: usize = 6;
const MOST_ROWS: usize = 200;
/// Letters in a name, an option or a heading.
const NAME: usize = 60;
/// Letters in a text or in one field of a list.
const TEXT: usize = 500;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Knob {
    Range {
        #[serde(default)]
        id: String,
        name: String,
        min: f64,
        max: f64,
        step: f64,
        value: f64,
    },
    Choice {
        #[serde(default)]
        id: String,
        name: String,
        /// What is written into the file, and what the user reads.
        options: Vec<(String, String)>,
        value: String,
    },
    Colour {
        #[serde(default)]
        id: String,
        name: String,
        value: String,
    },
    Switch {
        #[serde(default)]
        id: String,
        name: String,
        value: bool,
    },
    Text {
        #[serde(default)]
        id: String,
        name: String,
        max: usize,
        value: String,
    },
    List {
        #[serde(default)]
        id: String,
        name: String,
        columns: Vec<String>,
        max: usize,
        value: Vec<Vec<String>>,
    },
}

fn letters(text: &str, most: usize) -> bool {
    text.chars().count() <= most
}

fn named(text: &str) -> bool {
    !text.trim().is_empty() && letters(text, NAME)
}

fn is_colour(text: &str) -> bool {
    text.strip_prefix('#')
        .is_some_and(|hex| hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
}

fn is_id(id: &str) -> bool {
    id.len() <= 31
        && id.starts_with(|c: char| c.is_ascii_lowercase())
        && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

impl Knob {
    pub fn id(&self) -> &str {
        match self {
            Self::Range { id, .. }
            | Self::Choice { id, .. }
            | Self::Colour { id, .. }
            | Self::Switch { id, .. }
            | Self::Text { id, .. }
            | Self::List { id, .. } => id,
        }
    }

    fn name(&self) -> &str {
        match self {
            Self::Range { name, .. }
            | Self::Choice { name, .. }
            | Self::Colour { name, .. }
            | Self::Switch { name, .. }
            | Self::Text { name, .. }
            | Self::List { name, .. } => name,
        }
    }

    pub fn value(&self) -> Value {
        match self {
            Self::Range { value, .. } => number(*value),
            Self::Choice { value, .. } | Self::Colour { value, .. } | Self::Text { value, .. } => {
                value.as_str().into()
            }
            Self::Switch { value, .. } => (*value).into(),
            Self::List { value, .. } => value.iter().map(|row| Value::from(row.clone())).collect(),
        }
    }

    /// The knob itself makes sense, whatever its value is.
    fn sound(&self) -> bool {
        named(self.name())
            && match self {
                Self::Range { min, max, step, .. } => min < max && *step > 0.0,
                Self::Choice { options, .. } => {
                    (1..=MOST_OPTIONS).contains(&options.len())
                        && options
                            .iter()
                            .all(|(is, reads)| letters(is, NAME) && named(reads))
                }
                Self::Text { max, .. } => (1..=TEXT).contains(max),
                Self::List { columns, max, .. } => {
                    (1..=MOST_COLUMNS).contains(&columns.len())
                        && columns.iter().all(|c| named(c))
                        && (1..=MOST_ROWS).contains(max)
                }
                _ => true,
            }
    }

    /// The same knob with another value. `Err` says why it can't have it.
    fn with(mut self, new: &Value) -> std::result::Result<Self, String> {
        const WRONG: &str = "That value does not fit here.";
        match &mut self {
            Self::Range {
                min, max, value, ..
            } => {
                let new = new.as_f64().ok_or(WRONG)?;
                if !(*min..=*max).contains(&new) {
                    return Err(format!("Choose a number from {min} to {max}."));
                }
                *value = new;
            }
            Self::Choice { options, value, .. } => {
                let new = new.as_str().ok_or(WRONG)?;
                if !options.iter().any(|(is, _)| is == new) {
                    return Err("That is not one of the choices.".into());
                }
                *value = new.into();
            }
            Self::Colour { value, .. } => {
                *value = new.as_str().filter(|c| is_colour(c)).ok_or(WRONG)?.into();
            }
            Self::Switch { value, .. } => *value = new.as_bool().ok_or(WRONG)?,
            Self::Text { max, value, .. } => {
                let new = new.as_str().ok_or(WRONG)?;
                if !letters(new, *max) {
                    return Err(format!("That is too long. {max} letters fit."));
                }
                *value = new.into();
            }
            Self::List {
                columns,
                max,
                value,
                ..
            } => {
                let rows: Vec<Vec<String>> =
                    serde_json::from_value(new.clone()).map_err(|_| WRONG)?;
                if rows.len() > *max {
                    return Err(format!("That is too much. {max} lines fit."));
                }
                if rows.iter().any(|row| row.len() != columns.len()) {
                    return Err(WRONG.into());
                }
                if rows.iter().flatten().any(|field| !letters(field, TEXT)) {
                    return Err(format!("One line is too long. {TEXT} letters fit."));
                }
                *value = rows;
            }
        }
        Ok(self)
    }
}

/// 4 and not 4.0, and nothing like 0.30000000000000004.
fn number(n: f64) -> Value {
    let n = (n * 1e9).round() / 1e9;
    if n.fract() == 0.0 && n.abs() < 1e15 {
        Value::from(n as i64)
    } else {
        Value::from(n)
    }
}

/// One knob and where its value stands in the text.
struct Found {
    knob: Knob,
    at: Range<usize>,
}

/// Goes over white space and, outside of the JSON, comments.
fn blank(text: &str, mut at: usize, comments: bool) -> usize {
    loop {
        let rest = &text[at..];
        let after = rest.trim_start_matches([' ', '\t', '\r', '\n']);
        at += rest.len() - after.len();
        if comments && after.starts_with("//") {
            at += after.find('\n').unwrap_or(after.len());
        } else if comments && after.starts_with("/*") {
            at += after.find("*/").map_or(after.len(), |end| end + 2);
        } else {
            return at;
        }
    }
}

/// The end of the JSON value that begins here. The JSON was checked before.
fn end_of(json: &str, from: usize) -> usize {
    let bytes = json.as_bytes();
    let (mut at, mut depth, mut text) = (from, 0usize, false);
    while at < bytes.len() {
        match bytes[at] {
            b'\\' if text => at += 1,
            b'"' => {
                text = !text;
                if !text && depth == 0 {
                    return at + 1;
                }
            }
            _ if text => {}
            b'{' | b'[' => depth += 1,
            b'}' | b']' if depth == 0 => return at,
            b'}' | b']' => {
                depth -= 1;
                if depth == 0 {
                    return at + 1;
                }
            }
            b',' | b' ' | b'\t' | b'\r' | b'\n' if depth == 0 => return at,
            _ => {}
        }
        at += 1;
    }
    bytes.len()
}

/// The names of an object in their order, and where their values stand.
/// `None` if it is no object or has a name twice: a browser and this app must
/// never understand it differently.
fn fields(json: &str, object: Range<usize>) -> Option<Vec<(String, Range<usize>)>> {
    let mut at = object.start;
    if json.as_bytes().get(at) != Some(&b'{') {
        return None;
    }
    let mut out: Vec<(String, Range<usize>)> = Vec::new();
    loop {
        at = blank(json, at + 1, false);
        if json.as_bytes().get(at) != Some(&b'"') {
            return Some(out);
        }
        let end = end_of(json, at);
        let name: String = serde_json::from_str(&json[at..end]).ok()?;
        // Over the colon.
        let from = blank(json, blank(json, end, false) + 1, false);
        let to = end_of(json, from);
        if out.iter().any(|(other, _)| *other == name) {
            return None;
        }
        out.push((name, from..to));
        at = blank(json, to, false);
        if json.as_bytes().get(at) != Some(&b',') {
            return Some(out);
        }
    }
}

/// Reads `name = {JSON};` from a place on: where the JSON is, whether a `;`
/// ends it, and where it goes on.
fn held(text: &str, at: usize, name: &str) -> Option<(Range<usize>, bool, usize)> {
    let after = at + text[at..].strip_prefix(name).map(|_| name.len())?;
    let equals = blank(text, after, true);
    text[equals..].strip_prefix('=')?;
    let from = blank(text, equals + 1, true);
    let mut read = serde_json::Deserializer::from_str(&text[from..]).into_iter::<Value>();
    read.next()?.ok()?;
    let to = from + read.byte_offset();
    let rest = blank(text, to, true);
    let ends = text[rest..].starts_with(';');
    let rest = if ends {
        blank(text, rest + 1, true)
    } else {
        rest
    };
    Some((from..to, ends, rest))
}

/// Where the moods and the knobs stand. `None` if there is anything else.
fn parts(text: &str) -> Option<(Option<Range<usize>>, Range<usize>)> {
    if text.len() > MOST_BYTES {
        return None;
    }
    let start = if text.starts_with('\u{feff}') { 3 } else { 0 };
    let mut at = blank(text, start, true);
    let mut moods = None;
    if text[at..].starts_with("window.MOODS") {
        let (json, ends, rest) = held(text, at, "window.MOODS")?;
        (moods, at) = (ends.then_some(json), rest);
        moods.as_ref()?;
    }
    let (knobs, _, rest) = held(text, at, "window.KNOBS")?;
    // Anything that follows could change the values behind our back.
    (rest == text.len()).then_some((moods, knobs))
}

/// `None` when the file is not of the agreed form.
fn find(text: &str) -> Option<Vec<Found>> {
    let all = fields(text, parts(text)?.1)?;
    if all.len() > MOST || !all.iter().all(|(id, _)| is_id(id)) {
        return None;
    }
    Some(
        all.into_iter()
            .filter_map(|(name, at)| {
                let inner = fields(text, at.clone())?;
                let value = inner.into_iter().find(|(name, _)| name == "value")?.1;
                let mut raw: Value = serde_json::from_str(&text[at]).ok()?;
                raw["id"] = name.into();
                // An unknown kind, or one with something wrong, is left out.
                let knob: Knob = serde_json::from_value(raw).ok()?;
                let is = knob.value();
                let knob = knob.sound().then_some(knob)?.with(&is).ok()?;
                Some(Found { knob, at: value })
            })
            .collect(),
    )
}

/// JSON that can't end the script it stands in, wherever it is put later.
fn safe(value: &Value) -> String {
    let json = value.to_string();
    let mut out = String::with_capacity(json.len());
    let mut letters = json.chars().peekable();
    while let Some(c) = letters.next() {
        match c {
            '<' if letters
                .peek()
                .is_some_and(|n| *n == '/' || *n == '!' || n.is_ascii_alphabetic()) =>
            {
                out.push_str("\\u003c");
            }
            '\u{2028}' => out.push_str("\\u2028"),
            '\u{2029}' => out.push_str("\\u2029"),
            c => out.push(c),
        }
    }
    out
}

fn written(knob: &Knob, eol: &str) -> String {
    let Knob::List { value, .. } = knob else {
        return safe(&knob.value());
    };
    let rows: Vec<String> = value
        .iter()
        .map(|row| {
            let fields: Vec<String> = row.iter().map(|f| safe(&f.as_str().into())).collect();
            format!("[{}]", fields.join(", "))
        })
        .collect();
    let line = format!("[{}]", rows.join(", "));
    if line.len() <= 80 {
        return line;
    }
    format!("[{eol}    {}{eol}  ]", rows.join(&format!(",{eol}    ")))
}

/// The text with one value changed.
fn changed(text: &str, id: &str, value: &Value) -> Result<String> {
    let gone = || {
        Error::new(
            ErrorCode::NotFound,
            "This can't be changed by hand any more.",
        )
    };
    let found = find(text)
        .and_then(|all| all.into_iter().find(|f| f.knob.id() == id))
        .ok_or_else(gone)?;
    let knob = found
        .knob
        .with(value)
        .map_err(|why| Error::new(ErrorCode::Invalid, why))?;
    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut out = text.to_string();
    out.replace_range(found.at, &written(&knob, eol));
    if out.len() > MOST_BYTES {
        return Err(Error::new(
            ErrorCode::TooLarge,
            "That is too much to keep here. Make it shorter.",
        ));
    }
    Ok(out)
}

/// The file's bytes, if it is there and may be shown. For a link both names count.
fn load(project: &Project, closed: &[String]) -> Option<String> {
    let bytes = crate::preview::read(project, &Closed::new(closed), FILE, MOST_BYTES as u64)?.1;
    String::from_utf8(bytes).ok()
}

/// What can be changed by hand. Empty when there is no such file, or not one of
/// the agreed form.
pub fn list(project: &Project, closed: &[String]) -> Vec<Knob> {
    load(project, closed)
        .and_then(|text| find(&text))
        .map(|all| all.into_iter().map(|f| f.knob).collect())
        .unwrap_or_default()
}

/// A mood and the values the knobs have in it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Mood {
    pub id: String,
    pub values: serde_json::Map<String, Value>,
}

/// The moods in the file that this app knows. A value its knob can't have is
/// left out, and a mood without any as well.
fn moods_in(text: &str) -> Vec<Mood> {
    let read = || {
        let all = fields(text, parts(text)?.0?)?;
        let knobs = find(text)?;
        let moods = MOODS.iter().filter_map(|mood| {
            let at = all.iter().find(|(name, _)| name == mood)?.1.clone();
            let values: serde_json::Map<_, _> = fields(text, at)?
                .into_iter()
                .filter_map(|(id, at)| {
                    let value: Value = serde_json::from_str(&text[at]).ok()?;
                    let knob = &knobs.iter().find(|f| f.knob.id() == id)?.knob;
                    Some((id, knob.clone().with(&value).ok()?.value()))
                })
                .collect();
            let id = (*mood).to_string();
            (!values.is_empty()).then_some(Mood { id, values })
        });
        Some(moods.collect())
    };
    read().unwrap_or_default()
}

/// The moods this page has. Most have none.
pub fn moods(project: &Project, closed: &[String]) -> Vec<Mood> {
    load(project, closed)
        .map(|text| moods_in(&text))
        .unwrap_or_default()
}

/// Turns all knobs of a mood at once and says how they stand then.
pub fn set_mood(project: &Project, closed: &[String], mood: &str) -> Result<Vec<Knob>> {
    save(project, closed, |text| {
        let mood = moods_in(text)
            .into_iter()
            .find(|m| m.id == mood)
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "There is no such mood here."))?;
        let mut new = text.to_string();
        for (id, value) in &mood.values {
            new = changed(&new, id, value)?;
        }
        Ok(new)
    })?;
    Ok(list(project, closed))
}

/// The file as it is once one of its moods was chosen, for each of them.
pub(crate) fn in_moods(text: &str) -> Vec<String> {
    let turn = |mood: &Mood| {
        mood.values
            .iter()
            .try_fold(text.to_string(), |new, (id, value)| {
                changed(&new, id, value).ok()
            })
    };
    moods_in(text).iter().filter_map(turn).collect()
}

/// Writes one value into the file.
pub fn set(project: &Project, closed: &[String], id: &str, value: &Value) -> Result<()> {
    save(project, closed, |text| changed(text, id, value))
}

fn save(
    project: &Project,
    closed: &[String],
    change: impl FnOnce(&str) -> Result<String>,
) -> Result<()> {
    // Two sliders let go at once must not undo each other.
    static ONE: Mutex<()> = Mutex::new(());
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let text = load(project, closed).unwrap_or_default();
    let new = change(&text)?;
    if new == text {
        return Ok(());
    }
    let to = project.resolve_for_write(FILE)?;
    let inside = to.strip_prefix(project.root()).unwrap_or(&to);
    if !may_show(
        &Closed::new(closed),
        &inside.to_string_lossy().replace('\\', "/"),
    ) {
        return Err(Error::forbidden("This file is closed."));
    }
    if std::fs::metadata(&to)?.permissions().readonly() {
        return Err(Error::new(
            ErrorCode::Io,
            "This file is read-only, so the change was not saved.",
        ));
    }
    files::replace_file(&to, new.as_bytes())
}

fn text(bytes: &[u8]) -> Option<&str> {
    std::str::from_utf8(bytes).ok()
}

/// Two states of the file that differ in nothing but values, so the difference
/// is the user's play and not somebody's work.
pub(crate) fn only_values_differ(a: &[u8], b: &[u8]) -> bool {
    let rest = |bytes| {
        let mut out = text(bytes)?.to_string();
        let all = find(&out)?;
        for f in all.iter().rev() {
            out.replace_range(f.at.clone(), "");
        }
        let ids: Vec<String> = all.iter().map(|f| f.knob.id().to_string()).collect();
        Some((ids, out))
    };
    a == b || rest(a).is_some_and(|a| rest(b) == Some(a))
}

/// `to`, with the values the user set since `from`, where `from` and `to` agree
/// on them. What the step from one to the other changes itself is left as in `to`.
pub(crate) fn carry(here: &[u8], from: &[u8], to: &[u8]) -> Vec<u8> {
    let read = |bytes| Some((text(bytes)?, find(text(bytes)?)?));
    let (Some((_, here)), Some((_, from)), Some((new, target))) =
        (read(here), read(from), read(to))
    else {
        return to.to_vec();
    };
    let value = |all: &[Found], id: &str| {
        all.iter()
            .find(|f| f.knob.id() == id)
            .map(|f| f.knob.value())
    };
    let mut new = new.to_string();
    for f in &here {
        let (id, is) = (f.knob.id(), f.knob.value());
        let was = value(&from, id);
        if was.as_ref() != Some(&is) && was == value(&target, id) {
            // A value that does not fit there any more stays as it is in `to`.
            if let Ok(with) = changed(&new, id, &is) {
                new = with;
            }
        }
    }
    new.into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;

    const GOOD: &str = r##"// What can be changed beside the game.
/* The app writes the values here. */
window.KNOBS = {
  "speed": { "name": "Speed", "kind": "range", "min": 1, "max": 10, "step": 0.5, "value": 4 },
  "hero": { "name": "Who you are", "kind": "choice", "options": [["snake", "Snake"], ["cat", "Cat"]], "value": "snake" },
  "colour": { "name": "Colour", "kind": "colour", "value": "#63c176" },
  "future": { "name": "Later", "kind": "sound", "value": { "a": [1, "}"] } },
  "walls": { "name": "Deadly walls", "kind": "switch", "value": true },
  "title": { "name": "Name", "kind": "text", "max": 40, "value": "Say \"value\": {;" },
  "cards": { "name": "Questions", "kind": "list", "columns": ["Question", "Answer"], "max": 3, "value": [["2 + 2", "4"]] }
};
"##;

    fn knobs(text: &str) -> Vec<Knob> {
        find(text)
            .map(|all| all.into_iter().map(|f| f.knob).collect())
            .unwrap_or_default()
    }

    fn one(rest: &str) -> String {
        format!(r#"window.KNOBS = {{ "a": {{ "name": "A", {rest} }} }};"#)
    }

    #[test]
    fn reads_the_agreed_form_in_its_order() {
        let all = knobs(GOOD);
        let ids: Vec<_> = all.iter().map(Knob::id).collect();
        assert_eq!(ids, ["speed", "hero", "colour", "walls", "title", "cards"]);
        assert_eq!(
            serde_json::to_value(&all[0]).unwrap(),
            json!({ "kind": "range", "id": "speed", "name": "Speed", "min": 1.0, "max": 10.0, "step": 0.5, "value": 4.0 })
        );
        assert_eq!(all[4].value(), r#"Say "value": {;"#);
        let windows = format!("\u{feff}{}", GOOD.replace('\n', "\r\n"));
        assert_eq!(knobs(&windows), all);
        assert_eq!(knobs(GOOD.trim_end().trim_end_matches(';')), all);
    }

    #[test]
    fn what_is_not_plain_data_is_no_knob_file() {
        let good = one(r#""kind": "switch", "value": true"#);
        assert_eq!(knobs(&good).len(), 1);
        for bad in [
            String::new(),
            "window.KNOBS".into(),
            "window.KNOBS = ".into(),
            "window.KNOBS = [];".into(),
            "window.KNOBSX = {};".into(),
            format!("alert(1); {good}"),
            format!("{good} fetch('https://evil.example')"),
            format!("{good} window.KNOBS.a.value = 1;"),
            good.replace("true", "steal()"),
            good.replace("\"name\"", "name"),
            good.replace("\"a\"", "\"__proto__\""),
            good.replace("\"a\"", "\"A\""),
            good.replace("\"a\"", &format!("\"{}\"", "a".repeat(32))),
            good.replace("{ \"a\"", r#"{ "a": {}, "a""#),
            format!("/* {good}"),
            format!("// {}", "x".repeat(MOST_BYTES)) + &good,
            format!("window.KNOBS = {}", "[".repeat(50_000)),
        ] {
            assert!(knobs(&bad).is_empty(), "{}", &bad[..bad.len().min(90)]);
        }
        let many = |n: usize| {
            let all: Vec<_> = (0..n)
                .map(|i| format!(r#""k{i}": {{"name":"K","kind":"switch","value":false}}"#))
                .collect();
            knobs(&format!("window.KNOBS = {{{}}};", all.join(","))).len()
        };
        assert_eq!((many(12), many(13)), (12, 0));
    }

    #[test]
    fn a_knob_with_something_wrong_is_left_out() {
        for bad in [
            r#""kind": "range", "min": 1, "max": 10, "step": 1, "value": 11"#,
            r#""kind": "range", "min": 5, "max": 5, "step": 1, "value": 5"#,
            r#""kind": "range", "min": 1, "max": 5, "step": 0, "value": 2"#,
            r#""kind": "range", "min": 1, "max": 5, "step": 1, "value": "2""#,
            r#""kind": "range", "min": 1, "max": 5, "step": 1"#,
            r#""kind": "choice", "options": [], "value": """#,
            r#""kind": "choice", "options": [["a", "A"]], "value": "b""#,
            r#""kind": "colour", "value": "red;background:url(//evil)""#,
            r#""kind": "switch", "value": 1"#,
            r#""kind": "switch", "value": true, "value": false"#,
            r#""kind": "text", "max": 2, "value": "long""#,
            r#""kind": "text", "max": 99999999, "value": """#,
            r#""kind": "list", "columns": ["A"], "max": 2, "value": [["a", "b"]]"#,
            r#""kind": "list", "columns": [], "max": 2, "value": []"#,
            r#""kind": "nothing", "value": true"#,
        ] {
            assert!(knobs(&one(bad)).is_empty(), "{bad}");
        }
    }

    #[test]
    fn a_change_touches_nothing_but_the_value() {
        let new = changed(GOOD, "speed", &json!(6)).unwrap();
        assert_eq!(new, GOOD.replace("\"value\": 4 }", "\"value\": 6 }"));
        assert!(changed(GOOD, "speed", &json!(0.1 + 0.2 + 1.0))
            .unwrap()
            .contains("\"value\": 1.3 }"));
        let cards = json!([
            ["What is the capital of France?", "Paris"],
            ["And of Italy, the one with the old stones?", "Rome"]
        ]);
        let list = changed(&GOOD.replace('\n', "\r\n"), "cards", &cards).unwrap();
        assert!(list.contains("\"value\": [\r\n    [\"What is"));
        assert!(!list.replace("\r\n", "").contains('\n'));
        assert_eq!(knobs(&list)[5].value(), cards);
        // Again and again leads to the same form.
        assert_eq!(changed(&list, "cards", &cards).unwrap(), list);
        for (id, value) in [
            ("speed", json!(99)),
            ("speed", json!("4")),
            ("speed", json!(null)),
            ("hero", json!("dog")),
            ("colour", json!("#12345")),
            ("colour", json!("#12345\u{e9}")),
            ("walls", json!("true")),
            ("title", json!("x".repeat(41))),
            ("cards", json!([["a"]])),
            ("cards", json!([["a", 1]])),
            ("cards", json!([["", ""], ["", ""], ["", ""], ["", ""]])),
            ("cards", json!([["", "x".repeat(TEXT + 1)]])),
        ] {
            let e = changed(GOOD, id, &value).unwrap_err();
            assert_eq!(e.code, ErrorCode::Invalid, "{id} {value}");
        }
        for id in ["future", "nobody", "__proto__", ""] {
            let e = changed(GOOD, id, &json!(1)).unwrap_err();
            assert_eq!(e.code, ErrorCode::NotFound, "{id}");
        }
    }

    #[test]
    fn a_text_cannot_break_out_of_the_file() {
        for evil in [
            "</script><script>x()",
            "</SCRIPT >",
            "<!--<script>",
            "\u{2028}x()\u{2029}",
            "\"};x();//",
            "\\\"};x()//",
            "a\nb\r\0",
            "I <3 cats < dogs",
        ] {
            let new = changed(GOOD, "title", &json!(evil)).unwrap();
            assert_eq!(knobs(&new)[4].value(), evil);
            let low = new.to_lowercase();
            assert!(!low.contains("</script") && !low.contains("<!--") && !low.contains("<script"));
            assert!(!new.contains(['\u{2028}', '\u{2029}', '\0']));
            assert_eq!(new.lines().count(), GOOD.lines().count());
            let row = json!([[evil, evil]]);
            let new = changed(GOOD, "cards", &row).unwrap();
            assert_eq!(knobs(&new)[5].value(), row);
            assert!(!new.to_lowercase().contains("</script"));
        }
        assert!(changed(GOOD, "title", &json!("I <3 you"))
            .unwrap()
            .contains("I <3 you"));
    }

    #[test]
    fn what_grows_too_large_is_refused() {
        let list = one(
            r#""kind": "list", "columns": ["A", "B", "C"], "max": 200, "value": [["a", "b", "c"]]"#,
        );
        let row = vec!["x".repeat(TEXT); 3];
        let e = changed(&list, "a", &json!(vec![row; 100])).unwrap_err();
        assert_eq!(e.code, ErrorCode::TooLarge);
    }

    #[test]
    fn only_an_open_file_of_the_project_is_read_and_written() {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("game");
        fs::create_dir(&root).unwrap();
        let p = Project::open(&root).unwrap();
        assert!(list(&p, &[]).is_empty());
        let e = set(&p, &[], "speed", &json!(5)).unwrap_err();
        assert_eq!(e.code, ErrorCode::NotFound);
        assert!(!root.join(FILE).exists(), "a change never makes the file");
        fs::write(root.join(FILE), GOOD).unwrap();
        assert_eq!(list(&p, &[]).len(), 6);
        set(&p, &[], "speed", &json!(5)).unwrap();
        assert_eq!(list(&p, &[])[0].value(), 5);
        for closed in ["*.js", "KNOBS.js", "/knobs.js"] {
            let closed = [closed.to_string()];
            assert!(list(&p, &closed).is_empty());
            assert!(set(&p, &closed, "speed", &json!(7)).is_err());
        }
        assert_eq!(list(&p, &[])[0].value(), 5);
        // Many at the same time: none is lost.
        std::thread::scope(|s| {
            for (id, value) in [
                ("speed", json!(9)),
                ("walls", json!(false)),
                ("title", json!("Mine")),
                ("hero", json!("cat")),
            ] {
                let p = &p;
                s.spawn(move || set(p, &[], id, &value).unwrap());
            }
        });
        let now: Vec<_> = list(&p, &[]).iter().map(Knob::value).collect();
        assert_eq!(
            (&now[0], &now[1], &now[3], &now[4]),
            (&json!(9), &json!("cat"), &json!(false), &json!("Mine"))
        );
    }

    #[test]
    fn play_is_told_from_work() {
        let set = |id, value| changed(GOOD, id, &value).unwrap().into_bytes();
        let good = GOOD.as_bytes();
        assert!(only_values_differ(good, &set("speed", json!(9))));
        let cards = json!([
            ["a long question that needs a line of its own", "yes"],
            ["another long one, so that it is broken", "no"]
        ]);
        assert!(only_values_differ(good, &set("cards", cards)));
        for work in [
            GOOD.replace("\"max\": 10", "\"max\": 20"),
            GOOD.replace("beside", "next to"),
            GOOD.replace("\"a\": [1", "\"a\": [2"),
            format!("{GOOD}x()"),
            "other".into(),
        ] {
            assert!(!only_values_differ(good, work.as_bytes()), "{work}");
        }
        assert!(!only_values_differ(b"\xff", b"\xfe"));
        // From is what a run left, to is what was there before it.
        let from = set("speed", json!(6));
        let here = changed(text(&from).unwrap(), "speed", &json!(8)).unwrap();
        let here = changed(&here, "hero", &json!("cat")).unwrap();
        let back = carry(here.as_bytes(), &from, good);
        assert_eq!(
            text(&back).unwrap(),
            changed(GOOD, "hero", &json!("cat")).unwrap(),
            "the run changed the speed, so that goes back; the hero is the user's"
        );
        assert_eq!(carry(here.as_bytes(), &from, b"other"), b"other");
    }

    #[test]
    fn a_mood_turns_only_knobs_there_are_to_values_they_can_have() {
        let moods = r#"window.MOODS = {
  "chill": { "speed": 2, "walls": false, "hero": "dragon", "nobody": 1, "__proto__": 1 },
  "insane": { "speed": 99 }, "secret": { "speed": 3 }
};
"#;
        let text = format!("{moods}{GOOD}");
        assert_eq!(knobs(&text), knobs(GOOD));
        assert_eq!(
            serde_json::to_value(moods_in(&text)).unwrap(),
            json!([{ "id": "chill", "values": { "speed": 2, "walls": false } }])
        );
        assert!(moods_in(GOOD).is_empty());
        for bad in [
            format!("{} {GOOD}", moods.trim_end().trim_end_matches(';')),
            format!("{moods} x(); {GOOD}"),
            format!("{GOOD}{moods}"),
            format!("{moods}{moods}{GOOD}"),
            format!("window.MOODS = steal(); {GOOD}"),
        ] {
            assert!(knobs(&bad).is_empty() && moods_in(&bad).is_empty(), "{bad}");
        }
        let twice = format!("window.MOODS = {{\"chill\":{{\"speed\":2}},\"chill\":{{}}}};{GOOD}");
        assert!(moods_in(&twice).is_empty());

        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join(FILE), &text).unwrap();
        let p = Project::open(t.path()).unwrap();
        assert!(set_mood(&p, &[], "normal").is_err());
        assert!(set_mood(&p, &["*.js".into()], "chill").is_err());
        let after = set_mood(&p, &[], "chill").unwrap();
        assert_eq!(
            (after[0].value(), after[3].value()),
            (json!(2), json!(false))
        );
        let file = fs::read_to_string(t.path().join(FILE)).unwrap();
        assert!(file.starts_with(moods), "the moods themselves stay");
        assert!(only_values_differ(text.as_bytes(), file.as_bytes()));
    }

    /// The things that come with the app must follow what they teach.
    #[test]
    fn the_starters_follow_the_agreed_form() {
        let all = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("starters");
        for folder in fs::read_dir(all).unwrap().flatten() {
            if folder.path().join(FILE).is_file() {
                let p = Project::open(&folder.path()).unwrap();
                let knobs = list(&p, &[]);
                assert!(!knobs.is_empty(), "{:?}", folder.path());
                let text = fs::read_to_string(folder.path().join(FILE)).unwrap();
                let moods = moods(&p, &[]);
                // All three or none, each with the same knobs, none left out.
                assert_eq!(
                    moods.len(),
                    if text.contains("window.MOODS") { 3 } else { 0 }
                );
                for mood in &moods {
                    let ids: Vec<_> = mood.values.keys().collect();
                    assert_eq!(ids, moods[0].values.keys().collect::<Vec<_>>());
                    for (id, value) in &mood.values {
                        let knob = knobs.iter().find(|k| k.id() == id).unwrap();
                        let normal = mood.id != "normal" || knob.value() == *value;
                        assert!(normal, "{:?}: normal is how it comes", folder.path());
                    }
                }
            }
        }
    }
}
