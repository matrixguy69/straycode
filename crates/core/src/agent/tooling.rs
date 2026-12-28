//! Joins the toolbox with a run: what is on this PC is looked up before the
//! model says a word, an engine is connected and a missing program installed
//! after one yes, and the work is checked the way its recipe says.
//!
//! The app decides here, never the model: which program, which command and
//! which address come from `toolbox.rs`. The model only names one of them.

use super::{
    record::{Card, Shown},
    *,
};
use crate::{
    alike::Together,
    connectors::Offered,
    running::{Next, Report, Tries},
    toolbox::{self, Around, Found, Install, Link, Recipe, Thing},
};
use std::sync::Arc;

/// What a person answers to have the same made for the browser. The interface
/// has a button for it, so the words are the same there.
pub const FOR_THE_BROWSER: &str = "Make it as a game for the browser instead.";

/// Whether the person said yes to a program before.
#[derive(Debug, Clone, Copy, Default)]
pub struct Known {
    pub added: bool,
    /// The app holds its key.
    pub key: bool,
    /// For searching: the person confirmed what is needed for it.
    pub agreed: bool,
    /// For searching: everything is to stay on this PC.
    pub shut: bool,
}

/// Looks what is on this PC, for these words and these files of the project.
/// The last says whether a program may be started to ask for its version.
pub type Look<'a> = &'a (dyn Fn(&str, &[String], bool) -> Vec<Found> + Sync);
type Connecting<'a> =
    &'a (dyn Fn(&'static Link, &Stop, &mut dyn FnMut(&str)) -> Result<Vec<Offered>> + Sync);

/// How a run reaches the programs of this PC. Tests give stand-ins.
#[derive(Clone, Copy)]
pub struct Reach<'a> {
    pub look: Look<'a>,
    pub known: &'a (dyn Fn(&'static Link) -> Known + Sync),
    /// Waits until the program is there, and hears what is in the way.
    pub connect: Connecting<'a>,
}

/// What a run knows about its tools.
#[derive(Default)]
pub(super) struct Tooling {
    /// Tools of connectors, and of engines connected meanwhile.
    pub offered: Arc<Vec<Offered>>,
    /// What the first prompt says about them. `None`: not looked yet.
    hints: Option<String>,
    recipe: Option<Recipe>,
    /// The two tools that are only there once something needs them.
    connect: bool,
    install: bool,
    /// The person wants the game of an engine for the browser instead.
    pub instead: Option<String>,
    tries: Tries,
    /// Something named the tool for asking for a key, or for searching.
    key: bool,
    pub search: bool,
    /// Something changed or was started since the app last saw everything run.
    pub due: bool,
    pub running: Tries,
    pub told_to_start: bool,
    /// Where a program that runs shows its page.
    pub page: Option<String>,
    /// The steps of a recipe the person said yes to together, and whether the
    /// agent has since changed a file that decides what commands do.
    pub together: Together,
    pub steered: bool,
    /// Whether Roblox Studio is on this PC. Only looked up for an obby.
    studio: std::sync::OnceLock<bool>,
}

impl Tooling {
    pub(super) fn with(offered: &[Offered]) -> Self {
        Self {
            offered: Arc::new(offered.to_vec()),
            ..Self::default()
        }
    }
}

/// What a wish gets, so that nothing gets both.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Side {
    /// A small game: the base has all it needs, and small models are only
    /// distracted by more.
    Base,
    /// A page: the base, and a recipe that is about pages.
    Page,
    Tools,
}

fn side(wish: &str) -> Side {
    if toolbox::names_engine(wish) {
        return Side::Tools;
    }
    match base::kind(wish) {
        Some(base::Kind::Game(_) | base::Kind::Quiz) => Side::Base,
        Some(base::Kind::Page) => Side::Page,
        None => Side::Tools,
    }
}

/// What the toolbox says at the beginning, as the model gets it.
#[derive(Default)]
pub struct Hints {
    pub text: String,
    recipe: Option<Recipe>,
}

