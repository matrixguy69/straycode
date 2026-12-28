//! "Continue with ChatGPT": the person signs in with OpenAI in the browser and
//! allows this app to use their own ChatGPT plan. OAuth with PKCE, `state` and
//! `nonce`, then OpenAI's Responses API.
//!
//! What is kept: tokens in the key store and nowhere else, tied to the address
//! of the API. A token lives for an hour and is renewed with a second one that
//! works only once, so renewing happens one at a time for the whole app.
//!
//! Written from the public documentation (developers.openai.com/siwc, read on
//! 2026-12-28). OpenAI's sample kit has a noncommercial licence: nothing here
//! comes from it.

use crate::{
    agent::{
        mend,
        provider::{bare, ChatRequest, Delta, Failure, Message, Reply, Role, ToolCall},
    },
    idtoken,
    keys::{Keys, Secret},
    openai::{classify, short, Model, Stream, PER_CALL},
    signin, Error, ErrorCode, Result,
};
use serde_json::{json, Value};
use std::{
    io::Read,
    net::TcpListener,
    sync::{atomic::AtomicBool, Mutex, MutexGuard},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

pub const ID: &str = "chatgpt";
/// How this installation is known to OpenAI. It stays after signing out, so the
/// next sign-in does not register the app a second time.
const APP: &str = "chatgpt-app";
const NAME: &str = "ChatGPT";
const API: &str = "https://api.openai.com/v1";
const AUTH: &str = "https://auth.openai.com";
/// Only for the very first sign-in of an account. OpenAI answers with a name of
/// its own for this installation.
const NEW: &str = "dynamic_agent_client";
const BACK: &str = "/auth/callback";
const USE_PLAN: &str = "chatgpt.tokens.use.direct";
const SCOPES: &str =
    "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
/// The Responses API takes an app's tools for this route only in a group.
const GROUP: &str = "straycode";

fn failed(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Model, message)
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Where to sign in for this API. Tests play both on this PC, at one address.
fn auth_of(api: &str) -> Option<&str> {
    if api == API {
        return Some(AUTH);
    }
    let origin = api.strip_suffix("/v1")?;
    let port = origin.strip_prefix("http://127.0.0.1:")?;
    port.parse::<u16>().ok().map(|_| origin)
}

fn part<'a>(secret: &'a Secret, name: &str) -> Option<&'a str> {
    secret
        .headers
        .iter()
        .find(|(k, _)| k == name)
        .map(|(_, v)| v.as_str())
}

fn put(secret: &mut Secret, name: &str, value: Option<&str>) {
    secret.headers.retain(|(k, _)| k != name);
    if let Some(value) = value {
        secret.headers.push((name.into(), value.into()));
    }
}

/// Tokens and names are plain signs. Anything else is not from the service.
fn plain(value: &Value) -> Option<&str> {
    value
        .as_str()
        .filter(|t| !t.is_empty() && t.len() <= 16_000 && t.chars().all(|c| c.is_ascii_graphic()))
}

/// Everything that changes the saved tokens happens one after the other: among
/// the tasks of this app, and among copies of the app that run side by side.
struct OneAtATime {
    _copies: std::fs::File,
    _tasks: MutexGuard<'static, ()>,
}

fn one_at_a_time(keys: &Keys) -> Result<OneAtATime> {
    static RENEWING: Mutex<()> = Mutex::new(());
    let tasks = RENEWING.lock().unwrap_or_else(|e| e.into_inner());
    // Longer than the slowest answer of OpenAI that another copy waits for.
    Ok(OneAtATime {
        _copies: keys.alone(ID, Duration::from_secs(90))?,
        _tasks: tasks,
    })
}

// ------------------------------------------------------------- asking OpenAI

fn small(body: ureq::Body) -> Value {
    serde_json::from_reader(body.into_reader().take(256 * 1024)).unwrap_or(Value::Null)
}

fn get(url: &str) -> Option<Value> {
    let answer = signin::agent(url.starts_with("http://"))
        .get(url)
        .header("Accept", "application/json")
        .call()
        .ok()?;
    (answer.status() == 200).then(|| small(answer.into_body()))
}

fn post(url: &str, form: &[(&str, &str)]) -> Option<(u16, Value)> {
    let answer = signin::agent(url.starts_with("http://"))
        .post(url)
        .header("Accept", "application/json")
        .send_form(form.iter().copied())
        .ok()?;
    Some((answer.status().as_u16(), small(answer.into_body())))
}

