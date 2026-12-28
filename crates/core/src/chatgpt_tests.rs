//! OpenAI is played by a stand-in on this PC. Nothing here reaches the internet.

use super::*;
use crate::agent::provider::ToolSpec;

fn ask<'a>(messages: &'a [Message], tools: &'a [ToolSpec]) -> ChatRequest<'a> {
    ChatRequest {
        model: "chatgpt::gpt-x",
        messages,
        tools,
        context: 8192,
        think: None,
        brief: true,
        temperature: 0.1,
        keep_minutes: 5,
    }
}

fn read(parts: &[Value]) -> std::result::Result<Reply, Failure> {
    let mut answer = Box::<Answer>::default();
    for p in parts {
        if answer.add(p, &mut |_| {})? {
            break;
        }
    }
    answer.done()
}

#[test]
fn only_fields_this_route_takes_are_sent() {
    let mut asks = Message::new(Role::Assistant, "I look.");
    asks.calls = vec![
        ToolCall {
            name: "read_file".into(),
            args: json!({ "path": "a" }),
        },
        ToolCall {
            name: "list_files".into(),
            args: json!({}),
        },
    ];
    let mut picture = Message::new(Role::User, "and this");
    picture.images = vec![crate::pictures::Image {
        mime: "image/png",
        base64: "AAAA".into(),
    }];
    let all = [
        Message::new(Role::System, "Be kind."),
        Message::new(Role::User, "hi"),
        asks,
        Message::new(Role::Tool, "text of a"),
        picture,
    ];
    let tools = [ToolSpec {
        name: "read_file".into(),
        description: "Reads.".into(),
        parameters: json!({ "type": "object" }),
    }];
    let sent = body(&ask(&all, &tools), false);
    assert_eq!(sent["model"], "gpt-x");
    assert_eq!(
        (&sent["store"], &sent["stream"]),
        (&json!(false), &json!(true))
    );
    assert_eq!(sent["instructions"], "Be kind.");
    for no in ["temperature", "previous_response_id", "max_output_tokens"] {
        assert!(sent.get(no).is_none(), "{no}");
    }
    assert!(!sent["input"].to_string().contains("system"));
    assert_eq!(sent["tools"][0]["type"], "namespace");
    assert_eq!(sent["tools"][0]["tools"][0]["name"], "read_file");
    let kinds: Vec<_> = sent["input"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["type"].as_str().or(i["role"].as_str()).unwrap())
        .collect();
    assert_eq!(
        kinds,
        [
            "user",
            "assistant",
            "function_call",
            "function_call",
            "function_call_output",
            "function_call_output",
            "user"
        ]
    );
    assert_eq!(sent["input"][2]["call_id"], sent["input"][4]["call_id"]);
    assert_eq!(sent["input"][6]["content"][1]["type"], "input_image");
    assert_eq!(sent["reasoning"]["effort"], "low");
    assert!(body(&ask(&all, &tools), true).get("reasoning").is_none());
}

#[test]
fn an_answer_counts_only_when_it_is_complete() {
    let text = json!({ "type": "response.output_text.delta", "delta": "Hel" });
    let call = json!({ "type": "response.output_item.done", "item": { "type": "function_call",
        "namespace": GROUP, "name": "read_file", "arguments": "{\"path\":\"a\"}" } });
    let whole = json!({ "type": "response.completed", "response":
        { "usage": { "input_tokens": 7, "output_tokens": 2 }, "output": [] } });
    let reply = read(&[text.clone(), call.clone(), whole.clone()]).unwrap();
    assert_eq!((reply.text.as_str(), reply.tokens_read), ("Hel", Some(7)));
    assert_eq!(reply.calls[0].args, json!({ "path": "a" }));
    assert_eq!(
        read(&[text.clone(), call.clone()]).unwrap_err(),
        Failure::Interrupted
    );
    // Cut off: a call from it is not carried out.
    let cut = json!({ "type": "response.incomplete",
        "response": { "incomplete_details": { "reason": "max_output_tokens" } } });
    let reply = read(&[text, call, cut]).unwrap();
    assert!(reply.cut_off && reply.calls.is_empty());
    let limit = json!({ "type": "response.failed", "response": { "error":
        { "code": "subscription_sharing_usage_limit_exceeded", "message": "x" } } });
    assert_eq!(read(&[limit]).unwrap_err(), Failure::PlanLimit);
    // Nonsense is no crash.
    for odd in [
        json!(null),
        json!([1]),
        json!({ "type": 5 }),
        json!({ "type": "error" }),
    ] {
        assert!(read(&[odd]).is_err());
    }
}

