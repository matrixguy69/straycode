//! Shows a project's web page inside the app, as a browser would.
//!
//! A server of its own for one project: only on this PC, only for reading. Its
//! address holds a long random word as a name (`<word>.localhost`), so another
//! page or program can't guess it, and every page has an origin of its own that
//! is not the app's. Files that usually hold secrets, `.git` and what the user
//! closed to the agent are not served, because the page itself is written by a
//! model and may talk to the internet.
//!
//! One thing can be written: what the page keeps with `localStorage`, see
//! `kept.rs`. A page reaches only what its own project keeps, because this
//! server knows no other.

use crate::{
    agent::{options::Closed, policy::is_secret},
    kept::{Kept, Known, Pace},
    Error, ErrorCode, Project, Result,
};
use sha2::{Digest, Sha256};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex, MutexGuard, RwLock,
    },
    time::{Duration, Instant},
};

const MOST_BYTES: u64 = 50 * 1024 * 1024;
const MOST_AT_ONCE: usize = 32;

/// Lets the user point at a part of the page. It is only added to a page shown
/// inside the app, never to the file and never in the user's own browser.
const POINT: &str = include_str!("point.js");
const POINT_PATH: &str = "/.straycode-point.js";

/// The page with that script at its end.
fn with_pointing(html: Vec<u8>) -> Vec<u8> {
    let tag = format!("<script src=\"{POINT_PATH}\"></script>").into_bytes();
    let end = html
        .windows(7)
        .rposition(|w| w.eq_ignore_ascii_case(b"</body>"))
        .unwrap_or(html.len());
    let mut out = html;
    out.splice(end..end, tag);
    out
}

/// Gives back what the page saved the last time, before its own scripts run.
/// Only added inside the app as well.
const KEEP: &str = include_str!("keep.js");
const KEEP_PATH: &str = "/.straycode-keep";
/// One change a page hands on. The script sends less.
const MOST_CHANGE: usize = 1024 * 1024;

/// Whose windows may show a preview: the app's, and the page's own. A page on
/// the internet that got to know the address may not lay itself around it. The
/// window that looks at a page (`look.rs`) has nothing around it.
const FRAMES: &str = if cfg!(debug_assertions) {
    "frame-ancestors 'self' http://tauri.localhost tauri://localhost http://localhost:1420"
} else if cfg!(windows) {
    "frame-ancestors 'self' http://tauri.localhost"
} else {
    "frame-ancestors 'self' tauri://localhost"
};

/// Where the page's own things begin: after the doctype, `<html>` and `<head>`,
/// as far as they are there.
fn beginning(html: &[u8]) -> usize {
    let starts = |at: usize, what: &str| {
        html.get(at..at + what.len())
            .is_some_and(|w| w.eq_ignore_ascii_case(what.as_bytes()))
    };
    // The end of a tag. A sign in quotes does not end it.
    let after = |from: usize| {
        let mut quote = None;
        for (i, b) in html.iter().enumerate().skip(from) {
            match (quote, b) {
                (None, b'>') => return Some(i + 1),
                (None, b'"' | b'\'') => quote = Some(*b),
                (Some(q), b) if q == *b => quote = None,
                _ => {}
            }
        }
        None
    };
    let mut at = if html.starts_with(b"\xef\xbb\xbf") {
        3
    } else {
        0
    };
    let mut end = at;
    loop {
        while html.get(at).is_some_and(u8::is_ascii_whitespace) {
            at += 1;
        }
        let next = if starts(at, "<!--") {
            let rest = &html[at + 4..];
            rest.windows(3)
                .position(|w| w == b"-->")
                .map(|n| at + n + 7)
        } else {
            let tag = ["<!doctype", "<html", "<head"].iter().any(|tag| {
                let ends = |b: &u8| b.is_ascii_whitespace() || *b == b'>';
                starts(at, tag) && html.get(at + tag.len()).is_some_and(ends)
            });
            tag.then(|| after(at)).flatten()
        };
        let Some(next) = next else { return end };
        (at, end) = (next, next);
    }
}

