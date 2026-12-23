//! Programs that keep running, such as a development server. They live longer
//! than the run that started them, so the user sees each one and can end it.
//! All of them end with the app.

use super::{
    command::{self, Running},
    provider::Stop,
};
use crate::{Error, ErrorCode, Project, Result};
use serde::Serialize;
use std::{
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const MOST: usize = 4;
/// How long to wait for the first signs of life.
const SETTLE: Duration = Duration::from_secs(12);
/// Silence after some output means it has finished starting.
const QUIET: Duration = Duration::from_millis(2500);

struct Program {
    id: u64,
    project: i64,
    task: i64,
    line: String,
    started: i64,
    running: Running,
}

#[derive(Debug, Clone, Serialize)]
pub struct View {
    pub id: u64,
    pub task: i64,
    pub command: String,
    /// Milliseconds since 1970.
    pub started: i64,
    pub running: bool,
    pub exit: Option<i32>,
    pub output: String,
    /// Where it can be opened on this PC, if it said so.
    pub address: Option<String>,
}

#[derive(Default)]
pub struct Programs {
    all: Mutex<(u64, Vec<Program>)>,
}

impl Program {
    fn view(&mut self) -> View {
        let running = self.running.poll();
        let output = self.running.text();
        View {
            id: self.id,
            task: self.task,
            command: self.line.clone(),
            started: self.started,
            running,
            exit: self.running.exit(),
            address: address(&output),
            output,
        }
    }
}

/// The first address on this PC in the output. Others are never offered, so a
/// project cannot get the user to open a page on the internet this way.
pub fn address(output: &str) -> Option<String> {
    let at = |start: usize| {
        let rest = &output[start..];
        let end = rest
            .find(|c: char| c.is_whitespace() || c.is_control() || "\"'<>`\\^|{}()".contains(c))
            .unwrap_or(rest.len());
        let found = rest[..end].trim_end_matches(['.', ',', ';', '!']);
        local(found).then(|| found.to_string())
    };
    output
        .match_indices("http")
        .find_map(|(start, _)| at(start))
}

/// Exactly `http(s)://localhost:PORT/...` or the same with a loopback number.
pub fn local(address: &str) -> bool {
    let Some(rest) = address
        .strip_prefix("http://")
        .or(address.strip_prefix("https://"))
    else {
        return false;
    };
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let Some((name, port)) = host.rsplit_once(':') else {
        return false;
    };
    ["localhost", "127.0.0.1", "[::1]"].contains(&name)
        && port.parse::<u16>().is_ok_and(|p| p > 0)
        && address.len() <= 300
        && path
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-._~/?#=&%+,:@".contains(c))
}

impl Programs {
    fn lock(&self) -> MutexGuard<'_, (u64, Vec<Program>)> {
        self.all.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Starts a program and waits until it seems ready, has ended, or a few
    /// seconds have passed.
    pub fn start(
        &self,
        project: &Project,
        ids: (i64, i64),
        line: &str,
        words: &[String],
        stop: &Stop,
    ) -> Result<View> {
        let id = {
            let mut all = self.lock();
            for p in &mut all.1 {
                p.running.poll();
            }
            if let Some(same) = all
                .1
                .iter_mut()
                .find(|p| p.project == ids.0 && p.line == line && p.running.is_running())
            {
                return Ok(same.view());
            }
            if all.1.iter().filter(|p| p.running.is_running()).count() >= MOST {
                return Err(Error::new(
                    ErrorCode::Invalid,
                    format!("{MOST} programs are already running. Stop one first."),
                ));
            }
            // An ended one with the same command is replaced.
            all.1.retain(|p| !(p.project == ids.0 && p.line == line));
            let running = command::launch(project, words, false)?;
            all.0 += 1;
            let id = all.0;
            all.1.push(Program {
                id,
                project: ids.0,
                task: ids.1,
                line: line.into(),
                started: SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map_or(0, |d| d.as_millis() as i64),
                running,
            });
            id
        };
        let begun = Instant::now();
        let mut size = 0;
        let mut changed = Instant::now();
        loop {
            std::thread::sleep(Duration::from_millis(80));
            let mut all = self.lock();
            let Some(p) = all.1.iter_mut().find(|p| p.id == id) else {
                return Err(Error::new(ErrorCode::NotFound, "The user ended it."));
            };
            if stop.is_set() {
                p.running.end();
                return Ok(p.view());
            }
            let now = p.view();
            if now.output.len() != size {
                size = now.output.len();
                changed = Instant::now();
            }
            let quiet = changed.elapsed() > QUIET && size > 0;
            let ready = now.address.is_some() && changed.elapsed() > Duration::from_millis(400);
            if !now.running || ready || quiet || begun.elapsed() > SETTLE {
                return Ok(now);
            }
        }
    }

    pub fn list(&self, project: i64) -> Vec<View> {
        self.lock()
            .1
            .iter_mut()
            .filter(|p| p.project == project)
            .map(Program::view)
            .collect()
    }

    /// Ends programs of a project: one by its command, or all of them. Returns
    /// the commands that were still running.
    pub fn stop(&self, project: i64, line: Option<&str>) -> Vec<String> {
        let mut ended = Vec::new();
        self.lock().1.retain_mut(|p| {
            if p.project != project || line.is_some_and(|l| l != p.line) {
                return true;
            }
            if p.running.poll() {
                ended.push(p.line.clone());
            }
            p.running.end();
            false
        });
        ended
    }

    /// Ends what a task started, because its folder goes away.
    pub fn stop_task(&self, task: i64) {
        self.lock().1.retain_mut(|p| {
            if p.task == task {
                p.running.end();
            }
            p.task != task
        });
    }

    /// Ends one program and takes it off the list.
    pub fn close(&self, id: u64) {
        self.lock().1.retain_mut(|p| {
            if p.id == id {
                p.running.end();
            }
            p.id != id
        });
    }

    pub fn address_of(&self, id: u64) -> Option<String> {
        self.lock()
            .1
            .iter_mut()
            .find(|p| p.id == id)
            .and_then(|p| p.view().address)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn only_addresses_on_this_pc_are_offered() {
        let found = |text: &str| address(text);
        assert_eq!(
            found("  Local:   http://localhost:5173/\n  Network: http://192.168.0.4:5173/")
                .as_deref(),
            Some("http://localhost:5173/")
        );
        assert_eq!(
            found("open https://evil.com or http://127.0.0.1:80.").as_deref(),
            Some("http://127.0.0.1:80")
        );
        for bad in [
            "http://localhost.evil.com:80/",
            "http://localhost:80@evil.com/",
            "http://evil.com/?http://localhost",
            "http://localhost",
            "http://localhost:99999/",
            "file:///C:/Windows",
            "http://user:pw@localhost:80/",
            "http://localhost:80/a b",
            "http://localhost:80/\"&calc",
        ] {
            assert!(!local(bad), "{bad}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_program_stays_until_it_is_stopped() {
        let t = tempfile::tempdir().unwrap();
        let p = Project::open(t.path()).unwrap();
        fs::write(
            t.path().join("server.js"),
            "const s = require('http').createServer((q, r) => r.end('hi'));
             s.listen(0, '127.0.0.1', () => console.log('ready on http://127.0.0.1:' + s.address().port + '/'));",
        )
        .unwrap();
        let all = Programs::default();
        let words = command::split("node server.js").unwrap();
        let go = || all.start(&p, (1, 2), "node server.js", &words, &Stop::default());
        let first = go().unwrap();
        assert!(first.running && first.exit.is_none());
        let address = first.address.unwrap();
        let reach = || ureq::get(&address).call().is_ok();
        assert!(reach());
        // Starting it again does not make a second one.
        assert_eq!(go().unwrap().id, first.id);
        assert!(all.list(99).is_empty());
        assert_eq!(all.stop(1, Some("something else")).len(), 0);
        assert_eq!(all.stop(1, None), ["node server.js"]);
        assert!(!reach() && all.list(1).is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn a_program_that_fails_says_so_at_once() {
        let t = tempfile::tempdir().unwrap();
        let p = Project::open(t.path()).unwrap();
        fs::write(t.path().join("bad.js"), "throw new Error('port taken')").unwrap();
        let all = Programs::default();
        let words = command::split("node bad.js").unwrap();
        let begun = Instant::now();
        let v = all
            .start(&p, (1, 2), "node bad.js", &words, &Stop::default())
            .unwrap();
        assert!(!v.running && v.exit == Some(1) && v.output.contains("port taken"));
        // Well before SETTLE, which it would wait for if it had not noticed.
        assert!(begun.elapsed() < Duration::from_secs(10));
    }
}