#[test]
fn a_flood_of_empty_calls_is_cut_off() {
    let call = json!({ "type": "function_call", "name": "x", "arguments": "" });
    let whole =
        json!({ "type": "response.completed", "response": { "output": vec![call.clone(); 5000] } });
    let one = json!({ "type": "response.output_item.done", "item": call });
    let end = json!({ "type": "response.completed", "response": {} });
    let mut many = vec![one; 5000];
    many.push(end);
    for parts in [many, vec![whole]] {
        let body: String = parts.iter().map(|p| format!("data: {p}\n\n")).collect();
        let (address, _told) = crate::openai::tests::serve(vec![("200 OK", body)]);
        let mut s = crate::openai::tests::service(&address);
        s.kind = crate::openai::Kind::ChatGpt;
        let got = crate::agent::provider::Provider::chat(
            &s,
            &ask(&[], &[]),
            &mut |_| {},
            &Default::default(),
        )
        .unwrap();
        assert!(got.cut_off && got.calls.is_empty(), "{}", got.calls.len());
    }
}

#[test]
fn problems_are_named_honestly() {
    let code = |c: &str| json!({ "error": { "code": c, "message": "m", "param": "tools" } });
    assert_eq!(
        failure(
            429,
            &code("subscription_sharing_usage_limit_exceeded"),
            None
        ),
        Failure::PlanLimit
    );
    assert!(matches!(
        failure(503, &code("subscription_sharing_usage_unavailable"), None),
        Failure::Down(_)
    ));
    assert!(matches!(
        failure(403, &code("subscription_sharing_user_not_eligible"), None),
        Failure::Refused(_)
    ));
    assert!(matches!(
        failure(403, &json!({ "detail": "not in your region" }), None),
        Failure::Refused(t) if t == "not in your region"
    ));
    assert_eq!(failure(401, &Value::Null, None), Failure::SignInAgain);
    let said = Failure::PlanLimit.explain("chatgpt::m", "ChatGPT");
    assert!(!said.contains("free"), "{said}");
}

#[test]
fn tokens_only_go_to_openai() {
    assert_eq!(auth_of(API), Some(AUTH));
    assert_eq!(
        auth_of("http://127.0.0.1:81/v1"),
        Some("http://127.0.0.1:81")
    );
    for no in [
        "https://api.openai.com.evil.example/v1",
        "https://evil.example/v1",
        "http://api.openai.com/v1",
        "http://127.0.0.1:81@evil.example/v1",
        "http://127.0.0.1:x/v1",
        "http://127.0.0.1.evil.example/v1",
    ] {
        assert_eq!(auth_of(no), None, "{no}");
    }
}

#[test]
fn only_models_meant_to_be_shown_are_listed() {
    let list = json!({ "models": [
        { "slug": "gpt-x", "display_name": "GPT X", "visibility": "list" },
        { "slug": "secret", "visibility": "hide" }, { "slug": "bad\n", "visibility": "list" },
    ]});
    let models = read_models(&list).unwrap();
    assert_eq!(models.len(), 1);
    assert_eq!(
        (models[0].title.as_deref(), models[0].free),
        (Some("GPT X"), Some(false))
    );
    assert!(read_models(&json!({ "data": [] })).is_none());
}

#[test]
fn a_new_installation_gets_a_name_that_says_nothing() {
    let (a, b) = (new_host().unwrap(), new_host().unwrap());
    assert_ne!(a, b);
    assert_eq!(a.len(), "urn:uuid:".len() + 36);
    assert_eq!(&a[23..24], "4", "{a}");
}

#[cfg(windows)]
mod with_a_stand_in {
    use super::*;
    use crate::{
        agent::provider::{Provider, Stop},
        idtoken::tests::Signer,
        providers::{self, tests::ORIGIN},
        Store,
    };
    use std::{collections::HashMap, io::Write, net::TcpStream, sync::Arc, time::Duration};

