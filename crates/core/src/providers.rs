//! The services the user has connected, and the rules for using them.
//!
//! A model is written down as `id::model`; a plain name is a model in Ollama.
//! Ids are never used twice, so an old task cannot end up at a new service.

use crate::{
    agent::provider::{split, Failure, Provider},
    chatgpt,
    keys::{Keys, Secret},
    ollama_chat::Ollama,
    openai::{Account, Kind, Model, OpenAi},
    Error, ErrorCode, Result, Store,
};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, MutexGuard, OnceLock,
    },
    time::{SystemTime, UNIX_EPOCH},
};

pub const ROUTER: &str = "openrouter";
/// Lists of models are asked for again after this many milliseconds.
const FRESH: i64 = 12 * 3600 * 1000;

/// Facts about known services, kept apart from the code. See "Provider Terms".
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(deserialize = "camelCase"))]
pub struct Known {
    pub id: String,
    pub name: String,
    /// `first`, `later` (can be connected), `hold` (the app refuses to connect)
    /// or `info` (only listed).
    pub status: String,
    /// ree (every use is free), mixed (free and paid models) or paid
    /// (every request costs money: Free Auto never uses it).
    #[serde(default)]
    pub access: Option<String>,
    pub base_url: String,
    pub key_url: Option<String>,
    pub terms_url: String,
    pub minimum_age: Option<u32>,
    pub data_notice: String,
    pub summary: Option<String>,
    pub cost: Option<String>,
    /// What "free" means there, when its models have no price of their own.
    pub free_note: Option<String>,
    /// What is free each day, in the service's own prices. Published, with a date.
    pub daily_dollars: Option<f64>,
    /// Requests a minute the service allows. Published, with a date.
    #[serde(default)]
    pub per_minute: Option<u32>,
    /// The limit per minute is only for its free models.
    #[serde(default)]
    pub per_minute_free_only: bool,
    /// Its free models answer without a key.
    #[serde(default)]
    pub key_optional: bool,
    /// The companies behind its free models may learn from what is sent.
    #[serde(default)]
    pub free_trains: bool,
    /// Its terms could not be read by us. The window says so.
    #[serde(default)]
    pub terms_unread: bool,
    /// Where the company is.
    #[serde(default)]
    pub country: Option<String>,
    /// Which part of the list it belongs to.
    #[serde(default)]
    pub group: Option<String>,
    /// `api_key`, `none`, or `sign_in`: only through the browser, there is no key.
    #[serde(default)]
    pub auth_type: Option<String>,
    /// The service itself calls this a preview, so it may change or stop.
    #[serde(default)]
    pub preview: bool,
}

#[derive(Deserialize)]
struct Facts {
    providers: Vec<Known>,
}

/// The short form in the list of further services: all of them cost money.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct More {
    id: String,
    name: String,
    group: String,
    base_url: String,
    key_url: String,
    terms_url: String,
    country: Option<String>,
    summary: String,
    minimum_age: Option<u32>,
    data_notice: Option<String>,
    #[serde(default)]
    terms_unread: bool,
}

#[derive(Deserialize)]
struct MoreFacts {
    providers: Vec<More>,
}

impl From<More> for Known {
    fn from(m: More) -> Self {
        Self {
            status: "later".into(),
            access: Some("paid".into()),
            cost: Some(format!(
                "Every request is charged to your account at {}. Free Auto never picks it.",
                m.name
            )),
            data_notice: m
                .data_notice
                .unwrap_or_else(|| format!("Read {}'s terms for how your text is used.", m.name)),
            id: m.id,
            name: m.name,
            base_url: m.base_url,
            key_url: Some(m.key_url),
            terms_url: m.terms_url,
            minimum_age: m.minimum_age,
            summary: Some(m.summary),
            free_note: None,
            daily_dollars: None,
            per_minute: None,
            per_minute_free_only: false,
            key_optional: false,
            free_trains: false,
            terms_unread: m.terms_unread,
            country: m.country,
            group: Some(m.group),
            auth_type: Some("api_key".into()),
            preview: false,
        }
    }
}

/// Everything the app knows about services, read once.
pub fn known() -> &'static [Known] {
    static KNOWN: OnceLock<Vec<Known>> = OnceLock::new();
    KNOWN.get_or_init(|| {
        let first = serde_json::from_str::<Facts>(include_str!("../../../config/providers.json"));
        let more =
            serde_json::from_str::<MoreFacts>(include_str!("../../../config/more-providers.json"));
        first
            .map(|f| f.providers)
            .unwrap_or_default()
            .into_iter()
            .chain(
                more.map(|f| f.providers)
                    .unwrap_or_default()
                    .into_iter()
                    .map(Known::from),
            )
            .collect()
    })
}

/// What a service's models can do, where its own list does not say.
/// Models that only turn text into numbers or sound are left out.
fn fill_in(service: &str, models: &mut Vec<Model>) {
    const NOT_FOR_TALK: [&str; 6] = ["embed", "rerank", "whisper", "-tts", "tts-", "moderation"];
    models.retain(|m| {
        let name = m.name.to_lowercase();
        !NOT_FOR_TALK.iter().any(|w| name.contains(w))
    });
    type Sheet = HashMap<String, HashMap<String, (u64, u8, u8)>>;
    #[derive(Deserialize)]
    struct File {
        models: Sheet,
    }
    static SHEET: OnceLock<Sheet> = OnceLock::new();
    let sheet = SHEET.get_or_init(|| {
        serde_json::from_str::<File>(include_str!("../../../config/model-facts.json"))
            .map(|f| f.models)
            .unwrap_or_default()
    });
    let Some(facts) = sheet.get(service) else {
        return;
    };
    for m in models {
        if let Some((context, tools, sees)) = facts.get(&m.name) {
            m.context = m.context.or(Some(*context));
            m.tools = m.tools.or(Some(*tools == 1));
            m.vision = m.vision.or(Some(*sees == 1));
        }
    }
}

/// What the interface sees. There is no key in it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct View {
    pub id: String,
    pub name: String,
    pub address: String,
    pub local: bool,
    pub router: bool,
    /// It has free and paid models. Paid ones only work once the user allows them.
    pub mixed: bool,
    pub paid: bool,
    pub training: bool,
    pub models: Vec<Model>,
    pub fetched: i64,
}

/// What the user enters to connect a service, or to change one.
#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Setup {
    /// `None` connects a new one. Services the app knows keep their own id.
    pub id: Option<String>,
    pub name: String,
    pub address: String,
    /// The number of the account, for services that have it in their address.
    pub account: String,
    /// `None` keeps the saved key, as long as the address stays the same.
    pub key: Option<String>,
    /// One "Name: value" per line.
    pub headers: String,
    /// Names of models, one per line, for services that do not list them.
    pub models: String,
    pub context: Option<u64>,
    /// The user confirmed the age rule and the terms.
    pub agreed: bool,
    pub paid: bool,
    pub training: bool,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

