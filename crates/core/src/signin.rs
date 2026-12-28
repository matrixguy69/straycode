//! One-click sign-in to OpenRouter, so nobody has to copy a key.
//!
//! OpenRouter's own OAuth flow with PKCE: the app makes a secret, sends only
//! its hash along to the browser, and waits on this PC for the browser to come
//! back with a code. The code is worth nothing without the secret, which never
//! leaves the app, so another program that catches the code cannot use it.
//! The key that comes back is the user's own, on their own account.

use crate::{Error, ErrorCode, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use sha2::{Digest, Sha256};
use std::{
    io::{ErrorKind, Read, Write},
    net::{TcpListener, TcpStream},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use ureq::tls;

/// How long the app waits for the browser.
pub const WAIT: Duration = Duration::from_secs(5 * 60);
/// How long one visitor may take to say what it wants.
const VISIT: Duration = Duration::from_secs(5);
pub const SITE: &str = "https://openrouter.ai";
pub const API: &str = "https://openrouter.ai/api/v1";

fn failed(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Model, message)
}

/// Bytes nobody can guess, from Windows itself.
pub(crate) fn random(n: usize) -> Result<Vec<u8>> {
    let mut bytes = vec![0u8; n];
    #[cfg(windows)]
    {
        use windows_sys::Win32::Security::Cryptography::{
            BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        };
        // SAFETY: the buffer is valid for its whole length.
        let status = unsafe {
            BCryptGenRandom(
                std::ptr::null_mut(),
                bytes.as_mut_ptr(),
                n as u32,
                BCRYPT_USE_SYSTEM_PREFERRED_RNG,
            )
        };
        if status != 0 {
            return Err(failed("Windows could not make a secret for the sign-in."));
        }
    }
    #[cfg(not(windows))]
    {
        std::fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    }
    Ok(bytes)
}

/// The secret, and the hash of it that may be shown to anyone.
pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

pub fn pkce() -> Result<Pkce> {
    let verifier = URL_SAFE_NO_PAD.encode(random(32)?);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    Ok(Pkce {
        verifier,
        challenge,
    })
}

pub fn encoded(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Where the user signs in.
pub fn page(site: &str, port: u16, challenge: &str) -> String {
    let back = encoded(&format!("http://localhost:{port}/callback"));
    format!("{site}/auth?callback_url={back}&code_challenge={challenge}&code_challenge_method=S256")
}

const DONE: &str = "<!doctype html><meta charset=utf-8><title>Signed in</title>\
<body style=\"font:16px system-ui;margin:20vh auto;max-width:28em;text-align:center\">\
<h1 style=\"font-size:22px\">You're signed in</h1><p>Close this tab and go back to the app.</p>";
const WRONG: &str = "<!doctype html><meta charset=utf-8><title>Not signed in</title>\
<body style=\"font:16px system-ui;margin:20vh auto;max-width:28em;text-align:center\">\
<h1 style=\"font-size:22px\">That did not work</h1><p>Go back to the app and try again.</p>";

fn answer(mut stream: &TcpStream, status: &str, body: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}

/// What the browser brought back.
pub struct Came {
    pub code: String,
    /// Who says so, if they say it.
    pub issuer: Option<String>,
    /// The name the service gave this app, if it gives one in the answer.
    pub client: Option<String>,
}

fn decoded(text: &str) -> Option<String> {
    let mut out = Vec::new();
    let mut rest = text.bytes();
    while let Some(b) = rest.next() {
        out.push(match b {
            b'%' => {
                let pair = [rest.next()?, rest.next()?];
                u8::from_str_radix(std::str::from_utf8(&pair).ok()?, 16).ok()?
            }
            b'+' => b' ',
            b => b,
        });
    }
    String::from_utf8(out).ok()
}

/// What one visit to the waiting address brought: a code, a refusal, or nothing useful.
enum Visit {
    Code(Came),
    Refused,
    Other,
}

/// `state`: the word this sign-in was started with. A visit without it is not ours.
/// `gone`: whether nobody waits any more. A visitor gets a few seconds in all,
/// however slowly it speaks, so it can't hold up the browser behind it.
fn visit(
    mut stream: TcpStream,
    state: Option<&str>,
    place: &str,
    gone: &dyn Fn() -> bool,
) -> Visit {
    let _ = stream.set_read_timeout(Some(Duration::from_millis(100)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
    let until = Instant::now() + VISIT;
    let mut head = Vec::new();
    let mut chunk = [0u8; 1024];
    // Only the first line matters; a browser sends it at once.
    while head.len() < 16_384 && !head.windows(4).any(|w| w == b"\r\n\r\n") {
        if gone() || Instant::now() >= until {
            return Visit::Other;
        }
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => head.extend_from_slice(&chunk[..n]),
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(_) => break,
        }
    }
    let head = String::from_utf8_lossy(&head);
    let target = head
        .lines()
        .next()
        .and_then(|l| l.strip_prefix("GET "))
        .and_then(|l| l.split(' ').next())
        .unwrap_or("");
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != place {
        answer(&stream, "404 Not Found", "");
        return Visit::Other;
    }
    let value = |name: &str| {
        query
            .split('&')
            .find_map(|p| p.strip_prefix(name)?.strip_prefix('='))
    };
    if state.is_some() && value("state").and_then(decoded).as_deref() != state {
        answer(&stream, "400 Bad Request", WRONG);
        return Visit::Other;
    }
    // Codes are short and plain. Anything else is not from the service.
    let plain = |c: char| {
        c.is_ascii_alphanumeric() || "-_.~".contains(c) || (state.is_some() && c.is_ascii_graphic())
    };
    let most = if state.is_some() { 4096 } else { 512 };
    match value("code").and_then(decoded) {
        Some(code) if !code.is_empty() && code.len() <= most && code.chars().all(plain) => {
            answer(&stream, "200 OK", DONE);
            Visit::Code(Came {
                code,
                issuer: value("iss").and_then(decoded),
                client: value("client_id").and_then(decoded),
            })
        }
        _ if value("error").is_some() => {
            answer(&stream, "200 OK", WRONG);
            Visit::Refused
        }
        _ => {
            answer(&stream, "400 Bad Request", WRONG);
            Visit::Other
        }
    }
}

/// Waits for the browser to come back, until Cancel or the time is up.
fn wait(listeners: &[TcpListener], cancel: &AtomicBool, until: Instant) -> Result<String> {
    wait_for(listeners, cancel, until, "OpenRouter", None).map(|c| c.code)
}

/// The same for any service, which has to bring back the word `state`.
pub fn wait_for(
    listeners: &[TcpListener],
    cancel: &AtomicBool,
    until: Instant,
    name: &str,
    state: Option<&str>,
) -> Result<Came> {
    wait_at("/callback", listeners, cancel, until, name, state, &|| {
        Ok(())
    })
}

/// The same for a service that wants another path than `/callback`. `still`:
/// whether signing in is still allowed. It is asked twice a second.
pub(crate) fn wait_at(
    place: &str,
    listeners: &[TcpListener],
    cancel: &AtomicBool,
    until: Instant,
    name: &str,
    state: Option<&str>,
    still: &dyn Fn() -> Result<()>,
) -> Result<Came> {
    let gone = || cancel.load(Ordering::Relaxed) || Instant::now() >= until;
    let mut asked = Instant::now();
    for listener in listeners {
        listener.set_nonblocking(true)?;
    }
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(Error::new(ErrorCode::Stopped, "Sign-in cancelled."));
        }
        if Instant::now() >= until {
            return Err(failed(
                "The sign-in took too long. Try again, and finish it in the browser within 5 minutes.",
            ));
        }
        if asked.elapsed() >= Duration::from_millis(500) {
            still()?;
            asked = Instant::now();
        }
        let mut idle = true;
        for listener in listeners {
            match listener.accept() {
                Ok((stream, _)) => {
                    idle = false;
                    let _ = stream.set_nonblocking(false);
                    match visit(stream, state, place, &gone) {
                        Visit::Code(code) => return Ok(code),
                        Visit::Refused => {
                            return Err(failed(format!(
                                "{name} did not give access. Nothing was changed."
                            )))
                        }
                        Visit::Other => {}
                    }
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock => {}
                Err(e) => return Err(e.into()),
            }
        }
        if idle {
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}

pub(crate) fn agent(here: bool) -> ureq::Agent {
    let mut config = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(Duration::from_secs(20)))
        .max_redirects(0)
        .max_redirects_will_error(true)
        .http_status_as_error(false)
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

/// Trades the code and the secret for the user's key.
fn exchange(api: &str, code: &str, verifier: &str) -> Result<String> {
    let body = serde_json::json!({
        "code": code,
        "code_verifier": verifier,
        "code_challenge_method": "S256",
    })
    .to_string();
    let here = api.starts_with("http://127.0.0.1") || api.starts_with("http://localhost");
    let mut reply = agent(here)
        .post(format!("{api}/auth/keys"))
        .content_type("application/json")
        .send(body)
        .map_err(|_| failed("OpenRouter could not be reached to finish the sign-in."))?;
    let status = reply.status().as_u16();
    let text = reply
        .body_mut()
        .with_config()
        .limit(64 * 1024)
        .read_to_string()
        .unwrap_or_default();
    if status != 200 {
        return Err(failed(format!(
            "OpenRouter did not finish the sign-in (error {status}). Try again."
        )));
    }
    let key = serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| v["key"].as_str().map(str::to_string))
        .filter(|k| !k.is_empty() && k.len() < 400 && k.chars().all(|c| c.is_ascii_graphic()))
        .ok_or_else(|| failed("OpenRouter answered without a key. Try again."))?;
    Ok(key)
}

/// For tests only: opens the page on a stand-in on this PC and follows where it
/// sends, as a browser would. Never used with a real address.
pub fn play_browser(page: &str) {
    if !(page.starts_with("http://127.0.0.1") || page.starts_with("http://localhost")) {
        return;
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .max_redirects(3)
        .proxy(None)
        .build()
        .into();
    let _ = agent.get(page).call();
}

/// Waits on this PC only, on a free port. The browser may try "localhost" on
/// IPv6 first, so that address is held too: nothing else can wait there.
pub fn listen() -> Result<(Vec<TcpListener>, u16)> {
    let mut listeners = vec![TcpListener::bind("127.0.0.1:0")?];
    let port = listeners[0].local_addr()?.port();
    if let Ok(six) = TcpListener::bind(("::1", port)) {
        listeners.push(six);
    }
    Ok((listeners, port))
}

/// The whole sign-in: `open` shows the page in the browser. Returns the key.
pub fn sign_in(
    site: &str,
    api: &str,
    open: &mut dyn FnMut(&str) -> Result<()>,
    cancel: &AtomicBool,
) -> Result<String> {
    let secret = pkce()?;
    let (listeners, port) = listen()?;
    open(&page(site, port, &secret.challenge))?;
    let code = wait(&listeners, cancel, Instant::now() + WAIT)?;
    drop(listeners);
    exchange(api, &code, &secret.verifier)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{net::TcpStream, sync::mpsc};

    fn get(port: u16, path: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(s, "GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n").unwrap();
        let mut out = String::new();
        let _ = s.read_to_string(&mut out);
        out
    }

    /// OpenRouter's key endpoint, played by a test. Tells what it was sent.
    fn openrouter(status: &'static str, reply: &'static str) -> (String, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let api = format!(
            "http://127.0.0.1:{}/api/v1",
            listener.local_addr().unwrap().port()
        );
        let (tell, told) = mpsc::channel();
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = vec![0u8; 8192];
            let mut got = Vec::new();
            s.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            while let Ok(n) = s.read(&mut buf) {
                got.extend_from_slice(&buf[..n]);
                if n == 0 || String::from_utf8_lossy(&got).contains("S256\"}") {
                    break;
                }
            }
            tell.send(String::from_utf8_lossy(&got).to_string())
                .unwrap();
            let _ = write!(
                s,
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nContent-Type: application/json\r\n\r\n{reply}",
                reply.len()
            );
        });
        (api, told)
    }

    fn port_of(page: &str) -> u16 {
        let at = page.find("localhost%3A").unwrap() + "localhost%3A".len();
        page[at..].split('%').next().unwrap().parse().unwrap()
    }

    #[test]
    fn the_secret_stays_and_only_its_hash_goes_out() {
        let a = pkce().unwrap();
        let b = pkce().unwrap();
        assert_ne!(a.verifier, b.verifier);
        assert!(a.verifier.len() >= 43);
        let p = page(SITE, 4321, &a.challenge);
        assert!(p.starts_with(
            "https://openrouter.ai/auth?callback_url=http%3A%2F%2Flocalhost%3A4321%2Fcallback&"
        ));
        assert!(p.contains(&a.challenge) && p.ends_with("code_challenge_method=S256"));
        assert!(!p.contains(&a.verifier));
    }

    #[test]
    fn signs_in_with_the_code_and_the_secret() {
        let (api, told) = openrouter("200 OK", r#"{"key":"sk-or-v1-abc"}"#);
        let cancel = AtomicBool::new(false);
        let mut seen = String::new();
        let key = sign_in(
            SITE,
            &api,
            &mut |page| {
                seen = page.to_string();
                let port = port_of(page);
                std::thread::spawn(move || {
                    // Strangers first: they are turned away, and the wait goes on.
                    assert!(get(port, "/").contains("404"));
                    assert!(get(port, "/callback?code=<script>").contains("400"));
                    assert!(get(port, "/callback?code=good-code_1").contains("signed in"));
                });
                Ok(())
            },
            &cancel,
        )
        .unwrap();
        assert_eq!(key, "sk-or-v1-abc");
        let sent = told.recv().unwrap();
        assert!(sent.contains("\"code\":\"good-code_1\""), "{sent}");
        let challenge = seen
            .split("code_challenge=")
            .nth(1)
            .unwrap()
            .split('&')
            .next()
            .unwrap();
        let verifier = sent
            .split("\"code_verifier\":\"")
            .nth(1)
            .unwrap()
            .split('"')
            .next()
            .unwrap();
        assert_eq!(
            URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())),
            challenge
        );
    }

    #[test]
    fn a_browser_that_comes_back_on_ipv6_is_heard_too() {
        if TcpListener::bind("[::1]:0").is_err() {
            return; // No IPv6 on this PC: nothing to hold there.
        }
        let (api, _told) = openrouter("200 OK", r#"{"key":"sk-or-v1-six"}"#);
        let cancel = AtomicBool::new(false);
        let key = sign_in(
            SITE,
            &api,
            &mut |page| {
                let port = port_of(page);
                std::thread::spawn(move || {
                    let mut s = TcpStream::connect(("::1", port)).unwrap();
                    write!(s, "GET /callback?code=six HTTP/1.1\r\n\r\n").unwrap();
                    let _ = s.read_to_string(&mut String::new());
                });
                Ok(())
            },
            &cancel,
        );
        assert_eq!(key.unwrap(), "sk-or-v1-six");
    }

    /// Sends one letter after the other, for 15 seconds at most.
    fn drip(port: u16) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        std::thread::spawn(move || {
            for _ in 0..30 {
                if s.write_all(b"G").is_err() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(500));
            }
        });
    }

    #[test]
    fn a_slow_visitor_holds_up_nobody() {
        let never = AtomicBool::new(false);
        let until = Instant::now() + Duration::from_secs(60);
        let (listeners, port) = listen().unwrap();
        drip(port);
        std::thread::spawn(move || get(port, "/callback?code=good"));
        let began = Instant::now();
        let came = wait_for(&listeners, &never, until, "X", None).unwrap();
        assert_eq!(came.code, "good");
        assert!(began.elapsed() < Duration::from_secs(8));
        // Cancel and the end of the time count while it is there.
        let cancel = std::sync::Arc::new(AtomicBool::new(false));
        let (listeners, port) = listen().unwrap();
        drip(port);
        let other = cancel.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            other.store(true, Ordering::Relaxed);
        });
        let began = Instant::now();
        assert!(wait_for(&listeners, &cancel, until, "X", None).is_err());
        assert!(began.elapsed() < Duration::from_secs(2));
        let (listeners, port) = listen().unwrap();
        drip(port);
        let began = Instant::now();
        let soon = began + Duration::from_millis(500);
        assert!(wait_for(&listeners, &never, soon, "X", None).is_err());
        assert!(began.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn a_refusal_a_cancel_and_a_bad_answer_give_no_key() {
        let cancel = AtomicBool::new(false);
        let no = sign_in(
            SITE,
            "http://127.0.0.1:9/api/v1",
            &mut |page| {
                let port = port_of(page);
                std::thread::spawn(move || get(port, "/callback?error=access_denied"));
                Ok(())
            },
            &cancel,
        );
        assert!(no.unwrap_err().message.contains("did not give access"));

        let stop = AtomicBool::new(true);
        let e = sign_in(SITE, "http://127.0.0.1:9/api/v1", &mut |_| Ok(()), &stop).unwrap_err();
        assert_eq!(e.code, ErrorCode::Stopped);

        let (api, _told) = openrouter("403 Forbidden", r#"{"error":"bad"}"#);
        let e = sign_in(
            SITE,
            &api,
            &mut |page| {
                let port = port_of(page);
                std::thread::spawn(move || get(port, "/callback?code=abc"));
                Ok(())
            },
            &cancel,
        )
        .unwrap_err();
        assert!(e.message.contains("error 403"), "{}", e.message);
    }
}