fn with_keeping(html: Vec<u8>) -> Vec<u8> {
    let at = beginning(&html);
    let tag = format!("<script src=\"{KEEP_PATH}\"></script>").into_bytes();
    let mut out = html;
    out.splice(at..at, tag);
    out
}

/// Where the things of a page are kept, and whose they are.
struct Keeping {
    kept: Kept,
    home: PathBuf,
    pace: Pace,
    known: Known,
    /// Held while a change is read, so that only one is in memory.
    one: Mutex<()>,
}

struct Shared {
    project: Project,
    keeping: Option<Keeping>,
    closed: RwLock<Closed>,
    host: String,
    over: AtomicBool,
    busy: AtomicUsize,
    /// When it was last asked for something. An open page asks now and then.
    asked: Mutex<Instant>,
}

impl Shared {
    fn asked(&self) -> MutexGuard<'_, Instant> {
        self.asked.lock().unwrap_or_else(|e| e.into_inner())
    }
}

pub struct Preview {
    shared: Arc<Shared>,
    word: String,
    port: u16,
}

impl Preview {
    /// `keep`: where the page's things are kept, and the folder of the project
    /// they belong to. A task's own copy shares them with its project.
    pub fn start(
        project: Project,
        closed: &[String],
        keep: Option<(Kept, PathBuf)>,
    ) -> Result<Self> {
        let word = Sha256::digest(crate::signin::pkce()?.verifier)
            .iter()
            .take(16)
            .map(|b| format!("{b:02x}"))
            .collect();
        Self::start_at(project, closed, keep, word, 0)
    }

    /// With a word and a port of its own. Port 0 is any.
    fn start_at(
        project: Project,
        closed: &[String],
        keep: Option<(Kept, PathBuf)>,
        word: String,
        port: u16,
    ) -> Result<Self> {
        let listener = TcpListener::bind(("127.0.0.1", port))?;
        let port = listener.local_addr()?.port();
        let shared = Arc::new(Shared {
            project,
            keeping: keep.map(|(kept, home)| Keeping {
                kept,
                home,
                pace: Pace::default(),
                known: Known::default(),
                one: Mutex::default(),
            }),
            closed: RwLock::new(Closed::new(closed)),
            host: format!("{word}.localhost:{port}"),
            over: AtomicBool::new(false),
            busy: AtomicUsize::new(0),
            asked: Mutex::new(Instant::now()),
        });
        let mine = shared.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                if mine.over.load(Ordering::SeqCst) {
                    break;
                }
                let Ok(stream) = stream else { continue };
                if mine.busy.fetch_add(1, Ordering::SeqCst) >= MOST_AT_ONCE {
                    mine.busy.fetch_sub(1, Ordering::SeqCst);
                    continue;
                }
                let mine = mine.clone();
                std::thread::spawn(move || {
                    let _ = serve(&mine, &stream);
                    mine.busy.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });
        Ok(Self { shared, word, port })
    }

    pub fn root(&self) -> PathBuf {
        self.shared.project.root().to_path_buf()
    }

    pub fn close(&self, closed: &[String]) {
        *self
            .shared
            .closed
            .write()
            .unwrap_or_else(|e| e.into_inner()) = Closed::new(closed);
    }

    /// The address of a page. Only for something that may be shown.
    pub fn address(&self, page: &str) -> Result<String> {
        let page = page.trim_start_matches('/');
        if !allowed(&self.shared, page) {
            return Err(Error::forbidden("This file is not shown in the preview."));
        }
        let page: String = page
            .bytes()
            .map(|b| match b {
                b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'/' | b'.' | b'-' | b'_' => {
                    (b as char).to_string()
                }
                _ => format!("%{b:02X}"),
            })
            .collect();
        Ok(format!("http://{}/{page}", self.shared.host))
    }
}

impl Drop for Preview {
    fn drop(&mut self) {
        self.shared.over.store(true, Ordering::SeqCst);
        // Wakes the thread that waits for the next visitor.
        let _ = TcpStream::connect(("127.0.0.1", self.port));
    }
}

fn allowed(shared: &Shared, path: &str) -> bool {
    let closed = shared.closed.read().unwrap_or_else(|e| e.into_inner());
    may_show(&closed, path)
}

