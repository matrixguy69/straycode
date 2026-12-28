//! Connectors on the internet: the Model Context Protocol over HTTPS, and the
//! sign-in that many of them ask for (OAuth 2.1 with PKCE). The design and its
//! limits are in the comments and tests here.
//!
//! Everything a server says is outside information. It may name the pages for
//! signing in, but only https ones, and it never gets anything but its own
//! token. Tokens are kept like keys: encrypted, tied to the exact address.

use crate::{
    agent::provider::Stop,
    keys::{Keys, Secret},
    mcp::Patience,
    signin, Error, ErrorCode, Result,
};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use ureq::{http::Uri, tls};

/// Bytes of one answer at most.
const MOST: u64 = crate::mcp::MOST_LINE;
const VERSION: &str = "2025-06-18";
/// Time for each small question of the sign-in.
const SHORT: Duration = Duration::from_secs(20);

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

fn failed(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Io, message)
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Whether a connector's line is an address and not a program.
pub fn is_address(line: &str) -> bool {
    let line = line.trim().to_ascii_lowercase();
    line.starts_with("https://") || line.starts_with("http://")
}

/// Whether an address belongs to a program on this PC. What is asked there does
/// not go to the internet, but such a program may reach files like any other.
pub fn is_on_this_pc(line: &str) -> bool {
    is_address(line) && address(line.trim()).is_ok_and(|uri| is_here(&uri))
}

fn is_here(uri: &Uri) -> bool {
    matches!(
        uri.host().unwrap_or("").to_ascii_lowercase().as_str(),
        "localhost" | "127.0.0.1" | "[::1]"
    )
}

/// An address that may be asked: https, or http on this PC. Only plain
/// characters, because one of them is handed to the browser.
fn address(url: &str) -> Result<Uri> {
    let wrong = || invalid("That is not a web address the app can use.");
    let plain = |c: char| c.is_ascii_alphanumeric() || "-._~:/?&=%+[]@".contains(c);
    if url.len() > 2000 || !url.chars().all(plain) {
        return Err(wrong());
    }
    let uri: Uri = url.parse().map_err(|_| wrong())?;
    if uri.host().unwrap_or("").is_empty()
        || uri.authority().is_some_and(|a| a.as_str().contains('@'))
    {
        return Err(wrong());
    }
    match uri.scheme_str() {
        Some("https") => Ok(uri),
        Some("http") if is_here(&uri) => Ok(uri),
        _ => Err(invalid(
            "The address has to start with https://, so nobody on the way can read along.",
        )),
    }
}

/// Checks the address of a connector before it is saved.
pub fn check(url: &str) -> Result<String> {
    let url = url.trim();
    let uri = address(url)?;
    let query = uri.query().unwrap_or("").to_ascii_lowercase();
    if ["key", "token", "secret", "password", "auth"]
        .iter()
        .any(|w| query.contains(w))
    {
        return Err(invalid(
            "There seems to be a key in that address. Leave it out and put it in the field for the key, where it is encrypted.",
        ));
    }
    Ok(url.to_string())
}

/// Scheme, host and port.
fn origin(uri: &Uri) -> String {
    format!(
        "{}://{}",
        uri.scheme_str().unwrap_or(""),
        uri.authority().map_or("", |a| a.as_str())
    )
    .to_ascii_lowercase()
}

fn same_place(a: &str, b: &str) -> bool {
    matches!((address(a), address(b)), (Ok(a), Ok(b)) if origin(&a) == origin(&b))
}

fn agent(here: bool, limit: Duration) -> ureq::Agent {
    let mut config = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(limit))
        // A token is only for the address it was made for.
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .user_agent(concat!("Straycode/", env!("CARGO_PKG_VERSION")))
        .tls_config(
            tls::TlsConfig::builder()
                .provider(tls::TlsProvider::NativeTls)
                .root_certs(tls::RootCerts::PlatformVerifier)
                .build(),
        );
    if here {
        config = config.proxy(None);
    }
    config.build().into()
}

// ---------------------------------------------------------------- the protocol

struct Reply {
    status: u16,
    session: Option<String>,
    /// What a 401 says about signing in.
    challenge: String,
    message: Option<Value>,
}