    /// What to do once, when this path is asked for.
    type Hook = (&'static str, Box<dyn FnOnce() + Send>);

    /// How the stand-in behaves, and what it saw.
    #[derive(Default)]
    struct State {
        nonce: String,
        challenge: String,
        /// The refresh token that is good now, and the access token.
        refresh: String,
        access: String,
        turn: u32,
        refreshes: u32,
        reused: u32,
        revoked: Vec<String>,
        asked: Vec<String>,
        // Ways to be wrong.
        wrong_nonce: bool,
        no_plan: bool,
        stranger: bool,
        down: bool,
        other_issuer: bool,
        moves: bool,
        limit: bool,
        /// An error in place of every answer.
        says: Option<String>,
        hook: Option<Hook>,
    }

    struct Play {
        origin: String,
        state: Arc<Mutex<State>>,
    }

    fn unpacked(query: &str) -> HashMap<String, String> {
        let plain = |t: &str| {
            let mut out = Vec::new();
            let mut b = t.bytes();
            while let Some(c) = b.next() {
                out.push(match c {
                    b'%' => {
                        let two = [b.next().unwrap(), b.next().unwrap()];
                        u8::from_str_radix(std::str::from_utf8(&two).unwrap(), 16).unwrap()
                    }
                    b'+' => b' ',
                    c => c,
                });
            }
            String::from_utf8(out).unwrap()
        };
        query
            .split('&')
            .filter_map(|p| p.split_once('='))
            .map(|(k, v)| (plain(k), plain(v)))
            .collect()
    }

    fn respond(origin: &str, signer: &Signer, state: &Mutex<State>, asked: &str) -> (u16, String) {
        let mut s = state.lock().unwrap();
        s.asked.push(asked.to_string());
        let (head, body) = asked.split_once("\r\n\r\n").unwrap_or((asked, ""));
        let line = head.lines().next().unwrap_or("");
        let path = line.split(' ').nth(1).unwrap_or("");
        if s.hook.as_ref().is_some_and(|(at, _)| *at == path) {
            if let Some((_, run)) = s.hook.take() {
                run();
            }
        }
        let bearer = format!("authorization: bearer {}", s.access).to_lowercase();
        let allowed = head.to_lowercase().lines().any(|l| l == bearer);
        match path {
            "/.well-known/openid-configuration" => {
                let home = if s.other_issuer {
                    "http://127.0.0.1:9"
                } else {
                    origin
                };
                (
                    200,
                    json!({ "issuer": origin, "jwks_uri": format!("{home}/jwks"),
                    "revocation_endpoint": format!("{home}/revoke") })
                    .to_string(),
                )
            }
            "/jwks" => (200, signer.keys().to_string()),
            "/revoke" => {
                let form = unpacked(body);
                s.revoked.push(form["token"].clone());
                (200, String::new())
            }
            "/api/accounts/oauth/token" => {
                let form = unpacked(body);
                if s.moves {
                    return (302, String::new());
                }
                if s.down {
                    return (503, "{}".into());
                }
                let first = form["grant_type"] == "authorization_code";
                if first {
                    let hash = signin_hash(&form["code_verifier"]);
                    if form["code"] != "good" || hash != s.challenge {
                        return (400, json!({ "error": "invalid_grant" }).to_string());
                    }
                } else {
                    s.refreshes += 1;
                    if form["refresh_token"] != s.refresh {
                        s.reused += 1;
                        return (
                            400,
                            json!({ "error": { "code": "refresh_token_reused" } }).to_string(),
                        );
                    }
                }
                s.turn += 1;
                s.refresh = format!("refresh-secret-{}", s.turn);
                s.access = format!("access-secret-{}", s.turn);
                let nonce = if s.wrong_nonce {
                    "other".into()
                } else {
                    s.nonce.clone()
                };
                let other = Signer::new();
                let signer = if s.stranger { &other } else { signer };
                let id = signer.token(
                    &json!({ "alg": "RS256", "kid": "k1" }),
                    &json!({ "iss": origin, "aud": form["client_id"], "sub": "user-1",
                        "email": "me@example.com", "nonce": nonce, "exp": now() + 600 }),
                );
                let scope = if s.no_plan { "openid email" } else { SCOPES };
                (
                    200,
                    json!({ "access_token": s.access, "refresh_token": s.refresh,
                    "id_token": id, "token_type": "Bearer", "expires_in": 3600, "scope": scope })
                    .to_string(),
                )
            }
            _ if !allowed => (
                401,
                json!({ "detail": format!("bad token {}", s.access) }).to_string(),
            ),
            "/v1/models" => (
                200,
                json!({ "models": [
                { "slug": "gpt-x", "display_name": "GPT X", "visibility": "list" }] })
                .to_string(),
            ),
            "/v1/responses" if s.says.is_some() => (400, s.says.clone().unwrap_or_default()),
            "/v1/responses" if s.limit => (
                429,
                json!({ "error": {
                "code": "subscription_sharing_usage_limit_exceeded", "message": "full" } })
                .to_string(),
            ),
            "/v1/responses" => (
                200,
                format!(
                    "event: x\ndata: {}\n\ndata: {}\n\n",
                    json!({ "type": "response.output_text.delta", "delta": "Hello" }),
                    json!({ "type": "response.completed", "response": { "usage": { "input_tokens": 3, "output_tokens": 1 } } }),
                ),
            ),
            _ => (404, String::new()),
        }
    }

    fn signin_hash(verifier: &str) -> String {
        use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
        use sha2::{Digest, Sha256};
        URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
    }

    impl Play {
        fn new() -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let origin = format!("http://{}", listener.local_addr().unwrap());
            let state = Arc::new(Mutex::new(State::default()));
            let signer = Arc::new(Signer::new());
            let (home, seen) = (origin.clone(), state.clone());
            std::thread::spawn(move || {
                for socket in listener.incoming().flatten() {
                    let (home, seen, signer) = (home.clone(), seen.clone(), signer.clone());
                    std::thread::spawn(move || {
                        let asked = whole(&socket);
                        let (status, body) = respond(&home, &signer, &seen, &asked);
                        let to = if status == 302 {
                            "Location: http://127.0.0.1:9/\r\n"
                        } else {
                            ""
                        };
                        let mut socket = socket;
                        let _ = write!(socket,
                            "HTTP/1.1 {status} X\r\n{to}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len());
                    });
                }
            });
            Self { origin, state }
        }

        fn state(&self) -> MutexGuard<'_, State> {
            self.state.lock().unwrap()
        }

        fn api(&self) -> String {
            format!("{}/v1", self.origin)
        }
    }

