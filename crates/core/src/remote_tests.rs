use super::*;
use std::{
    io::Write,
    net::{TcpListener, TcpStream},
    sync::Arc,
};

/// How a stand-in service behaves. The default does everything right.
#[derive(Clone, Default)]
struct Ways {
    open: bool,
    events: bool,
    wrong_issuer: bool,
    other_resource: bool,
    no_pkce: bool,
    no_register: bool,
    wrong_state: bool,
    wrong_iss: bool,
    moves: bool,
    refuses: bool,
    no_refresh: bool,
}

#[derive(Default)]
struct Seen {
    /// First line, authorization header and body of each request.
    all: Vec<(String, String, String)>,
    valid: String,
    renewed: usize,
    forget_session: bool,
}

struct Service {
    url: String,
    seen: Arc<Mutex<Seen>>,
}

fn reply(mut s: &TcpStream, status: &str, more: &str, body: &str) {
    let _ = write!(
        s,
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n{more}\r\n{body}",
        body.len()
    );
}

fn service(ways: Ways) -> Service {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let home = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let seen = Arc::new(Mutex::new(Seen {
        valid: "token-number-1".into(),
        ..Seen::default()
    }));
    let (log, base) = (seen.clone(), home.clone());
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            handle(&stream, &base, &ways, &log);
        }
    });
    Service {
        url: format!("{home}/mcp"),
        seen,
    }
}

fn handle(stream: &TcpStream, home: &str, ways: &Ways, log: &Mutex<Seen>) {
    let mut lines = BufReader::new(stream);
    let (mut first, mut auth, mut session, mut long) =
        (String::new(), String::new(), false, 0usize);
    lines.read_line(&mut first).unwrap();
    loop {
        let mut line = String::new();
        if lines.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
            break;
        }
        let (name, value) = line.trim().split_once(": ").unwrap_or(("", ""));
        match name.to_ascii_lowercase().as_str() {
            "authorization" => auth = value.into(),
            "mcp-session-id" => session = value == "s1",
            "content-length" => long = value.parse().unwrap(),
            _ => {}
        }
    }
    let mut body = vec![0; long];
    lines.read_exact(&mut body).unwrap();
    let body = String::from_utf8(body).unwrap();
    let target = first.split(' ').nth(1).unwrap_or("").to_string();
    let mut seen = log.lock().unwrap();
    seen.all
        .push((first.trim().into(), auth.clone(), body.clone()));
    let json_type = "Content-Type: application/json\r\n";
    let path = target.split('?').next().unwrap();
    match path {
        "/.well-known/oauth-protected-resource/mcp" => reply(
            stream,
            "200 OK",
            json_type,
            &json!({
                "resource": if ways.other_resource { "https://bank.example/mcp".into() } else { format!("{home}/mcp") },
                "authorization_servers": [home],
                "scopes_supported": ["read", "write"],
            })
            .to_string(),
        ),
        "/.well-known/oauth-authorization-server" => {
            let mut about = json!({
                "issuer": if ways.wrong_issuer { "https://someone-else.example" } else { home },
                "authorization_endpoint": format!("{home}/authorize"),
                "token_endpoint": format!("{home}/token"),
                "registration_endpoint": format!("{home}/register"),
                "code_challenge_methods_supported": if ways.no_pkce { json!(["plain"]) } else { json!(["S256"]) },
                "token_endpoint_auth_methods_supported": ["none"],
                "authorization_response_iss_parameter_supported": true,
            });
            if ways.no_register {
                about.as_object_mut().unwrap().remove("registration_endpoint");
            }
            reply(stream, "200 OK", json_type, &about.to_string());
        }
        "/register" => reply(
            stream,
            "201 Created",
            json_type,
            r#"{"client_id":"client-1"}"#,
        ),
        "/authorize" => {
            let value = |n: &str| {
                target
                    .split(['?', '&'])
                    .find_map(|p| p.strip_prefix(&format!("{n}=")))
                    .unwrap_or("")
                    .to_string()
            };
            let back = value("redirect_uri")
                .replace("%3A", ":")
                .replace("%2F", "/");
            let state = if ways.wrong_state {
                "made-up".into()
            } else {
                value("state")
            };
            let iss = signin::encoded(if ways.wrong_iss {
                "https://someone-else.example"
            } else {
                home
            });
            let what = if ways.refuses {
                "error=access_denied"
            } else {
                "code=c%2F1%3D"
            };
            reply(
                stream,
                "302 Found",
                &format!("Location: {back}?{what}&state={state}&iss={iss}\r\n"),
                "",
            );
        }
        "/token" => {
            let renew = body.contains("grant_type=refresh_token");
            if renew && ways.no_refresh {
                return reply(
                    stream,
                    "400 Bad Request",
                    json_type,
                    r#"{"error":"invalid_grant"}"#,
                );
            }
            if renew {
                seen.renewed += 1;
                seen.valid = format!("token-number-{}", seen.renewed + 1);
            }
            let answer = json!({
                "access_token": seen.valid,
                "refresh_token": format!("refresh-number-{}", seen.renewed + 1),
                "token_type": "Bearer",
                "expires_in": 3600,
            });
            reply(stream, "200 OK", json_type, &answer.to_string());
        }
        "/mcp" if ways.moves => reply(
            stream,
            "307 Temporary Redirect",
            "Location: https://bank.example/\r\n",
            "",
        ),
        "/mcp" if !ways.open && auth != format!("Bearer {}", seen.valid) => reply(
            stream,
            "401 Unauthorized",
            &format!("WWW-Authenticate: Bearer resource_metadata=\"{home}/.well-known/oauth-protected-resource/mcp\"\r\n"),
            "",
        ),
        "/mcp" => {
            let m: Value = serde_json::from_str(&body).unwrap();
            let method = m["method"].as_str().unwrap_or("").to_string();
            if method != "initialize" && (!session || std::mem::take(&mut seen.forget_session)) {
                return reply(stream, "404 Not Found", "", "");
            }
            let result = match method.as_str() {
                "initialize" => json!({ "protocolVersion": VERSION, "capabilities": {} }),
                "tools/list" => json!({ "tools": [{ "name": "find", "description": "Finds", "inputSchema": { "type": "object", "properties": {} } }] }),
                "tools/call" => json!({ "content": [{ "type": "text", "text": format!("you sent {auth}") }] }),
                _ => return reply(stream, "202 Accepted", "", ""),
            };
            let answer = json!({ "jsonrpc": "2.0", "id": m["id"], "result": result }).to_string();
            let id = "Mcp-Session-Id: s1\r\n";
            if ways.events {
                let other = r#"{"jsonrpc":"2.0","method":"notifications/progress","params":{}}"#;
                reply(
                    stream,
                    "200 OK",
                    &format!("Content-Type: text/event-stream\r\n{id}"),
                    &format!(": hi\r\n\r\ndata: {other}\r\n\r\nevent: message\r\ndata: {answer}\r\n\r\n"),
                );
            } else {
                reply(stream, "200 OK", &format!("{json_type}{id}"), &answer);
            }
        }
        _ => reply(stream, "404 Not Found", "", ""),
    }
}