fn token_place(auth: &str) -> String {
    format!("{auth}/api/accounts/oauth/token")
}

/// What OpenAI says about its sign-in. Only pages of the same place count.
struct Door {
    keys: String,
    revoke: String,
}

fn door(auth: &str) -> Option<Door> {
    let about = get(&format!("{auth}/.well-known/openid-configuration"))?;
    if about["issuer"] != auth {
        return None;
    }
    let place = |name: &str| {
        plain(&about[name])
            .filter(|u| {
                u.strip_prefix(auth)
                    .is_some_and(|rest| rest.starts_with('/'))
            })
            .map(String::from)
    };
    Some(Door {
        keys: place("jwks_uri")?,
        revoke: place("revocation_endpoint")?,
    })
}

/// Ends a sign-in at OpenAI. False: nobody confirmed it.
fn revoke(auth: &str, client: &str, refresh: &str) -> bool {
    let Some(door) = door(auth) else {
        return false;
    };
    let form = [
        ("token", refresh),
        ("token_type_hint", "refresh_token"),
        ("client_id", client),
    ];
    (0..2).any(|_| post(&door.revoke, &form).is_some_and(|(status, _)| status == 200))
}

/// What a token answer brings, put over what was known before.
fn tokens(answer: &Value, before: &Secret) -> Option<Secret> {
    let bearer = answer["token_type"]
        .as_str()
        .is_none_or(|t| t.eq_ignore_ascii_case("bearer"));
    if !bearer {
        return None;
    }
    let mut new = before.clone();
    new.key = plain(&answer["access_token"])?.into();
    if let Some(refresh) = plain(&answer["refresh_token"]) {
        put(&mut new, "refresh", Some(refresh));
    }
    let lives = answer["expires_in"].as_u64().unwrap_or(3600).min(86_400);
    let until = now().saturating_add(lives).to_string();
    put(&mut new, "until", Some(&until));
    Some(new)
}

fn may_use_plan(answer: &Value) -> bool {
    answer["scope"]
        .as_str()
        .is_some_and(|all| all.split(' ').any(|s| s == USE_PLAN))
}

// ------------------------------------------------------------- the session

/// Where a running task gets its token from. It holds no token itself.
#[derive(Debug, Clone)]
pub struct Session {
    keys: Keys,
    api: String,
}

impl Session {
    pub(crate) fn new(keys: &Keys, api: &str) -> Self {
        Self {
            keys: keys.clone(),
            api: api.into(),
        }
    }

    fn saved(&self) -> std::result::Result<Secret, Failure> {
        // A file that can't be opened here is as good as none.
        let saved = self.keys.load(ID, &self.api).ok().flatten();
        saved
            .filter(|s| !s.key.is_empty())
            .ok_or(Failure::SignInAgain)
    }

    pub(crate) fn hide(&self, text: &str) -> String {
        self.saved().map_or_else(|_| text.into(), |s| s.hide(text))
    }