fn lock(store: &Mutex<Store>) -> MutexGuard<'_, Store> {
    store.lock().unwrap_or_else(|e| e.into_inner())
}

fn host_of(address: &str) -> Option<String> {
    let url: ureq::http::Uri = address.replace("{account}", "x").parse().ok()?;
    Some(url.host()?.trim_end_matches('.').to_lowercase())
}

fn on_this_pc(host: &str) -> bool {
    ["localhost", "127.0.0.1", "[::1]"].contains(&host)
}

/// Brings an address into one form and says whether it is on this PC. Only
/// https leaves the PC, so keys and code cannot be read on the way.
pub fn address(raw: &str) -> Result<(String, bool)> {
    let wrong =
        || invalid("That is not a complete address. It looks like https://api.example.com/v1");
    let raw = raw.trim();
    if raw.len() > 500 || raw.contains(['?', '#', '\\', ' ']) {
        return Err(wrong());
    }
    let url: ureq::http::Uri = raw.parse().map_err(|_| wrong())?;
    let (Some(scheme), Some(authority)) = (url.scheme_str(), url.authority()) else {
        return Err(wrong());
    };
    if authority.as_str().contains('@') {
        return Err(invalid("Leave the name and password out of the address."));
    }
    let host = authority.host().trim_end_matches('.').to_lowercase();
    let local = on_this_pc(&host);
    match scheme {
        "https" => {}
        "http" if local => {}
        "http" => {
            return Err(invalid(
                "Only addresses that start with https:// are used outside this PC. Otherwise others on the way could read your key and your code.",
            ))
        }
        _ => return Err(wrong()),
    }
    let port = authority
        .port_u16()
        .map_or(String::new(), |p| format!(":{p}"));
    let path = url.path().trim_end_matches('/');
    let path = path.strip_suffix("/chat/completions").unwrap_or(path);
    let path = path.strip_suffix("/models").unwrap_or(path);
    Ok((format!("{scheme}://{host}{port}{path}"), local))
}

/// Services with their own place in the app, or whose terms do not fit.
fn allowed_by_hand(address: &str) -> Result<()> {
    let host = host_of(address).unwrap_or_default();
    if on_this_pc(&host) && address.contains(":11434") {
        return Err(invalid(
            "That is Ollama. The app uses it already, without any setup.",
        ));
    }
    let same = |k: &Known| {
        if k.status == "info" {
            return false;
        }
        host_of(&k.base_url)
            .is_some_and(|h| !on_this_pc(&h) && (h == host || host.ends_with(&format!(".{h}"))))
    };
    match known().iter().find(|k| same(k)) {
        Some(k) if k.status == "hold" => Err(Error::forbidden(format!(
            "The app does not connect to {} for now. {}",
            k.name, k.data_notice
        ))),
        Some(k) => Err(invalid(format!(
            "{} has its own entry in this list. Use that one.",
            k.name
        ))),
        None => Ok(()),
    }
}

fn headers(text: &str) -> Result<Vec<(String, String)>> {
    let mut out = Vec::new();
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        let wrong = || invalid("Write each extra header as Name: value, one per line.");
        let (name, value) = line.split_once(':').ok_or_else(wrong)?;
        let (name, value) = (name.trim(), value.trim());
        let plain = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
        if name.is_empty() || !name.chars().all(plain) || value.is_empty() || !printable(value) {
            return Err(wrong());
        }
        // These decide where a request goes and where it ends.
        let ours = [
            "host",
            "content-length",
            "content-type",
            "transfer-encoding",
            "connection",
            "upgrade",
            "expect",
            "te",
            "trailer",
        ];
        if ours.contains(&name.to_lowercase().as_str()) {
            return Err(invalid(format!("The header {name} is set by the app.")));
        }
        out.push((name.to_string(), value.to_string()));
    }
    if out.len() > 10 {
        return Err(invalid("At most 10 extra headers are possible."));
    }
    Ok(out)
}

fn printable(text: &str) -> bool {
    text.len() <= 4000 && text.chars().all(|c| (' '..='~').contains(&c))
}

fn typed_models(setup: &Setup) -> Result<Vec<Model>> {
    let names: Vec<&str> = setup
        .models
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    let bad = |n: &&str| n.len() > 200 || n.chars().any(char::is_control);
    if names.len() > 50 || names.iter().any(bad) {
        return Err(invalid("Write one model name per line, at most 50."));
    }
    Ok(names
        .into_iter()
        .map(|name| Model {
            name: name.into(),
            title: None,
            context: None,
            tools: None,
            free: None,
            price: None,
            vision: None,
        })
        .collect())
}