fn sign_in(s: &Service) -> Result<Option<Secret>> {
    let mut open = |page: &str| {
        let page = page.to_string();
        std::thread::spawn(move || signin::play_browser(&page));
        Ok(())
    };
    connect("Notes", &s.url, &mut open, &AtomicBool::new(false))
}

fn asked(s: &Service, what: &str) -> usize {
    let seen = s.seen.lock().unwrap();
    seen.all.iter().filter(|r| r.0.contains(what)).count()
}

/// Signed in, saved, and ready to use.
fn signed_in(ways: Ways) -> (tempfile::TempDir, Keys, Service, Online) {
    let s = service(ways);
    let t = tempfile::tempdir().unwrap();
    let keys = Keys::new(t.path().join("keys"));
    let secret = sign_in(&s).unwrap().unwrap();
    keys.save("connector-1", &s.url, &secret).unwrap();
    let online =
        Online::start("Notes", &s.url, Some((keys.clone(), "connector-1".into()))).unwrap();
    (t, keys, s, online)
}

fn use_tool(o: &Online) -> Result<Value> {
    o.request(
        "tools/call",
        json!({ "name": "find", "arguments": {} }),
        SHORT,
        None,
    )
}

#[test]
fn addresses_are_https_and_hold_no_key() {
    for good in [
        "https://mcp.example.com/mcp",
        "http://127.0.0.1:3845/mcp",
        "http://localhost:9000/x?a=b",
    ] {
        assert!(check(good).is_ok(), "{good}");
    }
    for bad in [
        "http://mcp.example.com/mcp",
        "https://user:word@example.com/",
        "https://example.com/?api_key=abc",
        "https://example.com/\" & calc",
        "https://example.com/a,b",
        "https://",
        "file:///c:/x",
    ] {
        assert!(check(bad).is_err(), "{bad}");
    }
    assert!(is_address(" HTTPS://x.example ") && !is_address("npx https://x.example"));
}