    /// A token that is good now. `refused`: this one was just turned down.
    pub(crate) fn token(&self, refused: Option<&str>) -> std::result::Result<String, Failure> {
        let left = |s: &Secret| {
            let until = part(s, "until").and_then(|u| u.parse::<u64>().ok());
            until.unwrap_or(0).saturating_sub(now())
        };
        let good = |s: &Secret| refused != Some(s.key.as_str()) && left(s) > 120;
        let saved = self.saved()?;
        if good(&saved) {
            return Ok(saved.key);
        }
        let old = |s: Secret| refused != Some(s.key.as_str()) && left(&s) > 10;
        let _one = match one_at_a_time(&self.keys) {
            Ok(one) => one,
            Err(_) if old(saved.clone()) => return Ok(saved.key),
            Err(e) => return Err(Failure::Other(e.message)),
        };
        // Another task may have done it while this one waited.
        let saved = self.saved()?;
        if good(&saved) {
            return Ok(saved.key);
        }
        let (Some(refresh), Some(client), Some(auth)) = (
            part(&saved, "refresh"),
            part(&saved, "client"),
            auth_of(&self.api),
        ) else {
            return Err(Failure::SignInAgain);
        };
        let form = [
            ("grant_type", "refresh_token"),
            ("client_id", client),
            ("refresh_token", refresh),
            ("resource", self.api.as_str()),
        ];
        let trouble = match post(&token_place(auth), &form) {
            None => Failure::Unreachable,
            Some((200, answer)) => {
                let told = answer["scope"].is_string();
                match tokens(&answer, &saved) {
                    Some(new) if told && !may_use_plan(&answer) => {
                        // The person took the permission back. What is left of
                        // the sign-in is of no use, so it ends there too.
                        give_back(&self.api, &new);
                        self.forget(refresh);
                        let mut app = self.keys.load(APP, &self.api).ok().flatten();
                        if let Some(app) = &mut app {
                            put(app, "ask", Some("yes"));
                            let _ = self.keys.save(APP, &self.api, app);
                        }
                        return Err(Failure::SignInAgain);
                    }
                    Some(new) => {
                        if self.keys.save(ID, &self.api, &new).is_err() {
                            // The old ones are used up, and these would be lost.
                            give_back(&self.api, &new);
                            self.forget(refresh);
                            return Err(Failure::Other(
                                "the renewed sign-in could not be saved, so you have to sign in again"
                                    .into(),
                            ));
                        }
                        return Ok(new.key);
                    }
                    None => Failure::Other("the sign-in could not be renewed".into()),
                }
            }
            Some((status, answer)) => {
                let error = &answer["error"];
                let code = error.as_str().or(error["code"].as_str()).unwrap_or("");
                let over = [
                    "invalid_grant",
                    "invalid_refresh_token",
                    "token_expired",
                    "refresh_token_expired",
                    "refresh_token_invalidated",
                    "refresh_token_reused",
                ];
                if over.contains(&code) {
                    // Used up by a copy that knows no lock? Then its tokens count.
                    return match self.saved() {
                        Ok(s) if part(&s, "refresh") != Some(refresh) && good(&s) => Ok(s.key),
                        _ => {
                            self.forget(refresh);
                            Err(Failure::SignInAgain)
                        }
                    };
                }
                match status {
                    429 => Failure::Busy { wait: None },
                    500.. => Failure::Down(format!("error {status} at the sign-in")),
                    _ => {
                        Failure::Other(format!("the sign-in could not be renewed (error {status})"))
                    }
                }
            }
        };
        // Trouble on the way is no reason to stop while the old one still works.
        if old(saved.clone()) {
            return Ok(saved.key);
        }
        Err(trouble)
    }

    /// Deletes tokens that are of no use to anyone any more, unless others have
    /// taken their place meanwhile.
    fn forget(&self, refresh: &str) {
        let same = |s: &Secret| part(s, "refresh") == Some(refresh);
        if self.saved().is_ok_and(|s| same(&s)) {
            let _ = self.keys.delete(ID);
        }
    }
}

/// Signs out: ends it at OpenAI, then forgets the tokens. False if OpenAI did
/// not confirm; the person can still remove the app in their ChatGPT settings.
/// `quietly`: nothing may leave this PC, so OpenAI is not asked.
/// The name OpenAI gave this installation stays for the next time, but not who
/// signed in with it.
pub(crate) fn sign_out(keys: &Keys, api: &str, quietly: bool) -> Result<bool> {
    let _one = one_at_a_time(keys)?;
    let saved = keys.load(ID, api).ok().flatten();
    let ended = saved.is_some_and(|s| {
        !quietly
            && match (auth_of(api), part(&s, "client"), part(&s, "refresh")) {
                (Some(auth), Some(client), Some(refresh)) => revoke(auth, client, refresh),
                _ => false,
            }
    });
    keys.delete(ID)?;
    if let Some(mut app) = keys.load(APP, api).ok().flatten() {
        if part(&app, "subject").is_some() {
            put(&mut app, "subject", None);
            keys.save(APP, api, &app)?;
        }
    }
    Ok(ended)
}

/// Whether anything of a sign-in is saved, readable or not.
pub(crate) fn any(keys: &Keys, api: &str) -> bool {
    !matches!(keys.load(ID, api), Ok(None))
}

/// The account that is signed in, for the window. No token is in it.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct SignedIn {
    /// `None`: OpenAI did not say.
    pub email: Option<String>,
}

