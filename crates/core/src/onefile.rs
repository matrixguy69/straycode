//! Makes one file of a page and everything it needs, to give to a friend.
//!
//! The page is written by a model and gets nothing here that the preview would
//! not show it: what is secret, closed or outside the project stays out. Nothing
//! is run and nothing is loaded from the internet. What can't be taken in is
//! said (`online`, `whole`), so that nobody sends a page that is half there.

use crate::{
    agent::options::Closed,
    envfile, files,
    preview::{decoded, kind, may_show, read},
    sandbox::check_name,
    Error, ErrorCode, Project, Result,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::path::{Path, PathBuf};

const MOST: usize = 25 * 1024 * 1024;
const MOST_CLIP: usize = 20 * 1024 * 1024;
/// Style sheets that ask for style sheets that ask for...
const DEEPEST: usize = 5;

const BADGE: &str = concat!(
    "<!-- made with Straycode -->",
    "<div style=\"all:initial;position:fixed;right:8px;bottom:6px;z-index:2147483647;",
    "pointer-events:none;padding:2px 7px;border-radius:6px;background:#0008;color:#fff;",
    "font:11px/1.5 system-ui,sans-serif;opacity:.75\">made with Straycode</div>",
    "<!-- /made with Straycode -->"
);

#[derive(Debug)]
pub struct Bundle {
    pub html: String,
    /// The page's own title, or nothing.
    pub title: String,
    /// It loads something from the internet.
    pub online: bool,
    /// Everything of its own is in it. False when it leads to other pages of the
    /// project, or asks for files that are missing or not to be shown.
    pub whole: bool,
}

/// Where an address in the page leads.
enum Place {
    /// Nowhere else: this page, or data.
    Here,
    Outside,
    /// A path in the project, and what follows a `#`.
    Local(String, String),
}

struct Packer<'a> {
    project: &'a Project,
    closed: Closed,
    page: String,
    /// The folder relative addresses of the page start from.
    dir: String,
    /// `<base>` leads to another server, so relative addresses do too.
    away: bool,
    taken: usize,
    online: bool,
    whole: bool,
    title: String,
    /// Where the page's body ends in what is written so far.
    corner: Option<usize>,
}

fn too_large() -> Error {
    Error::new(
        ErrorCode::TooLarge,
        "With everything in it, this is larger than 25 MB, too much for one file. Smaller pictures or sounds help.",
    )
}

fn in_parts() -> Error {
    Error::new(
        ErrorCode::Invalid,
        "The scripts of this page load each other as separate files, so it can't become one file. Ask for the page with all its scripts in one, then try again.",
    )
}

/// Where `what` begins, whatever the size of its letters.
fn seek(text: &str, what: &str, from: usize) -> Option<usize> {
    text.as_bytes()
        .get(from..)?
        .windows(what.len())
        .position(|w| w.eq_ignore_ascii_case(what.as_bytes()))
        .map(|at| at + from)
}

fn starts(text: &str, at: usize, what: &str) -> bool {
    text.as_bytes()
        .get(at..at + what.len())
        .is_some_and(|w| w.eq_ignore_ascii_case(what.as_bytes()))
}

fn space(text: &str, mut at: usize) -> usize {
    while text.as_bytes().get(at).is_some_and(u8::is_ascii_whitespace) {
        at += 1;
    }
    at
}

/// A folder and a relative address, as a browser puts them together.
fn join(dir: &str, path: &str) -> String {
    let mut parts: Vec<&str> = if path.starts_with('/') {
        Vec::new()
    } else {
        dir.split('/').filter(|p| !p.is_empty()).collect()
    };
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }
    parts.join("/")
}

fn folder_of(path: &str) -> String {
    path.rsplit_once('/').map_or("", |(dir, _)| dir).to_string()
}