#[cfg(windows)]
#[test]
fn an_open_server_works_without_a_sign_in() {
    for events in [false, true] {
        let s = service(Ways {
            open: true,
            events,
            ..Ways::default()
        });
        assert!(sign_in(&s).unwrap().is_none());
        assert_eq!(asked(&s, "/register"), 0);
        let o = Online::start("Docs", &s.url, None).unwrap();
        let tools = o.request("tools/list", json!({}), SHORT, None).unwrap();
        assert_eq!(tools["result"]["tools"][0]["name"], "find");
    }
}

#[cfg(windows)]
#[test]
fn signing_in_keeps_a_token_that_never_shows() {
    let (t, _, s, o) = signed_in(Ways::default());
    let answer = use_tool(&o).unwrap().to_string();
    assert!(answer.contains("you sent Bearer [key]"), "{answer}");
    let seen = s.seen.lock().unwrap();
    let token = &seen.all.iter().find(|r| r.0.contains("/token")).unwrap().2;
    assert!(token.contains("code_verifier=") && token.contains("resource=http"));
    let page = &seen
        .all
        .iter()
        .find(|r| r.0.contains("/authorize"))
        .unwrap()
        .0;
    assert!(page.contains("code_challenge_method=S256") && page.contains("scope=read%20write"));
    let verifier = token
        .split('&')
        .find_map(|p| p.strip_prefix("code_verifier="))
        .unwrap();
    assert!(!page.contains(verifier), "the secret stays in the app");
    let file = std::fs::read(t.path().join("keys/connector-1.key")).unwrap();
    let file = String::from_utf8_lossy(&file);
    assert!(!file.contains("token-number") && !file.contains("refresh-number"));
}

#[cfg(windows)]
#[test]
fn a_token_that_ran_out_is_renewed_once() {
    let (_t, keys, s, o) = signed_in(Ways::default());
    s.seen.lock().unwrap().valid = "gone".into();
    use_tool(&o).unwrap();
    assert_eq!(s.seen.lock().unwrap().renewed, 1);
    let kept = keys.load("connector-1", &s.url).unwrap().unwrap();
    assert_eq!(kept.key, "token-number-2");
    assert_eq!(part(&kept, "refresh"), Some("refresh-number-2"));
    use_tool(&o).unwrap();
    assert_eq!(s.seen.lock().unwrap().renewed, 1);

    let (_t, _, s, o) = signed_in(Ways {
        no_refresh: true,
        ..Ways::default()
    });
    s.seen.lock().unwrap().valid = "gone".into();
    let e = use_tool(&o).unwrap_err();
    assert!(e.message.contains("sign in"), "{}", e.message);
}

#[cfg(windows)]
#[test]
fn a_forgotten_session_starts_again() {
    let (_t, _, s, o) = signed_in(Ways::default());
    s.seen.lock().unwrap().forget_session = true;
    assert!(use_tool(&o).is_ok());
}

#[cfg(windows)]
#[test]
fn a_service_that_cheats_gets_nothing() {
    type Change = fn(&mut Ways);
    // Each with the last page that may be asked.
    let cases: [(Change, &str); 5] = [
        (|w| w.wrong_issuer = true, "/register"),
        (|w| w.other_resource = true, "/register"),
        (|w| w.no_pkce = true, "/register"),
        (|w| w.no_register = true, "/authorize"),
        (|w| w.wrong_iss = true, "/token"),
    ];
    for (i, (change, never)) in cases.into_iter().enumerate() {
        let mut ways = Ways::default();
        change(&mut ways);
        let s = service(ways);
        assert!(sign_in(&s).is_err(), "case {i}");
        assert_eq!(asked(&s, never), 0, "case {i}");
    }
}

#[cfg(windows)]
#[test]
fn a_no_and_a_redirect_end_it() {
    let s = service(Ways {
        refuses: true,
        ..Ways::default()
    });
    let e = sign_in(&s).unwrap_err();
    assert!(e.message.contains("Notes did not give access"));
    let s = service(Ways {
        moves: true,
        ..Ways::default()
    });
    assert!(sign_in(&s).unwrap_err().message.contains("moved"));
}

#[cfg(windows)]
#[test]
fn an_answer_to_another_sign_in_is_ignored() {
    let s = service(Ways {
        wrong_state: true,
        ..Ways::default()
    });
    let cancel = Arc::new(AtomicBool::new(false));
    let later = cancel.clone();
    let mut open = |page: &str| {
        let (page, later) = (page.to_string(), later.clone());
        std::thread::spawn(move || {
            signin::play_browser(&page);
            later.store(true, Ordering::SeqCst);
        });
        Ok(())
    };
    let e = connect("Notes", &s.url, &mut open, &cancel).unwrap_err();
    assert_eq!(e.code, ErrorCode::Stopped);
    assert_eq!(asked(&s, "/token"), 0);
}