pub(crate) fn signed_in(keys: &Keys, api: &str) -> Option<SignedIn> {
    let saved = Session::new(keys, api).saved().ok()?;
    Some(SignedIn {
        email: part(&saved, "email").map(String::from),
    })
}

// ------------------------------------------------------------- the sign-in

/// A name for this installation that says nothing about the PC or the person.
fn new_host() -> Result<String> {
    let mut b = signin::random(16)?;
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let hex: String = b.iter().map(|x| format!("{x:02x}")).collect();
    Ok(format!(
        "urn:uuid:{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    ))
}

/// The registration of this installation. Made and saved before the first
/// sign-in. `another`: for an account that was not used here before.
fn registration(keys: &Keys, api: &str, another: bool) -> Result<Secret> {
    let mut app = keys.load(APP, api).ok().flatten().unwrap_or_default();
    if part(&app, "host").is_none() {
        put(&mut app, "host", Some(&new_host()?));
        keys.save(APP, api, &app)?;
    }
    if another {
        for name in ["client", "subject", "ask"] {
            put(&mut app, name, None);
        }
    }
    Ok(app)
}

fn page(auth: &str, api: &str, app: &Secret, back: &str, words: &[(&str, &str)]) -> String {
    let client = part(app, "client");
    let mut all = vec![
        ("response_type", "code"),
        ("client_id", client.unwrap_or(NEW)),
        ("redirect_uri", back),
        ("scope", SCOPES),
        ("resource", api),
        ("ext_agent_host_id", part(app, "host").unwrap_or("")),
        ("code_challenge_method", "S256"),
    ];
    if client.is_none() {
        all.push(("agent_name_hint", "Straycode"));
    }
    if part(app, "ask").is_some() {
        // The person said no to using their plan before, and wants it now.
        all.push(("prompt", "consent"));
    }
    all.extend(words);
    let query: Vec<String> = all
        .iter()
        .map(|(name, value)| format!("{name}={}", signin::encoded(value)))
        .collect();
    format!("{auth}/api/accounts/authorize?{}", query.join("&"))
}

/// The tokens of a sign-in that is not saved yet.
pub(crate) struct Fresh {
    pub secret: Secret,
    app: Secret,
    api: String,
}

impl Fresh {
    /// Keeps it, in place of the one before. `also` belongs to it: if that or
    /// anything here fails, all is as it was, and this sign-in ends at OpenAI.
    pub(crate) fn keep(self, keys: &Keys, also: impl FnOnce() -> Result<()>) -> Result<()> {
        let kept = one_at_a_time(keys).and_then(|one| {
            let old = keys.load(ID, &self.api).ok().flatten();
            let app = keys.load(APP, &self.api).ok().flatten();
            let done = keys
                .save(APP, &self.api, &self.app)
                .and_then(|()| keys.save(ID, &self.api, &self.secret))
                .and_then(|()| also());
            if let Err(e) = done {
                for (id, before) in [(ID, &old), (APP, &app)] {
                    let _ = match before {
                        Some(before) => keys.save(id, &self.api, before),
                        None => keys.delete(id),
                    };
                }
                return Err(e);
            }
            Ok((one, old))
        });
        let (_one, old) = match kept {
            Ok(kept) => kept,
            Err(e) => {
                // Also when only this PC may be used now: then nothing is sent.
                self.end(&e);
                return Err(e);
            }
        };
        // Another account was signed in: that sign-in is over. With the same
        // name for the app, ending the old one could end the new one too.
        if let (Some(old), Some(auth)) = (old, auth_of(&self.api)) {
            if let (Some(client), Some(refresh)) = (part(&old, "client"), part(&old, "refresh")) {
                if part(&self.secret, "client") != Some(client) {
                    revoke(auth, client, refresh);
                }
            }
        }
        Ok(())
    }

    /// Ends it, because of this.
    pub(crate) fn end(&self, why: &Error) {
        end(&self.api, &self.secret, why);
    }
}

/// Ends a sign-in that is not wanted any more. If the reason is that nothing may
/// leave this PC, nothing does, and OpenAI ends it by itself after 30 days.
fn end(api: &str, secret: &Secret, why: &Error) {
    if why.code != ErrorCode::Forbidden {
        give_back(api, secret);
    }
}

fn give_back(api: &str, secret: &Secret) {
    if let (Some(auth), Some(client), Some(refresh)) = (
        auth_of(api),
        part(secret, "client"),
        part(secret, "refresh"),
    ) {
        revoke(auth, client, refresh);
    }
}

/// The whole sign-in. `open` shows the page in the browser. Nothing is saved
/// except the name of this installation, until `Fresh::keep`. `still`: whether
/// it is still wanted and allowed, asked before every step.
pub(crate) fn sign_in(
    keys: &Keys,
    api: &str,
    another: bool,
    open: &mut dyn FnMut(&str) -> Result<()>,
    cancel: &AtomicBool,
    still: &dyn Fn() -> Result<()>,
) -> Result<Fresh> {
    let wrong = || {
        failed("The answer to the sign-in did not belong to it, so nothing was changed. Try again.")
    };
    let away = || failed("OpenAI could not be reached to sign in. Try again.");
    let auth = auth_of(api).ok_or_else(|| Error::forbidden("That is not OpenAI's address."))?;
    let mut app = registration(keys, api, another)?;
    let door = door(auth).ok_or_else(away)?;
    let secret = signin::pkce()?;
    let state = signin::pkce()?.verifier;
    let nonce = signin::pkce()?.verifier;
    // OpenAI wants exactly this address, so only this one is waited at.
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let back = format!("http://127.0.0.1:{}{BACK}", listener.local_addr()?.port());
    open(&page(
        auth,
        api,
        &app,
        &back,
        &[
            ("state", &state),
            ("nonce", &nonce),
            ("code_challenge", &secret.challenge),
        ],
    ))?;
    let came = signin::wait_at(
        BACK,
        &[listener],
        cancel,
        Instant::now() + signin::WAIT,
        NAME,
        Some(&state),
        still,
    )?;
    still()?;
    if came.issuer.is_some_and(|i| i != auth) {
        return Err(wrong());
    }
    let client = match (part(&app, "client"), came.client) {
        (Some(mine), None) => mine.to_string(),
        (Some(mine), Some(said)) if said == mine => said,
        (None, Some(new)) => {
            let good = new.len() <= 200
                && new.strip_prefix("oaiapp_").is_some_and(|rest| {
                    !rest.is_empty()
                        && rest
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))
                });
            if !good {
                return Err(wrong());
            }
            new
        }
        _ => return Err(wrong()),
    };
    let (status, answer) = post(
        &token_place(auth),
        &[
            ("grant_type", "authorization_code"),
            ("client_id", &client),
            ("code", &came.code),
            ("code_verifier", &secret.verifier),
            ("redirect_uri", &back),
            ("resource", api),
        ],
    )
    .ok_or_else(away)?;
    if status != 200 {
        return Err(failed(format!(
            "OpenAI did not finish the sign-in (error {status}). Try again."
        )));
    }
    let mut kept = Secret::default();
    put(&mut kept, "client", Some(&client));
    let mut kept = tokens(&answer, &kept)
        .filter(|s| part(s, "refresh").is_some())
        .ok_or_else(|| failed("OpenAI answered without a complete sign-in. Try again."))?;
    if let Err(e) = still() {
        end(api, &kept, &e);
        return Err(e);
    }
    let person = get(&door.keys).and_then(|signers| {
        idtoken::check(
            plain(&answer["id_token"])?,
            &signers,
            &idtoken::Expected {
                issuer: auth,
                client: &client,
                nonce: &nonce,
                now: now(),
            },
        )
    });
    let Some(person) = person else {
        give_back(api, &kept);
        return Err(wrong());
    };
    if part(&app, "subject").is_some_and(|s| s != person.subject) {
        give_back(api, &kept);
        return Err(failed(
            "That is another ChatGPT account than before. To change accounts, choose to sign in with another account.",
        ));
    }
    put(&mut app, "client", Some(&client));
    put(&mut app, "subject", Some(&person.subject));
    if !may_use_plan(&answer) {
        give_back(api, &kept);
        put(&mut app, "ask", Some("yes"));
        if !another {
            keys.save(APP, api, &app)?;
        }
        return Err(failed(
            "You signed in, but did not allow this app to use your ChatGPT plan, so nothing was connected. Sign in again and allow it, or use another service.",
        ));
    }
    put(&mut app, "ask", None);
    put(&mut kept, "email", person.email.as_deref());
    Ok(Fresh {
        secret: kept,
        app,
        api: api.into(),
    })
}