fn unescape(text: &str) -> String {
    if !text.contains('&') {
        return text.into();
    }
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

struct Attr {
    name: String,
    value: Option<String>,
}

struct Tag {
    name: String,
    attrs: Vec<Attr>,
    /// `/>`
    empty: bool,
    changed: bool,
}

/// More of them than this in one tag are left out.
const MOST_ATTRS: usize = 300;

impl Tag {
    /// The tag that begins at `<`, and where it ends. `None` if it never does.
    fn read(text: &str, from: usize) -> Option<(Self, usize)> {
        let bytes = text.as_bytes();
        let until = |mut at: usize, stop: &[u8]| {
            while at < bytes.len() && !bytes[at].is_ascii_whitespace() && !stop.contains(&bytes[at])
            {
                at += 1;
            }
            at
        };
        let mut at = until(from + 1, b"/>");
        let mut tag = Self {
            name: text[from + 1..at].to_ascii_lowercase(),
            attrs: Vec::new(),
            empty: false,
            changed: false,
        };
        loop {
            at = space(text, at);
            match bytes.get(at)? {
                b'>' => return Some((tag, at + 1)),
                b'/' => {
                    tag.empty = bytes.get(at + 1) == Some(&b'>');
                    at += 1;
                    continue;
                }
                _ => {}
            }
            // A stray "=" at the front belongs to the name.
            let end = until(at + 1, b"/>=");
            let name = text.get(at..end)?.to_string();
            at = space(text, end);
            let mut value = None;
            if bytes.get(at) == Some(&b'=') {
                at = space(text, at + 1);
                let (start, end) = match bytes.get(at)? {
                    q @ (b'"' | b'\'') => {
                        let end = at + 1 + text[at + 1..].find(*q as char)?;
                        (at + 1, end)
                    }
                    _ => (at, until(at, b">")),
                };
                value = Some(unescape(&text[start..end]));
                at = if start > at { end + 1 } else { end };
            } else {
                at = end;
            }
            // Of two with one name the first counts, as in a browser. No honest tag
            // has hundreds, and looking through them would take forever.
            if tag.attrs.len() < MOST_ATTRS
                && !tag.attrs.iter().any(|a| a.name.eq_ignore_ascii_case(&name))
            {
                tag.attrs.push(Attr { name, value });
            }
        }
    }

    fn find(&self, name: &str) -> Option<&Attr> {
        self.attrs
            .iter()
            .find(|a| a.name.eq_ignore_ascii_case(name))
    }

    fn has(&self, name: &str) -> bool {
        self.find(name).is_some()
    }

    fn get(&self, name: &str) -> Option<String> {
        self.find(name)?.value.clone()
    }

    fn set(&mut self, name: &str, to: String) {
        self.changed = true;
        for a in &mut self.attrs {
            if a.name.eq_ignore_ascii_case(name) {
                a.value = Some(to);
                return;
            }
        }
        self.attrs.push(Attr {
            name: name.into(),
            value: Some(to),
        });
    }

    fn drop(&mut self, names: &[&str]) {
        self.changed = true;
        self.attrs
            .retain(|a| !names.iter().any(|n| a.name.eq_ignore_ascii_case(n)));
    }

    fn write(&self) -> String {
        let mut out = format!("<{}", self.name);
        for a in &self.attrs {
            out.push(' ');
            out.push_str(&a.name);
            if let Some(value) = &a.value {
                out.push_str("=\"");
                out.push_str(&value.replace('&', "&amp;").replace('"', "&quot;"));
                out.push('"');
            }
        }
        out.push_str(if self.empty { " />" } else { ">" });
        out
    }
}

/// The end of a string that begins at a quote. `None` when the line or the text
/// ends first, so that a quote in a pattern (`/"/`) does not swallow the rest.
fn string_end(text: &str, from: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let quote = bytes[from];
    let mut at = from + 1;
    while at < bytes.len() {
        match bytes[at] {
            b'\\' => at += 1,
            b'\n' if quote != b'`' => return None,
            b if b == quote => return Some(at),
            _ => {}
        }
        at += 1;
    }
    None
}

/// The end of a pattern (`/"/`) that begins at this slash. `None` for a division.
fn pattern_end(code: &str, from: usize) -> Option<usize> {
    let before = code[..from].trim_end();
    let begins = before.is_empty()
        || before.ends_with(|c: char| "(,=:[!&|?{};+>".contains(c))
        || before.ends_with("return");
    let mut class = false;
    let mut at = from + 1;
    let bytes = code.as_bytes();
    while begins && at < bytes.len() {
        match bytes[at] {
            b'\\' => at += 1,
            b'\n' => return None,
            b'[' => class = true,
            b']' => class = false,
            b'/' if !class => return Some(at),
            _ => {}
        }
        at += 1;
    }
    None
}

fn in_word(b: Option<&u8>) -> bool {
    b.is_some_and(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$') || *b >= 0x80)
}

impl Packer<'_> {
    fn place(&self, dir: &str, address: &str) -> Place {
        let address = address.trim();
        let scheme = address
            .split_once(':')
            .map(|(s, _)| s)
            .filter(|s| {
                s.starts_with(|c: char| c.is_ascii_alphabetic())
                    && s.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"+.-".contains(&b))
            })
            .map(str::to_ascii_lowercase);
        match scheme.as_deref() {
            Some("http" | "https" | "ws" | "wss") => return Place::Outside,
            // A file of this PC, which a friend does not have.
            Some("file") => return Place::Local(String::new(), String::new()),
            Some(one) if one.len() == 1 => return Place::Local(String::new(), String::new()),
            Some(_) => return Place::Here,
            None => {}
        }
        if address.starts_with("//") {
            return Place::Outside;
        }
        let (before, after) = match address.find('#') {
            Some(at) => address.split_at(at),
            None => (address, ""),
        };
        let path = before.split('?').next().unwrap_or("");
        if path.is_empty() {
            return Place::Here;
        }
        if self.away {
            return Place::Outside;
        }
        let path = decoded(path).map(|p| join(dir, &p)).unwrap_or_default();
        Place::Local(path, after.into())
    }

    fn weigh(&mut self, more: usize) -> Result<()> {
        self.taken += more;
        if self.taken > MOST {
            return Err(too_large());
        }
        Ok(())
    }

    /// A file of the project, if the preview would show it.
    fn take(&mut self, path: &str) -> Result<Option<Vec<u8>>> {
        if path.is_empty() {
            return Ok(None);
        }
        let Some((_, bytes)) = read(self.project, &self.closed, path, MOST as u64) else {
            let large = may_show(&self.closed, path)
                && self
                    .project
                    .resolve(path)
                    .ok()
                    .and_then(|real| std::fs::metadata(real).ok())
                    .is_some_and(|m| m.is_file() && m.len() > MOST as u64);
            return if large { Err(too_large()) } else { Ok(None) };
        };
        self.weigh(bytes.len())?;
        // Here, as they are: once a file is data in the page, a key in it can't be seen.
        envfile::refuse_with_key(self.project, "This page", &bytes)?;
        Ok(Some(bytes))
    }

    fn as_data(&mut self, path: &str, bytes: &[u8]) -> Result<String> {
        self.weigh(bytes.len() / 3)?;
        let kind = kind(path).replace("; ", ";");
        Ok(format!("data:{kind};base64,{}", STANDARD.encode(bytes)))
    }

    /// The thing at an address as data. `None` leaves the address as it is.
    fn data(&mut self, dir: &str, address: &str, deep: usize) -> Result<Option<String>> {
        let (path, after) = match self.place(dir, address) {
            Place::Here => return Ok(None),
            Place::Outside => {
                self.online = true;
                return Ok(None);
            }
            Place::Local(path, after) => (path, after),
        };
        let is = kind(&path);
        if is.starts_with("text/html") || deep > DEEPEST {
            self.whole = false;
            return Ok(None);
        }
        let Some(mut bytes) = self.take(&path)? else {
            self.whole = false;
            return Ok(None);
        };
        if is.starts_with("text/css") {
            let text = String::from_utf8_lossy(&bytes).into_owned();
            bytes = self.css(&text, &folder_of(&path), deep + 1)?.into_bytes();
        }
        Ok(Some(self.as_data(&path, &bytes)? + &after))
    }

    /// Styles with every picture, font and further style sheet in them.
    fn css(&mut self, text: &str, dir: &str, deep: usize) -> Result<String> {
        let text = text.trim_start_matches('\u{feff}');
        let bytes = text.as_bytes();
        let mut out = String::new();
        let (mut at, mut kept) = (0, 0);
        // An address that is never closed is none, and is not looked for again.
        let last = text.rfind(')').unwrap_or(0);
        while at < bytes.len() {
            // From where to where an address stands, with all that belongs to it.
            let found = match bytes[at] {
                b'/' if starts(text, at, "/*") => {
                    at = seek(text, "*/", at + 2).map_or(bytes.len(), |end| end + 2);
                    continue;
                }
                b'"' | b'\'' => {
                    at = string_end(text, at).unwrap_or(at) + 1;
                    continue;
                }
                b'@' if starts(text, at, "@import") => {
                    let from = space(text, at + 7);
                    match bytes.get(from) {
                        Some(b'"' | b'\'') => string_end(text, from)
                            .map(|end| (from, end + 1, text[from + 1..end].to_string())),
                        _ => {
                            at = from.max(at + 1);
                            continue;
                        }
                    }
                }
                b'u' | b'U'
                    if starts(text, at, "url(") && (at == 0 || !in_word(bytes.get(at - 1))) =>
                {
                    let from = space(text, at + 4);
                    match bytes.get(from) {
                        Some(b'"' | b'\'') => string_end(text, from).and_then(|end| {
                            let close = space(text, end + 1);
                            (bytes.get(close) == Some(&b')'))
                                .then(|| (at, close + 1, text[from + 1..end].to_string()))
                        }),
                        _ if from > last => None,
                        _ => text[from..].find(')').map(|end| {
                            (
                                at,
                                from + end + 1,
                                text[from..from + end].trim_end().to_string(),
                            )
                        }),
                    }
                }
                _ => {
                    at += 1;
                    continue;
                }
            };
            let Some((from, to, address)) = found else {
                at += 1;
                continue;
            };
            if let Some(data) = self.data(dir, &address, deep)? {
                out.push_str(&text[kept..from]);
                // Without quotes, so it can stand in an attribute too.
                out.push_str(&format!("url({data})"));
                kept = to;
            }
            at = to;
        }
        out.push_str(&text[kept..]);
        Ok(out)
    }

    /// What a script loads by name: `import x from "./other.js"`.
    fn import(&mut self, address: &str) -> Result<()> {
        match self.place(&self.dir, address) {
            Place::Outside => self.online = true,
            Place::Local(..) if address.starts_with(['.', '/']) => return Err(in_parts()),
            // A bare name works only with a list that says where it is.
            Place::Local(..) | Place::Here => {}
        }
        Ok(())
    }

    /// Where the name stands that an `import` or `export` at `at` asks for.
    fn asks(&mut self, code: &str, at: usize) -> Option<(usize, usize)> {
        let bytes = code.as_bytes();
        let import = starts(code, at, "import");
        let mut next = space(code, at + 6);
        let quoted = |b: Option<&u8>| matches!(b, Some(b'"' | b'\'' | b'`'));
        match bytes.get(next)? {
            b'(' if import => {
                next = space(code, next + 1);
                if !quoted(bytes.get(next)) {
                    // Decided while it runs: nobody can know.
                    self.whole = false;
                    return None;
                }
            }
            b'"' | b'\'' if import => {}
            b if *b == b'{' || *b == b'*' || (import && in_word(Some(b))) => {
                let start = next;
                while bytes.get(next).is_some_and(|b| {
                    in_word(Some(b)) || b.is_ascii_whitespace() || b"{},*".contains(b)
                }) {
                    next += 1;
                }
                if !quoted(bytes.get(next)) || !code[start..next].trim_end().ends_with("from") {
                    return None;
                }
            }
            _ => return None,
        }
        Some((next, string_end(code, next)?))
    }

    /// A script with the files it names as data: `new Audio("pop.mp3")`.
    fn js(&mut self, code: &str) -> Result<String> {
        const LOADS: [&str; 7] = [
            "fetch(",
            "WebSocket(",
            "EventSource(",
            "Audio(",
            "Worker(",
            ".src=",
            ".href=",
        ];
        let code = code.trim_start_matches('\u{feff}');
        let bytes = code.as_bytes();
        let mut out = String::new();
        let (mut at, mut kept) = (0, 0);
        while at < bytes.len() {
            match bytes[at] {
                b'/' if starts(code, at, "//") => {
                    at += code[at..].find('\n').unwrap_or(code.len() - at);
                }
                b'/' if starts(code, at, "/*") => {
                    at = seek(code, "*/", at + 2).map_or(bytes.len(), |end| end + 2);
                }
                b'/' => at = pattern_end(code, at).unwrap_or(at) + 1,
                b'i' | b'e'
                    if (code[at..].starts_with("import") || code[at..].starts_with("export"))
                        && !in_word(bytes.get(at + 6))
                        && (at == 0 || !(in_word(bytes.get(at - 1)) || bytes[at - 1] == b'.')) =>
                {
                    match self.asks(code, at) {
                        Some((from, end)) => {
                            self.import(&code[from + 1..end])?;
                            at = end + 1;
                        }
                        None => at += 6,
                    }
                }
                b'"' | b'\'' | b'`' => {
                    let Some(end) = string_end(code, at) else {
                        at += 1;
                        continue;
                    };
                    let name = &code[at + 1..end];
                    let plain =
                        name.len() < 300 && name.contains('.') && !name.contains(['\\', '$', '\n']);
                    if plain {
                        let before: String = code[..at]
                            .chars()
                            .rev()
                            .take(24)
                            .filter(|c| !c.is_whitespace())
                            .collect::<Vec<_>>()
                            .into_iter()
                            .rev()
                            .collect();
                        if let Some(data) =
                            self.named(name, LOADS.iter().any(|l| before.ends_with(l)))?
                        {
                            out.push_str(&code[kept..=at]);
                            out.push_str(&data);
                            kept = end;
                        }
                    }
                    at = end + 1;
                }
                _ => at += 1,
            }
        }
        out.push_str(&code[kept..]);
        Ok(out)
    }

    /// A text in a script that is the name of a file. `loads`: the script surely
    /// fetches it, so it counts when it is missing.
    fn named(&mut self, name: &str, loads: bool) -> Result<Option<String>> {
        let path = match self.place(&self.dir, name) {
            Place::Outside => {
                self.online |= loads;
                return Ok(None);
            }
            Place::Local(path, _) => path,
            Place::Here => return Ok(None),
        };
        let is = kind(&path);
        // Other pages and scripts can't be given as data, and what has no known
        // ending is hardly a file.
        let part = [
            "text/html",
            "text/css",
            "text/javascript",
            "model/gltf+json",
        ]
        .iter()
        .any(|p| is.starts_with(p));
        if part || is == "application/octet-stream" {
            let there =
                !path.is_empty() && self.project.resolve(&path).is_ok_and(|real| real.is_file());
            self.whole &= !(loads || (part && there && path != self.page));
            return Ok(None);
        }
        match self.take(&path)? {
            Some(bytes) => self.as_data(&path, &bytes).map(Some),
            None => {
                self.whole &= !loads;
                Ok(None)
            }
        }
    }

    /// `a.png 1x, b.png 2x`
    fn srcset(&mut self, text: &str) -> Result<String> {
        let mut out: Vec<String> = Vec::new();
        let mut rest = text;
        loop {
            rest = rest.trim_start_matches(|c: char| c.is_ascii_whitespace() || c == ',');
            if rest.is_empty() {
                return Ok(out.join(", "));
            }
            let end = rest
                .find(|c: char| c.is_ascii_whitespace())
                .unwrap_or(rest.len());
            let (word, after) = rest.split_at(end);
            let address = word.trim_end_matches(',');
            let size = if address.len() < word.len() {
                rest = after;
                ""
            } else {
                let end = after.find(',').unwrap_or(after.len());
                rest = &after[end..];
                after[..end].trim()
            };
            let dir = self.dir.clone();
            let data = self.data(&dir, address, 0)?;
            let address = data.as_deref().unwrap_or(address);
            out.push(format!("{address} {size}").trim_end().to_string());
        }
    }

    fn swap(&mut self, tag: &mut Tag, name: &str) -> Result<()> {
        if let Some(address) = tag.get(name) {
            let dir = self.dir.clone();
            if let Some(data) = self.data(&dir, &address, 0)? {
                tag.set(name, data);
            }
        }
        Ok(())
    }

    /// A `<link>` as it is written into the file. Nothing for what only prepares.
    fn link(&mut self, tag: &mut Tag) -> Result<Option<String>> {
        let rel = tag.get("rel").unwrap_or_default().to_ascii_lowercase();
        let is = |what: &str| rel.split_ascii_whitespace().any(|r| r == what);
        let place = self.place(&self.dir, &tag.get("href").unwrap_or_default());
        if is("stylesheet") {
            let path = match place {
                Place::Local(path, _) if !is("alternate") && !tag.has("disabled") => path,
                _ => {
                    self.swap(tag, "href")?;
                    return Ok(Some(tag.write()));
                }
            };
            let Some(bytes) = self.take(&path)? else {
                self.whole = false;
                return Ok(Some(tag.write()));
            };
            let text = String::from_utf8_lossy(&bytes).into_owned();
            let css = self.css(&text, &folder_of(&path), 1)?;
            tag.drop(&[
                "rel",
                "href",
                "type",
                "integrity",
                "crossorigin",
                "referrerpolicy",
            ]);
            tag.name = "style".into();
            tag.empty = false;
            return Ok(Some(format!("{}{}</style>", tag.write(), closed_css(&css))));
        }
        if ["preload", "modulepreload", "prefetch", "manifest"]
            .iter()
            .any(|r| is(r))
        {
            if matches!(place, Place::Local(..)) {
                return Ok(None);
            }
        } else if rel.contains("icon") {
            self.swap(tag, "href")?;
        }
        Ok(Some(tag.write()))
    }

    /// A `<script>` with what is in it, as it is written into the file.
    fn script(&mut self, tag: &mut Tag, inside: &str) -> Result<String> {
        let is = tag
            .get("type")
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase();
        let module = is == "module";
        let runs = module || is.is_empty() || is.ends_with("/javascript");
        let whole = |tag: &Tag, inside: &str| format!("{}{inside}</script>", tag.write());
        let Some(src) = tag.get("src") else {
            if is == "importmap" {
                if ["\"./", "\"../", "\"/"].iter().any(|p| inside.contains(p)) {
                    return Err(in_parts());
                }
                self.online |= inside.contains("https://") || inside.contains("http://");
            }
            let code = if runs {
                self.js(inside)?
            } else {
                inside.into()
            };
            return Ok(whole(tag, &code));
        };
        let path = match self.place(&self.dir, &src) {
            Place::Local(path, _) if runs => path,
            _ => {
                self.swap(tag, "src")?;
                return Ok(whole(tag, inside));
            }
        };
        let Some(bytes) = self.take(&path)? else {
            self.whole = false;
            return Ok(whole(tag, inside));
        };
        let code = self.js(&String::from_utf8_lossy(&bytes))?;
        tag.drop(&["integrity", "crossorigin", "referrerpolicy"]);
        // A script in the page can't wait until the page is there, and one with
        // these signs in it would end too early. As data both stay as they were.
        let waits = !module && (tag.has("defer") || tag.has("async"));
        let ends = seek(&code, "</script", 0).is_some() || code.contains("<!--");
        if waits || ends {
            let data = self.as_data("a.js", code.as_bytes())?;
            tag.set("src", data);
            return Ok(whole(tag, ""));
        }
        tag.drop(&["src"]);
        Ok(whole(tag, &code))
    }

    /// Everything else that can ask for a file.
    fn other(&mut self, tag: &mut Tag) -> Result<()> {
        match tag.name.as_str() {
            "img" | "source" | "audio" | "video" | "track" | "embed" | "input" => {
                self.swap(tag, "src")?;
                self.swap(tag, "poster")?;
                if let Some(set) = tag.get("srcset") {
                    let new = self.srcset(&set)?;
                    tag.set("srcset", new);
                }
            }
            "object" => self.swap(tag, "data")?,
            "image" | "feimage" => {
                self.swap(tag, "href")?;
                self.swap(tag, "xlink:href")?;
            }
            // Browsers take neither pages nor drawings to reuse from data.
            "iframe" | "frame" | "use" => {
                for name in ["src", "href", "xlink:href"] {
                    let address = tag.get(name).unwrap_or_default();
                    match self.place(&self.dir, &address) {
                        Place::Outside => self.online = true,
                        Place::Local(..) => self.whole = false,
                        Place::Here => {}
                    }
                }
            }
            "a" | "area" => {
                if let Place::Local(path, after) =
                    self.place(&self.dir, &tag.get("href").unwrap_or_default())
                {
                    if path == self.page {
                        tag.set("href", after);
                    } else if tag.has("download") {
                        self.swap(tag, "href")?;
                    } else {
                        self.whole = false;
                    }
                }
            }
            // Its own rules may forbid what stands in the page now.
            "meta" => {
                let rule = tag.get("http-equiv").unwrap_or_default();
                self.whole &= !rule.eq_ignore_ascii_case("content-security-policy");
            }
            _ => {}
        }
        if let Some(style) = tag.get("style") {
            let dir = self.dir.clone();
            let new = self.css(&style, &dir, 1)?;
            if new != style {
                tag.set("style", new);
            }
        }
        Ok(())
    }

    fn html(&mut self, text: &str) -> Result<String> {
        let mut out = String::with_capacity(text.len());
        let mut at = 0;
        let last = text.rfind('>').unwrap_or(0);
        while let Some(from) = text[at..].find('<').map(|i| i + at) {
            out.push_str(&text[at..from]);
            let next = text.as_bytes().get(from + 1).copied().unwrap_or(b' ');
            if text[from..].starts_with("<!--") {
                at = seek(text, "-->", from + 2).map_or(text.len(), |end| end + 3);
                out.push_str(&text[from..at]);
                continue;
            }
            if next == b'/' {
                let name = starts(text, from, "</body") && !in_word(text.as_bytes().get(from + 6));
                if name {
                    self.corner = Some(out.len());
                }
                out.push_str("</");
                at = from + 2;
                continue;
            }
            let read = next
                .is_ascii_alphabetic()
                .then(|| Tag::read(text, from))
                .flatten();
            let Some((mut tag, end)) = read else {
                // Nothing closes any more: the rest is only text.
                if from > last {
                    out.push_str(&text[from..]);
                    break;
                }
                out.push('<');
                at = from + 1;
                continue;
            };
            at = end;
            // What stands in these is not more of the page.
            let mut inside = "";
            if ["script", "style", "title", "textarea"].contains(&tag.name.as_str()) {
                let close = format!("</{}", tag.name);
                let mut to = seek(text, &close, end);
                while to.is_some_and(|to| in_word(text.as_bytes().get(to + close.len()))) {
                    to = to.and_then(|to| seek(text, &close, to + 1));
                }
                let to = to.unwrap_or(text.len());
                inside = &text[end..to];
                at = text[to..].find('>').map_or(text.len(), |i| to + i + 1);
            }
            match tag.name.as_str() {
                "base" => {
                    let href = tag.get("href").unwrap_or_default();
                    match self.place(&self.dir, &href) {
                        Place::Outside => {
                            self.away = true;
                            out.push_str(&tag.write());
                        }
                        Place::Local(path, _) => {
                            self.dir = if href.ends_with('/') {
                                path
                            } else {
                                folder_of(&path)
                            };
                        }
                        Place::Here => {}
                    }
                }
                "link" => out.push_str(&self.link(&mut tag)?.unwrap_or_default()),
                "script" => out.push_str(&self.script(&mut tag, inside)?),
                "style" => {
                    let dir = self.dir.clone();
                    let css = self.css(inside, &dir, 1)?;
                    out.push_str(&format!("{}{}</style>", tag.write(), closed_css(&css)));
                }
                "title" | "textarea" => {
                    if tag.name == "title" && self.title.is_empty() {
                        self.title = unescape(inside);
                    }
                    out.push_str(&text[from..at]);
                }
                _ => {
                    self.other(&mut tag)?;
                    if tag.changed {
                        out.push_str(&tag.write());
                    } else {
                        out.push_str(&text[from..end]);
                    }
                }
            }
            if out.len() > MOST {
                return Err(too_large());
            }
        }
        out.push_str(&text[at..]);
        Ok(out)
    }
}