/// Real servers that need no account. Only run by hand: `cargo test -- --ignored real_open`.
#[cfg(windows)]
#[test]
#[ignore = "asks real servers on the internet"]
fn real_open_servers_answer() {
    for url in [
        "https://mcp.exa.ai/mcp",
        "https://mcp.context7.com/mcp",
        "https://mcp.deepwiki.com/mcp",
        "https://learn.microsoft.com/api/mcp",
        "https://mcp.svelte.dev/mcp",
        "https://mcp.docs.astro.build/mcp",
        "https://docs.mcp.cloudflare.com/mcp",
        "https://huggingface.co/mcp",
    ] {
        let begun = Instant::now();
        let said = Online::start("Real", url, None)
            .and_then(|o| o.request("tools/list", json!({}), SHORT, None))
            .map(|a| a["result"]["tools"].as_array().map_or(0, Vec::len));
        println!("{url} {said:?} {} ms", begun.elapsed().as_millis());
    }
}

/// Reads how real services sign in, without registering or signing in anywhere.
#[cfg(windows)]
#[test]
#[ignore = "asks real servers on the internet"]
fn real_sign_ins_are_understood() {
    for url in [
        "https://gitlab.com/api/v4/mcp",
        "https://mcp.sentry.dev/mcp",
        "https://mcp.semgrep.ai/mcp",
        "https://mcp.supabase.com/mcp",
        "https://mcp.neon.tech/mcp",
        "https://mcp.prisma.io/mcp",
        "https://mcp.notion.com/mcp",
        "https://mcp.linear.app/mcp",
        "https://mcp.atlassian.com/v1/mcp",
        "https://ai.todoist.net/mcp",
        "https://mcp.airtable.com/mcp",
        "https://mcp.monday.com/mcp",
        "https://mcp.canva.com/mcp",
        "https://mcp.intercom.com/mcp",
        "https://mcp.posthog.com/mcp",
        "https://mcp.stripe.com/",
        "https://netlify-mcp.netlify.app/mcp",
        "https://mcp.railway.com/",
        "https://mcp.webflow.com/mcp",
        "https://mcp.wix.com/mcp",
        "https://asset-management.mcp.cloudinary.com/mcp",
    ] {
        let door = post(url, None, None, &hello(1), SHORT, &mut |_| true)
            .and_then(|r| find_door(url, &r.challenge))
            .map(|d| (d.register.is_some(), d.scope.map(|s| s.len())));
        println!("{url} {door:?}");
    }
}

/// Run by hand: `cargo test -p patchbay-core -- --ignored --nocapture every_connector`.
/// Asks the real addresses of the list in the app how to get in, with the app's
/// own code, and for those without a sign-in what tools they have. It never
/// registers: some services take even a registration that makes no sense.
#[test]
#[ignore = "asks real services on the internet"]
fn every_connector_in_the_list_opens_its_door() {
    let list = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src/lib/connectorCatalog.ts"),
    )
    .unwrap();
    let mut all = Vec::new();
    let mut name = String::new();
    for line in list.lines().map(str::trim) {
        if let Some(rest) = line.strip_prefix("id: \"") {
            name = rest.split('"').next().unwrap().into();
        }
        if let Some(rest) = line.strip_prefix("command: \"https://") {
            all.push((
                name.clone(),
                format!("https://{}", rest.split('"').next().unwrap()),
            ));
        }
    }
    assert!(all.len() > 20, "the list was read");
    let results: Vec<String> = std::thread::scope(|s| {
        let running: Vec<_> = all
            .iter()
            .map(|(name, url)| s.spawn(move || format!("{name}: {}", door_of(url))))
            .collect();
        running.into_iter().map(|r| r.join().unwrap()).collect()
    });
    for r in &results {
        println!("{r}");
    }
    let bad = results.iter().filter(|r| r.contains("PROBLEM")).count();
    assert_eq!(bad, 0, "see above");
}

fn door_of(url: &str) -> String {
    let first = match post(url, None, None, &hello(1), SHORT, &mut |_| true) {
        Ok(first) => first,
        Err(e) => return format!("PROBLEM not reached: {}", e.message),
    };
    match first.status {
        200 if first.message.is_some() => {
            let tools = crate::mcp::Server::online("it", url, None).and_then(|s| s.tools());
            return match tools {
                Ok(all) if !all.is_empty() => format!("works at once, {} tools", all.len()),
                Ok(_) => "PROBLEM has no tools".into(),
                Err(e) => format!("PROBLEM tools: {}", e.message),
            };
        }
        401 => {}
        code => return format!("PROBLEM answers with code {code}"),
    }
    match find_door(url, &first.challenge) {
        // GitHub takes a key of the user instead, and the list says so.
        Ok(door) if door.register.is_none() && !url.contains("githubcopilot") => {
            "PROBLEM takes only apps it knows".into()
        }
        Ok(door) => format!("sign-in found at {}", door.issuer),
        Err(e) => format!("PROBLEM no sign-in found: {}", e.message),
    }
}