/// Matches the newest message, or the first one of the task if that says
/// nothing about tools, with what is there.
pub fn hints(
    project: &Project,
    closed: &Closed,
    steps: &[Step],
    request: &str,
    run: (Mode, u64),
    look: Look,
) -> Hints {
    let (mode, context) = run;
    let studio = || studio_is_here(look);
    let newest = steps
        .iter()
        .rev()
        .find_map(|s| match &s.body {
            Body::User { text, .. } if text != GO_ON => Some(text.as_str()),
            _ => None,
        })
        .unwrap_or(request);
    let (newest, request) = (
        meant(newest, steps, &studio),
        meant(request, steps, &studio),
    );
    let (newest, request) = (&*newest, &*request);
    let mut files = map::index(project);
    files.retain(|f| !closed.covers(f));
    // What stands on a base is no longer what it was asked as at first.
    let first = base::laid(project).is_none().then_some(request);
    let words = std::iter::once(newest)
        .chain(first)
        .find(|w| side(w) != Side::Tools || toolbox::fits_something(w, &files));
    let Some(words) = words else {
        return Hints::default();
    };
    let side = side(words);
    if side == Side::Base || !toolbox::fits_something(words, &files) {
        return Hints::default();
    }
    let around = Around {
        here: look(words, &files, mode != Mode::Plan),
        files,
        ..Around::default()
    };
    let page = side == Side::Page;
    let text = toolbox::first(words, &around, context, page);
    let recipe = toolbox::best(words, &around).filter(|r| !page || r.beside_page);
    Hints {
        recipe: recipe.filter(|_| !text.is_empty()),
        text,
    }
}

const ROBLOX: &str = "roblox";

fn studio_is_here(look: Look) -> bool {
    find(ROBLOX, &look("", &[], false)).is_some_and(|f| !f.loose)
}

/// The person said no to this program in this task.
fn refused(steps: &[Step], program: &str) -> bool {
    steps.iter().any(|s| match &s.body {
        Body::Tool(t) => t.state == ToolState::Refused && t.call.args["program"] == program,
        _ => false,
    })
}

/// "An obby" is a word of Roblox. Where Studio is installed that is what is
/// meant, until the person says no to it.
fn meant<'a>(
    wish: &'a str,
    steps: &[Step],
    studio: &dyn Fn() -> bool,
) -> std::borrow::Cow<'a, str> {
    if toolbox::sounds_like_roblox(wish) && !refused(steps, ROBLOX) && studio() {
        format!("{wish} in roblox").into()
    } else {
        wish.into()
    }
}

/// A small game: its model gets as few tools as possible.
pub(super) fn is_small(wish: &str) -> bool {
    side(wish) == Side::Base
}

/// The tools a text for the model speaks of, added to those it has.
pub fn with_tools(specs: &mut Vec<ToolSpec>, text: &str, context: u64, wish: &str, mode: Mode) {
    let mut add = |spec: ToolSpec| {
        if !specs.iter().any(|s| s.name == spec.name) {
            specs.push(spec);
        }
    };
    let room = context >= tools::LITTLE_ROOM && side(wish) == Side::Tools;
    if room || text.contains(toolbox::FIND) {
        add(toolbox::find_spec());
    }
    if mode != Mode::Plan && text.contains(toolbox::CONNECT) {
        add(toolbox::connect_spec());
    }
    if mode != Mode::Plan && text.contains(toolbox::INSTALL) {
        add(toolbox::install_spec());
    }
    let key = text.contains(toolbox::KEY) || toolbox::needs_a_key(wish);
    if mode != Mode::Plan && key {
        add(toolbox::key_spec());
    }
}

/// Whether a check of a recipe is about something that is there: every file it
/// names, and for `npm run x` the script.
fn applies(project: &Project, words: &[String]) -> bool {
    if let [npm, run, script, ..] = words {
        if npm == "npm" && run == "run" {
            let text = files::read_text(project, "package.json").map(|f| f.text);
            let package: serde_json::Value =
                serde_json::from_str(&text.unwrap_or_default()).unwrap_or_default();
            return package["scripts"][script.as_str()].is_string();
        }
    }
    words.iter().enumerate().all(|(i, w)| {
        let w = w.strip_prefix("res://").unwrap_or(w);
        let end = w.rsplit_once('.').map_or("", |(_, end)| end);
        let file = !w.starts_with('-')
            && !w.contains(['=', ':', ','])
            && (1..=5).contains(&end.len())
            && end.chars().all(|c| c.is_ascii_alphanumeric())
            && !end.chars().all(|c| c.is_ascii_digit());
        // A program without a folder is one of the PC.
        !file || (i == 0 && !w.contains('/')) || project.exists(w)
    })
}