/// Finds the answer to question `id` in a stream of events. `on` hears about
/// signs of life; when it says no, nobody waits any more.
fn from_events(
    body: impl Read,
    id: Option<u64>,
    on: &mut dyn FnMut(Value) -> bool,
) -> Option<Value> {
    let mut lines = BufReader::new(body);
    let mut data = String::new();
    let mut line = Vec::new();
    loop {
        line.clear();
        let end = matches!(lines.read_until(b'\n', &mut line), Ok(0) | Err(_));
        let text = String::from_utf8_lossy(&line);
        let text = text.trim_end_matches(['\r', '\n']);
        if let Some(more) = text.strip_prefix("data:") {
            data.push_str(more.strip_prefix(' ').unwrap_or(more));
            data.push('\n');
        } else if text.is_empty() {
            if let Ok(v) = serde_json::from_str::<Value>(&data) {
                if v.get("method").is_none() && v["id"].as_u64() == id {
                    return Some(v);
                }
                let ours = v["params"]["progressToken"].as_u64() == id;
                if crate::mcp::is_progress(&v) && ours && !on(v) {
                    return None;
                }
            }
            data.clear();
        }
        if end {
            return None;
        }
    }
}

fn post(
    url: &str,
    token: Option<&str>,
    session: Option<&str>,
    message: &Value,
    limit: Duration,
    on: &mut dyn FnMut(Value) -> bool,
) -> Result<Reply> {
    let here = is_here(&address(url)?);
    let mut ask = agent(here, limit)
        .post(url)
        .content_type("application/json")
        .header("Accept", "application/json, text/event-stream")
        .header("MCP-Protocol-Version", VERSION);
    if let Some(token) = token {
        ask = ask.header("Authorization", format!("Bearer {token}"));
    }
    if let Some(session) = session {
        ask = ask.header("Mcp-Session-Id", session);
    }
    let answer = ask
        .send(message.to_string())
        .map_err(|_| failed("could not be reached"))?;
    let header = |name: &str| {
        answer
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
    };
    let mut reply = Reply {
        status: answer.status().as_u16(),
        session: header("mcp-session-id").filter(|s| s.len() <= 1000),
        challenge: header("www-authenticate").unwrap_or_default(),
        message: None,
    };
    let events = header("content-type").is_some_and(|t| t.starts_with("text/event-stream"));
    let id = message["id"].as_u64();
    if reply.status == 200 && id.is_some() {
        let body = answer.into_body().into_reader().take(MOST);
        reply.message = if events {
            from_events(body, id, on)
        } else {
            serde_json::from_reader::<_, Value>(body)
                .ok()
                .filter(|v| v["id"].as_u64() == id)
        };
    }
    Ok(reply)
}

fn hello(id: u64) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": "initialize",
        "params": {
            "protocolVersion": VERSION,
            "capabilities": {},
            "clientInfo": { "name": "Straycode", "version": env!("CARGO_PKG_VERSION") },
        }
    })
}

/// A connector on the internet.
pub struct Online {
    name: String,
    url: String,
    /// Where its token is kept, and under which name.
    keys: Option<(Keys, String)>,
    /// Programs that may answer at this address, if it is one of ours on this PC.
    owners: Vec<String>,
    session: Mutex<Option<String>>,
    next: AtomicU64,
}

/// What comes back from the thread that asks.
enum Came {
    Progress(Value),
    Reply(Result<Reply>),
}

impl Online {
    /// Introduces the app to the server.
    pub fn start(name: &str, url: &str, keys: Option<(Keys, String)>) -> Result<Self> {
        let owners = crate::toolbox::link(url).map_or(&[][..], |l| l.owners);
        let owners = owners.iter().map(|o| o.to_string()).collect();
        Self::start_at(name, url, keys, owners)
    }

    fn start_at(
        name: &str,
        url: &str,
        keys: Option<(Keys, String)>,
        owners: Vec<String>,
    ) -> Result<Self> {
        let online = Self {
            name: name.to_owned(),
            url: check(url)?,
            keys,
            owners,
            session: Mutex::new(None),
            next: AtomicU64::new(1),
        };
        online.begin(None)?;
        Ok(online)
    }