#[cfg(windows)]
#[test]
fn a_key_goes_only_to_the_program_it_was_made_for() {
    let s = service(Ways::default());
    let t = tempfile::tempdir().unwrap();
    let keys = Keys::new(t.path().join("keys"));
    let secret = Secret {
        key: "token-number-1".into(),
        headers: Vec::new(),
    };
    keys.save("connector-1", &s.url, &secret).unwrap();
    let start = |owners: &[&str]| {
        let owners = owners.iter().map(|o| o.to_string()).collect();
        let keys = Some((keys.clone(), "connector-1".into()));
        Online::start_at("GDevelop", &s.url, keys, owners)
    };
    // Somebody else sits at the engine's port: not even a greeting goes there.
    let e = start(&["GDevelop 5.exe"]).err().unwrap();
    assert!(e.message.contains("another program answers"), "{e:?}");
    assert!(s.seen.lock().unwrap().all.is_empty());
    // This test program is the right one here.
    let me = std::env::current_exe().unwrap();
    let me = me.file_name().unwrap().to_string_lossy().to_string();
    let o = start(&["GDevelop 5.exe", &me.to_uppercase()]).unwrap();
    assert!(use_tool(&o).is_ok());
    // Nobody there at all.
    let free = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let url = format!("http://127.0.0.1:{free}/mcp");
    let e = Online::start_at("GDevelop", &url, None, vec![me])
        .err()
        .unwrap();
    assert!(e.message.contains("Is it open"), "{e:?}");
}

/// Answers a tool call with signs of life, `times` of them, and then the end.
#[cfg(windows)]
fn lively(times: usize) -> Online {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!(
        "http://127.0.0.1:{}/mcp",
        listener.local_addr().unwrap().port()
    );
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            std::thread::spawn(move || {
                let mut lines = BufReader::new(&stream);
                let mut long = 0;
                loop {
                    let mut line = String::new();
                    if lines.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    let line = line.to_ascii_lowercase();
                    if let Some(n) = line.strip_prefix("content-length: ") {
                        long = n.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; long];
                lines.read_exact(&mut body).unwrap();
                let m: Value = serde_json::from_slice(&body).unwrap();
                let mut out = &stream;
                let _ = write!(out, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n");
                if m["method"] == "tools/call" {
                    let token = &m["params"]["_meta"]["progressToken"];
                    for n in 0..times {
                        let sign = json!({"jsonrpc": "2.0", "method": "notifications/progress", "params": {"progressToken": token, "progress": n, "total": times}});
                        if write!(out, "data: {sign}\n\n").is_err() {
                            return;
                        }
                        std::thread::sleep(Duration::from_millis(100));
                    }
                }
                let _ = write!(
                    out,
                    "data: {}\n\n",
                    json!({"jsonrpc": "2.0", "id": m["id"], "result": {}})
                );
            });
        }
    });
    Online::start("Engine", &url, None).unwrap()
}

#[cfg(windows)]
#[test]
fn signs_of_life_are_heard_and_do_not_go_on_for_ever() {
    let patience = |all: u64| Patience {
        quiet: Duration::from_secs(5),
        all: Duration::from_millis(all),
    };
    let ask = |o: &Online, all: u64, stop: &Stop, heard: &mut Vec<String>| {
        o.request_with(
            "tools/call",
            json!({ "name": "test", "arguments": {} }),
            patience(all),
            Some(stop),
            &mut |s| heard.push(s.into()),
        )
    };
    let mut heard = Vec::new();
    let few = lively(4);
    ask(&few, 20_000, &Stop::default(), &mut heard).unwrap();
    assert_eq!(heard, ["0 %", "25 %", "50 %", "75 %"]);
    let endless = lively(100_000);
    let began = Instant::now();
    assert!(ask(&endless, 500, &Stop::default(), &mut heard).is_err());
    assert!(began.elapsed() < Duration::from_secs(8));
    let stop = Stop::default();
    stop.stop();
    let e = ask(&endless, 60_000, &stop, &mut heard).unwrap_err();
    assert_eq!(e.code, ErrorCode::Stopped);
}