/// What a page written by a model may have: nothing secret, nothing closed.
pub(crate) fn may_show(closed: &Closed, path: &str) -> bool {
    let hidden = path
        .split('/')
        .any(|part| part.eq_ignore_ascii_case(".git"));
    !hidden && !is_secret(path) && !closed.covers(path)
}

/// The files the user closed, as the window saved its settings. For commands
/// that write or give away something: the core does not ask the window then.
pub fn closed_in(settings: Option<&str>) -> Vec<String> {
    settings
        .and_then(|json| serde_json::from_str::<serde_json::Value>(json).ok())
        .and_then(|all| serde_json::from_value(all.get("closed")?.clone()).ok())
        .unwrap_or_default()
}

/// Text in which `%20` and the like stand for bytes.
pub fn unpercent(text: &str) -> Option<String> {
    let mut out = Vec::new();
    let mut bytes = text.bytes();
    while let Some(b) = bytes.next() {
        if b != b'%' {
            out.push(b);
            continue;
        }
        let two = [bytes.next()?, bytes.next()?];
        out.push(u8::from_str_radix(std::str::from_utf8(&two).ok()?, 16).ok()?);
    }
    String::from_utf8(out).ok()
}

/// The path an address means. `None` if it is not a plain path.
pub(crate) fn decoded(path: &str) -> Option<String> {
    let text = unpercent(path)?;
    let plain = !text.contains(['\\', ':', '\0']) && !text.chars().any(char::is_control);
    plain.then_some(text)
}

pub(crate) fn kind(path: &str) -> &'static str {
    let ending = Path::new(path)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match ending.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" | "map" | "webmanifest" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "wasm" => "application/wasm",
        "glb" => "model/gltf-binary",
        "gltf" => "model/gltf+json",
        "xml" => "application/xml",
        "pdf" => "application/pdf",
        "txt" | "md" | "csv" | "glsl" | "vert" | "frag" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

const GONE: &str = "<!doctype html><meta charset=utf-8><title>Not found</title><style>body{font:16px system-ui;margin:3rem;color:#777}</style>This page is not in the project.";

/// The file for a path, and its name in the project. `None` for whatever is
/// missing, too large or not to be shown.
pub(crate) fn read(
    project: &Project,
    closed: &Closed,
    path: &str,
    most: u64,
) -> Option<(String, Vec<u8>)> {
    let mut path = path.trim_matches('/').to_string();
    if path.is_empty() || project.resolve(&path).ok()?.is_dir() {
        path = format!("{path}/index.html").trim_start_matches('/').into();
    }
    if !may_show(closed, &path) {
        return None;
    }
    let real = project.resolve(&path).ok()?;
    // A link may lead to a file with another name.
    let inside = real.strip_prefix(project.root()).ok()?;
    if !may_show(closed, &inside.to_string_lossy().replace('\\', "/")) {
        return None;
    }
    let meta = std::fs::metadata(&*real).ok()?;
    if !meta.is_file() || meta.len() > most {
        return None;
    }
    let bytes = std::fs::read(&*real).ok()?;
    Some((path, bytes))
}

fn find(shared: &Shared, path: &str) -> Option<(String, Vec<u8>)> {
    let closed = shared.closed.read().unwrap_or_else(|e| e.into_inner());
    read(&shared.project, &closed, path, MOST_BYTES)
}