    /// One that is not there.
    #[cfg(test)]
    pub(crate) fn none() -> Self {
        Self {
            name: "None".into(),
            url: "http://127.0.0.1:1/".into(),
            keys: None,
            owners: Vec::new(),
            session: Mutex::new(None),
            next: AtomicU64::new(1),
        }
    }

    fn begin(&self, stop: Option<&Stop>) -> Result<()> {
        *self.session.lock().unwrap_or_else(|e| e.into_inner()) = None;
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let reply = self.send(&hello(id), crate::mcp::START_TIME.into(), stop, &mut |_| {})?;
        if reply.message.is_none() {
            return Err(self.trouble(&format!(
                "did not answer like a connector (code {})",
                reply.status
            )));
        }
        *self.session.lock().unwrap_or_else(|e| e.into_inner()) = reply.session;
        self.send(
            &json!({"jsonrpc": "2.0", "method": "notifications/initialized"}),
            SHORT.into(),
            stop,
            &mut |_| {},
        )?;
        Ok(())
    }

    fn trouble(&self, what: &str) -> Error {
        failed(format!("{} {what}.", self.name))
    }

    fn sign_in_again(&self) -> Error {
        failed(format!(
            "{} wants you to sign in. Open Settings, Connectors, and choose Sign in.",
            self.name
        ))
    }

    /// The key is only for the program it was made for. Looked at before every
    /// question: the engine may be closed by now, and another program answer.
    fn right_owner(&self) -> Result<()> {
        if self.owners.is_empty() {
            return Ok(());
        }
        let uri = address(&self.url)?;
        let there = listening(uri.port_u16().unwrap_or(80));
        if there.is_empty() {
            return Err(self.trouble("could not be reached. Is it open, and is its switch on"));
        }
        let ours = |name: &Option<String>| {
            name.as_ref()
                .is_some_and(|n| self.owners.iter().any(|o| o.eq_ignore_ascii_case(n)))
        };
        if there.iter().all(ours) {
            Ok(())
        } else {
            Err(self.trouble(
                "was not asked, because another program answers in its place. Nothing was sent",
            ))
        }
    }