// ------------------------------------------------------------- the format

/// The models of this account, in OpenAI's own order.
pub(crate) fn read_models(reply: &Value) -> Option<Vec<Model>> {
    let usable = |s: &&str| !s.is_empty() && s.len() <= 200 && !s.chars().any(char::is_control);
    Some(
        reply["models"]
            .as_array()?
            .iter()
            .filter(|m| m["visibility"] == "list")
            .filter_map(|m| {
                Some(Model {
                    name: m["slug"].as_str().filter(usable)?.into(),
                    title: m["display_name"].as_str().filter(usable).map(String::from),
                    context: m["context_window"].as_u64().filter(|n| *n > 0),
                    tools: None,
                    // It uses up the plan the person pays for.
                    free: Some(false),
                    price: None,
                    vision: m["input_modalities"]
                        .as_array()
                        .map(|all| all.iter().any(|k| k == "image")),
                })
            })
            .take(500)
            .collect(),
    )
}

/// The rules, and everything said so far. Nothing is stored at OpenAI, so the
/// whole history goes along each time.
fn input(all: &[Message]) -> (String, Vec<Value>) {
    let mut rules: Vec<&str> = Vec::new();
    let mut out: Vec<Value> = Vec::new();
    let mut open: std::collections::VecDeque<String> = Default::default();
    let result = |id: String, text: &str| json!({ "type": "function_call_output", "call_id": id, "output": text });
    for (n, m) in all.iter().enumerate() {
        if !matches!(m.role, Role::Tool | Role::System) {
            out.extend(open.drain(..).map(|id| result(id, "No result.")));
        }
        match m.role {
            Role::System => rules.push(&m.content),
            Role::Tool => out.push(match open.pop_front() {
                Some(id) => result(id, &m.content),
                None => json!({ "role": "user", "content": m.content }),
            }),
            Role::User if !m.images.is_empty() => {
                let mut parts = vec![json!({ "type": "input_text", "text": m.content })];
                parts.extend(m.images.iter().map(|i| {
                    json!({ "type": "input_image",
                        "image_url": format!("data:{};base64,{}", i.mime, i.base64) })
                }));
                out.push(json!({ "role": "user", "content": parts }));
            }
            Role::User => out.push(json!({ "role": "user", "content": m.content })),
            Role::Assistant => {
                if !m.content.is_empty() {
                    out.push(json!({ "role": "assistant", "content": m.content }));
                }
                for (i, c) in m.calls.iter().enumerate() {
                    let id = format!("call_{n}_{i}");
                    open.push_back(id.clone());
                    out.push(json!({ "type": "function_call", "call_id": id,
                        "namespace": GROUP, "name": c.name, "arguments": c.args.to_string() }));
                }
            }
        }
    }
    out.extend(open.drain(..).map(|id| result(id, "No result.")));
    (rules.join("\n\n"), out)
}

