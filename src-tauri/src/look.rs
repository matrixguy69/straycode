//! Looks at a page the agent made, the way a browser would, and says what it
//! really saw: errors, buttons that do nothing, a layout too wide for a phone,
//! and a picture.
//!
//! The page is written by a model and is not trusted. It opens in a window of
//! its own, far outside the screen, that never takes the keyboard. That window
//! has no way to our commands (see `capabilities/main.json`: only `main` and
//! `panel-*` have any), can't go to another address, open windows, download or
//! make a sound, and is gone after a few seconds. Nothing on the page is clicked.

use patchbay_core::{Error, ErrorCode, Result};
use serde_json::{json, Value};
use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{webview::NewWindowResponse, AppHandle, Url, WebviewUrl, WebviewWindow};
use webview2_com::{
    CallDevToolsProtocolMethodCompletedHandler, DevToolsProtocolEventReceivedEventHandler,
    Microsoft::Web::WebView2::Win32::{ICoreWebView2, ICoreWebView2_8},
};
use windows::core::{Interface, HSTRING, PWSTR};

/// What was really seen. Empty lists mean it was looked for and not found.
#[derive(Debug, Default)]
pub struct Seen {
    pub title: String,
    /// Errors the page reported while it opened, at most a few.
    pub errors: Vec<String>,
    /// Buttons on it, and the names of those nothing listens to.
    pub buttons: usize,
    pub dead: Vec<String>,
    /// Its content fits on a phone without scrolling sideways.
    pub phone: bool,
    /// There is nothing to see on it.
    pub blank: bool,
    pub picture: Vec<u8>,
}

const WIDE: (u32, u32) = (1280, 800);
const PHONE: (u32, u32) = (375, 700);
/// For one answer of the web view.
const PATIENCE: Duration = Duration::from_secs(6);
/// What scripts get to draw their first picture.
const SETTLE: Duration = Duration::from_millis(900);

/// One at a time: each needs a good deal of memory for a moment.
static ONE: Mutex<()> = Mutex::new(());
static COUNT: AtomicUsize = AtomicUsize::new(0);

/// Whether a window with this name shows a page that is only looked at.
pub fn is_window(label: &str) -> bool {
    label.starts_with("look-")
}

fn trouble(what: impl std::fmt::Display) -> Error {
    Error::new(
        ErrorCode::Io,
        format!("The page could not be looked at: {what}"),
    )
}

/// Closes the window whatever happens.
struct Window(WebviewWindow);

impl Drop for Window {
    fn drop(&mut self) {
        let _ = self.0.destroy();
    }
}

impl Window {
    fn open(app: &AppHandle, page: &Url) -> Result<Self> {
        let blank = Url::parse("about:blank").map_err(trouble)?;
        let label = format!("look-{}", COUNT.fetch_add(1, Ordering::Relaxed));
        let home = page.origin();
        tauri::WebviewWindowBuilder::new(app, label, WebviewUrl::External(blank))
            .title("Straycode looks at a page")
            .inner_size(f64::from(WIDE.0), f64::from(WIDE.1))
            .position(-32_000.0, -32_000.0)
            .decorations(false)
            .shadow(false)
            .resizable(false)
            .skip_taskbar(true)
            .focused(false)
            .focusable(false)
            .on_navigation(move |to| to.as_str() == "about:blank" || to.origin() == home)
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .on_download(|_, _| false)
            .build()
            .map(Self)
            .map_err(trouble)
    }