    /// Asks once, on another thread, so that Stop works at once.
    fn once(
        &self,
        token: Option<String>,
        message: &Value,
        limit: Patience,
        stop: Option<&Stop>,
        on: &mut dyn FnMut(&str),
    ) -> Result<Reply> {
        self.right_owner()?;
        let (tell, told) = mpsc::channel();
        let (url, ask) = (self.url.clone(), message.clone());
        let session = self
            .session
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        let (its_token, its_session) = (token.clone(), session.clone());
        std::thread::spawn(move || {
            let reply = post(
                &url,
                its_token.as_deref(),
                its_session.as_deref(),
                &ask,
                limit.all,
                &mut |m| tell.send(Came::Progress(m)).is_ok(),
            );
            let _ = tell.send(Came::Reply(reply));
        });
        let started = Instant::now();
        let mut heard = started;
        let grace = Duration::from_secs(2);
        let end = loop {
            match told.recv_timeout(Duration::from_millis(40)) {
                Ok(Came::Reply(reply)) => return reply.map_err(|e| self.trouble(&e.message)),
                Ok(Came::Progress(m)) => {
                    heard = Instant::now();
                    on(&crate::mcp::how_far(&m));
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    return Err(self.trouble("could not be asked"))
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
            if stop.is_some_and(Stop::is_set) {
                break Error::new(ErrorCode::Stopped, "Stopped.");
            }
            let quiet = heard.elapsed() > limit.quiet + grace;
            if quiet || started.elapsed() > limit.all + grace {
                let waited = if quiet { limit.quiet } else { limit.all };
                break self.trouble(&format!(
                    "did not answer within {} seconds",
                    waited.as_secs()
                ));
            }
        };
        self.cancel(token, session, message);
        Err(end)
    }

    /// Tells the server that nobody waits for this any more.
    fn cancel(&self, token: Option<String>, session: Option<String>, message: &Value) {
        let (Some(id), "tools/call") = (
            message["id"].as_u64(),
            message["method"].as_str().unwrap_or(""),
        ) else {
            return;
        };
        let url = self.url.clone();
        std::thread::spawn(move || {
            let _ = post(
                &url,
                token.as_deref(),
                session.as_deref(),
                &json!({"jsonrpc": "2.0", "method": "notifications/cancelled", "params": {"requestId": id}}),
                SHORT,
                &mut |_| true,
            );
        });
    }

    /// Asks with the saved token. A token that has run out is renewed once.
    fn send(
        &self,
        message: &Value,
        limit: Patience,
        stop: Option<&Stop>,
        on: &mut dyn FnMut(&str),
    ) -> Result<Reply> {
        let token = self.token(None)?;
        let mut reply = self.once(token.clone(), message, limit, stop, on)?;
        if reply.status == 401 {
            let Some(old) = token else {
                return Err(self.sign_in_again());
            };
            let new = self.token(Some(&old))?;
            reply = self.once(new, message, limit, stop, on)?;
        }
        match reply.status {
            200..=299 | 404 => Ok(reply),
            401 => Err(self.sign_in_again()),
            403 => Err(self.trouble("does not allow this with your sign-in (code 403)")),
            429 => Err(self.trouble("says there were too many requests. Try again later")),
            300..=399 => Err(self.trouble("has moved to another address, so it was not asked")),
            code => Err(self.trouble(&format!("answered with an error (code {code})"))),
        }
    }

    #[cfg(test)]
    fn request(
        &self,
        method: &str,
        params: Value,
        limit: Duration,
        stop: Option<&Stop>,
    ) -> Result<Value> {
        self.request_with(method, params, limit.into(), stop, &mut |_| {})
    }

    pub(crate) fn request_with(
        &self,
        method: &str,
        params: Value,
        limit: Patience,
        stop: Option<&Stop>,
        on: &mut dyn FnMut(&str),
    ) -> Result<Value> {
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let params = crate::mcp::with_token(params, id);
        let message = json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params});
        let had_session = self
            .session
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some();
        let mut reply = self.send(&message, limit, stop, on)?;
        if reply.status == 404 && had_session {
            // The server forgot us, and did nothing: say hello again.
            self.begin(stop)?;
            reply = self.send(&message, limit, stop, on)?;
        }
        let answer = reply
            .message
            .ok_or_else(|| self.trouble(&format!("gave no answer (code {})", reply.status)))?;
        Ok(self.hide(answer))
    }

    /// Its own token never comes back into the conversation.
    fn hide(&self, answer: Value) -> Value {
        let Some(secret) = self.saved().ok().flatten() else {
            return answer;
        };
        let mut text = answer.to_string();
        let parts = [Some(secret.key.as_str()), part(&secret, "refresh")];
        for p in parts.into_iter().flatten().filter(|p| p.len() >= 6) {
            if text.contains(p) {
                text = text.replace(p, "[key]");
            }
        }
        serde_json::from_str(&text).unwrap_or(Value::Null)
    }

    fn saved(&self) -> Result<Option<Secret>> {
        match &self.keys {
            Some((keys, id)) => keys.load(id, &self.url),
            None => Ok(None),
        }
    }

    /// The token to use. `refused`: this one was just turned down.
    fn token(&self, refused: Option<&str>) -> Result<Option<String>> {
        let good = |s: &Secret| {
            let until = part(s, "until").and_then(|u| u.parse::<u64>().ok());
            refused != Some(&s.key) && until.is_none_or(|u| u > now() + 60)
        };
        match self.saved()? {
            None => return Ok(None),
            Some(s) if s.key.is_empty() => return Ok(None),
            Some(s) if good(&s) => return Ok(Some(s.key)),
            Some(_) => {}
        }
        // One at a time: a renewed token often makes the old one useless.
        static RENEWING: Mutex<()> = Mutex::new(());
        let _one = RENEWING.lock().unwrap_or_else(|e| e.into_inner());
        let Some(secret) = self.saved()? else {
            return Err(self.sign_in_again());
        };
        if good(&secret) {
            return Ok(Some(secret.key));
        }
        let (Some(refresh), Some(client), Some(place)) = (
            part(&secret, "refresh"),
            part(&secret, "client"),
            part(&secret, "token"),
        ) else {
            return Err(self.sign_in_again());
        };
        let mut form = vec![
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh),
            ("client_id", client),
        ];
        form.extend(part(&secret, "resource").map(|r| ("resource", r)));
        form.extend(part(&secret, "secret").map(|s| ("client_secret", s)));
        let (status, answer) =
            ask_token(place, &form).map_err(|e| self.trouble(&format!("{e}")))?;
        if status != 200 {
            return Err(if status >= 500 {
                self.trouble("could not renew your sign-in right now. Try again later")
            } else {
                self.sign_in_again()
            });
        }
        let new = tokens(&answer, &secret).ok_or_else(|| self.sign_in_again())?;
        if let Some((keys, id)) = &self.keys {
            keys.save(id, &self.url, &new)?;
        }
        Ok(Some(new.key))
    }
}

