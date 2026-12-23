//! Shows a project's web page inside the app, as a browser would.
//!
//! A server of its own for one project: only on this PC, only for reading. Its
//! address holds a long random word as a name (`<word>.localhost`), so another
//! page or program can't guess it, and every page has an origin of its own that
//! is not the app's. Files that usually hold secrets, `.git` and what the user
//! closed to the agent are not served, because the page itself is written by a
//! model and may talk to the internet.

use crate::{
    agent::{options::Closed, policy::is_secret},
    Error, ErrorCode, Project, Result,
};
use sha2::{Digest, Sha256};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, RwLock,
    },
    time::Duration,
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

struct Shared {
    project: Project,
    closed: RwLock<Closed>,
    host: String,
    over: AtomicBool,
    busy: AtomicUsize,
}

pub struct Preview {
    shared: Arc<Shared>,
    port: u16,
}

impl Preview {
    pub fn start(project: Project, closed: &[String]) -> Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let port = listener.local_addr()?.port();
        let word: String = Sha256::digest(crate::signin::pkce()?.verifier)
            .iter()
            .take(16)
            .map(|b| format!("{b:02x}"))
            .collect();
        let shared = Arc::new(Shared {
            project,
            closed: RwLock::new(Closed::new(closed)),
            host: format!("{word}.localhost:{port}"),
            over: AtomicBool::new(false),
            busy: AtomicUsize::new(0),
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
        Ok(Self { shared, port })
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
    let mut inside = false;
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
    if method != "GET" && method != "HEAD" {
        out.write_all(b"HTTP/1.1 405 Method Not Allowed\r\nAllow: GET, HEAD\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
        return Ok(());
    }
    let path = target.split(['?', '#']).next().unwrap_or("");
    let found = if path == POINT_PATH {
        Some(("point.js".into(), POINT.into()))
    } else {
        decoded(path).and_then(|p| find(shared, &p))
    };
    let (status, kind, body) = match found {
        Some((name, bytes)) if inside && kind(&name).starts_with("text/html") => {
            ("200 OK", kind(&name), with_pointing(bytes))
        }
        Some((name, bytes)) => ("200 OK", kind(&name), bytes),
        None => ("404 Not Found", "text/html; charset=utf-8", GONE.into()),
    };
    write!(
        out,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    if method == "GET" {
        out.write_all(&body)?;
    }
    Ok(())
}

/// The previews that are open, one for each folder.
#[derive(Default)]
pub struct Previews(std::sync::Mutex<Vec<Preview>>);

impl Previews {
    pub fn address(&self, project: Project, page: &str, closed: &[String]) -> Result<String> {
        const MOST: usize = 3;
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(p) = all.iter().find(|p| p.root() == project.root()) {
            p.close(closed);
            return p.address(page);
        }
        if all.len() >= MOST {
            all.remove(0);
        }
        let new = Preview::start(project, closed).map_err(|e| {
            Error::new(
                ErrorCode::Io,
                format!("The preview could not start: {}", e.message),
            )
        })?;
        let address = new.address(page);
        all.push(new);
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
        let p = Preview::start(Project::open(&root).unwrap(), &["private.html".into()]).unwrap();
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
        let p = Preview::start(Project::open(t.path()).unwrap(), &[]).unwrap();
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

    #[test]
    fn only_who_knows_the_word_gets_an_answer_and_it_ends() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("index.html"), "hello").unwrap();
        let p = Preview::start(Project::open(t.path()).unwrap(), &[]).unwrap();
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