impl Store {
    pub fn providers(&self) -> Result<Vec<View>> {
        let mut q = self.db.prepare(
            "SELECT id, name, address, models, fetched, paid, training FROM providers ORDER BY added, id",
        )?;
        let rows = q.query_map([], |r| {
            let (id, address): (String, String) = (r.get(0)?, r.get(2)?);
            let mut models: Vec<Model> =
                serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_default();
            let mut fetched = r.get(4)?;
            if id.starts_with("own-") && is_zen(&id, &address) {
                // From before the app knew this host: its free models are not
                // for other apps. Without them the list is asked for again.
                let all = models.len();
                models.retain(|m| m.free == Some(false) && m.price.is_some());
                if models.len() < all {
                    fetched = 0;
                }
            }
            Ok(View {
                router: id == ROUTER,
                mixed: is_mixed(&id),
                local: id.starts_with("own-") && host_of(&address).is_some_and(|h| on_this_pc(&h)),
                id,
                name: r.get(1)?,
                address,
                models,
                fetched,
                paid: r.get(5)?,
                training: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub(crate) fn provider(&self, id: &str) -> Result<View> {
        self.providers()?
            .into_iter()
            .find(|p| p.id == id)
            .ok_or_else(|| {
                Error::new(
                    ErrorCode::NotFound,
                    "The service of this model is not connected any more. Pick another model.",
                )
            })
    }

    fn save_provider(&self, v: &View) -> Result<()> {
        let models = serde_json::to_string(&v.models).unwrap_or_else(|_| "[]".into());
        self.db.execute(
            "INSERT INTO providers (id, name, address, models, fetched, paid, training, added)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, address = excluded.address,
                models = excluded.models, fetched = excluded.fetched, paid = excluded.paid,
                training = excluded.training",
            params![
                v.id,
                v.name,
                v.address,
                models,
                v.fetched,
                v.paid,
                v.training,
                now()
            ],
        )?;
        Ok(())
    }

    /// Whether only models on this PC may be used.
    pub fn local_only(&self) -> Result<bool> {
        Ok(self.setting("local_only")?.as_deref() == Some("yes"))
    }

    pub fn set_local_only(&self, on: bool) -> Result<()> {
        self.set_setting("local_only", if on { "yes" } else { "no" })
    }
}

/// OpenCode, from the app's own list or entered by hand before it was there.
fn is_zen(id: &str, address: &str) -> bool {
    id == "opencode"
        || (id.starts_with("own-")
            && host_of(address).is_some_and(|h| h == "opencode.ai" || h.ends_with(".opencode.ai")))
}

fn client(v: &View, secret: Secret, keys: &Keys) -> OpenAi {
    OpenAi {
        id: v.id.clone(),
        name: v.name.clone(),
        base: v.address.clone(),
        secret,
        local: v.local,
        kind: match v.id.as_str() {
            ROUTER => Kind::OpenRouter,
            "cloudflare" => Kind::Cloudflare,
            "anthropic" => Kind::Anthropic,
            id if is_zen(id, &v.address) => Kind::Zen,
            chatgpt::ID => Kind::ChatGpt,
            _ => Kind::Plain,
        },
        mixed: v.mixed,
        paid: v.paid,
        training: v.training,
        models: v.models.clone(),
        session: (v.id == chatgpt::ID).then(|| chatgpt::Session::new(keys, &v.address)),
    }
}

fn explained<'a>(v: &'a View) -> impl Fn(Failure) -> Error + 'a {
    move |f| f.into_error("The model", &v.name)
}

/// A service the app knows and may connect to.
fn preset(id: &str) -> Option<&'static Known> {
    known().iter().find(|k| k.id == id && k.status == "later")
}

fn is_mixed(id: &str) -> bool {
    preset(id).is_some_and(|k| k.access.as_deref() == Some("mixed"))
}

/// The address of a known service. Tests may point it at this PC.
fn preset_address(k: &Known, account: &str) -> Result<String> {
    let mut out = k.base_url.clone();
    if out.contains("{account}") {
        let account = account.trim().to_lowercase();
        if account.len() != 32 || !account.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(invalid(format!(
                "Enter your account ID at {}: 32 letters and digits.",
                k.name
            )));
        }
        out = out.replace("{account}", &account);
    }
    if let Ok(test) = std::env::var("PATCHBAY_TEST_ORIGIN") {
        let (origin, local) = address(&test)?;
        let url: ureq::http::Uri = out.parse().map_err(|_| invalid("A wrong address."))?;
        if local {
            return Ok(format!("{origin}{}", url.path()));
        }
    }
    Ok(out)
}

fn not_agreed(known: Option<&Known>) -> Error {
    match known.and_then(|k| Some((k, k.minimum_age?))) {
        Some((k, age)) => invalid(format!(
            "Confirm first that you are {age} or older and accept the terms of {}.",
            k.name
        )),
        None => invalid("Confirm first that its terms allow you to use it."),
    }
}

/// These take a key and nothing else: no headers, and no models they don't list.
/// Otherwise a typed name could get around "only paid models", and a header
/// could carry a sign-in the service forbids to other apps.
fn only_a_key(id: &str, setup: &Setup) -> Result<()> {
    if !["anthropic", "opencode"].contains(&id) {
        return Ok(());
    }
    if !setup.headers.trim().is_empty() || !setup.models.trim().is_empty() {
        return Err(invalid("This service needs only a key."));
    }
    let key = setup.key.as_deref().unwrap_or("").trim();
    if id == "anthropic" && key.starts_with("sk-ant-oat") {
        return Err(Error::forbidden(
            "That belongs to a Claude subscription, which Anthropic does not allow in other apps. Make an API key in the Claude Console instead.",
        ));
    }
    Ok(())
}

/// Signs in with ChatGPT in the browser and connects the person's own plan.
/// `agreed`: they confirmed their age and the terms first. `another`: with an
/// account that was not used here before. Nothing is kept unless all of it works.
pub fn connect_chatgpt(
    store: &Mutex<Store>,
    keys: &Keys,
    agreed: bool,
    another: bool,
    open: &mut dyn FnMut(&str) -> Result<()>,
    cancel: &AtomicBool,
) -> Result<View> {
    let known = preset(chatgpt::ID).ok_or_else(|| invalid("ChatGPT can't be connected."))?;
    if !agreed {
        return Err(not_agreed(Some(known)));
    }
    if lock(store).local_only()? {
        return Err(Error::forbidden(LOCAL_ONLY));
    }
    let mut view = View {
        id: known.id.clone(),
        name: known.name.clone(),
        address: preset_address(known, "")?,
        local: false,
        router: false,
        mixed: false,
        paid: true,
        training: false,
        models: Vec::new(),
        fetched: now(),
    };
    // Both can change while the browser is open.
    let still = || {
        if lock(store).local_only()? {
            return Err(Error::forbidden(LOCAL_ONLY));
        }
        if cancel.load(Ordering::Relaxed) {
            return Err(Error::new(ErrorCode::Stopped, "Sign-in cancelled."));
        }
        Ok(())
    };
    let fresh = chatgpt::sign_in(keys, &view.address, another, open, cancel, &still)?;
    if let Err(e) = still() {
        fresh.end(&e);
        return Err(e);
    }
    // Not saved yet, so it is asked with the token itself.
    let mut service = client(&view, fresh.secret.clone(), keys);
    service.session = None;
    match service.list() {
        Ok(models) if !models.is_empty() => view.models = models,
        other => {
            let e = match other {
                Err(f) => explained(&view)(f),
                Ok(_) => invalid("ChatGPT has no models this account can use here."),
            };
            fresh.end(&still().err().unwrap_or(e.clone()));
            return Err(e);
        }
    }
    fresh.keep(keys, || {
        still()?;
        lock(store).save_provider(&view)
    })?;
    Ok(view)
}

/// Which ChatGPT account is signed in. `None`: nobody, or the sign-in is over.
pub fn chatgpt_account(store: &Mutex<Store>, keys: &Keys) -> Option<chatgpt::SignedIn> {
    let view = lock(store).provider(chatgpt::ID).ok()?;
    chatgpt::signed_in(keys, &view.address)
}

/// Before a service is removed: ends the sign-in at ChatGPT. `None` for services
/// without one. False: ChatGPT did not confirm it, and the user should know.
pub fn sign_out(store: &Mutex<Store>, keys: &Keys, id: &str) -> Result<Option<bool>> {
    if id != chatgpt::ID {
        return Ok(None);
    }
    // The tokens count, also when the entry in the list is missing.
    let entry = lock(store).provider(id).map(|v| v.address);
    let address = match (entry, preset(id)) {
        (Ok(address), _) => address,
        (Err(_), Some(known)) => preset_address(known, "")?,
        (Err(e), None) => return Err(e),
    };
    let had = chatgpt::any(keys, &address);
    let quietly = lock(store).local_only()?;
    let ended = chatgpt::sign_out(keys, &address, quietly)?;
    Ok(had.then_some(ended))
}

#[cfg(test)]
pub(crate) fn remove_row_for_test(store: &Store, id: &str) {
    let sql = "DELETE FROM providers WHERE id = ?1";
    store.db.execute(sql, [id]).unwrap();
}

/// Tests what the user entered and saves it only if it works.
pub fn connect(store: &Mutex<Store>, keys: &Keys, setup: Setup) -> Result<View> {
    let before = match &setup.id {
        Some(id) => lock(store).provider(id).ok(),
        None => None,
    };
    let preset = setup.id.as_deref().and_then(preset);
    if preset.is_some_and(|k| k.auth_type.as_deref() == Some("sign_in")) {
        return Err(invalid(
            "This service has no key. Sign in to it in the browser.",
        ));
    }
    if let Some(k) = preset {
        only_a_key(&k.id, &setup)?;
    }
    let router = setup.id.as_deref() == Some(ROUTER);
    // Connecting a paid service is the user's yes to paying there.
    let charges = preset.is_some_and(|k| k.access.as_deref() == Some("paid"));
    if setup.id.is_some() && before.is_none() && preset.is_none() {
        return Err(Error::new(
            ErrorCode::NotFound,
            "That service is not connected any more.",
        ));
    }
    let (name, address, local) = if let Some(k) = preset {
        (k.name.clone(), preset_address(k, &setup.account)?, false)
    } else {
        let (clean, local) = address(&setup.address)?;
        allowed_by_hand(&clean)?;
        let name = setup.name.trim();
        if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) {
            return Err(invalid("Give it a name, at most 40 characters long."));
        }
        (name.to_string(), clean, local)
    };
    if !local && !setup.agreed {
        return Err(not_agreed(preset));
    }
    if !local && lock(store).local_only()? {
        return Err(Error::forbidden(LOCAL_ONLY));
    }
    let key = setup.key.as_deref().map(str::trim);
    if key.is_some_and(|k| !printable(k) || k.contains(' ')) {
        return Err(invalid(
            "That key has characters no key has. Copy it again.",
        ));
    }
    let extra = headers(&setup.headers)?;
    let same = before.as_ref().filter(|b| b.address == address);
    let secret = match (key, same) {
        (Some(key), same) => Secret {
            key: key.to_string(),
            headers: match same {
                // Left empty on the form means "as before", like the key.
                Some(b) if extra.is_empty() => keys
                    .load(&b.id, &address)
                    .ok()
                    .flatten()
                    .map_or(extra, |old| old.headers),
                _ => extra,
            },
        },
        (None, Some(b)) => {
            let mut saved = keys.load(&b.id, &address)?.unwrap_or_default();
            if !extra.is_empty() {
                saved.headers = extra;
            }
            saved
        }
        (None, None) => Secret {
            key: String::new(),
            headers: extra,
        },
    };
    if preset.is_some_and(|k| !k.key_optional) && secret.key.is_empty() {
        return Err(invalid(format!("Enter your key for {name}.")));
    }
    let mixed = setup.id.as_deref().is_some_and(is_mixed);
    let mut view = View {
        id: setup.id.clone().unwrap_or_else(|| format!("own-{}", now())),
        name,
        address,
        local,
        router,
        mixed,
        paid: (setup.paid && mixed && !secret.key.is_empty()) || charges,
        training: setup.training && router,
        models: Vec::new(),
        fetched: now(),
    };
    let mut typed = typed_models(&setup)?;
    if let (true, Some(b)) = (typed.is_empty() && preset.is_none(), same) {
        // Names typed earlier are still needed if there is no list.
        typed = b.models.clone();
    }
    let service = client(&view, secret.clone(), keys);
    if router {
        // Its list of models is public, so it would not notice a wrong key.
        service.account().map_err(explained(&view))?;
    }
    view.models = match service.list() {
        Ok(models) => models,
        // No list. A model the user named is tried out instead.
        Err(Failure::ModelMissing | Failure::Other(_) | Failure::Refused(_))
            if !typed.is_empty() =>
        {
            service
                .try_out(&typed[0].name)
                .map_err(|f| f.into_error(&typed[0].name, &view.name))?;
            Vec::new()
        }
        Err(f) if preset.is_some() => {
            let account = setup.account.trim();
            let more = match account {
                "" => "",
                _ => " Check the account ID too.",
            };
            let e = explained(&view)(f);
            return Err(Error::new(e.code, format!("{}{more}", e.message)));
        }
        Err(Failure::ModelMissing | Failure::Other(_)) => {
            return Err(invalid(format!(
                "{} answered, but has no list of models. Write the name of a model below, then try again.",
                view.name
            )))
        }
        Err(f) => return Err(explained(&view)(f)),
    };
    if preset.is_some() && !router && !secret.key.is_empty() {
        // Many lists are public, so a wrong key would only show in the first task.
        if matches!(service.kind, Kind::Plain | Kind::Zen) {
            service.key_works().map_err(explained(&view))?;
        }
        fill_in(&view.id, &mut view.models);
    }
    for model in typed {
        if !view.models.iter().any(|m| m.name == model.name) {
            view.models.push(model);
        }
    }
    let context = setup.context.map(|c| c.clamp(4_096, 4_000_000));
    for model in &mut view.models {
        model.context = model.context.or(context);
        if local {
            model.free = Some(true);
        }
        if charges {
            model.free = Some(false);
        }
    }
    if view.models.is_empty() {
        return Err(invalid(format!(
            "{} has no models this key can use.",
            view.name
        )));
    }
    keys.save(&view.id, &view.address, &secret)?;
    lock(store).save_provider(&view)?;
    Ok(view)
}