/// The programs that listen at a port of this PC, by the name of their file.
/// `None`: Windows does not say which one it is.
fn listening(port: u16) -> Vec<Option<String>> {
    crate::ports::listening()
        .into_iter()
        .filter(|l| l.port == port && !l.six)
        .map(|l| program_of(l.process))
        .collect()
}

#[cfg(windows)]
fn program_of(pid: u32) -> Option<String> {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
        },
    };
    let mut name = [0u16; 1024];
    let mut long = name.len() as u32;
    // SAFETY: the handle is checked and closed once, and `name` has the room
    // `long` promises.
    let ok = unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let ok = QueryFullProcessImageNameW(process, 0, name.as_mut_ptr(), &mut long);
        CloseHandle(process);
        ok
    };
    let name = String::from_utf16_lossy(&name[..long as usize]);
    (ok != 0).then(|| name.rsplit('\\').next().unwrap_or("").to_string())
}

#[cfg(not(windows))]
fn program_of(_: u32) -> Option<String> {
    None
}

// ----------------------------------------------------------------- the sign-in

fn part<'a>(secret: &'a Secret, name: &str) -> Option<&'a str> {
    secret
        .headers
        .iter()
        .find(|(k, _)| k == name)
        .map(|(_, v)| v.as_str())
}

/// What a token answer brings, together with what was known before.
fn tokens(answer: &Value, before: &Secret) -> Option<Secret> {
    let plain = |v: &Value| {
        v.as_str()
            .filter(|t| {
                !t.is_empty() && t.len() <= 16_000 && t.chars().all(|c| c.is_ascii_graphic())
            })
            .map(str::to_string)
    };
    if answer["token_type"]
        .as_str()
        .is_some_and(|t| !t.eq_ignore_ascii_case("bearer"))
    {
        return None;
    }
    let mut new = before.clone();
    new.key = plain(&answer["access_token"])?;
    new.headers.retain(|(k, _)| k != "until");
    if let Some(refresh) = plain(&answer["refresh_token"]) {
        new.headers.retain(|(k, _)| k != "refresh");
        new.headers.push(("refresh".into(), refresh));
    }
    if let Some(seconds) = answer["expires_in"].as_u64() {
        new.headers.push((
            "until".into(),
            now().saturating_add(seconds.min(400 * 86_400)).to_string(),
        ));
    }
    Some(new)
}

fn small(body: ureq::Body) -> Value {
    serde_json::from_reader(body.into_reader().take(256 * 1024)).unwrap_or(Value::Null)
}

fn ask_token(place: &str, form: &[(&str, &str)]) -> Result<(u16, Value)> {
    let here = is_here(&address(place)?);
    let answer = agent(here, SHORT)
        .post(place)
        .header("Accept", "application/json")
        .send_form(form.iter().copied())
        .map_err(|_| failed("could not be reached to sign in"))?;
    Ok((answer.status().as_u16(), small(answer.into_body())))
}

fn get(url: &str) -> Option<Value> {
    let here = is_here(&address(url).ok()?);
    let answer = agent(here, SHORT)
        .get(url)
        .header("Accept", "application/json")
        .call()
        .ok()?;
    if answer.status().as_u16() != 200 {
        return None;
    }
    Some(small(answer.into_body())).filter(Value::is_object)
}

/// `name="value"` in what a server says when it wants a sign-in.
fn said(challenge: &str, name: &str) -> Option<String> {
    let at = challenge.find(&format!("{name}="))? + name.len() + 1;
    let rest = &challenge[at..];
    let value = match rest.strip_prefix('"') {
        Some(quoted) => quoted.split('"').next(),
        None => rest.split([',', ' ']).next(),
    }?;
    Some(value.to_string()).filter(|v| !v.is_empty())
}