    fn whole(mut socket: &TcpStream) -> String {
        let _ = socket.set_read_timeout(Some(Duration::from_secs(3)));
        let mut seen = Vec::new();
        let mut part = [0; 8192];
        loop {
            let n = socket.read(&mut part).unwrap_or(0);
            seen.extend_from_slice(&part[..n]);
            let text = String::from_utf8_lossy(&seen).into_owned();
            let done = text.split_once("\r\n\r\n").is_some_and(|(head, body)| {
                let length = head
                    .to_lowercase()
                    .lines()
                    .find_map(|l| l.strip_prefix("content-length:")?.trim().parse().ok())
                    .unwrap_or(0usize);
                body.len() >= length
            });
            if n == 0 || done {
                return text;
            }
        }
    }

    fn call(address: &str) -> String {
        let rest = address.strip_prefix("http://").unwrap();
        let (host, path) = rest.split_once('/').unwrap();
        let mut s = TcpStream::connect(host).unwrap();
        write!(s, "GET /{path} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let mut out = String::new();
        let _ = s.read_to_string(&mut out);
        out
    }

    struct Home {
        _dir: tempfile::TempDir,
        store: Mutex<Store>,
        keys: Keys,
    }

    fn home() -> Home {
        let dir = tempfile::tempdir().unwrap();
        Home {
            store: Mutex::new(Store::open(&dir.path().join("app.db")).unwrap()),
            keys: Keys::new(dir.path().join("keys")),
            _dir: dir,
        }
    }

    /// Signs in; `back` makes what the browser brings back out of the right answer.
    fn connect(
        play: &Play,
        home: &Home,
        another: bool,
        back: impl Fn(&HashMap<String, String>) -> String,
    ) -> (Result<providers::View>, String) {
        let _one = ORIGIN.lock().unwrap_or_else(|e| e.into_inner());
        std::env::set_var("PATCHBAY_TEST_ORIGIN", &play.origin);
        let mut shown = String::new();
        let got = providers::connect_chatgpt(
            &home.store,
            &home.keys,
            true,
            another,
            &mut |page| {
                shown = page.to_string();
                crate::browser::check(page)?;
                let asked = unpacked(page.split_once('?').unwrap().1);
                {
                    let mut s = play.state();
                    s.nonce = asked["nonce"].clone();
                    s.challenge = asked["code_challenge"].clone();
                }
                let to = asked["redirect_uri"].clone();
                let query = back(&asked);
                std::thread::spawn(move || {
                    // A stranger with a made-up state, also one that refuses.
                    for bad in [
                        "code=good&state=x&client_id=oaiapp_9",
                        "error=access_denied",
                    ] {
                        assert!(call(&format!("{to}?{bad}")).contains("400"));
                    }
                    call(&format!("{to}?{query}"))
                });
                Ok(())
            },
            &AtomicBool::new(false),
        );
        std::env::remove_var("PATCHBAY_TEST_ORIGIN");
        (got, shown)
    }

    fn right(asked: &HashMap<String, String>) -> String {
        let new = if asked["client_id"] == NEW {
            "&client_id=oaiapp_1"
        } else {
            ""
        };
        format!("code=good&state={}{new}", asked["state"])
    }

    fn hello(home: &Home) -> std::result::Result<String, Failure> {
        let provider = providers::open(&home.store, &home.keys, "chatgpt::gpt-x")
            .map_err(|e| Failure::Other(e.message))?;
        say(&*provider)
    }

    fn say(provider: &dyn Provider) -> std::result::Result<String, Failure> {
        let all = [Message::new(Role::User, "hi")];
        provider
            .chat(&ask(&all, &[]), &mut |_| {}, &Stop::default())
            .map(|r| r.text)
    }

    /// Makes the saved token look as if its hour is nearly over.
    fn age(home: &Home, api: &str, left: u64) {
        let mut s = home.keys.load(ID, api).unwrap().unwrap();
        put(&mut s, "until", Some(&(now() + left).to_string()));
        home.keys.save(ID, api, &s).unwrap();
    }

    #[test]
    fn signs_in_asks_and_signs_out() {
        let (play, home) = (Play::new(), home());
        let (view, page) = connect(&play, &home, false, right);
        let view = view.unwrap();
        assert!(view.paid && !view.mixed && !view.local);
        assert_eq!(view.models[0].name, "gpt-x");
        assert!(page.contains("client_id=dynamic_agent_client"));
        assert!(page.contains("ext_agent_host_id=urn%3Auuid%3A"));
        assert!(page.contains("%2Fauth%2Fcallback") && page.contains("127.0.0.1"));
        assert_eq!(hello(&home).unwrap(), "Hello");
        assert_eq!(
            providers::chatgpt_account(&home.store, &home.keys)
                .unwrap()
                .email
                .as_deref(),
            Some("me@example.com")
        );
        // Tokens are in no place but the key store, and there not readable.
        let shown =
            serde_json::to_string(&home.store.lock().unwrap().providers().unwrap()).unwrap();
        assert!(!shown.contains("-secret-") && !shown.contains("example.com"));
        for file in [
            "app.db",
            "app.db-wal",
            "keys/chatgpt.key",
            "keys/chatgpt-app.key",
        ] {
            let bytes = std::fs::read(home._dir.path().join(file)).unwrap_or_default();
            let text = String::from_utf8_lossy(&bytes);
            assert!(
                !text.contains("-secret-") && !text.contains("example.com"),
                "{file}"
            );
        }
        // Only the token goes to the API, nothing that is kept beside it.
        for asked in play.state().asked.iter().filter(|a| a.contains(" /v1/")) {
            assert!(
                !asked.contains("refresh") && !asked.contains("oaiapp"),
                "{asked}"
            );
        }
        assert_eq!(
            providers::sign_out(&home.store, &home.keys, ID).unwrap(),
            Some(true)
        );
        assert_eq!(play.state().revoked, ["refresh-secret-1"]);
        assert!(providers::chatgpt_account(&home.store, &home.keys).is_none());
        // The next time the app is known already, on the same installation.
        let (again, second) = connect(&play, &home, false, right);
        again.unwrap();
        assert!(second.contains("client_id=oaiapp_1") && !second.contains("agent_name_hint"));
        let host = |p: &str| unpacked(p.split_once('?').unwrap().1)["ext_agent_host_id"].clone();
        assert_eq!(host(&page), host(&second));
    }

    #[test]
    fn a_wrong_answer_connects_nothing() {
        type Way = fn(&mut State);
        let ways: [Way; 6] = [
            |s| s.wrong_nonce = true,
            |s| s.stranger = true,
            |s| s.no_plan = true,
            |s| s.down = true,
            |s| s.other_issuer = true,
            |s| s.moves = true,
        ];
        for (n, way) in ways.iter().enumerate() {
            let (play, home) = (Play::new(), home());
            way(&mut play.state());
            let e = connect(&play, &home, false, right).0.unwrap_err();
            assert!(!e.message.contains("-secret-"), "{}", e.message);
            assert!(home.store.lock().unwrap().providers().unwrap().is_empty());
            assert!(home.keys.load(ID, &play.api()).unwrap().is_none(), "{n}");
            if n < 3 {
                // It was given out for nothing, so it is given back.
                assert_eq!(play.state().revoked, ["refresh-secret-1"], "{n}");
            }
        }
        // Names for the app that OpenAI does not give out, and another sender.
        for bad in [
            "",
            "&client_id=dynamic_agent_client",
            "&client_id=oaiapp_",
            "&client_id=oaiapp_1%0a",
            "&client_id=oaiapp_1&iss=https%3A%2F%2Fevil.example",
        ] {
            let (play, home) = (Play::new(), home());
            let back = |a: &HashMap<String, String>| format!("code=good&state={}{bad}", a["state"]);
            assert!(connect(&play, &home, false, back).0.is_err(), "{bad}");
            assert_eq!(play.state().turn, 0, "a code was used: {bad}");
        }
        let (play, home) = (Play::new(), home());
        let no = |a: &HashMap<String, String>| format!("error=access_denied&state={}", a["state"]);
        let e = connect(&play, &home, false, no).0.unwrap_err();
        assert!(e.message.contains("did not give access"), "{}", e.message);
    }

    #[test]
    fn nothing_starts_without_consent_or_when_all_stays_here() {
        let home = home();
        let mut never = |_: &str| -> Result<()> { panic!("a page was opened") };
        let mut go = |agreed| {
            providers::connect_chatgpt(
                &home.store,
                &home.keys,
                agreed,
                false,
                &mut never,
                &AtomicBool::new(false),
            )
            .unwrap_err()
        };
        assert!(go(false).message.contains("18"));
        home.store.lock().unwrap().set_local_only(true).unwrap();
        assert_eq!(go(true).code, ErrorCode::Forbidden);
        // And a token can't be typed in as if it were a key.
        let typed = providers::Setup {
            id: Some(ID.into()),
            key: Some("abc".into()),
            agreed: true,
            ..Default::default()
        };
        assert!(providers::connect(&home.store, &home.keys, typed).is_err());
    }

    #[test]
    fn many_tasks_renew_a_token_only_once() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        age(&home, &play.api(), 0);
        std::thread::scope(|all| {
            let asks: Vec<_> = (0..6).map(|_| all.spawn(|| hello(&home))).collect();
            for one in asks {
                assert_eq!(one.join().unwrap().unwrap(), "Hello");
            }
        });
        {
            let s = play.state();
            assert_eq!((s.refreshes, s.reused), (1, 0));
        }
        // Turned down before its time: renewed once, then it works.
        let provider = providers::open(&home.store, &home.keys, "chatgpt::gpt-x").unwrap();
        play.state().access = "somebody-elses".into();
        assert_eq!(say(&*provider).unwrap(), "Hello");
        assert_eq!(play.state().refreshes, 2);
    }