/// Asks for the list of models again. Models the user typed stay.
pub fn refresh(store: &Mutex<Store>, keys: &Keys, id: &str) -> Result<View> {
    let mut view = lock(store).provider(id)?;
    if !view.local && lock(store).local_only()? {
        return Err(Error::forbidden(LOCAL_ONLY));
    }
    let secret = keys.load(id, &view.address)?.unwrap_or_default();
    // OpenCode's own list is complete, so nothing old is added to it.
    let own = preset(id).is_none() && !is_zen(id, &view.address);
    let mut models = match client(&view, secret, keys).list() {
        Ok(models) => models,
        Err(Failure::ModelMissing | Failure::Other(_) | Failure::Refused(_)) if own => {
            return Ok(view)
        }
        Err(f) => return Err(explained(&view)(f)),
    };
    if own {
        for old in &view.models {
            match models.iter_mut().find(|m| m.name == old.name) {
                Some(new) => new.context = new.context.or(old.context),
                None => models.push(old.clone()),
            }
        }
        if view.local {
            models.iter_mut().for_each(|m| m.free = Some(true));
        }
    }
    fill_in(id, &mut models);
    if preset(id).is_some_and(|k| k.access.as_deref() == Some("paid")) {
        models.iter_mut().for_each(|m| m.free = Some(false));
    }
    view.models = models;
    view.fetched = now();
    let store = lock(store);
    // It may have been removed meanwhile.
    store.provider(id)?;
    store.save_provider(&view)?;
    Ok(view)
}