/// Where and how to sign in.
#[derive(Debug)]
struct Door {
    issuer: String,
    page: String,
    token: String,
    register: Option<String>,
    scope: Option<String>,
    resource: String,
    /// The server takes apps that have no secret of their own.
    no_secret: bool,
    /// It promises to say who it is when the browser comes back.
    tells_issuer: bool,
}

fn words(v: &Value) -> Vec<&str> {
    v.as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect()
}

fn find_door(url: &str, challenge: &str) -> Result<Door> {
    let none = || failed("does not say how to sign in");
    let uri = address(url)?;
    let (home, path) = (origin(&uri), uri.path().trim_end_matches('/').to_string());
    let about = said(challenge, "resource_metadata")
        // Only the connector itself may say who gives out its tokens.
        .filter(|u| same_place(u, url))
        .and_then(|u| get(&u))
        .or_else(|| {
            get(&format!(
                "{home}/.well-known/oauth-protected-resource{path}"
            ))
        })
        .or_else(|| get(&format!("{home}/.well-known/oauth-protected-resource")))
        .unwrap_or(Value::Null);
    let resource = about["resource"].as_str().unwrap_or(url).to_string();
    if !same_place(&resource, url) {
        return Err(failed(
            "describes itself under another address, so the app did not sign in",
        ));
    }
    let issuer = words(&about["authorization_servers"])
        .first()
        .map_or(home, |s| s.to_string());
    let at = address(&issuer)?;
    // A server on the internet has no business with pages on this PC.
    let local = is_here(&uri);
    if is_here(&at) && !local {
        return Err(none());
    }
    let (base, under) = (origin(&at), at.path().trim_end_matches('/'));
    let meta = [
        format!("{base}/.well-known/oauth-authorization-server{under}"),
        format!("{base}/.well-known/openid-configuration{under}"),
        format!("{base}{under}/.well-known/openid-configuration"),
    ]
    .iter()
    .find_map(|u| get(u))
    .ok_or_else(none)?;
    let says = meta["issuer"].as_str().unwrap_or("");
    if says.trim_end_matches('/') != issuer.trim_end_matches('/') {
        return Err(failed(
            "names a sign-in page that belongs to someone else, so the app did not sign in",
        ));
    }
    if !words(&meta["code_challenge_methods_supported"]).contains(&"S256") {
        return Err(failed("does not offer a sign-in that is safe enough"));
    }
    let place = |name: &str| -> Result<Option<String>> {
        let Some(u) = meta[name].as_str() else {
            return Ok(None);
        };
        if is_here(&address(u)?) && !local {
            return Err(none());
        }
        Ok(Some(u.to_string()))
    };
    let ways = words(&meta["token_endpoint_auth_methods_supported"]);
    let mut scope = said(challenge, "scope")
        .or_else(|| Some(words(&about["scopes_supported"]).join(" ")))
        .filter(|s| !s.is_empty());
    if words(&meta["scopes_supported"]).contains(&"offline_access") {
        // Without it some services ask for a new sign-in every hour.
        match &mut scope {
            Some(s) if !s.split(' ').any(|w| w == "offline_access") => {
                s.push_str(" offline_access")
            }
            _ => {}
        }
    }
    Ok(Door {
        page: place("authorization_endpoint")?.ok_or_else(none)?,
        token: place("token_endpoint")?.ok_or_else(none)?,
        register: place("registration_endpoint")?,
        issuer: says.to_string(),
        scope,
        resource,
        no_secret: ways.is_empty() || ways.contains(&"none"),
        tells_issuer: meta["authorization_response_iss_parameter_supported"] == true,
    })
}

