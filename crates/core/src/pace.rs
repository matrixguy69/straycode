//! Keeps to the limits per minute that services publish, so the app waits a
//! little itself instead of being turned away. The limits come from
//! `config/providers.json`, with their date and source; nothing is guessed.
//!
//! Requests are counted for the whole app, so two tasks at once share a limit.
//! A service that turns a request away anyway still says "too many requests",
//! and the agent handles that as before.

use crate::agent::provider::Stop;
use std::{
    collections::{HashMap, VecDeque},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

const WINDOW: Duration = Duration::from_secs(60);

fn sent() -> &'static Mutex<HashMap<String, VecDeque<Instant>>> {
    static SENT: OnceLock<Mutex<HashMap<String, VecDeque<Instant>>>> = OnceLock::new();
    SENT.get_or_init(Mutex::default)
}

/// Requests a minute a service allows for this model, if it publishes a limit.
pub fn limit(service: &str, free: bool) -> Option<u32> {
    crate::providers::known()
        .iter()
        .find(|k| k.id == service)
        .filter(|k| free || !k.per_minute_free_only)
        .and_then(|k| k.per_minute)
        .map(|n| n.min(lower(service)))
        .filter(|n| *n > 0)
}

/// End-to-end tests set a lower limit for one service, as `cloudflare=2`, so
/// they need not send hundreds of requests. It can only lower a published
/// limit, never raise one or add one.
fn lower(service: &str) -> u32 {
    std::env::var("PATCHBAY_TEST_PER_MINUTE")
        .ok()
        .and_then(|v| {
            let (id, n) = v.split_once('=')?;
            (id == service).then(|| n.parse().ok()).flatten()
        })
        .unwrap_or(u32::MAX)
}

/// How long until one more request fits into `most` a minute.
fn until(times: &mut VecDeque<Instant>, most: u32, now: Instant) -> Duration {
    while times
        .front()
        .is_some_and(|t| now.duration_since(*t) >= WINDOW)
    {
        times.pop_front();
    }
    if times.len() < most as usize {
        return Duration::ZERO;
    }
    let oldest = times[times.len() - most as usize];
    WINDOW.saturating_sub(now.duration_since(oldest))
}

/// How long a request to this service would have to wait now.
pub fn wait(service: &str, most: u32) -> Duration {
    let mut all = sent().lock().unwrap_or_else(|e| e.into_inner());
    let times = all.entry(service.to_owned()).or_default();
    until(times, most, Instant::now())
}

/// Waits until one more request fits, then counts it. `tell` hears once how
/// long the wait is, if there is one. False if Stop came first.
pub fn take(service: &str, most: u32, stop: &Stop, mut tell: impl FnMut(Duration)) -> bool {
    let mut told = false;
    loop {
        if stop.is_set() {
            return false;
        }
        let left = {
            let mut all = sent().lock().unwrap_or_else(|e| e.into_inner());
            let times = all.entry(service.to_owned()).or_default();
            let now = Instant::now();
            let left = until(times, most, now);
            if left.is_zero() {
                times.push_back(now);
                return true;
            }
            left
        };
        if !told {
            told = true;
            tell(left);
        }
        std::thread::sleep(left.min(Duration::from_millis(50)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_waits_only_when_the_minute_is_full() {
        let start = Instant::now();
        let mut times = VecDeque::new();
        assert_eq!(until(&mut times, 2, start), Duration::ZERO);
        times.push_back(start);
        times.push_back(start + Duration::from_secs(10));
        let later = start + Duration::from_secs(20);
        assert_eq!(until(&mut times, 2, later), Duration::from_secs(40));
        assert_eq!(until(&mut times, 3, later), Duration::ZERO);
        // A minute after the first one, there is room again.
        let after = start + Duration::from_secs(61);
        assert_eq!(until(&mut times, 2, after), Duration::ZERO);
        assert_eq!(times.len(), 1);
    }

    #[test]
    fn requests_are_counted_and_stop_ends_a_wait() {
        let service = "test-pace-count";
        let stop = Stop::default();
        let mut heard = Vec::new();
        assert!(take(service, 2, &stop, |d| heard.push(d)));
        assert!(take(service, 2, &stop, |d| heard.push(d)));
        assert!(heard.is_empty());
        assert!(wait(service, 2) > Duration::from_secs(55));
        assert_eq!(wait(service, 3), Duration::ZERO);
        let stopped = Stop::default();
        stopped.stop();
        assert!(!take(service, 2, &stopped, |d| heard.push(d)));
        let full = Stop::default();
        let began = Instant::now();
        std::thread::scope(|s| {
            s.spawn(|| {
                std::thread::sleep(Duration::from_millis(200));
                full.stop();
            });
            assert!(!take(service, 2, &full, |d| heard.push(d)));
        });
        assert!(began.elapsed() < Duration::from_secs(5));
        assert_eq!(heard.len(), 1, "the wait is told once");
    }

    #[test]
    fn published_limits_are_read_from_the_facts() {
        assert_eq!(limit("openrouter", true), Some(20));
        assert_eq!(limit("openrouter", false), None);
        assert_eq!(limit("cloudflare", false), Some(300));
        assert_eq!(limit("ollama", true), None);
        assert_eq!(limit("my-own", true), None);
    }
}