/// Only fields this route takes: no temperature, no limit for the answer.
pub(crate) fn body(request: &ChatRequest, plain: bool) -> Value {
    let (rules, input) = input(request.messages);
    let mut out = json!({
        "model": bare(request.model),
        "input": input,
        "store": false,
        "stream": true,
    });
    if !rules.trim().is_empty() {
        out["instructions"] = json!(rules);
    }
    if !request.tools.is_empty() {
        let tools: Vec<Value> = request
            .tools
            .iter()
            .map(|t| {
                json!({ "type": "function", "name": t.name, "description": t.description,
                    "parameters": t.parameters, "strict": false })
            })
            .collect();
        out["tools"] = json!([{ "type": "namespace", "name": GROUP,
            "description": "What this app can do for the user.", "tools": tools }]);
    }
    if !plain && (request.think == Some(false) || (request.think.is_none() && request.brief)) {
        out["reasoning"] = json!({ "effort": "low" });
    }
    out
}

pub(crate) fn failure(status: u16, body: &Value, wait: Option<u64>) -> Failure {
    // In a stream the error stands alone; before one it may be only a `detail`.
    let error = if body["error"].is_object() {
        &body["error"]
    } else {
        body
    };
    let said = match error["message"].as_str().or(body["detail"].as_str()) {
        Some(text) if !text.is_empty() => short(text),
        _ => format!("error {status}"),
    };
    match error["code"].as_str().unwrap_or("") {
        "subscription_sharing_usage_limit_exceeded" => Failure::PlanLimit,
        "subscription_sharing_usage_unavailable" | "subscription_sharing_user_unavailable" => {
            Failure::Down(said)
        }
        "subscription_sharing_user_not_eligible" => Failure::Refused(format!(
            "your ChatGPT plan can't be used in this app ({said})"
        )),
        "subscription_sharing_invalid_user" => Failure::SignInAgain,
        "subscription_sharing_route_not_supported"
        | "chatpass_v2_scope_not_authorized"
        | "chatpass_v2_invalid_authorization_context" => Failure::Refused(said),
        "subscription_sharing_unsupported_capability" => {
            let what = error["param"].as_str().unwrap_or("");
            Failure::Other(short(&format!("{said} {what}")))
        }
        "context_length_exceeded" => Failure::ContextTooLong,
        "rate_limit_exceeded" => Failure::Busy { wait },
        "server_error" => Failure::Down(said),
        _ if status == 401 => Failure::SignInAgain,
        _ if status == 402 => Failure::PlanLimit,
        _ => match classify(status, &said, wait) {
            // There is no key here that could be wrong.
            Failure::BadKey => Failure::SignInAgain,
            other => other,
        },
    }
}

