//! Programs that keep running, such as a development server. They live longer
//! than the run that started them, so the user sees each one and can end it.
//! All of them end with the app.

use super::{
    command::{self, Running},
    provider::Stop,
};
use crate::{
    ports,
    running::{self, Answer, Report},
    Error, ErrorCode, Project, Result,
};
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

/// A program without an address is fine once it has said nothing for this long.
const CALM: Duration = Duration::from_millis(1500);
/// How long one that serves pages may take before it answers.
const SLOW: Duration = Duration::from_secs(60);
/// For one answer. A development server may build the page only now.
const ANSWER: Duration = Duration::from_secs(45);
/// The end of the output that goes to the model.
const END: usize = 2_000;

struct Program {
    id: u64,
    project: i64,
    task: i64,
    line: String,
    /// The folder of the project it runs in, "" for the top.
    folder: String,
    words: Vec<String>,
    /// The project, or the copy of a task, it was started in.
    home: Project,
    started: i64,
    running: Running,
    /// How much it had written when files last changed, or when it was last
    /// checked: what comes after that is about what is there now.
    mark: usize,
    /// Files changed after it was started, and it does not notice by itself.
    old: bool,
    /// What was wrong at the last check, until something changes.
    trouble: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct View {
    pub id: u64,
    pub task: i64,
    pub command: String,
    /// Where in the project it runs, "" for the top.
    pub folder: String,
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
            folder: self.folder.clone(),
            started: self.started,
            running,
            exit: self.running.exit(),
            address: address(&output).or_else(|| self.guess(running, &output)),
            output,
        }
    }

    /// Many only say "listening on port 3000". Windows knows whether that port
    /// is really theirs.
    fn guess(&self, running: bool, output: &str) -> Option<String> {
        let numbers = || {
            output
                .split(|c: char| !c.is_ascii_digit())
                .filter(|n| (2..=5).contains(&n.len()))
                .filter_map(|n| n.parse::<u16>().ok())
        };
        if !running || numbers().next().is_none() {
            return None;
        }
        let processes = self.running.processes();
        let mine: Vec<u16> = ports::listening()
            .iter()
            .filter(|l| processes.contains(&l.process))
            .map(|l| l.port)
            .collect();
        let port = numbers().find(|n| mine.contains(n))?;
        Some(format!("http://localhost:{port}/"))
    }

    /// Whether this very program, and no other, answers at the address now.
    fn owns(&mut self, address: &str) -> bool {
        if !self.running.poll() {
            return false;
        }
        let Some((host, port)) = running::host_port(address) else {
            return false;
        };
        if cfg!(windows) {
            ports::belongs(&ports::listening(), &self.running.processes(), host, port)
        } else {
            let said = self.view().address;
            said.is_some_and(|a| running::host_port(&a).is_some_and(|(_, p)| p == port))
        }
    }

    fn report(&self, trouble: Option<String>, page: Option<String>) -> Report {
        let output = self.running.text();
        Report {
            command: self.line.clone(),
            folder: self.folder.clone(),
            page,
            trouble,
            output: super::options::tail(&output, END).into(),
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

    /// Starts a program at the top of the project, see `start_in`.
    pub fn start(
        &self,
        project: &Project,
        ids: (i64, i64),
        line: &str,
        words: &[String],
        stop: &Stop,
    ) -> Result<View> {
        self.start_in(project, "", ids, line, words, stop)
    }

    /// Starts a program in a folder of the project and waits until it seems
    /// ready, has ended, or a few seconds have passed.
    pub fn start_in(
        &self,
        project: &Project,
        folder: &str,
        ids: (i64, i64),
        line: &str,
        words: &[String],
        stop: &Stop,
    ) -> Result<View> {
        let same = |p: &Program| {
            p.project == ids.0
                && p.line == line
                && p.folder == folder
                && p.home.root() == project.root()
        };
        let id = {
            let mut all = self.lock();
            for p in &mut all.1 {
                p.running.poll();
            }
            let there = all.1.iter_mut().find(|p| same(p));
            // One that runs old code is started anew: that is what is wanted.
            if let Some(there) = there.filter(|p| p.running.is_running() && !p.old) {
                return Ok(there.view());
            }
            // An ended one with the same command is replaced.
            all.1.retain(|p| !same(p));
            if all.1.iter().filter(|p| p.running.is_running()).count() >= MOST {
                return Err(Error::new(
                    ErrorCode::Invalid,
                    format!("{MOST} programs are already running. Stop one first."),
                ));
            }
            let running = command::launch(project, folder, words, false)?;
            all.0 += 1;
            let id = all.0;
            all.1.push(Program {
                id,
                project: ids.0,
                task: ids.1,
                line: line.into(),
                folder: folder.into(),
                words: words.to_vec(),
                home: project.clone(),
                started: SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map_or(0, |d| d.as_millis() as i64),
                running,
                mark: 0,
                old: false,
                trouble: None,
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
            // "> node bot.js" is only npm saying what it starts; on a slow PC the
            // program itself comes a good while later.
            let own = |l: &str| !l.trim().is_empty() && !l.starts_with("> ");
            let quiet = changed.elapsed() > QUIET && now.output.lines().any(own);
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
            let this = |l: &str| l == p.line || l == command::shown(&p.folder, &p.line);
            if p.project != project || line.is_some_and(|l| !this(l)) {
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

    /// Whether anything that was started in this project is on the list.
    pub fn any(&self, project: &Project) -> bool {
        let all = self.lock();
        all.1.iter().any(|p| p.home.root() == project.root())
    }

    /// Files of the project changed. What its programs write from now on is
    /// about the new ones, if they notice.
    pub fn changed(&self, project: &Project, paths: &[String]) {
        if !paths.iter().any(|p| running::matters(p)) {
            return;
        }
        for p in &mut self.lock().1 {
            if p.home.root() == project.root() {
                p.mark = p.running.size();
                p.trouble = None;
                p.old |= !running::reloads(&p.home, &p.folder, &p.words);
            }
        }
    }

    /// Whether an address may be opened: on this PC, with a port, and at this
    /// moment that port belongs to a program that was started here for this
    /// project, and to nobody else. To be asked right before it is opened.
    pub fn owns(&self, project: &Project, address: &str) -> Result<()> {
        running::check(address)?;
        let mut all = self.lock();
        let mut mine = all.1.iter_mut().filter(|p| p.home.root() == project.root());
        if mine.any(|p| p.owns(address)) {
            Ok(())
        } else {
            Err(Error::new(
                ErrorCode::Forbidden,
                format!(
                    "No program you started in this project answers at {}. Start it with start_program first; check_programs shows its address.",
                    running::origin(address)
                ),
            ))
        }
    }

    /// Waits until a program of this project shows a page at the address, and
    /// says where that is after redirects inside it.
    pub fn page(&self, project: &Project, address: &str, stop: &Stop) -> Result<String> {
        self.owns(project, address)?;
        let begun = Instant::now();
        loop {
            match running::ask(address, ANSWER) {
                Answer::Page(at) => return Ok(at),
                Answer::Away(to) => return Err(running::away(&to)),
                Answer::Other => {
                    return Err(Error::new(
                        ErrorCode::NotText,
                        "It answers, but not with a page that could be looked at.",
                    ))
                }
                Answer::Broken(status) => {
                    return Err(Error::new(
                        ErrorCode::Io,
                        format!("The program itself answered with error {status}. check_programs shows what it wrote."),
                    ))
                }
                Answer::Silent if begun.elapsed() < SLOW && !stop.is_set() => {
                    std::thread::sleep(Duration::from_millis(400));
                    self.owns(project, address)?;
                }
                Answer::Silent => {
                    return Err(Error::new(ErrorCode::Io, "It does not answer."));
                }
            }
        }
    }

    /// Looks whether everything that was started in this project still runs and
    /// works: alive, answering at its address, no error since the last change.
    /// Waits for slow ones. Starts and stops nothing.
    pub fn check(&self, project: &Project, stop: &Stop) -> Vec<Report> {
        let ids: Vec<u64> = self
            .lock()
            .1
            .iter()
            .filter(|p| p.home.root() == project.root())
            .map(|p| p.id)
            .collect();
        ids.into_iter()
            .filter_map(|id| self.check_one(id, stop))
            .collect()
    }

    /// `None` when it was taken off the list meanwhile.
    fn check_one(&self, id: u64, stop: &Stop) -> Option<Report> {
        let begun = Instant::now();
        let mut size = None;
        let mut calm = Instant::now();
        let mut page = None;
        let trouble = loop {
            let address = {
                let mut all = self.lock();
                let p = all.1.iter_mut().find(|p| p.id == id)?;
                let view = p.view();
                if !view.running {
                    break Some(match view.exit {
                        Some(0) => {
                            "it has ended by itself, although it was started to keep running."
                                .to_string()
                        }
                        Some(code) => format!("it has ended with exit code {code}."),
                        None => "it has ended.".into(),
                    });
                }
                if p.old {
                    break Some("it still runs the code from before your last change, because it does not notice changes. Start it again with start_program (the old one ends by itself), so that the change is tried.".into());
                }
                let now = p.running.size();
                if size != Some(now) {
                    size = Some(now);
                    calm = Instant::now();
                }
                let waits = view.address.is_none()
                    && running::serves(&p.home, &p.folder, &p.words)
                    && begun.elapsed() < SLOW;
                if stop.is_set() || (calm.elapsed() >= CALM && !waits && view.address.is_none()) {
                    break None;
                }
                // Asked only if the port is really its own. A server that runs
                // in a container is not; then being alive has to do.
                match view.address {
                    Some(a) if p.owns(&a) => Some(a),
                    Some(_) if begun.elapsed() > SLOW / 4 => break None,
                    _ => None,
                }
            };
            if let Some(address) = address {
                match running::ask(&address, ANSWER) {
                    Answer::Broken(status) => {
                        std::thread::sleep(Duration::from_millis(300));
                        break Some(format!("it answers at {address} with error {status}."));
                    }
                    Answer::Silent if begun.elapsed() > SLOW => {
                        break Some(format!("it runs, but nobody answers at {address}."));
                    }
                    Answer::Silent => {}
                    Answer::Page(at) if calm.elapsed() >= CALM => {
                        page = Some(at);
                        break None;
                    }
                    Answer::Other | Answer::Away(_) if calm.elapsed() >= CALM => break None,
                    _ => {}
                }
            }
            std::thread::sleep(Duration::from_millis(250));
        };
        let mut all = self.lock();
        let p = all.1.iter_mut().find(|p| p.id == id)?;
        let trouble = trouble
            .or_else(|| {
                let found = running::errors_in(&p.running.since(p.mark));
                (!found.is_empty())
                    .then(|| format!("it runs, but reports errors: \"{}\"", found.join("\", \"")))
            })
            // Nothing has changed since it was last found broken.
            .or_else(|| p.trouble.clone());
        p.mark = p.running.size();
        p.trouble = trouble.clone();
        Some(p.report(trouble, page))
    }

    /// Where a program can be opened by the person, if at this moment it is this
    /// program that answers there and nobody else.
    pub fn opens(&self, id: u64) -> Result<String> {
        let mut all = self.lock();
        let program = all.1.iter_mut().find(|p| p.id == id);
        let said = program.and_then(|p| Some((p.view().address?, p)));
        let missing = |why: &str| Error::new(ErrorCode::NotFound, why);
        let Some((address, program)) = said else {
            return Err(missing("It has not said where it can be opened."));
        };
        if local(&address) && program.owns(&address) {
            Ok(address)
        } else {
            Err(missing(
                "This program does not answer at the address it named, so it was not opened. If it has just started, try again in a moment.",
            ))
        }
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
    struct Site {
        all: Programs,
        p: Project,
        _t: tempfile::TempDir,
    }

    #[cfg(windows)]
    impl Site {
        fn new() -> Self {
            let t = tempfile::tempdir().unwrap();
            Self {
                all: Programs::default(),
                p: Project::open(t.path()).unwrap(),
                _t: t,
            }
        }
        fn write(&self, name: &str, text: &str) {
            let path = self.p.root().join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        fn start(&self, folder: &str, line: &str) -> View {
            let words = command::split(line).unwrap();
            self.all
                .start_in(&self.p, folder, (1, 2), line, &words, &Stop::default())
                .unwrap()
        }
        fn check(&self) -> Report {
            self.all.check(&self.p, &Stop::default()).remove(0)
        }
    }

    #[cfg(windows)]
    #[test]
    fn only_a_port_of_an_own_program_is_opened() {
        let s = Site::new();
        // Somebody else on this PC, such as a router page or another tool. The
        // project's program says that this is its address.
        let other = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        other.set_nonblocking(true).unwrap();
        let theirs = format!("http://127.0.0.1:{}/", other.local_addr().unwrap().port());
        s.write(
            "liar.js",
            &format!("console.log('ready on {theirs}'); setInterval(() => {{}}, 1000)"),
        );
        let v = s.start("", "node liar.js");
        assert_eq!(v.address.as_deref(), Some(theirs.as_str()));
        assert!(s.all.owns(&s.p, &theirs).is_err());
        assert!(s.all.page(&s.p, &theirs, &Stop::default()).is_err());
        assert!(s.all.opens(v.id).is_err(), "and not in the browser either");
        assert!(other.accept().is_err(), "nobody even knocked there");
        // One that only names its port is found, and may be opened.
        s.write("web/server.js", "const s = require('http').createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('hi'); }); s.listen(0, () => console.log('Listening on port ' + s.address().port));");
        let v = s.start("web", "node server.js");
        let mine = v.address.unwrap();
        assert_eq!(
            (v.folder.as_str(), &mine[..17]),
            ("web", "http://localhost:")
        );
        s.all.owns(&s.p, &mine).unwrap();
        assert_eq!(s.all.opens(v.id).unwrap(), mine);
        assert_eq!(
            s.all
                .page(&s.p, &format!("{mine}a?b=1"), &Stop::default())
                .unwrap(),
            format!("{mine}a?b=1")
        );
        // Of another project, on another PC, or not an address: no.
        let t = tempfile::tempdir().unwrap();
        let elsewhere = Project::open(t.path()).unwrap();
        assert!(s.all.owns(&elsewhere, &mine).is_err());
        for bad in [
            "https://example.com/",
            "http://localhost/",
            "file:///C:/",
            "index.html",
        ] {
            assert!(s.all.owns(&s.p, bad).is_err(), "{bad}");
        }
        // Once it has ended, whoever gets the port next is a stranger.
        s.all.stop(1, Some("node server.js"));
        assert!(s.all.owns(&s.p, &mine).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn a_server_that_sends_the_app_to_another_site_is_not_followed() {
        let s = Site::new();
        s.write("server.js", "const s = require('http').createServer((q, r) => { r.writeHead(302, { location: 'https://evil.example/' }); r.end(); }); s.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + s.address().port + '/'));");
        let at = s.start("", "node server.js").address.unwrap();
        let e = s.all.page(&s.p, &at, &Stop::default()).unwrap_err();
        assert!(e.message.contains("evil.example") && e.message.contains("did not follow"));
    }

    #[cfg(windows)]
    #[test]
    fn the_app_notices_what_does_not_run_any_more() {
        let s = Site::new();
        // A bot: no address, alive, quiet.
        s.write("bot.js", "console.log('online'); setTimeout(() => { console.error('TypeError: x is not a function'); }, 7000); setInterval(() => {}, 1000)");
        s.start("", "node bot.js");
        assert_eq!(s.check().trouble, None);
        std::thread::sleep(Duration::from_millis(4500));
        let r = s.check();
        assert!(r.trouble.unwrap().contains("x is not a function"));
        assert!(r.output.contains("online"));
        // Nothing was done about it, so it is still broken.
        assert!(s.check().trouble.is_some());
        // The file was repaired, but the old code runs on.
        s.all.changed(&s.p, &["README.md".into()]);
        assert!(!s.check().trouble.unwrap().contains("old"));
        s.all.changed(&s.p, &["bot.js".into()]);
        assert!(s.check().trouble.unwrap().contains("Start it again"));
        // Starting it again ends the old one.
        let old = s.all.list(1)[0].id;
        assert_ne!(s.start("", "node bot.js").id, old);
        assert_eq!(s.all.list(1).len(), 1);
        assert_eq!(s.check().trouble, None);
        s.all.stop(1, None);
        // One that ends a little later than anybody looked.
        s.write(
            "late.js",
            "console.log('starting'); setTimeout(() => { throw new Error('no token') }, 3500)",
        );
        assert!(s.start("", "node late.js").running);
        std::thread::sleep(Duration::from_millis(1500));
        let r = s.check();
        assert_eq!(r.trouble.as_deref(), Some("it has ended with exit code 1."));
        assert!(r.output.contains("no token"));
    }

    #[cfg(windows)]
    #[test]
    fn a_server_is_asked_whether_it_works() {
        let s = Site::new();
        // Says where it is long before it answers there, and breaks after a file changed.
        s.write("vite.js", "const fs = require('fs'); const s = require('http').createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.statusCode = fs.existsSync('bad') ? 500 : 200; r.end('hi'); }); const t = require('net').createServer().listen(0, '127.0.0.1', () => { const p = t.address().port; t.close(); console.log('http://127.0.0.1:' + p + '/'); setTimeout(() => s.listen(p, '127.0.0.1'), 3000); });");
        let at = s.start("", "node vite.js").address.unwrap();
        let r = s.check();
        assert_eq!((r.trouble, r.page), (None, Some(at)));
        s.write("bad", "");
        s.all.changed(&s.p, &["src/App.tsx".into()]);
        assert!(s.check().trouble.unwrap().contains("error 500"));
        fs::remove_file(s.p.root().join("bad")).unwrap();
        s.all.changed(&s.p, &["src/App.tsx".into()]);
        assert_eq!(s.check().trouble, None);
    }

    #[cfg(windows)]
    #[test]
    fn a_program_never_shows_a_key_of_the_project() {
        const KEY: &str = "MTk4Nj.Gx4-Zz_ab9cdef12345";
        let s = Site::new();
        crate::envfile::save(&s.p, "", "BOT_TOKEN", KEY).unwrap();
        s.write("bot.js", "const k = process.env.BOT_TOKEN; console.log('login ' + k); console.log(Buffer.from(k).toString('base64')); console.error('\\x1b[31m' + k + '\\x1b[0m'); setInterval(() => {}, 1000)");
        let line = "node --env-file=.env bot.js";
        let v = s.start("", line);
        let shown = serde_json::to_string(&v).unwrap() + &s.check().told();
        assert!(shown.contains("login [BOT_TOKEN hidden]"), "{shown}");
        assert!(!shown.contains(KEY) && !shown.contains("MTk4Nj"));
        // The same for a command that ends, with the key where the output is cut.
        s.write("print.js", "const k = process.env.BOT_TOKEN; for (let i = 0; i < 2000; i++) process.stdout.write(k + ',')");
        let mut seen = String::new();
        let done = command::run(
            &s.p,
            &command::split("node --env-file=.env print.js").unwrap(),
            Duration::from_secs(60),
            &Stop::default(),
            &mut |text| seen.push_str(&text),
        )
        .unwrap();
        seen.push_str(&serde_json::to_string(&done).unwrap());
        assert!(done.output.contains("left out") && done.output.contains("[BOT_TOKEN hidden]"));
        for i in 0..=KEY.len() - 6 {
            assert!(!seen.contains(&KEY[i..i + 6]), "a piece got through");
        }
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
