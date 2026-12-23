//! Reading a web page for the agent, after the user said yes to its address.
//! Only https, or http on this PC; no redirects without another yes; text only.

use crate::{agent::provider::Stop, Error, ErrorCode, Result};
use std::{
    io::Read,
    sync::{mpsc, Arc},
    time::Duration,
};
use ureq::tls;

/// Bytes read at most.
const MOST_BYTES: u64 = 2 * 1024 * 1024;
/// Characters of text given to the model at most.
pub const MOST_TEXT: usize = 14_000;
const TIME: Duration = Duration::from_secs(20);

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

/// The address in one form, or why it cannot be read.
pub fn check(url: &str) -> Result<String> {
    let url = url.trim();
    if url.len() > 2000 || url.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(invalid("That is not a web address."));
    }
    let parsed: ureq::http::Uri = url
        .parse()
        .map_err(|_| invalid("That is not a web address."))?;
    let host = parsed.host().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() {
        return Err(invalid("That is not a web address."));
    }
    let here = matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]" | "::1");
    match parsed.scheme_str() {
        Some("https") => {}
        Some("http") if here => {}
        Some("http") => {
            return Err(invalid(
                "Only addresses that start with https:// can be read, so nobody on the way can change the page. Try the https address.",
            ))
        }
        _ => return Err(invalid("Only web pages (https://) can be read.")),
    }
    if parsed.authority().is_some_and(|a| a.as_str().contains('@')) {
        return Err(invalid(
            "Addresses with a name and password in them are not read.",
        ));
    }
    Ok(url.to_owned())
}

fn agent(here: bool) -> ureq::Agent {
    let mut config = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(TIME))
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .user_agent("Straycode (reads pages the user allowed)")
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

/// Reads the page and returns its text. Stop ends it at once.
pub fn read(url: &str, stop: &Stop) -> Result<String> {
    let url = check(url)?;
    let here = url.starts_with("http://");
    let (tell, told) = mpsc::channel();
    let asked = url.clone();
    let agent = agent(here);
    let closer = agent.clone();
    std::thread::spawn(move || {
        let _ = tell.send(fetch(&agent, &asked));
    });
    let stop = Arc::new(stop);
    loop {
        match told.recv_timeout(Duration::from_millis(50)) {
            Ok(result) => return result,
            Err(mpsc::RecvTimeoutError::Timeout) if stop.is_set() => {
                drop(closer);
                return Err(Error::new(ErrorCode::Stopped, "Stopped."));
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err(Error::new(ErrorCode::Io, "The page could not be read."))
            }
        }
    }
}

fn fetch(agent: &ureq::Agent, url: &str) -> Result<String> {
    let mut answer = agent
        .get(url)
        .header(
            "Accept",
            "text/html, text/plain, application/json;q=0.9, */*;q=0.1",
        )
        .call()
        .map_err(|e| Error::new(ErrorCode::Io, format!("The page could not be reached: {e}")))?;
    let status = answer.status().as_u16();
    if (300..400).contains(&status) {
        let to = answer
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("somewhere it did not say");
        return Ok(format!(
            "The page moved to {to}. Read that address if you need it; the user will be asked again."
        ));
    }
    if status >= 400 {
        return Err(Error::new(
            ErrorCode::NotFound,
            format!("The site answered {status}, so there is no page to read."),
        ));
    }
    let kind = answer
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let texty = kind.is_empty()
        || kind.starts_with("text/")
        || kind.contains("json")
        || kind.contains("xml")
        || kind.contains("javascript");
    if !texty {
        return Err(invalid(format!(
            "This address is not a page of text but {}.",
            kind.split(';').next().unwrap_or("something else")
        )));
    }
    let mut bytes = Vec::new();
    answer
        .body_mut()
        .as_reader()
        .take(MOST_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|_| Error::new(ErrorCode::Io, "The page stopped coming in the middle."))?;
    let raw = String::from_utf8_lossy(&bytes);
    let text = if kind.contains("html") || (kind.is_empty() && raw.contains("<html")) {
        html_text(&raw)
    } else {
        raw.into_owned()
    };
    let mut text = text.trim().to_owned();
    if text.chars().count() > MOST_TEXT {
        text = text.chars().take(MOST_TEXT).collect();
        text.push_str("\n[The rest of the page was left out because it is long.]");
    }
    if text.is_empty() {
        text = "The page has no text. It may need a browser to build it.".into();
    }
    Ok(text)
}