pub fn set_rules(store: &Store, keys: &Keys, id: &str, paid: bool, training: bool) -> Result<View> {
    let mut view = store.provider(id)?;
    if paid && view.mixed && preset(id).is_some_and(|k| k.key_optional) {
        let secret = keys.load(id, &view.address)?.unwrap_or_default();
        if secret.key.is_empty() {
            return Err(invalid(format!(
                "Paid models need a key. Choose Change at {} and enter yours first.",
                view.name
            )));
        }
    }
    view.paid = paid && view.mixed;
    view.training = training && view.router;
    store.save_provider(&view)?;
    Ok(view)
}

pub fn account(store: &Mutex<Store>, keys: &Keys, id: &str) -> Result<Account> {
    let view = lock(store).provider(id)?;
    if !view.router {
        return Err(invalid("This service does not say how much was used."));
    }
    if lock(store).local_only()? {
        return Err(Error::forbidden(LOCAL_ONLY));
    }
    let secret = keys.load(id, &view.address)?.unwrap_or_default();
    client(&view, secret, keys)
        .account()
        .map_err(explained(&view))
}

/// Forgets a service and its key. Tasks that used it stay.
pub fn remove(store: &Store, keys: &Keys, id: &str) -> Result<()> {
    keys.delete(id)?;
    store
        .db
        .query_row(
            "DELETE FROM providers WHERE id = ?1 RETURNING id",
            [id],
            |_| Ok(()),
        )
        .optional()?;
    Ok(())
}

const LOCAL_ONLY: &str =
    "\"Only models on this PC\" is switched on in Settings, so nothing is sent to other services.";

/// Whether a service gives a free amount every day, for all its models.
/// Every use there is free, so Free Auto may use it.
pub(crate) fn free_plan(id: &str) -> bool {
    known().iter().any(|k| {
        k.id == id
            && k.status == "later"
            && (k.daily_dollars.is_some() || k.access.as_deref() == Some("free"))
    })
}

/// A connected service, with a list of models that is not too old.
pub(crate) fn service(
    store: &Mutex<Store>,
    keys: &Keys,
    id: &str,
) -> Result<(std::sync::Arc<OpenAi>, View)> {
    let mut view = lock(store).provider(id)?;
    if !view.local && now() - view.fetched > FRESH {
        view = refresh(store, keys, id)?;
    }
    let secret = keys.load(id, &view.address)?.unwrap_or_default();
    Ok((std::sync::Arc::new(client(&view, secret, keys)), view))
}