fn serve(shared: &Shared, stream: &TcpStream) -> Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(20)))?;
    let mut lines = BufReader::new(stream.take(32 * 1024));
    let mut first = String::new();
    lines.read_line(&mut first)?;
    let mut host = String::new();
    // Set by the browser itself; a page can't pretend it.
    let (mut inside, mut script, mut own, mut origin) = (false, false, false, false);
    let mut length = None;
    loop {
        let mut line = String::new();
        if lines.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("host") {
                host = value.trim().to_ascii_lowercase();
            }
            if name.eq_ignore_ascii_case("sec-fetch-dest") {
                inside = value.trim() == "iframe";
                script = value.trim() == "script";
            }
            if name.eq_ignore_ascii_case("sec-fetch-site") {
                own = value.trim() == "same-origin";
            }
            if name.eq_ignore_ascii_case("origin") {
                origin = value.trim() == format!("http://{}", shared.host);
            }
            if name.eq_ignore_ascii_case("content-length") {
                length = value.trim().parse::<usize>().ok();
            }
        }
    }
    let mut words = first.split_whitespace();
    let (method, target) = (words.next().unwrap_or(""), words.next().unwrap_or(""));
    let mut out = stream;
    // Whoever does not know the word learns nothing, not even that this is it.
    if host != shared.host {
        out.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
        return Ok(());
    }
    *shared.asked() = Instant::now();
    let path = target.split(['?', '#']).next().unwrap_or("");
    let keeping = shared.keeping.as_ref().filter(|_| path == KEEP_PATH);
    if let (Some(keeping), "POST") = (keeping, method) {
        // Pages from elsewhere inside this one know its address. They are not it.
        let status = match length {
            _ if !own || !origin => "403 Forbidden",
            None => "411 Length Required",
            Some(n) if n > MOST_CHANGE => "413 Content Too Large",
            Some(n) if !keeping.pace.may(n) => "429 Too Many Requests",
            Some(n) => {
                // The others wait. Turned away, a page that closes would lose its last word.
                let _one = keeping.one.lock().unwrap_or_else(|e| e.into_inner());
                let mut body = vec![0; n];
                lines.get_mut().set_limit(n as u64);
                lines.read_exact(&mut body)?;
                match serde_json::from_slice(&body) {
                    Ok(change) => {
                        let k = keeping;
                        match k
                            .kept
                            .change(&k.home, change, &k.pace, &k.known, &shared.over)
                        {
                            Ok(()) => "204 No Content",
                            Err(_) => "500 Internal Server Error",
                        }
                    }
                    Err(_) => "400 Bad Request",
                }
            }
        };
        write!(
            out,
            "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        )?;
        return Ok(());
    }
    if method != "GET" && method != "HEAD" {
        out.write_all(b"HTTP/1.1 405 Method Not Allowed\r\nAllow: GET, HEAD\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
        return Ok(());
    }
    let found = if path == POINT_PATH {
        Some(("point.js".into(), POINT.into()))
    } else if let Some(Keeping {
        kept, home, known, ..
    }) = keeping
    {
        // Only as a script of this very page: another one could read it that way.
        (own && script).then(|| {
            // Without it the page begins all the same, and hands nothing on.
            let given = kept.give(home, known).unwrap_or_else(|_| "null".into());
            let code = KEEP.replacen("/*GIVEN*/ null", &given, 1);
            ("keep.js".into(), code.into())
        })
    } else {
        decoded(path).and_then(|p| find(shared, &p))
    };
    let (status, kind, body) = match found {
        Some((name, bytes)) if inside && kind(&name).starts_with("text/html") => {
            let page = with_pointing(bytes);
            let page = match shared.keeping {
                Some(_) => with_keeping(page),
                None => page,
            };
            ("200 OK", kind(&name), page)
        }
        Some((name, bytes)) => ("200 OK", kind(&name), bytes),
        None => ("404 Not Found", "text/html; charset=utf-8", GONE.into()),
    };
    write!(
        out,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: {FRAMES}\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    if method == "GET" {
        out.write_all(&body)?;
    }
    Ok(())
}

/// The previews that are open, one for each folder.
pub struct Previews {
    open: Mutex<Open>,
    pub kept: Kept,
}

#[derive(Default)]
struct Open {
    all: Vec<Preview>,
    /// The addresses of those that were ended. Opened again they are the same,
    /// so a page that slept meanwhile finds its server, and the browser what
    /// the page could not hand on.
    ended: Vec<(PathBuf, String, u16)>,
}

impl Open {
    /// Ends the longest unused ones, down to so many. A page that is open asks
    /// for something at least every minute, also while nobody sees it.
    fn make_room(&mut self, most: usize, unused: Duration) {
        while self.all.len() > most {
            let asked = |p: &Preview| *p.shared.asked();
            let Some(at) = (0..self.all.len()).min_by_key(|i| asked(&self.all[*i])) else {
                return;
            };
            if asked(&self.all[at]).elapsed() < unused {
                return;
            }
            let old = self.all.remove(at);
            self.ended.push((old.root(), old.word.clone(), old.port));
            if self.ended.len() > 50 {
                self.ended.remove(0);
            }
        }
    }
}

impl Previews {
    pub fn new(kept: Kept) -> Self {
        Self {
            open: Default::default(),
            kept,
        }
    }

    /// Forgets the best scores of all projects. The pages that are open go, or
    /// they would bring theirs back: their address has to be asked for again.
    pub fn clear_scores(&self) -> Result<usize> {
        *self.open.lock().unwrap_or_else(|e| e.into_inner()) = Open::default();
        self.kept.clear_scores()
    }

    /// `home` is the folder of the project, also when `project` is a task's copy.
    pub fn address(
        &self,
        project: Project,
        home: &Path,
        page: &str,
        closed: &[String],
    ) -> Result<String> {
        const MOST: usize = 3;
        const UNUSED: Duration = Duration::from_secs(5 * 60);
        let mut open = self.open.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(p) = open.all.iter().find(|p| p.root() == project.root()) {
            p.close(closed);
            *p.shared.asked() = Instant::now();
            return p.address(page);
        }
        open.make_room(MOST - 1, UNUSED);
        let keep = Some((self.kept.clone(), home.to_path_buf()));
        let before = open.ended.iter().position(|e| e.0 == project.root());
        let again = before.map(|at| open.ended.remove(at)).and_then(|e| {
            // Somebody else may have the port by now.
            Preview::start_at(project.clone(), closed, keep.clone(), e.1, e.2).ok()
        });
        let new = again.map_or_else(|| Preview::start(project, closed, keep), Ok);
        let new = new.map_err(|e| {
            Error::new(
                ErrorCode::Io,
                format!("The preview could not start: {}", e.message),
            )
        })?;
        let address = new.address(page);
        open.all.push(new);
        address
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(port: u16, host: &str, line: &str) -> (String, String) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(s, "{line} HTTP/1.1\r\nHost: {host}\r\n\r\n").unwrap();
        let mut all = Vec::new();
        s.read_to_end(&mut all).unwrap();
        let all = String::from_utf8_lossy(&all).into_owned();
        let (head, body) = all.split_once("\r\n\r\n").unwrap();
        (head.to_string(), body.to_string())
    }

    #[test]
    fn serves_the_project_and_nothing_else() {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("site");
        std::fs::create_dir_all(root.join("a b/.git")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        for (name, text) in [
            ("index.html", "<h1>Home</h1>"),
            ("style.css", "h1{}"),
            ("a b/index.html", "Sub"),
            (".env", "KEY=hunter2"),
            ("private.html", "closed"),
            (".git/config", "hunter2"),
        ] {
            std::fs::write(root.join(name), text).unwrap();
        }
        std::fs::write(t.path().join("outside.html"), "hunter2").unwrap();
        let p = Preview::start(
            Project::open(&root).unwrap(),
            &["private.html".into()],
            None,
        )
        .unwrap();
        let host = p.shared.host.clone();
        let get = |path: &str| ask(p.port, &host, &format!("GET {path}"));

        let (head, body) = get("/");
        assert!(head.starts_with("HTTP/1.1 200") && head.contains("text/html"));
        assert_eq!(body, "<h1>Home</h1>");
        assert!(get("/style.css?v=2").0.contains("text/css"));
        assert_eq!(get("/a%20b/").1, "Sub");
        assert_eq!(
            p.address("a b/index.html").unwrap(),
            format!("http://{host}/a%20b/index.html")
        );
        for bad in [
            "/.env",
            "/%2eenv",
            "/.ENV",
            "/.git/config",
            "/.GIT/config",
            "/private.html",
            "/../outside.html",
            "/%2e%2e/outside.html",
            "/..%5coutside.html",
            "/C:/Windows/win.ini",
            "/index.html::$DATA",
            "/a%00",
            "/%zz",
            "/missing",
            "/a%20b/.git",
        ] {
            let (head, body) = get(bad);
            assert!(head.starts_with("HTTP/1.1 404"), "{bad}: {head}");
            assert!(
                !body.contains("hunter2") && !body.contains("closed"),
                "{bad}"
            );
        }
        assert!(p.address(".env").is_err() && p.address("private.html").is_err());
        assert!(ask(p.port, &host, "POST /").0.starts_with("HTTP/1.1 405"));
        assert_eq!(ask(p.port, &host, "HEAD /").1, "");
    }

    #[test]
    fn the_closed_files_come_from_the_saved_settings() {
        let saved = r#"{"zoom":1,"closed":["*.txt","private/"]}"#;
        assert_eq!(closed_in(Some(saved)), ["*.txt", "private/"]);
        for none in [None, Some("no json"), Some("{}"), Some(r#"{"closed":[1]}"#)] {
            assert!(closed_in(none).is_empty());
        }
    }

    #[test]
    fn pointing_is_added_only_inside_the_app() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("index.html");
        std::fs::write(&file, "<body><h1>Hi</h1></BODY>").unwrap();
        std::fs::write(t.path().join("a.css"), "</body>").unwrap();
        let p = Preview::start(Project::open(t.path()).unwrap(), &[], None).unwrap();
        let host = p.shared.host.clone();
        let plain = ask(p.port, &host, "GET /").1;
        assert_eq!(plain, "<body><h1>Hi</h1></BODY>", "as in any browser");
        let framed = |path: &str| {
            let line = format!("GET {path} HTTP/1.1\r\nSec-Fetch-Dest: iframe\r\nX:");
            ask(p.port, &host, &line).1
        };
        assert_eq!(
            framed("/"),
            "<body><h1>Hi</h1><script src=\"/.straycode-point.js\"></script></BODY>"
        );
        assert_eq!(framed("/a.css"), "</body>");
        assert!(ask(p.port, &host, "GET /.straycode-point.js")
            .1
            .contains("Straycode"));
        assert_eq!(
            std::fs::read_to_string(file).unwrap(),
            "<body><h1>Hi</h1></BODY>"
        );
        assert_eq!(with_pointing(b"x".to_vec()).last(), Some(&b'>'));
    }

    /// As the browser sends it for a page's own request.
    fn post(p: &Preview, origin: &str, site: &str, body: &str) -> String {
        let line = format!(
            "POST {KEEP_PATH} HTTP/1.1\r\nOrigin: {origin}\r\nSec-Fetch-Site: {site}\r\nContent-Length: {}\r\nHost: {}\r\n\r\n{body}",
            body.len(),
            p.shared.host
        );
        let mut s = TcpStream::connect(("127.0.0.1", p.port)).unwrap();
        s.write_all(line.as_bytes()).unwrap();
        let mut all = Vec::new();
        let _ = s.read_to_end(&mut all);
        String::from_utf8_lossy(&all)
            .split_whitespace()
            .nth(1)
            .unwrap_or("")
            .into()
    }

    fn script(p: &Preview, site: &str, dest: &str) -> (String, String) {
        let line = format!(
            "GET {KEEP_PATH} HTTP/1.1\r\nSec-Fetch-Site: {site}\r\nSec-Fetch-Dest: {dest}\r\nX:"
        );
        ask(p.port, &p.shared.host, &line)
    }

    #[test]
    fn what_a_page_keeps_is_there_after_a_restart_and_only_for_its_project() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("data"));
        let open = |name: &str| {
            let root = t.path().join(name);
            std::fs::create_dir_all(&root).unwrap();
            std::fs::write(root.join("index.html"), "<!doctype html><head>").unwrap();
            let p = Project::open(&root).unwrap();
            let home = p.root().to_path_buf();
            Preview::start(p, &[], Some((kept.clone(), home))).unwrap()
        };
        let (a, b) = (open("a"), open("b"));
        let own = |p: &Preview| format!("http://{}", p.shared.host);
        let best = r#"{"set":[["best","4711"]]}"#;
        assert_eq!(post(&a, &own(&a), "same-origin", best), "204");

        // Another project's page, a page from the internet, one without an
        // origin, a program that leaves the signs out: none may write or read.
        for origin in [&own(&b), "https://evil.example", "null", ""] {
            for site in ["same-origin", "same-site", "cross-site", "none"] {
                assert_eq!(post(&a, origin, site, r#"{"gone":["best"]}"#), "403");
            }
        }
        assert_eq!(post(&a, &own(&a), "same-site", best), "403");
        for (site, dest) in [
            ("cross-site", "script"),
            ("same-site", "script"),
            ("none", "document"),
            ("same-origin", "empty"),
            ("same-origin", "iframe"),
        ] {
            let (head, body) = script(&a, site, dest);
            assert!(head.starts_with("HTTP/1.1 404") && !body.contains("4711"));
        }
        for bad in ["", "{", r#"{"set":[["a"]]}"#, r#"{"set":[[1,2]]}"#, "\u{0}"] {
            assert_eq!(post(&a, &own(&a), "same-origin", bad), "400", "{bad}");
        }
        // Said to be huge: refused before anything is read.
        let line = format!(
            "POST {KEEP_PATH} HTTP/1.1\r\nOrigin: {}\r\nSec-Fetch-Site: same-origin\r\nContent-Length: 99999999999\r\nX:",
            own(&a)
        );
        assert!(ask(a.port, &a.shared.host, &line).0.contains(" 413 "));
        // Nowhere else can anything be written.
        for path in [
            "/",
            "/index.html",
            "/.straycode-keep/x",
            "/%2estraycode-keep",
        ] {
            let (head, _) = ask(a.port, &a.shared.host, &format!("POST {path}"));
            assert!(head.starts_with("HTTP/1.1 405"), "{path}");
        }

        assert!(!script(&b, "same-origin", "script").1.contains("4711"));
        drop(a);
        let again = open("a");
        assert!(script(&again, "same-origin", "script")
            .1
            .contains(r#"new Map(given?.kept)"#));
        assert!(script(&again, "same-origin", "script")
            .1
            .contains(r#"[["best","4711"]]"#));
        let own = own(&again);
        assert!((0..2000).any(|_| post(&again, &own, "same-origin", "{}") == "429"));
        let files = std::fs::read_dir(t.path().join("a")).unwrap().count();
        assert_eq!(files, 1, "nothing is added to the project");
    }

    #[test]
    fn one_change_is_not_large_and_not_two_at_once() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("index.html"), "x").unwrap();
        let p = Project::open(t.path()).unwrap();
        let home = p.root().to_path_buf();
        let kept = Kept::new(t.path().join("data"));
        let p = Preview::start(p, &[], Some((kept, home))).unwrap();
        let own = format!("http://{}", p.shared.host);
        let much = format!(r#"{{"set":[["a","{}"]]}}"#, "x".repeat(MOST_CHANGE));
        assert_ne!(post(&p, &own, "same-origin", &much), "204");
        const { assert!(MOST_CHANGE <= 1024 * 1024) };

        // The first is slow. The second waits, and is not turned away.
        let one = p.shared.keeping.as_ref().unwrap().one.lock().unwrap();
        std::thread::scope(|s| {
            let small = r#"{"set":[["a","1"]]}"#;
            let second = s.spawn(|| post(&p, &own, "same-origin", small));
            std::thread::sleep(Duration::from_millis(200));
            assert!(!second.is_finished());
            drop(one);
            assert_eq!(second.join().unwrap(), "204");
        });
    }

    #[test]
    fn only_our_windows_may_show_it() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("index.html"), "x").unwrap();
        let p = Preview::start(Project::open(t.path()).unwrap(), &[], None).unwrap();
        for path in ["/", "/missing"] {
            let head = ask(p.port, &p.shared.host, &format!("GET {path}")).0;
            let line = head
                .lines()
                .find(|l| l.starts_with("Content-Security-Policy: frame-ancestors 'self' "))
                .expect(path);
            assert!(line.contains("tauri") && !line.contains('*'), "{line}");
        }
        // The address of the app's own window on Windows, as the settings make it.
        let config = include_str!("../../../src-tauri/tauri.conf.json");
        assert!(!config.contains("useHttpsScheme"));
        assert!(config.contains("\"devUrl\": \"http://localhost:1420\""));
    }

    #[test]
    fn the_longest_unused_one_ends_and_comes_back_where_it_was() {
        let t = tempfile::tempdir().unwrap();
        let all = Previews::new(Kept::new(t.path().join("data")));
        let go = |name: &str| {
            let root = t.path().join(name);
            let _ = std::fs::create_dir(&root);
            std::fs::write(root.join("index.html"), "x").unwrap();
            let project = Project::open(&root).unwrap();
            let home = project.root().to_path_buf();
            all.address(project, &home, "index.html", &[]).unwrap()
        };
        let answers = |address: &str| {
            let host = address.split('/').nth(2).unwrap();
            let port = host.split(':').nth(1).unwrap().parse::<u16>().unwrap();
            let to = ([127, 0, 0, 1], port).into();
            TcpStream::connect_timeout(&to, Duration::from_millis(1500)).is_ok()
                && ask(port, host, "GET /").0.contains("200 OK")
        };
        // Open ones stay, however many there are.
        let names = ["a", "b", "c", "d", "e"];
        let first = names.map(go);
        assert!(first.iter().all(|a| answers(a)));
        std::thread::sleep(Duration::from_millis(50));
        assert!(answers(&first[0]) && answers(&first[3]));
        all.open.lock().unwrap().make_room(2, Duration::ZERO);
        std::thread::sleep(Duration::from_millis(300));
        assert_eq!(
            first.each_ref().map(|a| answers(a)),
            [true, false, false, true, false]
        );
        assert_eq!(
            go("b"),
            first[1],
            "the same address, so nothing it holds is lost"
        );
        assert!(answers(&first[1]));
        // Not after the scores were cleared: then it would bring them back.
        all.open.lock().unwrap().make_room(0, Duration::ZERO);
        all.clear_scores().unwrap();
        assert_ne!(go("b"), first[1]);
    }

    #[test]
    fn clearing_the_scores_ends_open_pages() {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("a");
        std::fs::create_dir(&root).unwrap();
        std::fs::write(root.join("index.html"), "<p>").unwrap();
        let all = Previews::new(Kept::new(t.path().join("data")));
        let project = Project::open(&root).unwrap();
        let home = project.root().to_path_buf();
        let go = || {
            all.address(project.clone(), &home, "index.html", &[])
                .unwrap()
        };
        let first = go();
        assert_eq!(first, go());
        assert_eq!(all.clear_scores().unwrap(), 0);
        assert_ne!(first, go());
    }

    #[test]
    fn the_first_script_stands_before_everything_of_the_page() {
        for (before, after) in [
            (
                "<!DOCTYPE html>\n<html lang=\"a>b\">\n<!-- <head> --><HEAD>",
                "\n<title>x",
            ),
            ("<!doctype html>", "<script>x()</script><head>"),
            ("<html>", "<header>"),
            ("", "<h1>Hi</h1>"),
            ("", " just text"),
            ("", ""),
            ("\u{feff}<!doctype html>", "\n<p>"),
            ("", "<!-- never closed <head>"),
            ("", "<html lang='"),
        ] {
            let out = with_keeping(format!("{before}{after}").into_bytes());
            let tag = "<script src=\"/.straycode-keep\"></script>";
            assert_eq!(
                String::from_utf8(out).unwrap(),
                format!("{before}{tag}{after}")
            );
        }
    }

    #[test]
    fn only_who_knows_the_word_gets_an_answer_and_it_ends() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("index.html"), "hello").unwrap();
        let p = Preview::start(Project::open(t.path()).unwrap(), &[], None).unwrap();
        let port = p.port;
        // Another page on this PC, or a name on the internet that points here.
        for host in [
            format!("127.0.0.1:{port}"),
            format!("localhost:{port}"),
            format!("evil.example:{port}"),
            String::new(),
        ] {
            let (head, body) = ask(port, &host, "GET /");
            assert!(
                head.starts_with("HTTP/1.1 404") && body.is_empty(),
                "{host}"
            );
        }
        drop(p);
        std::thread::sleep(Duration::from_millis(200));
        let gone =
            TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(1500));
        assert!(gone.is_err(), "it still answers");
    }
}