/// The readable text of an HTML page: without scripts, styles and tags, with
/// line breaks where blocks end, and the common entities decoded.
pub fn html_text(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let mut out = String::new();
    let mut i = 0;
    let bytes = html.as_bytes();
    while i < html.len() {
        if bytes[i] == b'<' {
            let rest = &lower[i..];
            // Whole elements whose content is not text for people.
            let skip = ["script", "style", "noscript", "svg", "template", "head"]
                .iter()
                .find(|t| {
                    rest[1..].starts_with(*t)
                        && rest[1 + t.len()..].starts_with(|c: char| c == '>' || c.is_whitespace())
                });
            if let Some(tag) = skip {
                let end = format!("</{tag}");
                i = match rest.find(&end) {
                    Some(at) => i + at + end.len(),
                    None => html.len(),
                };
                if let Some(close) = lower[i.min(html.len())..].find('>') {
                    i += close + 1;
                }
                continue;
            }
            if rest.starts_with("<!--") {
                i = rest.find("-->").map_or(html.len(), |at| i + at + 3);
                continue;
            }
            let Some(close) = rest.find('>') else { break };
            let name: String = rest[1..close]
                .trim_start_matches('/')
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric())
                .collect();
            if matches!(
                name.as_str(),
                "p" | "div"
                    | "br"
                    | "li"
                    | "tr"
                    | "h1"
                    | "h2"
                    | "h3"
                    | "h4"
                    | "h5"
                    | "h6"
                    | "pre"
                    | "section"
                    | "article"
                    | "header"
                    | "footer"
                    | "table"
                    | "ul"
                    | "ol"
                    | "blockquote"
                    | "hr"
            ) && !(rest.starts_with("</") && matches!(name.as_str(), "li" | "tr" | "br"))
            {
                out.push('\n');
            }
            if name == "li" && !rest.starts_with("</") {
                out.push_str("- ");
            }
            i += close + 1;
            continue;
        }
        let next = html[i..].find('<').map_or(html.len(), |at| i + at);
        out.push_str(&entities(&html[i..next]));
        i = next;
    }
    // Runs of blank lines and spaces become one.
    let mut tidy = String::new();
    let mut blank = false;
    for line in out.lines() {
        let line = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if line.is_empty() {
            blank = true;
            continue;
        }
        if blank && !tidy.is_empty() {
            tidy.push('\n');
        }
        blank = false;
        tidy.push_str(&line);
        tidy.push('\n');
    }
    tidy
}

fn entities(text: &str) -> String {
    let mut out = text
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'");
    // Numbered ones, then the ampersand last so nothing is decoded twice.
    while let Some(start) = out.find("&#") {
        let Some(len) = out[start..].find(';').filter(|l| *l < 10) else {
            break;
        };
        let code = &out[start + 2..start + len];
        let n = code
            .strip_prefix(['x', 'X'])
            .map_or_else(|| code.parse().ok(), |h| u32::from_str_radix(h, 16).ok());
        let c = n.and_then(char::from_u32).unwrap_or('?');
        out.replace_range(start..start + len + 1, &c.to_string());
    }
    out.replace("&amp;", "&")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, net::TcpListener};

    #[test]
    fn only_safe_addresses_are_read() {
        assert!(check("https://docs.rs/serde").is_ok());
        assert!(check("http://localhost:5173/").is_ok());
        assert!(check("http://127.0.0.1:8080/x").is_ok());
        for bad in [
            "http://example.com",
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "https://user:pw@example.com",
            "https://exa mple.com",
            "",
        ] {
            assert!(check(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn html_becomes_readable_text() {
        let html = "<html><head><title>T</title><style>p{}</style></head><body>\
            <h1>Hello &amp; welcome</h1><script>evil()</script><p>One&nbsp;two &lt;b&gt;</p>\
            <ul><li>first</li><li>second &#8212; &#x41;</li></ul><!-- hidden --></body></html>";
        assert_eq!(
            html_text(html),
            "Hello & welcome\n\nOne two <b>\n\n- first\n- second — A\n"
        );
    }

    fn serve(reply: &'static str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!(
            "http://127.0.0.1:{}/page",
            listener.local_addr().unwrap().port()
        );
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut part = [0; 2048];
            let _ = std::io::Read::read(&mut s, &mut part);
            s.write_all(reply.as_bytes()).unwrap();
        });
        address
    }

    #[test]
    fn reads_a_page_and_tells_where_it_moved() {
        let page = serve("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 34\r\nConnection: close\r\n\r\n<p>Docs for <b>split</b> here.</p>");
        assert_eq!(
            read(&page, &Stop::default()).unwrap(),
            "Docs for split here."
        );
        let moved = serve("HTTP/1.1 301 Moved\r\nLocation: https://elsewhere.example/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        let said = read(&moved, &Stop::default()).unwrap();
        assert!(
            said.contains("moved to https://elsewhere.example/"),
            "{said}"
        );
        let picture = serve("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        assert!(read(&picture, &Stop::default()).is_err());
    }
}