/// Makes the app known to the service. Only the app's name goes along.
fn register(door: &Door, back: &str) -> Result<(String, Option<String>)> {
    let place = door.register.as_deref().ok_or_else(|| {
        failed("only lets in apps it knows already. If it offers a token, add it with that")
    })?;
    let mut about = json!({
        "client_name": "Straycode",
        "redirect_uris": [back],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": if door.no_secret { "none" } else { "client_secret_post" },
        "application_type": "native",
    });
    if let Some(scope) = &door.scope {
        about["scope"] = json!(scope);
    }
    let answer = agent(is_here(&address(place)?), SHORT)
        .post(place)
        .content_type("application/json")
        .header("Accept", "application/json")
        .send(about.to_string())
        .map_err(|_| failed("could not be reached to sign in"))?;
    let status = answer.status().as_u16();
    let told = small(answer.into_body());
    let text = |name: &str| {
        told[name]
            .as_str()
            .filter(|t| !t.is_empty() && t.len() <= 2000 && t.chars().all(|c| c.is_ascii_graphic()))
            .map(str::to_string)
    };
    match text("client_id") {
        Some(id) if (200..300).contains(&status) => Ok((id, text("client_secret"))),
        _ => Err(failed(format!(
            "did not accept this app (code {status}), so signing in is not possible"
        ))),
    }
}

/// Connects to `url`. If the server wants a sign-in, `open` shows its page in
/// the browser. Returns what to keep, or `None` when nothing is needed.
pub fn connect(
    name: &str,
    url: &str,
    open: &mut dyn FnMut(&str) -> Result<()>,
    cancel: &AtomicBool,
) -> Result<Option<Secret>> {
    let named = |e: Error| match e.code {
        ErrorCode::Io => failed(format!("{name} {}.", e.message)),
        _ => e,
    };
    let url = check(url)?;
    let first = post(&url, None, None, &hello(1), SHORT, &mut |_| true).map_err(named)?;
    match first.status {
        200 if first.message.is_some() => return Ok(None),
        401 => {}
        300..=399 => return Err(named(failed("has moved to another address"))),
        code => {
            return Err(named(failed(format!(
                "did not answer like a connector (code {code}). Check the address"
            ))))
        }
    }
    let door = find_door(&url, &first.challenge).map_err(named)?;
    let secret = signin::pkce()?;
    let state = signin::pkce()?.verifier;
    let (listeners, port) = signin::listen()?;
    let back = format!("http://localhost:{port}/callback");
    let (client, client_secret) = register(&door, &back).map_err(named)?;
    let mut page = door.page.clone();
    let mut add = |name: &str, value: &str| {
        page.push(if page.contains('?') { '&' } else { '?' });
        page.push_str(&format!("{name}={}", signin::encoded(value)));
    };
    add("response_type", "code");
    add("client_id", &client);
    add("redirect_uri", &back);
    add("code_challenge", &secret.challenge);
    add("code_challenge_method", "S256");
    add("state", &state);
    add("resource", &door.resource);
    if let Some(scope) = &door.scope {
        add("scope", scope);
    }
    open(&page)?;
    let came = signin::wait_for(
        &listeners,
        cancel,
        Instant::now() + signin::WAIT,
        name,
        Some(&state),
    )?;
    drop(listeners);
    // A code from another service, mixed in on the way, is not used.
    if came.issuer.as_ref().is_some_and(|i| *i != door.issuer)
        || (door.tells_issuer && came.issuer.is_none())
    {
        return Err(named(failed(
            "sent back an answer that does not belong to this sign-in. Nothing was changed",
        )));
    }
    let mut form = vec![
        ("grant_type", "authorization_code"),
        ("code", came.code.as_str()),
        ("redirect_uri", &back),
        ("client_id", &client),
        ("code_verifier", &secret.verifier),
        ("resource", &door.resource),
    ];
    form.extend(client_secret.as_deref().map(|s| ("client_secret", s)));
    let (status, answer) = ask_token(&door.token, &form).map_err(named)?;
    let mut keep = Secret {
        key: String::new(),
        headers: vec![
            ("client".into(), client.clone()),
            ("token".into(), door.token.clone()),
            ("resource".into(), door.resource.clone()),
        ],
    };
    keep.headers
        .extend(client_secret.clone().map(|s| ("secret".into(), s)));
    if status != 200 {
        return Err(named(failed(format!(
            "did not finish the sign-in (code {status}). Try again"
        ))));
    }
    tokens(&answer, &keep)
        .map(Some)
        .ok_or_else(|| named(failed("answered without a token. Try again")))
}

#[cfg(test)]
#[path = "remote_tests.rs"]
mod tests;