/// Styles that can't end the element they stand in.
fn closed_css(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut at = 0;
    while let Some(end) = seek(css, "</style", at) {
        out.push_str(&css[at..=end]);
        out.push('\\');
        at = end + 1;
    }
    out + &css[at..]
}

/// The page with everything it needs in it.
pub fn pack(project: &Project, closed: &[String], page: &str, badge: bool) -> Result<Bundle> {
    let closed = Closed::new(closed);
    let no_page = || Error::new(ErrorCode::NotFound, "There is no page here to save.");
    let (page, bytes) = read(project, &closed, page, MOST as u64)
        .filter(|(path, _)| kind(path).starts_with("text/html"))
        .ok_or_else(no_page)?;
    let text = String::from_utf8(bytes).map_err(|_| {
        Error::new(
            ErrorCode::NotText,
            "This page is written in an old way (not UTF-8), so it can't be put into one file.",
        )
    })?;
    let mut packer = Packer {
        project,
        closed,
        dir: folder_of(&page),
        page,
        away: false,
        taken: 0,
        online: false,
        whole: true,
        title: String::new(),
        corner: None,
    };
    let mut html = packer.html(text.trim_start_matches('\u{feff}'))?;
    if badge {
        html.insert_str(packer.corner.unwrap_or(html.len()), BADGE);
    }
    // From a disk nobody says which letters these are; this mark does.
    html.insert(0, '\u{feff}');
    if html.len() > MOST {
        return Err(too_large());
    }
    Ok(Bundle {
        html,
        title: packer
            .title
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" "),
        online: packer.online,
        whole: packer.whole,
    })
}