    /// Does something with the web view on the thread it belongs to.
    fn with<T: Send + 'static>(
        &self,
        act: impl FnOnce(ICoreWebView2) -> windows::core::Result<T> + Send + 'static,
    ) -> Result<T> {
        let (tell, hear) = mpsc::channel();
        self.0
            .with_webview(move |view| {
                // SAFETY: the web view is alive for as long as its window is.
                let core = unsafe { view.controller().CoreWebView2() };
                let _ = tell.send(core.and_then(act));
            })
            .map_err(trouble)?;
        hear.recv_timeout(PATIENCE)
            .map_err(|_| trouble("the web view did not answer"))?
            .map_err(trouble)
    }

    /// Asks the web view something in the language of its developer tools.
    fn ask(&self, method: &str, params: Value) -> Result<Value> {
        let (method, params) = (HSTRING::from(method), HSTRING::from(params.to_string()));
        let (tell, hear) = mpsc::channel();
        self.with(move |core| {
            let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                move |result, text| {
                    let _ = tell.send(result.map(|()| text));
                    Ok(())
                },
            ));
            // SAFETY: both texts live until the call returns, which copies them.
            unsafe { core.CallDevToolsProtocolMethod(&method, &params, &done) }
        })?;
        let text = hear
            .recv_timeout(PATIENCE)
            .map_err(|_| trouble("the page did not answer"))?
            .map_err(trouble)?;
        serde_json::from_str(&text).map_err(trouble)
    }

    fn listen(&self, event: &str, hear: impl Fn(Value) + Send + 'static) -> Result<()> {
        let event = HSTRING::from(event);
        self.with(move |core| {
            let on = DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut text = PWSTR::null();
                // SAFETY: the web view hands over a text that we free, see take_pwstr.
                unsafe { args.ParameterObjectAsJson(&mut text)? };
                let text = webview2_com::take_pwstr(text);
                if let Ok(value) = serde_json::from_str(&text) {
                    hear(value);
                }
                Ok(())
            }));
            let mut token = 0;
            // SAFETY: the handler is kept by the web view until it closes.
            unsafe {
                core.GetDevToolsProtocolEventReceiver(&event)?
                    .add_DevToolsProtocolEventReceived(&on, &mut token)
            }
        })
    }

    /// Runs one of our own scripts on the page and brings back what it returns.
    fn run(&self, script: &str) -> Result<Value> {
        let answer = self.ask(
            "Runtime.evaluate",
            json!({ "expression": script, "returnByValue": true, "timeout": 2000 }),
        )?;
        Ok(answer["result"]["value"].clone())
    }

    fn size(&self, (width, height): (u32, u32), phone: bool) -> Result<()> {
        self.ask(
            "Emulation.setDeviceMetricsOverride",
            json!({ "width": width, "height": height, "deviceScaleFactor": 1, "mobile": phone }),
        )
        .map(drop)
    }
}

/// Puts every button of the page into a list we can ask about.
const BUTTONS: &str = "(() => {
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const all = [...document.querySelectorAll('button, [role=button], input[type=button], input[type=submit]')]
    .filter((e) => seen(e) && !e.disabled).slice(0, 40);
  window.__straycode = all;
  return all.map((e) => (e.innerText || e.value || e.getAttribute('aria-label') || e.id || 'a button').trim().slice(0, 60));
})()";

/// How many listeners for clicks something on the page has.
fn listeners(window: &Window, what: &str) -> Result<usize> {
    const CLICKS: [&str; 8] = [
        "click",
        "pointerdown",
        "pointerup",
        "mousedown",
        "mouseup",
        "touchstart",
        "touchend",
        "command",
    ];
    let found = window.ask("Runtime.evaluate", json!({ "expression": what }))?;
    let Some(id) = found["result"]["objectId"].as_str() else {
        return Ok(0);
    };
    let all = window.ask("DOMDebugger.getEventListeners", json!({ "objectId": id }))?;
    let all = all["listeners"].as_array().into_iter().flatten();
    Ok(all
        .filter(|l| CLICKS.contains(&l["type"].as_str().unwrap_or("")))
        .count())
}

/// Whether something listens to a button, on itself or further up. `everywhere`:
/// the page listens to every click.
fn works(window: &Window, at: usize, everywhere: bool) -> Result<bool> {
    // A form sends itself, and an attribute counts as well.
    let plain = window.run(&format!(
        "(() => {{ const e = window.__straycode[{at}];
          for (let p = e; p; p = p.parentElement) if (p.onclick || p.onpointerdown || p.onmousedown || p.hasAttribute('onclick')) return true;
          return !!(e.form && (e.type === 'submit' || e.type === 'reset')) || !!e.closest('a[href], summary, label')
            || e.hasAttribute('popovertarget') || e.hasAttribute('commandfor'); }})()"
    ))?;
    if plain == true || everywhere {
        return Ok(true);
    }
    for up in 0..12 {
        let path = ".parentElement?".repeat(up);
        let path = path.trim_end_matches('?');
        let what = format!("window.__straycode[{at}]{path}");
        if window.run(&format!("!!({what})"))? != true {
            break;
        }
        if listeners(window, &what)? > 0 {
            return Ok(true);
        }
    }
    Ok(false)
}

fn short(text: &str) -> String {
    let line = text.lines().next().unwrap_or("").trim();
    line.chars().take(200).collect()
}