fn find(id: &str, here: &[Found]) -> Option<Found> {
    here.iter().find(|f| f.thing.id == id).cloned()
}

impl Engine<'_> {
    /// The words the base and the toolbox go by.
    pub(super) fn wished(&self) -> String {
        match &self.tooling.instead {
            Some(wish) => wish.clone(),
            None => {
                let wish = wish(&self.steps, &self.job.task.request);
                let here = || {
                    let look = || self.job.reach.is_some_and(|r| studio_is_here(r.look));
                    *self.tooling.studio.get_or_init(look)
                };
                meant(&wish, &self.steps, &here).into_owned()
            }
        }
    }

    /// The steps of the recipe in use that one yes could cover, if this line is
    /// one of them. A long list is no longer read, so it is not offered.
    pub(super) fn steps_like(&self, line: &str) -> Vec<String> {
        const MOST: usize = 6;
        let Some(recipe) = self.tooling.recipe else {
            return Vec::new();
        };
        let mut all: Vec<(String, String)> = Vec::new();
        for l in recipe.commands() {
            if !all.iter().any(|(_, o)| o == l) {
                all.push((String::new(), l.into()));
            }
        }
        let steps = Together::sort(&all).map_or(Vec::new(), |(steps, _)| steps);
        if (2..=MOST).contains(&steps.len()) && steps.iter().any(|s| s == line) {
            steps
        } else {
            Vec::new()
        }
    }

    /// What goes behind the rules of a run that works, and its tools.
    pub(super) fn equip(&mut self) {
        let Some(reach) = self.job.reach.filter(|_| self.kind == Kind::Work) else {
            return;
        };
        if self.tooling.hints.is_none() {
            let found = if self.tooling.instead.is_some() {
                Hints::default()
            } else {
                hints(
                    self.job.project,
                    &self.closed,
                    &self.steps,
                    &self.job.task.request,
                    (self.run.mode, self.run.context),
                    reach.look,
                )
            };
            self.tooling.recipe = found.recipe;
            self.tooling.hints = Some(found.text);
        }
        let text = self.tooling.hints.clone().unwrap_or_default();
        self.system.push_str(&text);
        let wish = self.wished();
        with_tools(
            &mut self.specs,
            &text,
            self.run.context,
            &wish,
            self.run.mode,
        );
        self.keep_named("");
    }

    /// The two tools stay once something named them.
    fn keep_named(&mut self, text: &str) {
        if self.run.mode == Mode::Plan || self.kind != Kind::Work {
            return;
        }
        self.tooling.connect |= text.contains(toolbox::CONNECT);
        self.tooling.install |= text.contains(toolbox::INSTALL);
        self.tooling.key |= text.contains(toolbox::KEY);
        for (on, spec) in [
            (self.tooling.key, toolbox::key_spec()),
            (self.tooling.connect, toolbox::connect_spec()),
            (self.tooling.install, toolbox::install_spec()),
        ] {
            if on && !self.specs.iter().any(|s| s.name == spec.name) {
                self.specs.push(spec);
            }
        }
    }

    /// The tools of this file. `Some`: it was one of them.
    pub(super) fn tooling(&mut self, call: &ToolCall) -> Result<Option<Option<End>>> {
        if self.job.reach.is_none() || self.kind != Kind::Work || self.run.mode == Mode::Plan {
            return Ok(None);
        }
        match &*call.name {
            toolbox::CONNECT => self.connect(call.clone()).map(Some),
            toolbox::INSTALL => self.install(call.clone()).map(Some),
            toolbox::KEY => self.ask_key(call.clone()).map(Some),
            _ => Ok(None),
        }
    }

    /// Everything there is, in one list. While only talking, programs of this PC
    /// are left out: nothing could be done with them.
    pub(super) fn find_tools(&mut self, call: ToolCall) -> Result<Option<End>> {
        let text = |name: &str| call.args[name].as_str().unwrap_or("").to_string();
        let what = Some(text("what"))
            .filter(|w| !w.trim().is_empty())
            .unwrap_or_else(|| text("words"));
        let works = self.kind == Kind::Work && !self.job.chat;
        let mut files = Vec::new();
        let mut here = Vec::new();
        if let Some(reach) = self.job.reach.filter(|_| works) {
            files = map::index(self.job.project);
            files.retain(|f| !self.closed.covers(f));
            here = (reach.look)(&what, &files, self.run.mode != Mode::Plan);
        }
        let offered = self.tooling.offered.clone();
        let skills = self.skills.clone();
        let (title, text) = toolbox::find(
            &what,
            &Around {
                here,
                // While planning no connector is asked, so none is named.
                offered: if self.run.mode == Mode::Plan {
                    &[]
                } else {
                    &offered
                },
                skills: &skills,
                files,
                chat: !works,
            },
        );
        if let Some(recipe) = toolbox::named(&what).filter(|_| works) {
            self.tooling.recipe = Some(recipe);
        }
        self.keep_named(&text);
        let mut text = text;
        if text.starts_with(toolbox::NOTHING) {
            self.tooling.search = true;
            self.offer_search();
            if self.specs.iter().any(|s| s.name == toolbox::SEARCH_WEB) {
                text.push(' ');
                text.push_str(toolbox::OR_SEARCH);
            }
        }
        self.done(call, title, text)
    }

    /// Before the model's first word: the engine the wish names is connected or,
    /// if it is missing, its page is offered. Small models would not think of it.
    pub(super) fn join_engine(&mut self) -> Result<Option<End>> {
        let Some(link) = self
            .tooling
            .recipe
            .and_then(|r| toolbox::LINKS.iter().find(|l| l.thing == r.id && l.needed))
        else {
            return Ok(None);
        };
        let Some(reach) = self.job.reach.filter(|_| self.run.mode != Mode::Plan) else {
            return Ok(None);
        };
        // A no counts for the whole task.
        if refused(&self.steps, link.thing) || self.connected(link) {
            return Ok(None);
        }
        let call = |name: &str| ToolCall {
            name: name.into(),
            args: serde_json::json!({ "program": link.thing }),
        };
        let ready = || find(link.thing, &(reach.look)("", &[], false)).is_some_and(|f| !f.loose);
        if !ready() {
            if let Some(end) = self.install(call(toolbox::INSTALL))? {
                return Ok(Some(end));
            }
            self.for_the_browser();
            if self.tooling.instead.is_some() || !ready() {
                return Ok(None);
            }
        }
        let end = self.connect(call(toolbox::CONNECT))?;
        self.for_the_browser();
        Ok(end)
    }

    /// The person chose the browser in place of the engine: the same wish
    /// without it gets the base for a small game.
    fn for_the_browser(&mut self) {
        let said = wish(&self.steps, &self.job.task.request);
        // Who only said "obby" and does not want Roblox still wants the game.
        let guessed = toolbox::sounds_like_roblox(&said);
        let chosen = matches!(self.steps.last().map(|s| &s.body), Some(Body::Tool(t))
            if t.state == ToolState::Refused && (guessed || t.result.contains(FOR_THE_BROWSER)));
        if !chosen {
            return;
        }
        let wish = toolbox::without_tools(&said, true);
        // "make me an obby" says enough to a person, not to the base.
        let wish = if base::kind(&wish).is_none() {
            format!("{wish} game")
        } else {
            wish
        };
        self.tooling.instead = Some(wish);
        self.tooling.recipe = None;
        self.tooling.hints = None;
        self.lay_base();
        self.set_kind(self.kind);
    }

    fn connected(&self, link: &Link) -> bool {
        self.tooling
            .offered
            .iter()
            .any(|o| o.command == link.command)
    }

    /// Connects a program that runs on this PC. The first time the person says
    /// yes; afterwards it only waits until the program is there.
    fn connect(&mut self, call: ToolCall) -> Result<Option<End>> {
        let Some(reach) = self.job.reach else {
            return Ok(None);
        };
        let id = call.args["program"].as_str().unwrap_or("");
        let Some(link) = toolbox::LINKS.iter().find(|l| l.thing == id) else {
            let all: Vec<&str> = toolbox::LINKS.iter().map(|l| l.thing).collect();
            let text = format!("Only these can be connected: {}.", all.join(", "));
            self.failed(call, "That can't be connected", text)?;
            return Ok(None);
        };
        let title = format!("Connect {}", link.name);
        if self.connected(link) {
            let text = "It is connected already. Use its tools.".into();
            return self.done(call, format!("{} was connected already", link.name), text);
        }
        let here = find(link.thing, &(reach.look)("", &[], false));
        if here.is_none_or(|f| f.loose) {
            let text = format!(
                "{} is not ready to use on this PC. Call {} with \"{}\".",
                link.name,
                toolbox::INSTALL,
                link.thing
            );
            self.keep_named(&text);
            self.failed(call, &format!("{} is missing", link.name), text)?;
            return Ok(None);
        }
        let known = (reach.known)(link);
        let needs_key = link.key.filter(|_| !known.key);
        let mut step = blank(call.clone(), title.clone());
        step.card = Some(Card::Connect {
            program: link.thing.into(),
            name: link.name.into(),
            may: link.may.into(),
            steps: link.switch.iter().map(|s| s.to_string()).collect(),
            command: link.command.into(),
            key: needs_key.map(Into::into),
        });
        let at = if known.added && needs_key.is_none() {
            step.decision = Some(Decision::Before);
            self.add(Body::Tool(Box::new(step)))?
        } else {
            match policy::connect(self.run.mode, link) {
                Verdict::Ask { why, .. } => {
                    // Never for good: the yes is the connector itself.
                    step.question = Some(Question::new(why, false));
                    match self.ask_user(step)? {
                        Ok((at, _)) => at,
                        Err(end) => return Ok(end),
                    }
                }
                Verdict::Deny(why) => {
                    self.failed(call, &title, why)?;
                    return Ok(None);
                }
                Verdict::Allow => unreachable!("connecting always asks"),
            }
        };
        self.live(true, |l| {
            l.phase = Phase::Acting;
            l.output.clear();
        });
        // While it waits, the person can go on without it.
        let (control, step) = (self.job.control, self.steps[at].id);
        let (enough, over) = (Stop::default(), std::sync::atomic::AtomicBool::new(false));
        let gave_up =
            || matches!(&*lock(&control.answer), Some((s, Answer::No { .. })) if *s == step);
        let waited = Instant::now();
        let got = std::thread::scope(|scope| {
            scope.spawn(|| {
                while !over.load(std::sync::atomic::Ordering::SeqCst) {
                    if control.stop.is_set() || gave_up() {
                        enough.stop();
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
            });
            let got = (reach.connect)(link, &enough, &mut |why| {
                self.live(true, |l| l.output = why.into());
            });
            over.store(true, std::sync::atomic::Ordering::SeqCst);
            got
        });
        self.waited += waited.elapsed();
        match got {
            Ok(new) => {
                let mut all = (*self.tooling.offered).clone();
                all.extend(new);
                self.tooling.offered = Arc::new(all);
                self.set_kind(self.kind);
                self.tool(at, |t| {
                    t.state = ToolState::Done;
                    t.title = format!("{} is connected", link.name);
                    t.result = format!(
                        "Connected. Work in {} with its tools now: {} with \"{}\" shows them.",
                        link.name,
                        toolbox::FIND,
                        link.name
                    );
                })?;
                self.mistakes = 0;
                Ok(None)
            }
            Err(_) if control.stop.is_set() => {
                self.tool(at, |t| {
                    t.state = ToolState::Refused;
                    t.result = "The user stopped it.".into();
                })?;
                Ok(Some(End(RunState::Stopped, None)))
            }
            Err(_) if gave_up() => {
                let reason = match lock(&control.answer).take() {
                    Some((_, Answer::No { reason })) => reason,
                    _ => String::new(),
                };
                self.tool(at, |t| {
                    t.state = ToolState::Refused;
                    t.decision = Some(Decision::Refused);
                    t.result = format!(
                        "The user did not want to wait for {}. Go on without it. {}",
                        link.name,
                        options::clip(&reason, 500)
                    );
                })?;
                Ok(None)
            }
            Err(e) => {
                self.tool(at, |t| {
                    t.state = ToolState::Failed;
                    t.result = format!(
                        "{} did not answer: {}\nOnly the user can do this:\n- {}\nTell them, or go on without it.",
                        link.name,
                        e.message,
                        link.switch.join("\n- ")
                    );
                })?;
                Ok(None)
            }
        }
    }

    /// Gets a missing program: one card, and the yes covers exactly the commands
    /// on it. Afterwards the app looks itself whether it is there now.
    fn install(&mut self, call: ToolCall) -> Result<Option<End>> {
        let Some(reach) = self.job.reach else {
            return Ok(None);
        };
        let id = call.args["program"].as_str().unwrap_or("").to_lowercase();
        let Some(thing) = toolbox::thing(&id) else {
            let text = format!(
                "The app does not know \"{}\". Look with {}, or tell the user its official page.",
                options::clip(&id, 60),
                toolbox::FIND
            );
            self.failed(call, "That program is not in the app's list", text)?;
            return Ok(None);
        };
        let wanted = self
            .tooling
            .recipe
            .and_then(|r| r.needs)
            .filter(|(t, _)| t.id == thing.id)
            .map_or("", |(_, v)| v);
        // The version only for something that is not taken from the downloads.
        let look = |ask: bool| find(thing.id, &(reach.look)(thing.id, &[], ask));
        let good = |f: &Option<Found>| {
            f.as_ref().is_some_and(|f| {
                !f.loose
                    && f.version
                        .as_ref()
                        .is_none_or(|v| wanted.is_empty() || toolbox::at_least(v, wanted))
            })
        };
        let here = look(true);
        if good(&here) {
            return self.done(call, format!("{} is here", thing.name), there(thing, here));
        }
        let mut how = Install::of(thing);
        if self.job.options.commands == Commands::Never {
            how.commands.clear();
        }
        let mut step = blank(call.clone(), format!("Install {}", thing.name));
        step.card = Some(Card::Install {
            program: thing.id.into(),
            name: thing.name.into(),
            source: how.source.clone(),
            commands: how.commands.clone(),
            page: thing.page.into(),
            engine: thing.group == toolbox::Group::Engine,
            loose: here.as_ref().is_some_and(|f| f.loose),
        });
        let at = match policy::install(self.run.mode, &how) {
            Verdict::Ask { why, .. } => {
                step.question = Some(Question::new(why, false));
                match self.ask_user(step)? {
                    Ok((at, _)) => at,
                    Err(end) => return Ok(end),
                }
            }
            Verdict::Deny(why) => {
                self.failed(call, "Installing is not for now", why)?;
                return Ok(None);
            }
            Verdict::Allow => unreachable!("installing always asks"),
        };
        self.live(true, |l| l.phase = Phase::Acting);
        let mut said = String::new();
        for line in &how.commands {
            let words = command::split(line)?;
            let (project, control) = (self.job.project, self.job.control);
            let limit = command::patience(&words, self.job.options.command_limit());
            let ran = command::run(project, &words, limit, &control.stop, &mut |output| {
                self.live(true, |l| l.output = output)
            });
            self.spent.commands += 1;
            match ran {
                Ok(o) if o.ending == Ending::Stopped => {
                    self.tool(at, |t| {
                        t.state = ToolState::Refused;
                        t.result = "The user stopped it.".into();
                    })?;
                    return Ok(Some(End(RunState::Stopped, None)));
                }
                Ok(o) => said = options::tail(&o.output, 1_500).into(),
                Err(e) => said = e.message,
            }
        }
        // What counts is not what the installer says, but what is there.
        let now = look(true);
        let worked = good(&now);
        self.tool(at, |t| {
            if worked {
                t.state = ToolState::Done;
                t.title = format!("{} is here now", thing.name);
                t.result = there(thing, now);
            } else {
                t.state = ToolState::Failed;
                t.result = format!(
                    "The app looked again, and {} {} is still not here.\n{said}\nThe official page: {}. Tell the user, or go on without it.",
                    thing.name, wanted, thing.page
                );
            }
        })?;
        self.mistakes = 0;
        Ok(None)
    }

    /// What helps with an output, from the recipe in use.
    pub(super) fn help_with(&self, output: &str) -> String {
        let known = self.tooling.recipe.map_or(Vec::new(), |r| r.known(output));
        if known.is_empty() {
            String::new()
        } else {
            format!("\nWhat usually helps with this: {}", known.join(" "))
        }
    }

    /// A program that was not found, but that the app knows how to get.
    pub(super) fn missing_program(&mut self, name: &str) -> String {
        let name = name.to_lowercase();
        let name = match name.as_str() {
            "npm" | "npx" => "node",
            "pip" => "python",
            "ffprobe" => "ffmpeg",
            other => other,
        };
        let known = toolbox::THINGS.iter().find(|t| t.run.contains(&name));
        let (Some(thing), true) = (known, self.job.reach.is_some()) else {
            return String::new();
        };
        let text = format!(" Get it with {} \"{}\".", toolbox::INSTALL, thing.id);
        self.keep_named(&text);
        text
    }

    /// The checks of the recipe in use, before the model may say that it is
    /// ready. Like `look_at_result`: `Some(None)` sends it on.
    pub(super) fn recipe_check(&mut self) -> Result<Option<Option<End>>> {
        let Some(recipe) = self.tooling.recipe else {
            return Ok(None);
        };
        if self.run.mode == Mode::Plan
            || !self.job.options.check
            || self.refused_command
            || self.job.options.commands == Commands::Never
            || matches!(self.checked, Check::NothingChanged | Check::Passed { .. })
        {
            return Ok(None);
        }
        let project = self.job.project;
        let report = |command: &str, trouble: Option<String>| Report {
            command: command.into(),
            trouble,
            ..Report::default()
        };
        let mut reports: Vec<Report> = Vec::new();
        for check in recipe.checks() {
            match check {
                toolbox::Check::Ends(line) => {
                    let words = command::split(line)?;
                    if !applies(project, &words) {
                        continue;
                    }
                    let call = ToolCall {
                        name: "run_command".into(),
                        args: serde_json::json!({ "command": line }),
                    };
                    let mistakes = self.mistakes;
                    if let Some(end) = self.command(call, line.into(), words, false)? {
                        return Ok(Some(Some(end)));
                    }
                    self.mistakes = mistakes;
                    if self.refused_command {
                        return Ok(None);
                    }
                    match &self.checked {
                        Check::Passed { command } if command == line => {
                            reports.push(report(line, None));
                        }
                        Check::Failed { command } if command == line => {
                            let why = "it failed. Its output is above.".to_string();
                            reports.push(report(line, Some(why)));
                            break;
                        }
                        // It could not start: that says nothing about the work.
                        _ => return Ok(None),
                    }
                }
                // Only after a command that was to make it.
                toolbox::Check::File(file) if !reports.is_empty() => {
                    let made = toolbox::made(project, file);
                    let why = (!made).then(|| format!("{file} is missing or empty afterwards."));
                    reports.push(report(file, why));
                }
                toolbox::Check::File(_) => {}
            }
        }
        if reports.is_empty() {
            return Ok(None);
        }
        // Told here what is wrong, so nothing more general follows.
        self.failures_reported = usize::MAX;
        match self.tooling.tries.after(&reports) {
            Next::Fine => Ok(None),
            Next::Stuck(why) => Ok(Some(Some(End(RunState::Stuck, Some(why))))),
            Next::Repair(text) => {
                self.add(Body::Note {
                    title: "The app checked it and it does not work yet, so it asked for a repair"
                        .into(),
                    text,
                })?;
                Ok(Some(None))
            }
        }
    }

    /// Keeps the pictures a tool gave back, and says how they are called.
    pub(super) fn keep_pictures(&self, all: Vec<Vec<u8>>) -> Vec<Shown> {
        all.iter()
            .filter_map(|bytes| crate::pictures::save_bytes(self.job.pictures, bytes).ok())
            .collect()
    }
}

fn there(thing: &Thing, found: Option<Found>) -> String {
    let version = found.and_then(|f| f.version).unwrap_or_default();
    let run = thing
        .run
        .first()
        .map_or(String::new(), |r| format!(" It runs as `{r}`."));
    format!("{} {version} is on this PC.{run} Go on.", thing.name)
}

#[cfg(test)]
#[path = "tooling_tests.rs"]
mod tests;
