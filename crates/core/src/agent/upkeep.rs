//! What a run does besides the model's own steps: it looks whether what was
//! started still runs, gets a key from the person without the model seeing it,
//! and searches the web after one yes.

use super::{record::Card, *};
use crate::{
    connectors::Offered,
    envfile::{self, Hidden, Wish},
    running::{self, Next},
    toolbox,
};
use serde_json::json;

/// Longer than this it is no search but a text.
const LONGEST_SEARCH: usize = 300;

impl Engine<'_> {
    // ------------------------------------------------- does it still run?

    /// Files changed: programs may run old code now, and have to be looked at.
    pub(super) fn files_changed(&mut self, paths: &[String]) {
        self.job.programs.changed(self.job.project, paths);
        self.tooling.due |= paths.iter().any(|p| running::matters(p));
        self.tooling.steered |= paths.iter().any(|p| policy::steers_programs(p));
    }

    /// Before the model may say that it is ready: does everything it started
    /// run, with the newest code, and answer? Like `look_at_result`,
    /// `Some(None)` sends it on.
    pub(super) fn running_check(&mut self) -> Result<Option<Option<End>>> {
        if self.run.mode == Mode::Plan
            || !self.job.options.check
            || self.job.options.commands == Commands::Never
            || !self.tooling.due
        {
            return Ok(None);
        }
        let (project, programs, control) = (self.job.project, self.job.programs, self.job.control);
        if !programs.any(project) {
            return self.nothing_started();
        }
        self.live(true, |l| {
            *l = Live {
                phase: Phase::Acting,
                output: "Checking whether it runs".into(),
                ..Live::default()
            }
        });
        let reports = programs.check(project, &control.stop);
        if control.stop.is_set() {
            return Ok(Some(Some(End(RunState::Stopped, None))));
        }
        let output: String = reports
            .iter()
            .filter(|r| r.trouble.is_some())
            .map(|r| r.output.as_str())
            .collect();
        match self.tooling.running.after(&reports) {
            Next::Fine => {
                self.tooling.due = false;
                // What it shows is looked at next, as somebody would see it.
                if let Some(page) = reports.into_iter().find_map(|r| r.page) {
                    self.tooling.page = Some(page);
                    self.unseen = true;
                }
                Ok(None)
            }
            Next::Stuck(why) => Ok(Some(Some(End(RunState::Stuck, Some(why))))),
            Next::Repair(text) => {
                let help = self.help_with(&output);
                // Told exactly what is wrong, so nothing more general follows.
                self.reminded = true;
                self.add(Body::Note {
                    title:
                        "The app checked whether it runs, and it does not, so it asked for a repair"
                            .into(),
                    text: format!("{text}{help}"),
                })?;
                Ok(Some(None))
            }
        }
    }

    /// The person wants it to run, and nothing was started. Said once.
    fn nothing_started(&mut self) -> Result<Option<Option<End>>> {
        let wants = running::wants_it_to_run(&self.wished());
        if !wants || self.refused_command || self.tooling.told_to_start {
            return Ok(None);
        }
        let Some(line) = running::start_command(self.job.project) else {
            return Ok(None);
        };
        self.tooling.told_to_start = true;
        self.add(Body::Note {
            title: "Nothing was running yet, so the app asked it to start what it made".into(),
            text: format!("You are not finished: the user wants it to run, and nothing runs. Start it now with start_program: {line}. If it cannot run yet, say in one sentence what is missing."),
        })?;
        Ok(Some(None))
    }

    // ---------------------------------------------------------------- keys

    /// Everything that goes to a model, without the keys of the project. The
    /// last door: whatever a file, a page or a message says, it stops here.
    pub(super) fn hide_keys(&self, messages: &mut [Message]) {
        if self.job.chat {
            return;
        }
        let hidden = Hidden::of(self.job.project, "");
        for m in messages {
            m.content = hidden.hide(&m.content, false, false);
        }
    }

    /// The names in a `.env`, for a model that wants to read it.
    pub(super) fn names_in(&self, path: &str) -> Result<tools::Looked> {
        let text = files::read_text(self.job.project, path)?.text;
        Ok(tools::Looked {
            summary: format!("Read the names in {path}"),
            text: format!(
                "{path}, names only. Values are never shown to you, and only the user changes them: use {}.\n{}",
                toolbox::KEY,
                envfile::without_values(&text)
            ),
        })
    }

    /// Asks the person for a key. They type it into a field of the app, which
    /// writes it into the project's `.env`. All that is learned here is whether
    /// it is there afterwards.
    pub(super) fn ask_key(&mut self, call: ToolCall) -> Result<Option<End>> {
        let text = |name: &str| call.args[name].as_str().unwrap_or("").trim().to_string();
        let folder = command::tidy_folder(&text("folder"));
        let project = self.job.project;
        let wish = Wish::new(&text("name"), &text("reason"))
            .and_then(|w| command::folder(project, &folder).map(|_| w));
        let wish = match wish {
            Ok(wish) => wish,
            Err(e) => {
                self.failed(call, "That is not a key to ask for", e.message)?;
                return Ok(None);
            }
        };
        let name = wish.name.clone();
        let file = if folder.is_empty() {
            envfile::FILE.to_string()
        } else {
            format!("{folder}/{}", envfile::FILE)
        };
        let again = call.args["replace"] == true || text("replace") == "true";
        if envfile::has(project, &folder, &name) && !again {
            let text = format!("{name} is in {file} already. Its value is never shown to you. Only if the program says that it is wrong, ask again with \"replace\": true.");
            return self.done(call, format!("{name} is there"), text);
        }
        // What the window shows is this, not whatever else the model sent.
        let call = ToolCall {
            name: call.name,
            args: json!({ "name": name, "reason": wish.why, "folder": folder, "replace": again }),
        };
        let before = envfile::saved();
        let mut step = blank(call, format!("Ask for {name}"));
        step.question = Some(Question::new(wish.why, false));
        let at = match self.ask_user(step)? {
            Ok((at, _)) => at,
            Err(end) => {
                // The last step is the refused one.
                let at = self.steps.len() - 1;
                self.tool(at, |t| {
                    t.result.push_str(&format!(" {name} is not there. Do not ask again. Finish everything that works without it, and tell the user in one sentence where to get it and that it belongs into {file}."));
                })?;
                return Ok(end);
            }
        };
        // Only the file counts, not the yes.
        let good = envfile::has(project, &folder, &name) && (!again || envfile::saved() > before);
        self.tool(at, |t| {
            if good {
                t.state = ToolState::Done;
                t.title = format!("{name} is there");
                t.result = format!("{name} is in {file} now, and Git leaves that file alone. You never see its value. The program reads it from there, for example with node --env-file=.env or python-dotenv. Start what needs it now.");
            } else {
                t.state = ToolState::Failed;
                t.result = format!("{name} is still not in {file}. Go on without it.");
            }
        })?;
        if good {
            self.files_changed(&[file]);
            self.repeats.clear();
        }
        self.mistakes = 0;
        Ok(None)
    }

    /// Keys are changed by the person only. A change by the model would also
    /// keep a copy of them, for undo.
    pub(super) fn keeps_keys(&self, files: &[FileChange]) -> Option<String> {
        let project = self.job.project;
        let holds = |bytes: &[u8]| envfile::holds_key(bytes);
        let file = files.iter().find(|f| {
            // What the change is based on may be older than the file.
            let now = || {
                let place = project.resolve(&f.path).ok()?;
                std::fs::read(&*place).ok()
            };
            envfile::is_env(&f.path)
                && (f.before.as_deref().is_some_and(holds) || now().is_some_and(|b| holds(&b)))
        })?;
        Some(format!(
            "{} holds keys, so only the user changes it. Nothing was done. For a key use {}. Settings that are no secret belong into the code.",
            file.path,
            toolbox::KEY
        ))
    }

    /// The name of a key that is about to leave with a tool's input.
    pub(super) fn key_in(&self, args: &serde_json::Value) -> Option<String> {
        if self.job.chat {
            return None;
        }
        let hidden = Hidden::of(self.job.project, "");
        hidden
            .inside(args.to_string().as_bytes())
            .into_iter()
            .next()
    }

    // -------------------------------------------------------------- search

    /// Offers searching where it can help: always after the yes, and before it
    /// only for something that may be newer than the model.
    pub(super) fn offer_search(&mut self) {
        self.specs.retain(|s| s.name != toolbox::SEARCH_WEB);
        let Some(reach) = self.job.reach.filter(|_| self.kind != Kind::Chat) else {
            return;
        };
        if self.run.mode == Mode::Plan || self.search_tool().is_some() || self.search_refused() {
            return;
        }
        let wish = self.wished();
        let wanted =
            self.tooling.search || toolbox::needs_the_newest(&wish, self.kind == Kind::Work);
        let known = (reach.known)(&toolbox::SEARCH);
        let room = self.run.context >= tools::LITTLE_ROOM;
        let free = known.added && known.agreed && room && !tooling::is_small(&wish);
        if !known.shut && (wanted || free) {
            self.specs.push(toolbox::search_spec());
        }
    }

    fn search_tool(&self) -> Option<Offered> {
        self.tooling.offered.iter().find(|o| is_search(o)).cloned()
    }

    /// A no counts for the whole task.
    fn search_refused(&self) -> bool {
        self.steps.iter().any(|s| {
            matches!(&s.body, Body::Tool(t)
                if t.state == ToolState::Refused && matches!(t.card, Some(Card::Search { .. })))
        })
    }

    /// Searches the web. The first time ever a card asks, and until there is a
    /// yes nothing is connected and nothing is sent.
    pub(super) fn search_web(&mut self, call: ToolCall) -> Result<Option<End>> {
        let link = &toolbox::SEARCH;
        let Some(reach) = self.job.reach else {
            return Ok(None);
        };
        let query = call.args["query"].as_str().unwrap_or("");
        let query = query.split_whitespace().collect::<Vec<_>>().join(" ");
        let query = options::clip(&query, LONGEST_SEARCH).to_string();
        if query.is_empty() {
            self.failed(
                call,
                "There was nothing to search for",
                "Give a short query.".into(),
            )?;
            return Ok(None);
        }
        let known = (reach.known)(link);
        if known.shut || self.search_refused() {
            let why = if known.shut {
                "The user keeps everything on this PC"
            } else {
                "The user said no to searching"
            };
            let why = format!("{why}, so nothing is searched. Go on with what you know, and say that it may be out of date.");
            self.failed(call, "The web is not searched", why)?;
            return Ok(None);
        }
        if self.search_tool().is_none() {
            match self.join_search(call, &query)? {
                Ok(()) => {}
                Err(end) => return Ok(end),
            }
        }
        let Some(tool) = self.search_tool() else {
            return Ok(None);
        };
        let args = json!({ "query": query });
        let call = ToolCall {
            name: tool.spec.name.to_string(),
            args: args.clone(),
        };
        self.connector(call, &tool, args)
    }

    /// Asks once, then connects. `Err` holds how to go on without it.
    fn join_search(
        &mut self,
        call: ToolCall,
        query: &str,
    ) -> Result<std::result::Result<(), Option<End>>> {
        let link = &toolbox::SEARCH;
        let Some(reach) = self.job.reach else {
            return Ok(Err(None));
        };
        let mut step = blank(call, format!("Search the web with {}", link.name));
        step.card = Some(Card::Search {
            name: link.name.into(),
            may: link.may.into(),
            query: query.into(),
            command: link.command.into(),
        });
        let known = (reach.known)(link);
        let at = if known.added && known.agreed {
            step.state = ToolState::Running;
            step.decision = Some(Decision::Before);
            self.add(Body::Tool(Box::new(step)))?
        } else {
            let why = match policy::connect(self.run.mode, link) {
                Verdict::Ask { .. } => link.may,
                _ => return Ok(Err(None)),
            };
            step.question = Some(Question::new(why, false));
            match self.ask_user(step)? {
                Ok((at, _)) => at,
                Err(end) => {
                    self.offer_search();
                    return Ok(Err(end));
                }
            }
        };
        // The confirmation on the card is saved by the window's own command. A
        // yes without it is none.
        if !(reach.known)(link).agreed {
            self.tool(at, |t| {
                t.state = ToolState::Failed;
                t.result = "The user did not confirm what is needed for searching, so nothing was searched. Go on without it.".into();
            })?;
            return Ok(Err(None));
        }
        let control = self.job.control;
        let got = (reach.connect)(link, &control.stop, &mut |why| {
            self.live(true, |l| l.output = why.into());
        });
        match got {
            Ok(new) => {
                let mut all = (*self.tooling.offered).clone();
                all.extend(new);
                self.tooling.offered = std::sync::Arc::new(all);
                self.set_kind(self.kind);
                self.tool(at, |t| {
                    t.state = ToolState::Done;
                    t.title = format!("{} is connected", link.name);
                    t.result = "Connected. The app searches now.".into();
                })?;
                Ok(Ok(()))
            }
            Err(e) => {
                self.tool(at, |t| {
                    t.state = ToolState::Failed;
                    t.result = format!("Searching does not work right now: {} Go on with what you know, and say that it may be out of date.", e.message);
                })?;
                let stopped = control.stop.is_set();
                Ok(Err(stopped.then_some(End(RunState::Stopped, None))))
            }
        }
    }

    /// Whether the one yes to searching covers this use: a short plain search,
    /// or reading a page that an earlier search brought up. Any other address
    /// could carry something away, so it asks.
    pub(super) fn searches_freely(&self, offered: &Offered, args: &serde_json::Value) -> bool {
        let link = &toolbox::SEARCH;
        let agreed = self.job.reach.is_some_and(|r| {
            let known = (r.known)(link);
            known.agreed && !known.shut
        });
        let (true, true, Some(args)) = (offered.command == link.command, agreed, args.as_object())
        else {
            return false;
        };
        let small = |v: &serde_json::Value| v.is_number() || v.is_boolean();
        if is_search(offered) {
            return args.iter().all(|(key, v)| match v.as_str() {
                Some(text) => {
                    key == "query"
                        && text.len() <= LONGEST_SEARCH
                        && !text.chars().any(char::is_control)
                }
                None => small(v),
            });
        }
        if offered.tool != toolbox::FETCH {
            return false;
        }
        let found = |url: &str| url.starts_with("https://") && self.was_found(url);
        args.values().all(|v| match v {
            serde_json::Value::String(url) => found(url),
            serde_json::Value::Array(all) => {
                all.len() <= 5 && all.iter().all(|u| u.as_str().is_some_and(found))
            }
            v => small(v),
        })
    }

    /// Whether a search in this task brought up exactly this address, and not
    /// only said again what the model had put into a search itself.
    fn was_found(&self, url: &str) -> bool {
        let bare = |text: &str| -> String {
            let text = text.to_lowercase();
            let text = text.replace("https:", "").replace("www.", "");
            text.chars().filter(|c| c.is_alphanumeric()).collect()
        };
        let searches = || {
            self.steps.iter().filter_map(|s| match &s.body {
                Body::Tool(t) => {
                    let mut all = self.tooling.offered.iter();
                    let one = all.any(|o| is_search(o) && *o.spec.name == *t.call.name);
                    one.then_some(t)
                }
                _ => None,
            })
        };
        let wanted = bare(url);
        if searches().any(|t| bare(t.call.args["query"].as_str().unwrap_or("")).contains(&wanted)) {
            return false;
        }
        searches().any(|t| {
            t.state == ToolState::Done
                && t.result
                    .split(|c: char| c.is_whitespace() || "\"'<>()[],".contains(c))
                    .any(|word| word == url)
        })
    }
}

fn is_search(o: &Offered) -> bool {
    let link = &toolbox::SEARCH;
    o.command == link.command && link.looks.contains(&o.tool.as_str())
}