/// Opens the page, looks at it and closes it again. Takes two to four seconds.
pub fn look(app: &AppHandle, address: &str) -> Result<Seen> {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let page = Url::parse(address).map_err(trouble)?;
    let window = Window::open(app, &page)?;
    window.with(|core| {
        // SAFETY: a plain switch of this web view.
        unsafe { core.cast::<ICoreWebView2_8>()?.SetIsMuted(true) }
    })?;
    let errors: Arc<Mutex<Vec<String>>> = Arc::default();
    let note = |errors: &Arc<Mutex<Vec<String>>>, text: String| {
        let mut all = errors.lock().unwrap_or_else(|e| e.into_inner());
        if !text.is_empty() && all.len() < 6 && !all.contains(&text) {
            all.push(text);
        }
    };
    let mine = errors.clone();
    window.listen("Runtime.exceptionThrown", move |e| {
        let d = &e["exceptionDetails"];
        let what = d["exception"]["description"]
            .as_str()
            .or(d["text"].as_str())
            .unwrap_or("");
        let file = d["url"].as_str().and_then(|u| u.rsplit('/').next());
        let line = d["lineNumber"].as_u64().map_or(0, |n| n + 1);
        let place = file
            .filter(|f| !f.is_empty())
            .map_or(String::new(), |f| format!(" ({f}, line {line})"));
        note(&mine, short(what) + &place);
    })?;
    let mine = errors.clone();
    window.listen("Log.entryAdded", move |e| {
        let e = &e["entry"];
        let file = e["url"].as_str().and_then(|u| u.rsplit('/').next());
        // Every browser asks for this one by itself.
        if e["level"] == "error" && file != Some("favicon.ico") {
            let text = short(e["text"].as_str().unwrap_or(""));
            note(
                &mine,
                file.map_or(text.clone(), |f| format!("{text} ({f})")),
            );
        }
    })?;
    let (loaded, wait) = mpsc::channel();
    window.listen("Page.loadEventFired", move |_| {
        let _ = loaded.send(());
    })?;
    for part in ["Page.enable", "Runtime.enable", "Log.enable"] {
        window.ask(part, json!({}))?;
    }
    window.size(WIDE, false)?;
    // The window itself listens to a few clicks; those are not the page's. A
    // page that isn't there shows how many.
    let nothing = page.join("/.straycode-nothing").map_err(trouble)?;
    window.ask("Page.navigate", json!({ "url": nothing.as_str() }))?;
    let _ = wait.recv_timeout(PATIENCE);
    let own = listeners(&window, "document")? + listeners(&window, "window")?;
    errors.lock().unwrap_or_else(|e| e.into_inner()).clear();
    window.ask("Page.navigate", json!({ "url": address }))?;
    // One that never finishes loading is looked at as it is.
    let _ = wait.recv_timeout(PATIENCE);
    std::thread::sleep(SETTLE);

    let mut seen = Seen {
        title: window
            .run("document.title")?
            .as_str()
            .map(short)
            .unwrap_or_default(),
        ..Seen::default()
    };
    seen.blank = window.run(
        "(() => { const b = document.body; if (!b) return true;
          return !b.innerText.trim() && !b.querySelector('canvas, svg, img, video, input, button, iframe'); })()",
    )? == true;
    // A bar at the edge is no part of the picture. If it stays, it stays.
    let _ = window.run(
        "(() => { const s = document.createElement('style');
          s.textContent = '::-webkit-scrollbar { display: none }';
          document.head?.append(s); return true; })()",
    );
    let shot = window.ask(
        "Page.captureScreenshot",
        json!({
            "format": "jpeg",
            "quality": 84,
            "clip": { "x": 0, "y": 0, "width": WIDE.0, "height": WIDE.1, "scale": 0.5 }
        }),
    )?;
    seen.picture = base64::Engine::decode(
        &base64::engine::general_purpose::STANDARD,
        shot["data"].as_str().unwrap_or(""),
    )
    .map_err(trouble)?;
    let names = window.run(BUTTONS)?;
    let names: Vec<String> = serde_json::from_value(names).unwrap_or_default();
    seen.buttons = names.len();
    let everywhere = listeners(&window, "document")? + listeners(&window, "window")? > own;
    // Asking about each takes a moment, so not forever.
    let until = Instant::now() + Duration::from_secs(3);
    for (at, name) in names.into_iter().enumerate() {
        if Instant::now() > until {
            break;
        }
        if !works(&window, at, everywhere)? {
            seen.dead.push(name);
        }
    }
    window.size(PHONE, true)?;
    std::thread::sleep(Duration::from_millis(250));
    // A page that says nothing about phones is shown tiny there: as wide as a desk.
    let wide = "Math.max(document.documentElement.scrollWidth, window.innerWidth)";
    seen.phone = window
        .run(wide)?
        .as_f64()
        .is_some_and(|w| w <= f64::from(PHONE.0) + 1.0);
    drop(window);
    seen.errors = std::mem::take(&mut errors.lock().unwrap_or_else(|e| e.into_inner()));
    Ok(seen)
}