/// Whoever runs this model, ready to be asked. Every run goes through here.
pub fn open(store: &Mutex<Store>, keys: &Keys, model: &str) -> Result<Box<dyn Provider>> {
    let (Some(id), name) = split(model) else {
        return Ok(Box::new(Ollama::default()));
    };
    let mut view = lock(store).provider(id)?;
    if !view.local && lock(store).local_only()? {
        return Err(Error::forbidden(LOCAL_ONLY));
    }
    // Prices and offers change, so an old list is not trusted.
    let old = !view.local && now() - view.fetched > FRESH;
    if old || !view.models.iter().any(|m| m.name == name) {
        view = refresh(store, keys, id)?;
    }
    let secret = keys.load(id, &view.address)?.unwrap_or_default();
    Ok(Box::new(client(&view, secret, keys)))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::openai::tests::serve;

    #[test]
    fn addresses_are_brought_into_one_form() {
        for (raw, clean, local) in [
            (
                " https://API.example.com/v1/ ",
                "https://api.example.com/v1",
                false,
            ),
            ("https://x.io/v1/chat/completions", "https://x.io/v1", false),
            ("http://localhost:1234/v1", "http://localhost:1234/v1", true),
            ("http://127.0.0.1:8080", "http://127.0.0.1:8080", true),
            ("https://x.io.:8443/a/models", "https://x.io:8443/a", false),
        ] {
            assert_eq!(address(raw).unwrap(), (clean.to_string(), local), "{raw}");
        }
        for bad in [
            "",
            "api.example.com/v1",
            "http://api.example.com/v1",
            "http://192.168.1.5:1234/v1",
            "http://localhost.evil.com/v1",
            "http://127.0.0.1@evil.com/v1",
            "https://user:pass@x.io/v1",
            "https://x.io/v1?to=evil",
            "https://x.io/v1#a",
            "file:///C:/x",
            "ftp://x.io",
            "https:\\\\x.io",
        ] {
            assert!(address(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn services_whose_terms_do_not_fit_are_refused() {
        let no = |a: &str| allowed_by_hand(&address(a).unwrap().0).unwrap_err();
        for hold in [
            "https://api.groq.com/openai/v1",
            "https://generativelanguage.googleapis.com/v1beta/openai",
            "https://integrate.api.nvidia.com./v1",
        ] {
            assert_eq!(no(hold).code, ErrorCode::Forbidden, "{hold}");
        }
        assert!(no("https://openrouter.ai/api/v1")
            .message
            .contains("own entry"));
        for hold in [
            "https://api.z.ai/api/paas/v4",
            "https://api.mistral.ai/v1",
            "https://api.cohere.ai/compatibility/v1",
        ] {
            assert_eq!(no(hold).code, ErrorCode::Forbidden, "{hold}");
        }
        let mine = "https://api.cloudflare.com/client/v4/accounts/x/ai/v1";
        assert!(no(mine).message.contains("own entry"));
        // Entered by hand, its free models would be offered too.
        for own in [
            "https://opencode.ai/inference/openai/v1",
            "https://api.anthropic.com/v1",
            "https://api.openai.com/v1",
        ] {
            assert!(no(own).message.contains("own entry"), "{own}");
        }
        assert!(no("http://localhost:11434/v1").message.contains("Ollama"));
        assert!(allowed_by_hand("https://notgroq.com/v1").is_ok());
        assert!(allowed_by_hand("http://localhost:1234/v1").is_ok());
    }

    #[test]
    fn headers_cannot_change_where_a_request_goes() {
        assert_eq!(
            headers("X-Team: a b\n\n").unwrap(),
            [("X-Team".into(), "a b".into())]
        );
        for bad in [
            "X-Team",
            "Host: evil",
            "content-length: 5",
            "a b: c",
            "X: \u{e9}",
            ": x",
        ] {
            assert!(headers(bad).is_err(), "{bad}");
        }
    }

    struct T {
        _dir: tempfile::TempDir,
        store: Mutex<Store>,
        keys: Keys,
    }

    fn fresh() -> T {
        let dir = tempfile::tempdir().unwrap();
        T {
            store: Mutex::new(Store::open(&dir.path().join("app.db")).unwrap()),
            keys: Keys::new(dir.path().join("keys")),
            _dir: dir,
        }
    }

    fn setup(address: &str, key: &str) -> Setup {
        Setup {
            name: "My server".into(),
            address: address.into(),
            key: Some(key.into()),
            ..Setup::default()
        }
    }

    fn list(names: &[&str]) -> String {
        let all: Vec<_> = names
            .iter()
            .map(|n| serde_json::json!({ "id": n }))
            .collect();
        serde_json::json!({ "data": all }).to_string()
    }

    #[cfg(windows)]
    #[test]
    fn connects_tests_and_forgets_a_service() {
        let t = fresh();
        // A wrong key saves nothing.
        let (no, _told) = serve(vec![("401 No", "".into())]);
        let e = connect(&t.store, &t.keys, setup(&no, "sk-wrong")).unwrap_err();
        assert!(e.message.contains("key"), "{}", e.message);
        assert!(lock(&t.store).providers().unwrap().is_empty());

        let (there, told) = serve(vec![
            ("200 OK", list(&["big", "small"])),
            ("200 OK", list(&["big", "new"])),
        ]);
        let v = connect(&t.store, &t.keys, setup(&there, "sk-hunter2")).unwrap();
        assert!(v.local && v.models.len() == 2 && v.models[0].free == Some(true));
        assert!(told.recv().unwrap().contains("Bearer sk-hunter2"));
        let model = format!("{}::big", v.id);
        let provider = open(&t.store, &t.keys, &model).unwrap();
        assert_eq!((provider.name(), provider.local()), ("My server", true));
        assert!(provider.check(&model).is_ok());
        // A model that is not in the list makes it look again.
        let new = format!("{}::new", v.id);
        assert!(open(&t.store, &t.keys, &new).unwrap().check(&new).is_ok());

        // Nothing of the key is in the database.
        let dump = serde_json::to_string(&lock(&t.store).providers().unwrap()).unwrap();
        assert!(!dump.contains("hunter2"));

        // Another address does not get the saved key.
        let (other, told) = serve(vec![("200 OK", list(&["x"]))]);
        let moved = Setup {
            id: Some(v.id.clone()),
            key: None,
            ..setup(&other, "")
        };
        connect(&t.store, &t.keys, moved).unwrap();
        assert!(
            !told.recv().unwrap().contains("hunter2"),
            "the key went elsewhere"
        );

        remove(&lock(&t.store), &t.keys, &v.id).unwrap();
        assert!(open(&t.store, &t.keys, &model).is_err());
        assert!(t.keys.load(&v.id, &other).unwrap().is_none());
    }

    #[cfg(windows)]
    #[test]
    fn a_service_without_a_list_is_tried_with_a_named_model() {
        let t = fresh();
        let (there, _told) = serve(vec![("404 No", "".into())]);
        let e = connect(&t.store, &t.keys, setup(&there, "")).unwrap_err();
        assert!(e.message.contains("no list of models"));
        let (there, told) = serve(vec![("404 No", "".into()), ("200 OK", "{}".into())]);
        let named = Setup {
            models: "mine\n".into(),
            context: Some(20_000),
            ..setup(&there, "")
        };
        let v = connect(&t.store, &t.keys, named).unwrap();
        assert_eq!(
            (v.models[0].name.as_str(), v.models[0].context),
            ("mine", Some(20_000))
        );
        told.recv().unwrap();
        assert!(told.recv().unwrap().contains("\"mine\""));
    }

    #[test]
    fn nothing_leaves_the_pc_without_consent() {
        let t = fresh();
        let there = "https://api.example.invalid/v1";
        let e = connect(&t.store, &t.keys, setup(there, "sk-hunter2")).unwrap_err();
        assert!(e.message.contains("terms"));
        let router = |agreed, key: &str| Setup {
            id: Some(ROUTER.into()),
            key: Some(key.into()),
            agreed,
            ..Setup::default()
        };
        assert!(connect(&t.store, &t.keys, router(false, "sk-x")).is_err());
        assert!(connect(&t.store, &t.keys, router(true, " ")).is_err());

        lock(&t.store).set_local_only(true).unwrap();
        let sure = Setup {
            agreed: true,
            ..setup(there, "sk-hunter2")
        };
        let e = connect(&t.store, &t.keys, sure).unwrap_err();
        assert_eq!(e.code, ErrorCode::Forbidden);
        let view = View {
            id: "own-7".into(),
            name: "Far".into(),
            address: there.into(),
            local: false,
            router: false,
            mixed: false,
            paid: false,
            training: false,
            models: Vec::new(),
            fetched: now(),
        };
        lock(&t.store).save_provider(&view).unwrap();
        for refused in [
            open(&t.store, &t.keys, "own-7::m").err(),
            refresh(&t.store, &t.keys, "own-7").err(),
        ] {
            assert_eq!(refused.unwrap().code, ErrorCode::Forbidden);
        }
        // Ollama is not affected.
        assert!(open(&t.store, &t.keys, "qwen3:4b").unwrap().local());
    }

    #[test]
    fn the_facts_about_services_can_be_read() {
        let all = known();
        assert!(all.iter().all(|k| k.terms_url.starts_with("https://")));
        let router = all.iter().find(|k| k.id == ROUTER).unwrap();
        assert_eq!(router.minimum_age, Some(18));
        assert!(address(&router.base_url).is_ok());
        let cloud = preset("cloudflare").unwrap();
        for bad in ["", "abc", "../../../x", "0123456789abcdef0123456789abcdeg"] {
            assert!(preset_address(cloud, bad).is_err(), "{bad}");
        }
        let good = preset_address(cloud, " 0123456789ABCDEF0123456789abcdef ").unwrap();
        assert!(good.contains("/accounts/0123456789abcdef0123456789abcdef/ai/v1"));
        for no in ["groq", "gemini", "ollama", "own-1", "pollinations"] {
            assert!(preset(no).is_none(), "{no}");
        }
        // Free Auto may use only places where every use is free.
        // The list is long, so mistakes in it are looked for here.
        let mut ids = std::collections::HashSet::new();
        for k in all {
            assert!(ids.insert(&k.id), "{} is there twice", k.id);
            assert!(!k.id.contains(':') && !k.id.starts_with("own-"), "{}", k.id);
            if k.status == "later" {
                assert!(k
                    .key_url
                    .as_ref()
                    .is_some_and(|u| u.starts_with("https://")));
                assert!(k.base_url.starts_with("https://"), "{}", k.id);
                assert!(k.summary.is_some(), "{}", k.id);
            }
        }
        assert!(all.len() > 60, "{}", all.len());
        for (id, free) in [
            ("cloudflare", true),
            // Its credit is given once, so using it up is the user's choice.
            ("cerebras", false),
            ("kilo", false),
            ("requesty", false),
            ("openai", false),
            ("chatgpt", false),
            ("anthropic", false),
            ("opencode", false),
            ("deepseek", false),
            ("xai", false),
            ("vercel", false),
            ("groq", false),
        ] {
            assert_eq!(free_plan(id), free, "{id}");
        }
        // Every service that can be connected says what it costs and who may use it.
        for k in all.iter().filter(|k| k.status == "later") {
            assert!(k.access.is_some() && k.cost.is_some(), "{}", k.id);
            assert!(
                address(&k.base_url.replace("{account}", "a")).is_ok(),
                "{}",
                k.id
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_paid_service_is_marked_as_costing_money() {
        let t = fresh();
        let (there, told) = serve(vec![("200 OK", list(&["gpt-x"])), ("400 No", "{}".into())]);
        let paid = Setup {
            id: Some("openai".into()),
            key: Some("sk-paid".into()),
            agreed: true,
            ..Setup::default()
        };
        let v = connect_at(&t, &there, paid).unwrap();
        assert!(told.recv().unwrap().contains("Bearer sk-paid"));
        assert!(v.paid);
        assert!(v.models.iter().all(|m| m.free == Some(false)));
        // And never without the user's yes to its terms.
        let unsure = Setup {
            id: Some("openai".into()),
            key: Some("sk-paid".into()),
            ..Setup::default()
        };
        assert!(connect(&t.store, &t.keys, unsure).is_err());
    }

    /// The window of tests may only be changed by one test at a time.
    pub(crate) static ORIGIN: Mutex<()> = Mutex::new(());

    #[cfg(windows)]
    fn connect_at(t: &T, there: &str, setup: Setup) -> Result<View> {
        let _one = ORIGIN.lock().unwrap_or_else(|e| e.into_inner());
        std::env::set_var("PATCHBAY_TEST_ORIGIN", there.trim_end_matches("/v1"));
        let v = connect(&t.store, &t.keys, setup);
        std::env::remove_var("PATCHBAY_TEST_ORIGIN");
        v
    }

    #[cfg(windows)]
    #[test]
    fn free_models_without_a_key_never_cost_money() {
        let t = fresh();
        let models = serde_json::json!({ "data": [
            { "id": "a:free", "context_length": 200_000, "supported_parameters": ["tools"],
              "pricing": { "prompt": "0", "completion": "0" } },
            { "id": "b", "supported_parameters": ["tools"],
              "pricing": { "prompt": "0.000001", "completion": "0.000002" } },
        ]})
        .to_string();
        let kilo = |key: &str, paid| Setup {
            id: Some("kilo".into()),
            key: Some(key.into()),
            agreed: true,
            paid,
            ..Setup::default()
        };
        let (there, told) = serve(vec![("200 OK", models.clone())]);
        // Even a wish for paid models means nothing without a key.
        let v = connect_at(&t, &there, kilo("", true)).unwrap();
        assert!(!told
            .recv()
            .unwrap()
            .to_lowercase()
            .contains("authorization"));
        assert!(v.mixed && !v.paid && !v.router);
        let provider = open(&t.store, &t.keys, "kilo::a:free").unwrap();
        assert!(provider.check("kilo::a:free").is_ok());
        assert!(matches!(provider.check("kilo::b"), Err(Failure::Costs)));
        let no = set_rules(&lock(&t.store), &t.keys, "kilo", true, false).unwrap_err();
        assert!(no.message.contains("key"), "{}", no.message);
        // With a key it is the user's choice.
        let (there, _told) = serve(vec![("200 OK", models), ("404 No", "{}".into())]);
        assert!(!connect_at(&t, &there, kilo("k", false)).unwrap().paid);
        let v = set_rules(&lock(&t.store), &t.keys, "kilo", true, false).unwrap();
        assert!(v.paid);
        // Others still need their key, and the user's yes.
        let e = connect(
            &t.store,
            &t.keys,
            Setup {
                id: Some("requesty".into()),
                agreed: true,
                ..Setup::default()
            },
        );
        assert!(e.unwrap_err().message.contains("key"));
        let e = connect(
            &t.store,
            &t.keys,
            Setup {
                id: Some("kilo".into()),
                ..Setup::default()
            },
        );
        assert!(e.unwrap_err().message.contains("terms"));
    }

    #[cfg(windows)]
    #[test]
    fn a_public_list_does_not_hide_a_wrong_key() {
        let t = fresh();
        let moonshot = || Setup {
            id: Some("moonshotai".into()),
            key: Some("sk-wrong".into()),
            agreed: true,
            ..Setup::default()
        };
        for no in [
            ("401 No", "{}"),
            ("403 No", r#"{"error":{"message":"Invalid API key"}}"#),
        ] {
            let (there, _told) = serve(vec![("200 OK", list(&["m"])), (no.0, no.1.into())]);
            let e = connect_at(&t, &there, moonshot()).unwrap_err();
            assert!(e.message.contains("key"), "{}", e.message);
            assert!(lock(&t.store).providers().unwrap().is_empty());
        }
        // An empty question costs nothing, and any other answer means the key is fine.
        let (there, told) = serve(vec![("200 OK", list(&["m"])), ("400 No", "{}".into())]);
        assert!(connect_at(&t, &there, moonshot()).is_ok());
        told.recv().unwrap();
        assert!(told
            .recv()
            .unwrap()
            .ends_with(r#"{"messages":[],"model":""}"#));
    }

    #[cfg(windows)]
    #[test]
    fn only_paid_models_of_opencode_are_offered() {
        let t = fresh();
        let model = |id: &str, kind: &str, read: f64, write: f64| {
            serde_json::json!({ "id": id, "type": kind, "limit": { "context": 1000 },
                "capabilities": { "tools": { "supported": true } },
                "cost": { "text": { "input": { "price": read }, "output": { "price": write } } } })
        };
        let all = serde_json::json!({ "data": [
            model("good", "chat", 2.0, 10.0),
            model("big-pickle", "chat", 0.0, 0.0),
            model("half", "chat", 1.0, 0.0),
            model("below", "chat", -1.0, 1.0),
            model("thing-free", "chat", 1.0, 1.0),
            model("draws", "image", 1.0, 1.0),
            { "id": "no-price", "type": "chat" },
        ]})
        .to_string();
        let zen = |models: &str, headers: &str| Setup {
            id: Some("opencode".into()),
            key: Some("zen-hunter2".into()),
            agreed: true,
            models: models.into(),
            headers: headers.into(),
            ..Setup::default()
        };
        let (there, told) = serve(vec![("200 OK", all), ("400 No", "{}".into())]);
        let v = connect_at(&t, &there, zen("", "")).unwrap();
        assert_eq!(v.address, there.replace("/v1", "/inference/openai/v1"));
        assert_eq!(v.models.len(), 1);
        assert_eq!(v.models[0].price, Some((2.0, 10.0)));
        assert_eq!(v.models[0].context, Some(1000));
        assert!(v.paid && !v.mixed);
        assert!(told
            .recv()
            .unwrap()
            .starts_with("GET /inference/v1/models "));
        assert!(told
            .recv()
            .unwrap()
            .starts_with("POST /inference/openai/v1/chat/completions "));
        let service = client(&v, Secret::default(), &t.keys);
        assert!(service.check("opencode::good").is_ok());
        assert_eq!(
            service.check("opencode::big-pickle"),
            Err(Failure::ModelMissing)
        );
        // A free one can't be typed in either.
        assert!(connect(&t.store, &t.keys, zen("big-pickle", "")).is_err());
        assert!(connect(&t.store, &t.keys, zen("", "X-A: b")).is_err());
    }

    #[test]
    fn opencode_entered_by_hand_offers_only_paid_models_too() {
        let t = fresh();
        let row = |id: &str, address: &str| {
            let models = serde_json::json!([
                { "name": "good", "free": false, "price": [2.0, 10.0] },
                { "name": "big-pickle", "free": true, "price": [0.0, 0.0] },
                { "name": "typed" },
            ]);
            View {
                id: id.into(),
                name: "Mine".into(),
                address: address.into(),
                local: false,
                router: false,
                mixed: false,
                paid: false,
                training: false,
                models: serde_json::from_value(models).unwrap(),
                fetched: now(),
            }
        };
        for (id, address, left) in [
            ("own-1", "https://opencode.ai/inference/openai/v1", 1),
            ("own-2", "https://opencode.ai/zen/v1", 1),
            ("own-3", "https://notopencode.ai/v1", 3),
        ] {
            lock(&t.store).save_provider(&row(id, address)).unwrap();
            let v = lock(&t.store).provider(id).unwrap();
            assert_eq!(v.models.len(), left, "{address}");
            // The key is tied to the address, so that stays as it was.
            assert_eq!(v.address, address);
            let kind = client(&v, Secret::default(), &t.keys).kind;
            assert_eq!(kind == Kind::Zen, left == 1);
        }
    }

    #[cfg(windows)]
    #[test]
    fn opencodes_list_is_found_from_every_address_it_had() {
        for path in ["/inference/openai/v1", "/zen/v1"] {
            let (there, told) = serve(vec![("200 OK", list(&[]))]);
            let mut s = crate::openai::tests::service(&there.replace("/v1", path));
            s.kind = Kind::Zen;
            s.list().unwrap();
            assert!(told
                .recv()
                .unwrap()
                .starts_with("GET /inference/v1/models "));
        }
    }

    #[cfg(windows)]
    #[test]
    fn claude_works_with_a_key_and_never_with_a_subscription() {
        let t = fresh();
        let claude = |key: &str, agreed| Setup {
            id: Some("anthropic".into()),
            key: Some(key.into()),
            agreed,
            ..Setup::default()
        };
        let e = connect(&t.store, &t.keys, claude("sk-ant-oat01-x", true)).unwrap_err();
        assert_eq!(e.code, ErrorCode::Forbidden);
        let e = connect(&t.store, &t.keys, claude("sk-ant-api03-x", false)).unwrap_err();
        assert!(e.message.contains("18"), "{}", e.message);
        let (there, told) = serve(vec![("200 OK", list(&["claude-x"]))]);
        let v = connect_at(&t, &there, claude("sk-ant-api03-x", true)).unwrap();
        assert!(v.paid && v.models[0].free == Some(false));
        assert!(told.recv().unwrap().contains("sk-ant-api03-x"));
        let (there, _told) = serve(vec![("401 No", "{}".into())]);
        let e = connect_at(&t, &there, claude("sk-ant-api03-y", true)).unwrap_err();
        assert!(e.message.contains("key"), "{}", e.message);
    }

    #[test]
    fn what_a_list_leaves_out_is_filled_in() {
        let model = |name: &str| Model {
            name: name.into(),
            title: None,
            context: None,
            tools: None,
            free: None,
            price: None,
            vision: None,
        };
        let mut all = vec![
            model("deepseek-chat"),
            model("nobody-knows"),
            model("text-embedding-9"),
        ];
        let known = known_models("deepseek");
        all[0].name = known.0.clone();
        fill_in("deepseek", &mut all);
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].context, Some(known.1));
        assert_eq!((all[1].context, all[1].tools), (None, None));
        // What the service says itself counts more.
        all[0].context = Some(5);
        fill_in("deepseek", &mut all);
        assert_eq!(all[0].context, Some(5));
    }

    fn known_models(service: &str) -> (String, u64) {
        let file: serde_json::Value =
            serde_json::from_str(include_str!("../../../config/model-facts.json")).unwrap();
        for id in file["models"].as_object().unwrap().keys() {
            assert!(preset(id).is_some(), "{id} is not a service");
        }
        let (name, facts) = file["models"][service]
            .as_object()
            .unwrap()
            .iter()
            .next()
            .unwrap();
        (name.clone(), facts[0].as_u64().unwrap())
    }
}