#[derive(Default)]
pub(crate) struct Answer {
    reply: Reply,
    calls: Vec<(String, String)>,
    size: usize,
    /// OpenAI said that the answer is complete, or cut off.
    ended: bool,
}

impl Answer {
    fn call(&mut self, item: &Value) {
        if item["type"] == "function_call" {
            let text = |key: &str| item[key].as_str().unwrap_or("").to_string();
            let (name, args) = (text("name"), text("arguments"));
            self.size += PER_CALL + name.len() + args.len();
            self.calls.push((name, args));
        }
    }

    fn usage(&mut self, response: &Value) {
        self.reply.tokens_read = response["usage"]["input_tokens"].as_u64();
        self.reply.tokens_written = response["usage"]["output_tokens"].as_u64();
    }
}

impl Stream for Answer {
    fn add(
        &mut self,
        part: &Value,
        on: &mut dyn FnMut(Delta),
    ) -> std::result::Result<bool, Failure> {
        let piece = part["delta"].as_str().filter(|t| !t.is_empty());
        let response = &part["response"];
        match (part["type"].as_str().unwrap_or(""), piece) {
            ("response.output_text.delta" | "response.refusal.delta", Some(t)) => {
                self.size += t.len();
                self.reply.text.push_str(t);
                on(Delta::Text(t.into()));
            }
            ("response.reasoning_summary_text.delta", Some(t)) => {
                self.size += t.len();
                self.reply.thinking.push_str(t);
                on(Delta::Thinking(t.into()));
            }
            // A whole call. Its pieces before that are not needed.
            ("response.output_item.done", _) => self.call(&part["item"]),
            ("response.completed", _) => {
                self.usage(response);
                if self.calls.is_empty() {
                    for item in response["output"].as_array().into_iter().flatten() {
                        self.call(item);
                    }
                }
                self.ended = true;
                return Ok(true);
            }
            ("response.incomplete", _) => {
                self.usage(response);
                if response["incomplete_details"]["reason"] == "content_filter" {
                    return Err(Failure::Refused(
                        "the model does not want to answer this.".into(),
                    ));
                }
                self.cut();
                return Ok(true);
            }
            ("response.failed", _) => return Err(failure(500, response, None)),
            ("error", _) => return Err(failure(500, part, None)),
            _ => {}
        }
        Ok(false)
    }

    fn size(&self) -> usize {
        self.size
    }

    fn finished(&self) -> bool {
        self.ended
    }

    fn cut(&mut self) {
        self.calls.clear();
        self.reply.cut_off = true;
        self.ended = true;
    }

    fn done(mut self: Box<Self>) -> std::result::Result<Reply, Failure> {
        if !self.ended {
            return Err(Failure::Interrupted);
        }
        for (name, args) in self.calls {
            let args = match args.trim() {
                "" => json!({}),
                text => mend::json(text)
                    .ok_or_else(|| Failure::BadAnswer("broken tool arguments".into()))?,
            };
            self.reply.calls.push(ToolCall { name, args });
        }
        Ok(self.reply)
    }
}

#[cfg(test)]
#[path = "chatgpt_tests.rs"]
mod tests;