/// A name for a file out of a title somebody wrote: letters, digits and a few signs.
pub fn file_name(title: &str, or: &str) -> String {
    let kept: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || "-_'()!&+,".contains(c) {
                c
            } else {
                ' '
            }
        })
        .collect();
    let mut name = String::new();
    for word in kept.split_whitespace() {
        if name.chars().count() + word.chars().count() > 60 {
            break;
        }
        if !name.is_empty() {
            name.push(' ');
        }
        name.push_str(word);
    }
    if name.is_empty() || check_name(&name).is_err() {
        or.into()
    } else {
        name
    }
}

/// The ending for a film, if these bytes are one.
pub fn clip_ending(bytes: &[u8], kind: &str) -> Result<&'static str> {
    if bytes.len() > MOST_CLIP {
        return Err(Error::new(
            ErrorCode::TooLarge,
            "This clip is larger than 20 MB. Make a shorter one.",
        ));
    }
    match kind {
        "video/mp4" if bytes.get(4..8) == Some(b"ftyp") => Ok("mp4"),
        "video/webm" if bytes.starts_with(b"\x1a\x45\xdf\xa3") => Ok("webm"),
        _ => Err(Error::new(
            ErrorCode::Invalid,
            "This is not a clip the app can save.",
        )),
    }
}