    #[test]
    fn trouble_while_renewing_does_not_lose_the_sign_in() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        play.state().down = true;
        // The old one still works for a moment.
        age(&home, &play.api(), 60);
        assert_eq!(hello(&home).unwrap(), "Hello");
        age(&home, &play.api(), 0);
        assert!(matches!(hello(&home).unwrap_err(), Failure::Down(_)));
        {
            let mut s = play.state();
            (s.down, s.moves) = (false, true);
        }
        // A redirect would carry the token elsewhere, so it is not followed.
        assert!(hello(&home).is_err());
        play.state().moves = false;
        assert_eq!(hello(&home).unwrap(), "Hello");
        // Used up elsewhere, or ended at OpenAI: only a new sign-in helps.
        age(&home, &play.api(), 0);
        play.state().refresh = "another".into();
        assert_eq!(hello(&home).unwrap_err(), Failure::SignInAgain);
        assert!(providers::chatgpt_account(&home.store, &home.keys).is_none());
        let before = play.state().refreshes;
        assert_eq!(hello(&home).unwrap_err(), Failure::SignInAgain);
        assert_eq!(play.state().refreshes, before, "it does not keep trying");
    }

    #[test]
    fn a_used_up_plan_is_said_and_no_token_is_shown() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        play.state().limit = true;
        assert_eq!(hello(&home).unwrap_err(), Failure::PlanLimit);
        assert_eq!(play.state().refreshes, 0);
        let session = Session::new(&home.keys, &play.api());
        let hidden = session.hide("access-secret-1 and refresh-secret-1 of me@example.com");
        assert_eq!(hidden, "[key] and [key] of [key]");
        assert!(!format!("{session:?}").contains("-secret-"));
        // With another address the tokens can't even be opened.
        let moved = Session::new(&home.keys, "http://127.0.0.1:9/v1");
        assert_eq!(moved.token(None).unwrap_err(), Failure::SignInAgain);
        // Nothing leaves the PC, also not to sign out.
        home.store.lock().unwrap().set_local_only(true).unwrap();
        let asked = play.state().asked.len();
        assert_eq!(
            providers::sign_out(&home.store, &home.keys, ID).unwrap(),
            Some(false)
        );
        assert_eq!(play.state().asked.len(), asked);
        assert!(home.keys.load(ID, &play.api()).unwrap().is_none());
    }

    #[test]
    fn another_account_is_a_new_sign_in_and_ends_the_old_one() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        let second = |a: &HashMap<String, String>| {
            assert_eq!(a["client_id"], NEW);
            format!("code=good&state={}&client_id=oaiapp_2", a["state"])
        };
        connect(&play, &home, true, second).0.unwrap();
        assert_eq!(play.state().revoked, ["refresh-secret-1"]);
        // OpenAI names another app than the one that asked.
        let mixed = |a: &HashMap<String, String>| {
            format!("code=good&state={}&client_id=oaiapp_1", a["state"])
        };
        assert!(connect(&play, &home, false, mixed).0.is_err());
        assert_eq!(hello(&home).unwrap(), "Hello");
    }

    /// Runs `what` once, when the stand-in is asked for `path`.
    fn when_asked(play: &Play, path: &'static str, what: impl FnOnce() + Send + 'static) {
        play.state().hook = Some((path, Box::new(what)));
    }

    fn tokens_of_a_winner(home: &Home, api: &str) -> Secret {
        let mut s = home.keys.load(ID, api).unwrap().unwrap();
        s.key = "access-secret-winner".into();
        put(&mut s, "refresh", Some("refresh-secret-winner"));
        put(&mut s, "until", Some(&(now() + 3600).to_string()));
        s
    }

    #[test]
    fn a_second_copy_of_the_app_waits_and_takes_the_new_tokens() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        age(&home, &play.api(), 0);
        // The other copy holds the lock and is still renewing.
        let lock = std::fs::File::create(home._dir.path().join("keys/chatgpt.lock")).unwrap();
        lock.lock().unwrap();
        std::thread::scope(|all| {
            let one = all.spawn(|| hello(&home));
            std::thread::sleep(Duration::from_millis(600));
            assert_eq!(play.state().refreshes, 0, "it did not wait");
            let new = tokens_of_a_winner(&home, &play.api());
            {
                let mut s = play.state();
                s.access = new.key.clone();
                s.refresh = "refresh-secret-winner".into();
            }
            home.keys.save(ID, &play.api(), &new).unwrap();
            lock.unlock().unwrap();
            assert_eq!(one.join().unwrap().unwrap(), "Hello");
        });
        assert_eq!(play.state().refreshes, 0);
    }

    #[test]
    fn a_late_no_does_not_delete_the_tokens_of_a_winner() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        age(&home, &play.api(), 0);
        let (keys, api) = (home.keys.clone(), play.api());
        let new = tokens_of_a_winner(&home, &api);
        {
            let mut s = play.state();
            s.access = new.key.clone();
            s.refresh = "refresh-secret-winner".into();
        }
        // An older version of the app knows no lock.
        when_asked(&play, "/api/accounts/oauth/token", move || {
            keys.save(ID, &api, &new).unwrap()
        });
        assert_eq!(hello(&home).unwrap(), "Hello");
        let saved = home.keys.load(ID, &play.api()).unwrap().unwrap();
        assert_eq!(part(&saved, "refresh"), Some("refresh-secret-winner"));
    }

    #[test]
    fn staying_on_this_pc_ends_a_sign_in_at_every_step() {
        let only_here = |home: &Home| {
            let place = home._dir.path().join("app.db");
            move || Store::open(&place).unwrap().set_local_only(true).unwrap()
        };
        // While the browser is open, nobody comes back.
        let (play, home1) = (Play::new(), home());
        let on = only_here(&home1);
        let began = Instant::now();
        let silent = |_: &HashMap<String, String>| {
            on();
            "state=nobody".to_string()
        };
        let e = connect(&play, &home1, false, silent).0.unwrap_err();
        assert_eq!(e.code, ErrorCode::Forbidden);
        assert!(began.elapsed() < Duration::from_secs(8));
        // Together with the right answer: the code is not used.
        let (play, home2) = (Play::new(), home());
        let on = only_here(&home2);
        let e = connect(&play, &home2, false, |a| {
            on();
            right(a)
        });
        assert_eq!(e.0.unwrap_err().code, ErrorCode::Forbidden);
        assert_eq!(play.state().turn, 0, "the code was used");
        // After the code was used: nothing is kept, and nothing more is asked.
        for path in ["/api/accounts/oauth/token", "/v1/models"] {
            let (play, home) = (Play::new(), home());
            when_asked(&play, path, only_here(&home));
            let e = connect(&play, &home, false, right).0.unwrap_err();
            assert_eq!(e.code, ErrorCode::Forbidden, "{path}");
            assert!(home.keys.load(ID, &play.api()).unwrap().is_none());
            assert!(home.store.lock().unwrap().providers().unwrap().is_empty());
            assert!(play.state().revoked.is_empty(), "something was sent");
            let asked = play.state().asked.iter().any(|a| a.contains(" /v1/models"));
            assert_eq!(asked, path == "/v1/models");
        }
    }

    #[test]
    fn a_renewal_without_the_plan_ends_the_sign_in_at_openai_too() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        age(&home, &play.api(), 0);
        play.state().no_plan = true;
        assert_eq!(hello(&home).unwrap_err(), Failure::SignInAgain);
        assert_eq!(play.state().revoked, ["refresh-secret-2"]);
        assert!(home.keys.load(ID, &play.api()).unwrap().is_none());
    }

    #[test]
    fn nothing_stays_when_the_service_can_not_be_written_down() {
        let (play, home) = (Play::new(), home());
        let refuse = "CREATE TRIGGER no BEFORE INSERT ON providers
            BEGIN SELECT RAISE(ABORT, 'full'); END";
        home.store.lock().unwrap().db.execute_batch(refuse).unwrap();
        assert!(connect(&play, &home, false, right).0.is_err());
        assert!(home.keys.load(ID, &play.api()).unwrap().is_none());
        assert_eq!(play.state().revoked, ["refresh-secret-1"]);
        // With a sign-in from before, that one stays.
        let store = |sql: &str| home.store.lock().unwrap().db.execute_batch(sql).unwrap();
        store("DROP TRIGGER no");
        connect(&play, &home, false, right).0.unwrap();
        store(refuse);
        let second = |a: &HashMap<String, String>| {
            format!("code=good&state={}&client_id=oaiapp_2", a["state"])
        };
        assert!(connect(&play, &home, true, second).0.is_err());
        let saved = home.keys.load(ID, &play.api()).unwrap().unwrap();
        assert_eq!(part(&saved, "refresh"), Some("refresh-secret-2"));
        assert_eq!(
            play.state().revoked,
            ["refresh-secret-1", "refresh-secret-3"]
        );
    }

    #[test]
    fn signing_out_works_without_a_row_and_forgets_the_account() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        providers::remove_row_for_test(&home.store.lock().unwrap(), ID);
        let _one = ORIGIN.lock().unwrap_or_else(|e| e.into_inner());
        std::env::set_var("PATCHBAY_TEST_ORIGIN", &play.origin);
        let out = providers::sign_out(&home.store, &home.keys, ID);
        std::env::remove_var("PATCHBAY_TEST_ORIGIN");
        assert_eq!(out.unwrap(), Some(true));
        assert_eq!(play.state().revoked, ["refresh-secret-1"]);
        assert!(home.keys.load(ID, &play.api()).unwrap().is_none());
        let app = home.keys.load(APP, &play.api()).unwrap().unwrap();
        assert_eq!(part(&app, "client"), Some("oaiapp_1"));
        assert_eq!(part(&app, "subject"), None);
    }

    #[test]
    fn a_token_at_the_edge_of_a_long_error_is_hidden_too() {
        let (play, home) = (Play::new(), home());
        connect(&play, &home, false, right).0.unwrap();
        // The text is cut in the middle of the token.
        let long = format!("{} access-secret-1", "x".repeat(285));
        play.state().says = Some(json!({ "error": { "message": long } }).to_string());
        let shown = format!("{:?}", hello(&home).unwrap_err());
        assert!(!shown.contains("access"), "{shown}");
    }
}