/// Writes to the place the user chose in Windows' own dialog. The ending is
/// always ours, so what a page made never becomes a program.
pub fn write_chosen(path: &Path, ending: &str, bytes: &[u8]) -> Result<PathBuf> {
    let mut path = path.to_path_buf();
    if !path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case(ending))
    {
        let mut name = path.file_name().unwrap_or_default().to_os_string();
        name.push(format!(".{ending}"));
        path.set_file_name(name);
        // The dialog asked about the other name, not about this one.
        if path.exists() {
            return Err(Error::new(
                ErrorCode::AlreadyExists,
                "A file with that name is there already. Choose another name.",
            ));
        }
    }
    files::replace_file(&path, bytes)?;
    Ok(path)
}

/// For tests, without a dialog: into this folder, under a name that is free.
pub fn write_free(folder: &Path, name: &str, ending: &str, bytes: &[u8]) -> Result<PathBuf> {
    std::fs::create_dir_all(folder)?;
    let mut path = folder.join(format!("{name}.{ending}"));
    let mut n = 1;
    while path.exists() {
        n += 1;
        path = folder.join(format!("{name} {n}.{ending}"));
    }
    write_chosen(&path, ending, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    struct Site {
        t: tempfile::TempDir,
        p: Project,
    }

    fn site(files: &[(&str, &str)]) -> Site {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("site");
        fs::create_dir(&root).unwrap();
        for (name, text) in files {
            let to = root.join(name);
            fs::create_dir_all(to.parent().unwrap()).unwrap();
            fs::write(to, text).unwrap();
        }
        let p = Project::open(&root).unwrap();
        Site { t, p }
    }

    impl Site {
        fn pack(&self) -> Bundle {
            pack(&self.p, &[], "index.html", false).unwrap()
        }
    }

    fn data(kind: &str, text: &str) -> String {
        format!("data:{kind};base64,{}", STANDARD.encode(text))
    }

    #[test]
    fn a_page_made_to_be_slow_is_still_read_at_once() {
        let began = std::time::Instant::now();
        for (page, style) in [
            ("<a ".repeat(400_000), String::new()),
            (format!("<a {}>", "b=1 c ".repeat(100_000)), String::new()),
            (
                "<link rel=stylesheet href=a.css>".into(),
                "url(".repeat(400_000),
            ),
        ] {
            let s = site(&[("index.html", &page), ("a.css", &style)]);
            assert!(!s.pack().html.is_empty());
        }
        assert!(began.elapsed().as_secs() < 20, "{:?}", began.elapsed());
    }

    #[test]
    fn everything_of_the_page_is_in_the_file() {
        let s = site(&[
            (
                "index.html",
                r##"<!DOCTYPE html><html><head><title> My
 &amp; Game </title>
<!-- <img src="a.png"> -->
<link rel="icon" href="a.png"><link rel="preload" href="a.png" as="image">
<LINK REL=stylesheet HREF='css/main.css?v=2' media="screen">
<script src="knobs.js"></script><script defer src="late.js"></script></head>
<body style="background:url(&quot;a.png&quot;)" data-x='1 > 0'>
<img src="a%20b.png" srcset="a.png, a.png 2x" alt="a"><a href="#x">x</a><a href="index.html">again</a>
<audio src="./pop.mp3"></audio><video poster="a.png"><source src="/film.mp4"></video>
<svg viewBox="0 0 1 1"><image href="a.png" /></svg>
<textarea><img src="a.png"></textarea>
<script type="module" src="game.js"></script>
<script>const c = "a.png"; if (1 <2) go(c)</script>
</body></html>"##,
            ),
            (
                "css/main.css",
                "@import \"more.css\";\n/* url(../a.png) */ @font-face{src:url( 'f.woff2' )}\nb::after{content:\"url(../a.png) </style>\"}\nb{background:url(../a.png)}",
            ),
            ("css/more.css", "i{background:URL(../a.png)}"),
            ("css/f.woff2", "font"),
            ("a.png", "PNG"),
            ("a b.png", "TWO"),
            ("pop.mp3", "MP3"),
            ("film.mp4", "MP4"),
            ("knobs.js", "window.KNOBS = {};"),
            ("late.js", "late()"),
            ("game.js", "new Audio('pop.mp3').play(); // \"a.png\"\nconst r = x.split(/[/\"]/, 4 / 2); const i = `a.png`; const n = \"none.png\";"),
        ]);
        let b = s.pack();
        let png = data("image/png", "PNG");
        assert_eq!(
            (b.title.as_str(), b.online, b.whole),
            ("My & Game", false, true)
        );
        assert!(b.html.starts_with("\u{feff}<!DOCTYPE html>"));
        let more = format!("i{{background:url({png})}}");
        for part in [
            "<!-- <img src=\"a.png\"> -->".to_string(),
            format!("<link rel=\"icon\" href=\"{png}\">\n<style media=\"screen\">@import url({});", data("text/css;charset=utf-8", &more)),
            "/* url(../a.png) */".into(),
            format!("src:url({})", data("font/woff2", "font")),
            "content:\"url(../a.png) <\\/style>\"".into(),
            format!("b{{background:url({png})}}</style>"),
            "<script>window.KNOBS = {};</script>".into(),
            format!("<script defer src=\"{}\"></script>", data("text/javascript;charset=utf-8", "late()")),
            format!("<body style=\"background:url({png})\" data-x=\"1 > 0\">"),
            format!("<img src=\"{}\" srcset=\"{png}, {png} 2x\" alt=\"a\"><a href=\"#x\">x</a><a href=\"\">", data("image/png", "TWO")),
            format!("<audio src=\"{}\">", data("audio/mpeg", "MP3")),
            format!("<source src=\"{}\">", data("video/mp4", "MP4")),
            format!("<svg viewBox=\"0 0 1 1\"><image href=\"{png}\" />"),
            "<textarea><img src=\"a.png\"></textarea>".into(),
            format!("<script type=\"module\">new Audio('{}').play(); // \"a.png\"\n", data("audio/mpeg", "MP3")),
            format!("const i = `{png}`; const n = \"none.png\";</script>"),
            format!("const c = \"{png}\"; if (1 <2) go(c)</script>"),
        ] {
            assert!(b.html.contains(&part), "{part}\n\n{}", b.html);
        }
        assert!(!b.html.contains("preload"));
    }

    #[test]
    fn a_script_or_style_cannot_break_out() {
        let evil = "const a = '</SCRIPT><img src=x>'; const b = '<!--<script>';";
        let s = site(&[
            (
                "index.html",
                "<link rel=stylesheet href=a.css><script src=a.js></script><p>end",
            ),
            ("a.js", evil),
            ("a.css", "a{content:'</STYLE ><script>x()</script>'}"),
        ]);
        let html = s.pack().html;
        let js = data("text/javascript;charset=utf-8", evil);
        assert!(
            html.contains(&format!("<script src=\"{js}\"></script><p>end")),
            "{html}"
        );
        assert_eq!(html.matches("</style").count(), 1);
        assert!(html.contains("<\\/STYLE >"), "{html}");
    }

    #[test]
    fn nothing_secret_closed_or_outside_goes_along() {
        let s = site(&[
            (
                "index.html",
                r#"<link rel=stylesheet href=.env><img src=".env"><img src="../out.png"><img src="%2e%2e/out.png">
<img src="private/me.png"><img src="..\out.png"><img src="C:/out.png"><img src="file:///C:/out.png">
<script src="secrets.js"></script><script src=".git/x.js"></script>
<script>fetch(".env"); fetch("private/me.png"); fetch("credentials.json")</script>
<style>@import ".env"; a{background:url(private/me.png)}</style><object data="id_rsa"></object>"#,
            ),
            (".env", "hunter2"),
            ("private/me.png", "hunter2"),
            ("secrets.js", "hunter2"),
            ("credentials.json", "hunter2"),
            ("id_rsa", "hunter2"),
            (".git/x.js", "hunter2"),
        ]);
        fs::write(s.t.path().join("out.png"), "hunter2").unwrap();
        let closed = ["private/".to_string()];
        let b = pack(&s.p, &closed, "index.html", true).unwrap();
        assert!(!b.whole);
        assert!(!b.html.contains("hunter2") && !b.html.contains(&STANDARD.encode("hunter2")));
        assert!(!b.html.contains("base64"));
        for page in [
            "../out.png",
            ".env",
            "private/me.png",
            "none.html",
            "C:/x.html",
            ".git/x.js",
        ] {
            assert!(pack(&s.p, &closed, page, false).is_err(), "{page}");
        }
        assert!(pack(&s.p, &["index.html".into()], "index.html", false).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn a_link_out_of_the_project_is_not_followed() {
        let s = site(&[("index.html", "<img src=link/a.png>")]);
        let out = s.t.path().join("out");
        fs::create_dir(&out).unwrap();
        fs::write(out.join("a.png"), "hunter2").unwrap();
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(s.p.root().join("link"))
            .arg(&out)
            .output()
            .unwrap();
        assert!(made.status.success());
        let b = s.pack();
        assert!(!b.whole && !b.html.contains("base64"));
    }

    #[test]
    fn it_says_what_needs_the_internet_or_is_not_in_it() {
        for (page, online, whole) in [
            (
                "<script src='https://cdn.example/x.js'></script>",
                true,
                true,
            ),
            ("<img src=//example.com/x.png>", true, true),
            (
                "<style>@import url(https://fonts.example/x);</style>",
                true,
                true,
            ),
            (
                "<script>fetch('https://api.example/x')</script>",
                true,
                true,
            ),
            (
                "<script type=module>import x from 'https://esm.example/x'</script>",
                true,
                true,
            ),
            (
                "<base href='https://example.com/'><img src=a.png>",
                true,
                true,
            ),
            ("<a href='https://example.com'>x</a>", false, true),
            (
                "<script>const ns = 'http://www.w3.org/2000/svg'</script>",
                false,
                true,
            ),
            ("<a href=two.html>x</a>", false, false),
            ("<iframe src=two.html></iframe>", false, false),
            ("<script>location.href = 'two.html'</script>", false, false),
            ("<img src=gone.png>", false, false),
            ("<script>import(name)</script>", false, false),
            ("<base href='sub/'><img src=b.png>", false, true),
            ("<img src='data:image/png;base64,AA=='>", false, true),
        ] {
            let s = site(&[("index.html", page), ("two.html", "2"), ("sub/b.png", "B")]);
            let b = s.pack();
            assert_eq!((b.online, b.whole), (online, whole), "{page}\n{}", b.html);
            assert!(
                !online || b.html.contains("example"),
                "left as it was: {page}"
            );
        }
    }

    #[test]
    fn a_key_is_seen_before_its_file_is_encoded() {
        let key = "sk-proj-Zt7Qm2Vx9Lr4Nc8Ha3Kd6Wp1Ys5Bf0Ge";
        let env = format!("OPENAI_API_KEY={key}\n");
        let script = format!("const k = \"{key}\"; // </script");
        for page in [
            "<script defer src=a.js></script>",
            "<script src=a.js></script>",
            "<img src=a.js>",
        ] {
            let s = site(&[("index.html", page), ("a.js", &script), (".env", &env)]);
            let refused = pack(&s.p, &[], "index.html", false);
            let e = refused.expect_err(page);
            assert!(e.message.contains("OPENAI_API_KEY") && !e.message.contains(key));
        }
    }

    #[test]
    fn scripts_in_parts_are_refused_honestly() {
        for code in [
            "import { a } from './b.js'",
            "import a, * as c from \"../b.js\";",
            "import './b.js'",
            "import\n{\n a,\n b\n} from '/b.js'",
            "const b = await import('./b.js')",
            "const b = await import(`./b.js`)",
            "export * from './b.js'",
            "export { a } from './b.js'",
        ] {
            let s = site(&[
                ("index.html", "<script type=module src=a.js></script>"),
                ("a.js", code),
                ("b.js", ""),
            ]);
            let e = pack(&s.p, &[], "index.html", false).expect_err(code);
            assert!(e.message.contains("one file"), "{code}");
            let s = site(&[(
                "index.html",
                &format!("<script type=module>{code}</script>"),
            )]);
            assert!(pack(&s.p, &[], "index.html", false).is_err(), "{code}");
        }
        for code in [
            "// import a from './b.js'",
            "const important = './b.js'",
            "x.import('./b.js')",
            "export const from = './b'",
            "export { a };\nconst s = './b.js'",
            "import.meta.url",
        ] {
            let s = site(&[(
                "index.html",
                &format!("<script type=module>{code}</script>"),
            )]);
            assert!(s.pack().html.contains(code), "{code}");
        }
        let s = site(&[(
            "index.html",
            r#"<script type="importmap">{"imports":{"x":"./x.js"}}</script>"#,
        )]);
        assert!(pack(&s.p, &[], "index.html", false).is_err());
    }

    #[test]
    fn size_and_depth_have_an_end() {
        let s = site(&[
            ("index.html", "<img src=big.png><img src=big.png>"),
            ("big.png", &"x".repeat(MOST / 2)),
        ]);
        let e = pack(&s.p, &[], "index.html", false).unwrap_err();
        assert_eq!(e.code, ErrorCode::TooLarge);
        fs::write(s.p.root().join("big.png"), vec![0; MOST + 1]).unwrap();
        let e = pack(&s.p, &[], "index.html", false).unwrap_err();
        assert_eq!(e.code, ErrorCode::TooLarge);
        let s = site(&[
            ("index.html", "<link rel=stylesheet href=a.css>"),
            ("a.css", "@import 'a.css'; @import 'a.css';"),
        ]);
        assert!(!s.pack().whole);
        // Broken pages end too, and lose nothing.
        for odd in [
            "<",
            "<a",
            "<a b='",
            "<script>x",
            "<style>a{",
            "<!--",
            "<title>",
            "a<b>c</",
            "<p =x y= >\u{e9}<\u{e9}>",
        ] {
            let s = site(&[("index.html", odd)]);
            assert!(s.pack().html.len() >= odd.len(), "{odd}");
        }
    }

    #[test]
    fn the_line_about_us_only_when_wanted_and_in_the_body() {
        let page = "<body><script>const x = '</body>'</script><p>Hi</p></BODY></html>";
        let s = site(&[("index.html", page)]);
        assert_eq!(s.pack().html, format!("\u{feff}{page}"));
        let b = pack(&s.p, &[], "", true).unwrap();
        assert!(b
            .html
            .ends_with("<!-- /made with Straycode --></BODY></html>"));
        assert!(!BADGE.contains("http") && !BADGE.contains("href") && !BADGE.contains("url("));
    }

    /// What comes with the app can be given to a friend as it is.
    #[test]
    fn every_starter_fits_into_one_file() {
        let all = Path::new(env!("CARGO_MANIFEST_DIR")).join("starters");
        for folder in fs::read_dir(all).unwrap().flatten() {
            if folder.path().join("index.html").is_file() {
                let p = Project::open(&folder.path()).unwrap();
                // The bot shares its answers with the page, so they are two parts,
                // and the site with React has to be built first.
                if ["chat-bot", "react-site"]
                    .iter()
                    .any(|n| folder.file_name() == *n)
                {
                    assert!(pack(&p, &[], "index.html", true).is_err());
                    continue;
                }
                let b = pack(&p, &[], "index.html", true).unwrap();
                assert!(b.whole && !b.online, "{:?}", folder.path());
                assert!(!b.html.contains("<script src"), "{:?}", folder.path());
            }
        }
    }

    #[test]
    fn names_places_and_clips() {
        for (title, name) in [
            ("Snake", "Snake"),
            ("Snake: the  game?", "Snake the game"),
            ("../../evil", "evil"),
            ("C:\\Windows\\x", "C Windows x"),
            ("NUL", "my page"),
            ("\u{202e}\u{1f408}", "my page"),
            ("Mücke's Spiel!", "Mücke's Spiel!"),
        ] {
            assert_eq!(file_name(title, "my page"), name);
        }
        assert!(file_name(&"word ".repeat(50), "x").len() <= 60);
        let t = tempfile::tempdir().unwrap();
        let first = write_free(&t.path().join("saved"), "Snake", "html", b"1").unwrap();
        let second = write_free(&t.path().join("saved"), "Snake", "html", b"2").unwrap();
        assert!(first.ends_with("Snake.html") && second.ends_with("Snake 2.html"));
        // Another ending is never written, and nothing is replaced unasked.
        let odd = write_chosen(&t.path().join("a.exe"), "html", b"3").unwrap();
        assert!(odd.ends_with("a.exe.html"));
        assert!(write_chosen(&t.path().join("a.exe"), "html", b"4").is_err());
        assert_eq!(fs::read(odd).unwrap(), b"3");

        assert_eq!(
            clip_ending(b"\0\0\0\x18ftypisom", "video/mp4").unwrap(),
            "mp4"
        );
        assert_eq!(
            clip_ending(b"\x1a\x45\xdf\xa3..", "video/webm").unwrap(),
            "webm"
        );
        for (bytes, kind) in [
            (&b"MZ\x90\0"[..], "video/mp4"),
            (b"", "video/mp4"),
            (b"\0\0\0\x18ftypisom", "video/webm"),
            (b"\0\0\0\x18ftypisom", "text/html"),
        ] {
            assert!(clip_ending(bytes, kind).is_err());
        }
        let e = clip_ending(&vec![0; MOST_CLIP + 1], "video/mp4").unwrap_err();
        assert_eq!(e.code, ErrorCode::TooLarge);
    }
}
