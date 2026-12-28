//! Free Auto: picks a free model for each task, and another one when the first
//! cannot go on. The conversation stays the same, because it belongs to the app
//! and not to a model.
//!
//! Only facts decide: what a service offers for free, what is left of it, how
//! large a model is, and how it did here before. One small table comes from
//! elsewhere (`TASTE`), and only counts for games and pages. The reason for
//! every choice is shown.
//!
//! It never picks a model that costs money, not even when the user allows those
//! elsewhere, and nothing outside this PC when that is switched off.

use crate::{
    agent::{
        intent,
        provider::{ChatRequest, Delta, Failure, Message, Provider, Reply, Stop},
    },
    keys::Keys,
    ollama,
    ollama_chat::Ollama,
    providers, Result, Store,
};
use std::{
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};

/// How this choice is written down on a task.
pub const AUTO: &str = "auto";
/// Models tried for one question, so nothing goes round in circles.
const MOST_TRIES: usize = 8;
/// A model that would have to wait longer than this for its limit per minute
/// gives way to one that is ready.
const LONG_WAIT: Duration = Duration::from_secs(8);

/// What a task looks like, from its words. Good enough to choose a model; the
/// user can always choose another.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Work {
    pub label: &'static str,
    /// 0 easy, 1 ordinary, 2 hard.
    pub weight: u8,
    /// Something to look at is made or changed: a game or a page.
    pub visible: bool,
}

/// Families of models that are better or worse at games and pages than their
/// size says: a part of the name, the billions of parameters it needs at
/// least, and what is added to the score. The size counts for up to 1.6 there,
/// so this is modest.
///
/// Source: Design Arena, HTML Game Dev (games in one file, compared by
/// players), read on 2026-12-23 at
/// https://benchmarklist.com/arenas/design_arena_html_game_dev/ among 221
/// models: GLM-5.3 1245 points, Qwen4-35B-A3B 1208, GLM 4.7 Flash 1072,
/// gpt-oss-120b 932, Ministral 3 8B 929. It says what players prefer, not how
/// often a game runs, so small gaps get nothing. gpt-oss-20b was not on it and
/// is treated like its larger sister. our notes.
const TASTE: &[(&str, f64, f64)] = &[
    ("glm-5", 0.0, 0.6),
    ("glm-4.7", 0.0, 0.2),
    ("qwen4", 20.0, 0.3),
    ("gpt-oss", 0.0, -0.5),
    // Tried by us on 2026-12-28 through Kilo's free models, once each, with "a
    // snake game where the snake is a cat": Nemotron 3.5 Super made one that
    // runs in 142 seconds; 3 Nano had an empty box after 243; 3.5 Lightning
    // was not done after 214.
    ("nemotron-3.5-super", 0.0, 0.6),
    ("nemotron-3-nano", 0.0, -0.6),
    ("nemotron-3.5-lightning", 0.0, -0.3),
];
/// Models below this many billions rarely make a game that runs (same page,
/// part 3b).
const TINY: f64 = 10.0;
const TINY_TASTE: f64 = -0.3;
/// What an answer here lately is worth.
const PROVEN: f64 = 0.8;
/// From here down a model's games are known to be bad.
const POOR: f64 = -0.6;
/// From this share of a free amount on, taste no longer speaks for a model.
const NEARLY_GONE: f64 = 0.8;

/// Words for what can be seen of a game or a page.
const SEEN: &[&str] = &[
    "animation",
    "background",
    "button",
    "buttons",
    "colour",
    "color",
    "css",
    "game",
    "html",
    "layout",
    "level",
    "levels",
    "page",
    "player",
    "score",
    "website",
];

pub fn classify(text: &str) -> Work {
    let making = intent::makes_page(text);
    let work = sort(text, making);
    let seen = || {
        text.to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .any(|w| SEEN.contains(&w))
    };
    Work {
        visible: making || work.weight > 0 && seen(),
        ..work
    }
}

fn sort(text: &str, making: bool) -> Work {
    let text = text.to_lowercase();
    let words: Vec<&str> = text
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();
    let any = |all: &[&str]| words.iter().any(|w| all.contains(w));
    let work = |label, weight| Work {
        label,
        weight,
        visible: false,
    };
    // "a quiz about flags" has few words and no verb, and is still a lot to do.
    if making {
        return work("something new to make", 1);
    }
    let asks = || {
        text.contains('?')
            || any(&[
                "describe",
                "explain",
                "how",
                "show",
                "summarise",
                "summarize",
                "what",
                "where",
                "which",
                "why",
            ])
    };
    let changes = any(&[
        "add",
        "build",
        "change",
        "create",
        "edit",
        "fix",
        "implement",
        "make",
        "move",
        "remove",
        "rename",
        "replace",
        "rewrite",
        "update",
        "write",
    ]);
    if any(&[
        "comment", "label", "rename", "spelling", "title", "typo", "wording",
    ]) {
        return work("a small change", 0);
    }
    if any(&[
        "architecture",
        "migrate",
        "migration",
        "port",
        "redesign",
        "refactor",
        "restructure",
        "rewrite",
    ]) {
        work("a larger change", 2)
    } else if any(&[
        "bug", "broken", "crash", "crashes", "debug", "error", "fails", "failing", "fix", "wrong",
    ]) {
        work("finding a mistake", 2)
    } else if any(&["audit", "review", "security"]) {
        work("a review", 2)
    } else if any(&["test", "tests"]) && (changes || !asks()) {
        work("writing tests", 1)
    } else if !changes
        && (text.contains('?')
            || any(&[
                "describe",
                "explain",
                "how",
                "show",
                "summarise",
                "summarize",
                "what",
                "where",
                "which",
                "why",
            ]))
    {
        work("a question", 0)
    } else if !changes && words.len() <= 4 {
        // "hi", "thanks", "are you there": no task to judge.
        work("a short message", 0)
    } else if intent::of(&text, false) != intent::Kind::Work && (!changes || intent::is_text(&text))
    {
        work("something to talk about", 0)
    } else {
        work("writing code", 1)
    }
}

/// A name for people, as the window shows it: the service's own title without
/// the maker and "(free)", or the name without its folder and ":free".
pub fn people_name(name: &str, title: Option<&str>) -> String {
    let clean = title
        .filter(|t| *t != name)
        .map(|t| {
            let t = match t.split_once(": ") {
                Some((maker, rest)) if maker.len() <= 40 && !maker.contains(':') => rest,
                _ => t,
            };
            t.trim_end_matches("(free)").trim().to_string()
        })
        .unwrap_or_default();
    if !clean.is_empty() {
        return clean;
    }
    let last = name.rsplit('/').next().unwrap_or(name);
    last.strip_suffix(":free").unwrap_or(last).to_string()
}

/// How many billions of parameters a model says it has, as in "qwen3:4b".
fn size_of(name: &str) -> Option<f64> {
    let name = name.to_lowercase();
    name.split(|c: char| !c.is_ascii_alphanumeric() && c != '.')
        .filter_map(|part| part.strip_suffix('b')?.parse::<f64>().ok())
        .find(|n| (0.1..3000.0).contains(n))
}

fn maker(model: &str) -> Option<&str> {
    let name = model.split_once("::").map_or(model, |(_, name)| name);
    name.split_once('/').map(|(maker, _)| maker)
}

pub struct Candidate {
    /// As it is written down, `service::model`.
    pub model: String,
    /// A name for people, such as "Gemma 4 31B".
    pub title: String,
    pub service: String,
    pub place: String,
    pub local: bool,
    pub context: Option<u64>,
    /// Billions of parameters, as far as the name or the file tells.
    pub size: Option<f64>,
    /// 0 to 1 of the free amount that is gone, if anybody knows.
    pub gone: Option<f64>,
    /// How often it worked and failed here lately.
    pub good: i64,
    pub bad: i64,
    /// It had trouble in the last few minutes.
    pub trouble: bool,
    /// Another model of the same maker was refused at this service today.
    pub shut: bool,
    /// How long an answer took here, in seconds.
    pub seconds: Option<f64>,
    /// 0 to 1 of its last tasks here in which it went round in circles.
    pub lost: f64,
    pub provider: Arc<dyn Provider>,
}

impl Candidate {
    fn score(&self, work: Work) -> f64 {
        let size = self.size.unwrap_or(if self.local { 4.0 } else { 20.0 });
        let able = (1.0 + size).ln() / 7.0;
        let wants = [0.6, 1.6, 3.0][work.weight.min(2) as usize];
        let reliable = (self.good as f64 + 1.0) / ((self.good + self.bad) as f64 + 2.0);
        let left = if self.local {
            1.0
        } else {
            1.0 - self.gone.unwrap_or(0.4)
        };
        let slow = self.seconds.map_or(0.2, |s| (s / 60.0).min(1.0));
        let trouble = if self.trouble { 2.0 } else { 0.0 };
        let waits = if self.waits() { 3.0 } else { 0.0 };
        // What answered here lately beats what is only larger on paper.
        let proven = if self.proven() { PROVEN } else { 0.0 };
        let shut = if self.shut { 1.5 } else { 0.0 };
        // Answering is not enough: it has to get somewhere, above all with hard work.
        let lost = self.lost * (0.5 + work.weight as f64);
        wants * able - lost + 1.5 * reliable + 0.8 * left + proven
            - 0.6 * slow
            - trouble
            - waits
            - shut
    }

    /// What is known about it and games or pages, see `TASTE`.
    fn taste(&self) -> f64 {
        let name = self.model.to_lowercase();
        let known = TASTE
            .iter()
            .find(|(part, least, _)| name.contains(part) && self.size.is_none_or(|s| s >= *least));
        match (known, self.size) {
            (Some((_, _, taste)), _) => *taste,
            (None, Some(size)) if size < TINY => TINY_TASTE,
            _ => 0.0,
        }
    }

    /// Its games are known to be bad, see `TASTE`.
    fn poor(&self) -> bool {
        self.taste() <= POOR
    }

    /// It answered here lately, and has no trouble now.
    fn proven(&self) -> bool {
        self.good > 0 && !self.trouble
    }

    /// Something stands in its way that taste must not make up for.
    fn held_up(&self) -> bool {
        self.trouble
            || self.shut
            || self.waits()
            || !self.local && self.gone.is_some_and(|g| g >= NEARLY_GONE)
    }

    /// Who made it, as in "service::maker/model".
    fn maker(&self) -> Option<&str> {
        maker(&self.model)
    }

    /// It would have to wait long for its service's limit per minute.
    fn waits(&self) -> bool {
        self.provider.wait(&self.model) > LONG_WAIT
    }
}

#[derive(Default)]
struct Course {
    current: Option<usize>,
    /// Said to the user already.
    told: Option<usize>,
    /// Candidates that cannot go on, and why.
    out: Vec<(usize, Failure)>,
    unreadable: usize,
    last: Option<(usize, Failure)>,
}

pub struct Auto {
    work: Work,
    all: Vec<Candidate>,
    places: String,
    course: Mutex<Course>,
}

/// Problems that concern everything at a service, not only one model.
fn whole_service(f: &Failure) -> bool {
    matches!(
        f,
        Failure::UsedUp { .. }
            | Failure::BadKey
            | Failure::SignInAgain
            | Failure::PlanLimit
            | Failure::NoCredit
            | Failure::Unreachable
            | Failure::NotRunning
    )
}

/// A few words for a sentence about a switch.
fn briefly(f: &Failure) -> String {
    match f {
        Failure::UsedUp { .. } => "its free amount is used up".into(),
        Failure::Busy { .. } => "it gets too many requests".into(),
        Failure::Unreachable => "it can't be reached".into(),
        Failure::NotRunning => "it isn't running".into(),
        Failure::BadKey => "it doesn't accept the key".into(),
        Failure::SignInAgain => "you are not signed in there any more".into(),
        Failure::PlanLimit => "your plan's limit is reached".into(),
        Failure::NoCredit | Failure::Costs => "it wants money".into(),
        Failure::ModelMissing => "the model is gone".into(),
        Failure::Silent => "it stopped answering".into(),
        Failure::Interrupted => "the connection broke".into(),
        Failure::NoTools => "it can't use tools".into(),
        Failure::NoRoute(_) => "no company runs it under your rules".into(),
        Failure::OutOfMemory => "this PC has too little memory for it".into(),
        Failure::ContextTooLong => "the task is too long for it".into(),
        Failure::BadAnswer(_) => "its answers could not be read".into(),
        _ => "it had a problem".into(),
    }
}

/// Roughly how many tokens a question has. Rather too many than too few.
fn tokens(messages: &[Message], request: &ChatRequest) -> u64 {
    let text: usize = messages
        .iter()
        .map(|m| {
            let calls: usize = m.calls.iter().map(|c| c.args.to_string().len() + 40).sum();
            m.content.len() + calls + 20
        })
        .sum();
    let tools: usize = request
        .tools
        .iter()
        .map(|t| t.description.len() + t.parameters.to_string().len())
        .sum();
    ((text + tools) / 3) as u64
}

impl Auto {
    pub fn new(work: Work, all: Vec<Candidate>) -> Self {
        let mut places: Vec<&str> = all
            .iter()
            .filter(|c| !c.local)
            .map(|c| c.place.as_str())
            .collect();
        places.sort_unstable();
        places.dedup();
        Self {
            places: places.join(" or "),
            work,
            all,
            course: Mutex::default(),
        }
    }

    fn course(&self) -> MutexGuard<'_, Course> {
        self.course.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The best one that is still in, and has room for this many tokens.
    fn pick(&self, course: &Course, need: u64) -> Option<usize> {
        let free = |i: &usize| {
            let c = &self.all[*i];
            !course.out.iter().any(|(n, _)| n == i)
                && c.context.is_none_or(|most| most > need + need / 10)
        };
        // One company usually runs all models of a maker, with one set of rules
        // and one crowd in front of it. So another maker is tried first.
        let same = |i: &usize| {
            let c = &self.all[*i];
            c.maker().is_some()
                && course.out.iter().any(|(n, f)| {
                    matches!(f, Failure::NoRoute(_) | Failure::Busy { .. })
                        && self.all[*n].service == c.service
                        && self.all[*n].maker() == c.maker()
                })
        };
        let score = |i: &usize| self.all[*i].score(self.work) - if same(i) { 2.5 } else { 0.0 };
        let best = (0..self.all.len())
            .filter(free)
            .max_by(|a, b| score(a).total_cmp(&score(b)))?;
        if !self.work.visible {
            // Whoever is known to write bad games writes bad bots too, whatever
            // its size says. For a talk it is good enough.
            let better = (0..self.all.len()).filter(free).filter(|i| {
                let c = &self.all[*i];
                !c.poor() && !c.held_up() && !same(i)
            });
            return match self.work.weight > 0 && self.all[best].poor() {
                true => better
                    .max_by(|a, b| score(a).total_cmp(&score(b)))
                    .or(Some(best)),
                false => Some(best),
            };
        }
        // Taste only decides among those that are as well off: it never beats
        // success here, a limit, or a company that just refused.
        // An answer to "hi" says nothing about games: one that is known to make
        // bad ones has not proven itself for them.
        let proven = self.all[best].proven() && !self.all[best].poor();
        (0..self.all.len())
            .filter(free)
            .filter(|i| {
                let c = &self.all[*i];
                *i == best || !c.held_up() && !same(i) && (c.proven() || !proven)
            })
            .max_by(|a, b| {
                let all = |i: &usize| {
                    let c = &self.all[*i];
                    let hollow = if c.proven() && c.poor() { PROVEN } else { 0.0 };
                    score(i) + c.taste() - hollow
                };
                all(a).total_cmp(&all(b))
            })
    }

    fn why(&self, course: &Course, at: usize) -> String {
        let c = &self.all[at];
        let label = self.work.label;
        let in_play = |i: &usize| !course.out.iter().any(|(n, _)| n == i);
        let largest = (0..self.all.len())
            .filter(in_play)
            .all(|i| self.all[i].size.unwrap_or(0.0) <= c.size.unwrap_or(0.0));
        let reason = if self.all.len() - course.out.len() == 1 {
            "It is the only free model that is ready"
        } else if self.work.visible && c.taste() > 0.0 {
            "It did well with games and pages before"
        } else if c.size.is_some() && largest {
            "It is the largest free model that is ready"
        } else if c.good > 2 && c.bad == 0 {
            "It has worked well here"
        } else if c.local {
            "It runs on this PC and has no limit"
        } else {
            "It has enough free use left"
        };
        match &course.last {
            Some((old, failure)) => {
                let o = &self.all[*old];
                format!(
                    "{} at {} can't go on: {}. {reason}.",
                    o.title,
                    o.place,
                    briefly(failure)
                )
            }
            None => format!("This looks like {label}. {reason}."),
        }
    }

    /// Nobody is left. Names each one and its problem.
    fn exhausted(course: &mut Course, all: &[Candidate]) -> Failure {
        // Somebody only wanted a short pause: the caller waits, then asks again.
        let short = course
            .out
            .iter()
            .filter_map(|(_, f)| match f {
                Failure::Busy { wait: Some(s) } if *s <= 65 => Some(*s),
                _ => None,
            })
            .min();
        if let Some(wait) = short {
            course
                .out
                .retain(|(_, f)| !matches!(f, Failure::Busy { wait: Some(s) } if *s <= 65));
            return Failure::Busy { wait: Some(wait) };
        }
        // Waiting does not help here, so nothing else is said.
        if let Some((i, _)) = course.out.first() {
            if course.out.iter().all(|(_, f)| matches!(f, Failure::BadKey)) {
                return Failure::NothingFree(format!(
                    "{} no longer accepts your key. It may be expired or deleted there. Connect it again in Settings, Services, then continue. Nothing was lost.",
                    all[*i].place
                ));
            }
        }
        let mut each: Vec<String> = course
            .out
            .iter()
            .map(|(i, f)| format!("{} ({})", all[*i].place, briefly(f)))
            .collect();
        each.dedup();
        each.truncate(6);
        Failure::NothingFree(if each.is_empty() {
            "Nothing free is ready that has room for all of this. Start Ollama, connect another service in Settings, or start a new task for the rest.".into()
        } else {
            format!(
                "Nothing free is left to try: {}. Wait a little, start Ollama or connect another service, then continue. Nothing was lost.",
                each.join(", ")
            )
        })
    }
}

impl Provider for Auto {
    fn name(&self) -> &str {
        "Free Auto"
    }

    fn places(&self) -> &str {
        &self.places
    }

    /// A later switch could leave the PC, so one service elsewhere is enough.
    fn local(&self) -> bool {
        self.places.is_empty()
    }

    fn price(&self, model: &str) -> Option<(f64, f64)> {
        let c = self.all.iter().find(|c| c.model == model)?;
        c.provider.price(model)
    }

    fn check(&self, _: &str) -> std::result::Result<Option<u64>, Failure> {
        let mut course = self.course();
        match self.pick(&course, 4_000) {
            Some(at) => Ok(self.all[at].context),
            None => Err(Self::exhausted(&mut course, &self.all)),
        }
    }

    fn chat(
        &self,
        request: &ChatRequest,
        on: &mut dyn FnMut(Delta),
        stop: &Stop,
    ) -> std::result::Result<Reply, Failure> {
        let need = tokens(request.messages, request);
        for _ in 0..MOST_TRIES {
            if stop.is_set() {
                return Err(Failure::Stopped);
            }
            let (at, news) = {
                let mut course = self.course();
                // The same model goes on as long as it can.
                let fits = |i: &usize| self.all[*i].context.is_none_or(|most| most > need);
                // Unless it would wait long for its limit per minute.
                let waiting = course.current.filter(|i| self.all[*i].waits());
                if let Some(i) = waiting {
                    let c = &self.all[i];
                    let wait = Some(c.provider.wait(&c.model).as_secs().max(1));
                    course.last = Some((i, Failure::Busy { wait }));
                }
                let Some(at) = course
                    .current
                    .filter(|i| fits(i) && waiting != Some(*i))
                    .or_else(|| self.pick(&course, need))
                else {
                    // Some are ready and only too small for all of this: the engine
                    // sums up what is old and asks again, instead of giving up.
                    let ready = |i| !course.out.iter().any(|(n, _)| *n == i);
                    if (0..self.all.len()).any(ready) {
                        return Err(Failure::ContextTooLong);
                    }
                    return Err(Self::exhausted(&mut course, &self.all));
                };
                let news = (course.told != Some(at)).then(|| self.why(&course, at));
                course.current = Some(at);
                course.told = Some(at);
                (at, news)
            };
            let c = &self.all[at];
            if let Some(why) = news {
                on(Delta::Chosen {
                    model: c.model.clone(),
                    context: c.context,
                    local: c.local,
                    why,
                });
            }
            let began = Instant::now();
            let asked = ChatRequest {
                model: &c.model,
                context: c.context.unwrap_or(request.context),
                ..*request
            };
            let failure = match c.provider.chat(&asked, on, stop) {
                Ok(reply) => {
                    self.course().unreadable = 0;
                    return Ok(reply);
                }
                Err(Failure::Stopped) => return Err(Failure::Stopped),
                Err(failure) => failure,
            };
            let mut course = self.course();
            let others = |course: &Course| {
                (0..self.all.len()).any(|i| i != at && !course.out.iter().any(|(n, _)| *n == i))
            };
            // Asking the same model again often helps here, so once more first.
            if matches!(failure, Failure::BadAnswer(_)) {
                course.unreadable += 1;
                if course.unreadable < 2 || !others(&course) {
                    return Err(failure);
                }
            }
            if matches!(failure, Failure::ContextTooLong) {
                let room = |i: usize| self.all[i].context > c.context;
                if !(0..self.all.len()).any(|i| room(i) && !course.out.iter().any(|(n, _)| *n == i))
                {
                    return Err(failure);
                }
            }
            for (i, other) in self.all.iter().enumerate() {
                let same = i == at || (whole_service(&failure) && other.service == c.service);
                if same && !course.out.iter().any(|(n, _)| *n == i) {
                    course.out.push((i, failure.clone()));
                }
            }
            course.unreadable = 0;
            course.current = None;
            course.last = Some((at, failure.clone()));
            drop(course);
            // The engine writes each of them down.
            on(Delta::Failed {
                model: c.model.clone(),
                failure,
                ms: began.elapsed().as_millis() as u64,
            });
        }
        Err(Self::exhausted(&mut self.course(), &self.all))
    }
}

/// How a model did here lately.
struct Past {
    good: i64,
    bad: i64,
    trouble: bool,
    seconds: Option<f64>,
    /// It cannot work here at all, and that was only found out by trying.
    hopeless: bool,
    /// No company runs it under the user's rules.
    no_route: bool,
    lost: f64,
}

impl Store {
    fn past(&self, model: &str) -> Result<Past> {
        // One bad task says little, so two good ones are added in thought.
        let lost = self.db.query_row(
            "SELECT count(CASE WHEN state = 'stuck' THEN 1 END) * 1.0 / (count(*) + 2)
             FROM (SELECT state FROM runs WHERE model = ?1 AND state IN ('done', 'stuck')
                   ORDER BY id DESC LIMIT 20)",
            [model],
            |r| r.get(0),
        )?;
        const AGO: &str = "CAST(1000 * unixepoch('subsec') AS INTEGER) -";
        Ok(self.db.query_row(
            &format!(
                "SELECT count(*) - count(problem), count(problem),
                        coalesce(max(CASE WHEN problem IS NOT NULL AND at > {AGO} 300000 THEN 1 END), 0),
                        avg(CASE WHEN problem IS NULL THEN ms END) / 1000.0,
                        coalesce(max(CASE WHEN at > {AGO} 86400000 AND problem IN
                            ('costs', 'credit', 'missing', 'no_route', 'no_tools', 'refused', 'memory')
                            THEN 1 END), 0),
                        coalesce(max(CASE WHEN at > {AGO} 86400000 AND problem = 'no_route' THEN 1 END), 0)
                 FROM (SELECT * FROM requests WHERE model = ?1 ORDER BY id DESC LIMIT 50)"
            ),
            [model],
            |r| {
                Ok(Past {
                    good: r.get(0)?,
                    bad: r.get(1)?,
                    trouble: r.get::<_, i64>(2)? > 0,
                    seconds: r.get(3)?,
                    hopeless: r.get::<_, i64>(4)? > 0,
                    no_route: r.get::<_, i64>(5)? > 0,
                    lost,
                })
            },
        )?)
    }
}

/// Everything that is free and ready right now.
/// `context` is what the user lets a model on this PC hold, because of its memory.
pub fn open(store: &Mutex<Store>, keys: &Keys, text: &str, context: u64) -> Result<Auto> {
    let lock = || store.lock().unwrap_or_else(|e| e.into_inner());
    let mut all = Vec::new();
    let mut shut: Vec<(String, String)> = Vec::new();
    let mut add = |c: Candidate| -> Result<()> {
        let past = lock().past(&c.model)?;
        if let (true, Some(maker)) = (past.no_route, c.maker()) {
            shut.push((c.service.clone(), maker.to_string()));
        }
        if !past.hopeless {
            all.push(Candidate {
                good: past.good,
                bad: past.bad,
                trouble: past.trouble,
                seconds: past.seconds,
                lost: past.lost,
                ..c
            });
        }
        Ok(())
    };
    if let ollama::Status::Running { models } = ollama::status(ollama::local()) {
        let provider: Arc<dyn Provider> = Arc::new(Ollama::default());
        for m in models {
            if m.remote || m.tools != Some(true) {
                continue;
            }
            let wished = m.context.map_or(context, |n| n.min(context));
            // One that could freeze the PC is never picked by the app itself.
            let fit = ollama::room_without(ollama::local(), &m.name).map_or(Some(wished), |pc| {
                crate::fits::context(pc, m.size, m.per_token, wished)
            });
            let Some(fit) = fit else { continue };
            // A file holds about 1.6 billion parameters in a gigabyte.
            let size = size_of(&m.name).or(Some(m.size as f64 / 1e9 * 1.6));
            add(Candidate {
                title: m.name.clone(),
                model: m.name,
                service: "ollama".into(),
                place: "Ollama".into(),
                local: true,
                context: Some(fit),
                size,
                gone: None,
                good: 0,
                bad: 0,
                trouble: false,
                shut: false,
                seconds: None,
                lost: 0.0,
                provider: provider.clone(),
            })?;
        }
    }
    let local_only = lock().local_only()?;
    let services = lock().providers()?;
    for view in services {
        // At a service the user entered, nobody knows what a model costs.
        let free_place = view.local || view.mixed || providers::free_plan(&view.id);
        if !free_place || (local_only && !view.local) {
            continue;
        }
        let gone = lock().meter(&view.id)?.map(|m| m.share);
        if gone.is_some_and(|g| g >= 1.0) {
            continue;
        }
        // A key that cannot be read is no reason to fail the whole task.
        let Ok(service) = providers::service(store, keys, &view.id) else {
            continue;
        };
        let provider: Arc<dyn Provider> = service.0;
        for m in service.1.models {
            let usable = m.tools != Some(false) && (!view.mixed || m.free == Some(true));
            if !usable {
                continue;
            }
            let model = format!("{}::{}", view.id, m.name);
            add(Candidate {
                title: people_name(&m.name, m.title.as_deref()),
                size: size_of(&m.name),
                model,
                service: view.id.clone(),
                place: view.name.clone(),
                local: view.local,
                context: m.context,
                gone,
                good: 0,
                bad: 0,
                trouble: false,
                shut: false,
                seconds: None,
                lost: 0.0,
                provider: provider.clone(),
            })?;
        }
    }
    for c in &mut all {
        c.shut = c
            .maker()
            .is_some_and(|m| shut.iter().any(|(s, maker)| *s == c.service && maker == m));
    }
    Ok(Auto::new(classify(text), all))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::provider::Role;

    #[test]
    fn guesses_what_a_task_is_from_its_words() {
        for (text, label, weight) in [
            ("What does this project do?", "a question", 0),
            ("explain how login works", "a question", 0),
            ("Fix the crash when I press save", "finding a mistake", 2),
            ("why is the total wrong?", "finding a mistake", 2),
            ("Refactor the database code", "a larger change", 2),
            ("Write tests for the parser", "writing tests", 1),
            ("Fix a typo in the title", "a small change", 0),
            ("rename the button", "a small change", 0),
            ("Add a dark mode", "writing code", 1),
            ("How about you add a button?", "writing code", 1),
            ("", "a short message", 0),
            ("hi", "a short message", 0),
            ("Explain every line of split.test.js", "a question", 0),
            ("Add tests for the parser", "writing tests", 1),
            ("help me with my homework bro", "something to talk about", 0),
            ("a cat quiz", "something new to make", 1),
            ("make a game with crash sounds", "something new to make", 1),
        ] {
            let work = classify(text);
            assert_eq!((work.label, work.weight), (label, weight), "{text}");
        }
    }

    #[test]
    fn reads_the_size_from_the_name() {
        for (name, size) in [
            ("qwen3:4b", Some(4.0)),
            ("openrouter::maker/big-120b:free", Some(120.0)),
            ("@cf/qwen/qwen3-30b-a3b-fp8", Some(30.0)),
            ("deepseek-r1:1.5b", Some(1.5)),
            ("glm-4.7-flash", None),
            ("gpt-oss", None),
        ] {
            assert_eq!(size_of(name), size, "{name}");
        }
    }

    /// Answers with what it was given, in order, and then always the same.
    struct Fake(Mutex<Vec<Failure>>);

    impl Provider for Fake {
        fn name(&self) -> &str {
            "Fake"
        }
        fn check(&self, _: &str) -> std::result::Result<Option<u64>, Failure> {
            Ok(None)
        }
        fn chat(
            &self,
            request: &ChatRequest,
            _: &mut dyn FnMut(Delta),
            _: &Stop,
        ) -> std::result::Result<Reply, Failure> {
            let next = self.0.lock().unwrap().pop();
            match next {
                Some(failure) => Err(failure),
                None => Ok(Reply {
                    text: request.model.into(),
                    ..Reply::default()
                }),
            }
        }
    }

    fn model(service: &str, name: &str, failures: Vec<Failure>) -> Candidate {
        let name = format!("{service}::{name}");
        Candidate {
            size: size_of(&name),
            title: name.rsplit("::").next().unwrap_or(&name).to_string(),
            model: name,
            service: service.into(),
            place: service.to_uppercase(),
            local: service == "here",
            context: Some(64_000),
            gone: Some(0.0),
            good: 0,
            bad: 0,
            trouble: false,
            shut: false,
            seconds: None,
            lost: 0.0,
            provider: Arc::new(Fake(Mutex::new(failures))),
        }
    }

    const HARD: Work = Work {
        label: "finding a mistake",
        weight: 2,
        visible: false,
    };

    const GAME: Work = Work {
        label: "something new to make",
        weight: 1,
        visible: true,
    };

    #[test]
    fn knows_when_something_to_look_at_is_made() {
        for text in [
            "a snake game where the snake is a cat",
            "make me a website for my dog",
            "make the background blue",
            "fix the score",
        ] {
            assert!(classify(text).visible, "{text}");
        }
        for text in [
            "Refactor the database code",
            "what is a good snake game",
            "Write tests for the parser",
            "hi",
        ] {
            assert!(!classify(text).visible, "{text}");
        }
    }

    #[test]
    fn games_go_to_models_that_are_good_at_them() {
        let all = || {
            vec![
                model("a", "openai/gpt-oss-120b:free", vec![]),
                model("a", "z-ai/glm-5.3:free", vec![]),
                model("a", "small-8b", vec![]),
            ]
        };
        let pick = |work: Work, all: Vec<Candidate>| {
            let (reply, why) = ask(&Auto::new(work, all), "go");
            (reply.unwrap().text, why[0].clone())
        };
        let (name, why) = pick(GAME, all());
        assert_eq!(name, "a::z-ai/glm-5.3:free");
        assert_eq!(
            why,
            "This looks like something new to make. It did well with games and pages before."
        );
        // For everything else the size counts as before.
        assert_eq!(pick(HARD, all()).0, "a::openai/gpt-oss-120b:free");
        // Cloudflare's three.
        let cloud = [
            "@cf/openai/gpt-oss-120b",
            "@cf/openai/gpt-oss-20b",
            "@cf/zai-org/glm-4.7-flash",
        ];
        let cloud = cloud.map(|n| model("cloudflare", n, vec![])).into();
        assert_eq!(pick(GAME, cloud).0, "cloudflare::@cf/zai-org/glm-4.7-flash");
        // A tiny one of a good family gets no praise.
        assert!(model("here", "qwen4:4b", vec![]).taste() < 0.0);
        assert!(model("here", "qwen4:35b", vec![]).taste() > 0.0);
    }

    /// Seen in real use: a small one had answered "hi" and then got the game
    /// too, and made an empty box.
    #[test]
    fn a_weak_one_that_said_hi_does_not_get_the_game() {
        let mut nano = model("kilo", "nvidia/nemotron-3-nano-omni-30b-a3b:free", vec![]);
        nano.good = 6;
        nano.seconds = Some(2.0);
        let all = vec![
            nano,
            model("kilo", "nvidia/nemotron-3.5-lightning:free", vec![]),
            model("kilo", "nvidia/nemotron-3.5-super-vl:free", vec![]),
        ];
        assert_eq!(
            ask(&Auto::new(GAME, all), "go").0.unwrap().text,
            "kilo::nvidia/nemotron-3.5-super-vl:free"
        );
    }

    /// "make a discord bot" went to the small one because of the size in its name.
    #[test]
    fn a_weak_one_writes_no_code_while_a_better_one_is_free() {
        let all = || {
            vec![
                model("kilo", "nvidia/nemotron-3-nano-omni-30b-a3b:free", vec![]),
                model("kilo", "nvidia/nemotron-3.5-super-vl:free", vec![]),
            ]
        };
        let pick = |text: &str, all| ask(&Auto::new(classify(text), all), "go").0.unwrap().text;
        let bot = "make a discord bot that says hello and run it";
        assert!(!classify(bot).visible);
        assert_eq!(pick(bot, all()), "kilo::nvidia/nemotron-3.5-super-vl:free");
        // Alone, or when the better one has trouble, it still has to do.
        let mut tired = all();
        tired[1].trouble = true;
        assert!(pick(bot, tired).contains("nano"));
        tired = all();
        tired.pop();
        assert!(pick(bot, tired).contains("nano"));
        assert!(pick("hi", all()).contains("nano"));
    }

    #[test]
    fn taste_beats_neither_success_here_nor_a_limit() {
        let good = || model("b", "z-ai/glm-5.3:free", vec![]);
        // Even a tiny one that answered here lately stays.
        for name in ["openai/gpt-oss-120b", "tiny-1b"] {
            let mut proven = model("a", name, vec![]);
            proven.good = 1;
            let auto = Auto::new(GAME, vec![good(), proven]);
            assert_eq!(ask(&auto, "go").0.unwrap().text, format!("a::{name}"));
        }
        let other = || model("a", "openai/gpt-oss-120b", vec![]);
        let mut nearly = good();
        nearly.gone = Some(0.9);
        let mut trouble = good();
        trouble.trouble = true;
        let mut shut = good();
        shut.shut = true;
        let mut waits = good();
        waits.provider = Arc::new(Paced(Duration::from_secs(40)));
        for held in [nearly, trouble, shut, waits] {
            let auto = Auto::new(GAME, vec![held, other()]);
            assert_eq!(ask(&auto, "go").0.unwrap().text, "a::openai/gpt-oss-120b");
        }
        // Alone it is used all the same.
        let mut alone = good();
        alone.gone = Some(0.9);
        assert!(ask(&Auto::new(GAME, vec![alone]), "go").0.is_ok());
    }

    fn ask(auto: &Auto, text: &str) -> (std::result::Result<Reply, Failure>, Vec<String>) {
        let mut seen = Vec::new();
        let request = ChatRequest {
            model: AUTO,
            messages: &[Message::new(Role::User, text)],
            tools: &[],
            context: 64_000,
            think: None,
            brief: false,
            temperature: 0.1,
            keep_minutes: 5,
        };
        let reply = auto.chat(
            &request,
            &mut |d| match d {
                Delta::Chosen { why, .. } => seen.push(why),
                Delta::Failed { model, failure, .. } => {
                    seen.push(format!("{model} {}", failure.kind()))
                }
                _ => {}
            },
            &Stop::default(),
        );
        (reply, seen)
    }

    /// Always answers, but would have to wait this long for its limit per minute.
    struct Paced(Duration);

    impl Provider for Paced {
        fn name(&self) -> &str {
            "Paced"
        }
        fn wait(&self, _: &str) -> Duration {
            self.0
        }
        fn check(&self, _: &str) -> std::result::Result<Option<u64>, Failure> {
            Ok(None)
        }
        fn chat(
            &self,
            request: &ChatRequest,
            _: &mut dyn FnMut(Delta),
            _: &Stop,
        ) -> std::result::Result<Reply, Failure> {
            Ok(Reply {
                text: request.model.into(),
                ..Reply::default()
            })
        }
    }

    #[test]
    fn a_model_that_must_wait_long_gives_way_to_one_that_is_ready() {
        let mut big = model("far", "big-120b", vec![]);
        big.provider = Arc::new(Paced(Duration::from_secs(40)));
        let small = model("near", "small-8b", vec![]);
        let auto = Auto::new(HARD, vec![big, small]);
        let (reply, _) = ask(&auto, "fix it");
        assert_eq!(reply.unwrap().text, "near::small-8b");

        // A short wait is fine, and alone it waits anyway.
        let mut big = model("far", "big-120b", vec![]);
        big.provider = Arc::new(Paced(Duration::from_secs(3)));
        let auto = Auto::new(HARD, vec![big, model("near", "small-8b", vec![])]);
        assert_eq!(ask(&auto, "fix it").0.unwrap().text, "far::big-120b");
        let mut alone = model("far", "big-120b", vec![]);
        alone.provider = Arc::new(Paced(Duration::from_secs(40)));
        let auto = Auto::new(HARD, vec![alone]);
        assert_eq!(ask(&auto, "fix it").0.unwrap().text, "far::big-120b");
    }

    #[test]
    fn a_hard_task_gets_the_largest_model_and_keeps_it() {
        let auto = Auto::new(
            HARD,
            vec![
                model("a", "x-8b", vec![]),
                model("b", "y-120b", vec![]),
                model("a", "z-30b", vec![]),
            ],
        );
        let (reply, seen) = ask(&auto, "hi");
        assert_eq!(reply.unwrap().text, "b::y-120b");
        assert_eq!(
            seen,
            ["This looks like finding a mistake. It is the largest free model that is ready."]
        );
        let (reply, seen) = ask(&auto, "more");
        assert_eq!(reply.unwrap().text, "b::y-120b");
        assert!(seen.is_empty(), "nothing new to say");
    }

    #[test]
    fn a_key_that_ran_out_is_named_and_nothing_else_advised() {
        let auto = Auto::new(HARD, vec![model("r", "x-8b", vec![Failure::BadKey])]);
        let (reply, _) = ask(&auto, "Hi");
        let Err(Failure::NothingFree(text)) = reply else {
            panic!("it answered")
        };
        assert!(text.contains("R no longer accepts your key") && !text.contains("Ollama"));
    }

    #[test]
    fn another_maker_is_tried_before_the_same_one_again() {
        let auto = Auto::new(
            HARD,
            vec![
                model("r", "big/one-70b", vec![Failure::NoRoute("rules".into())]),
                model("r", "big/two-60b", vec![Failure::NoRoute("rules".into())]),
                model("r", "other/three-20b", vec![]),
            ],
        );
        let (reply, chosen) = ask(&auto, "Fix it");
        assert!(reply.is_ok());
        let tried = |name: &str| chosen.iter().any(|c| c.contains(name));
        assert!(tried("one-70b") && !tried("two-60b"), "{chosen:?}");
        assert_eq!(maker("r::big/one"), Some("big"));
        assert_eq!(maker("qwen3:4b"), None);
    }

    #[test]
    fn short_messages_and_names_for_people() {
        assert_eq!(classify("hi").label, "a short message");
        assert_eq!(classify("thanks!").label, "a short message");
        assert_eq!(classify("fix the login").label, "finding a mistake");
        assert_eq!(
            classify("add a dark mode to the settings page").label,
            "writing code"
        );
        assert_eq!(
            people_name(
                "google/gemma-4-31b-it:free",
                Some("Google: Gemma 4 31B (free)")
            ),
            "Gemma 4 31B"
        );
        assert_eq!(people_name("maker/small:free", None), "small");
        assert_eq!(people_name("qwen3:4b", None), "qwen3:4b");
    }

    #[test]
    fn what_is_left_and_what_failed_counts() {
        let mut empty = model("a", "x-120b", vec![]);
        empty.gone = Some(0.98);
        empty.bad = 8;
        empty.trouble = true;
        let auto = Auto::new(HARD, vec![empty, model("b", "y-30b", vec![])]);
        assert_eq!(ask(&auto, "hi").0.unwrap().text, "b::y-30b");
    }

    #[test]
    fn goes_on_elsewhere_when_a_free_amount_is_used_up() {
        let used = Failure::UsedUp { wait: Some(9000) };
        let auto = Auto::new(
            HARD,
            vec![
                model("a", "x-120b", vec![used]),
                // At the same service, so not worth a try.
                model("a", "x-70b", vec![]),
                model("b", "y-8b", vec![]),
            ],
        );
        let (reply, seen) = ask(&auto, "hi");
        assert_eq!(reply.unwrap().text, "b::y-8b");
        assert_eq!(seen[1], "a::x-120b used_up");
        assert_eq!(
            seen[2],
            "x-120b at A can't go on: its free amount is used up. It is the only free model that is ready."
        );
    }

    #[test]
    fn says_so_when_nobody_is_left_and_never_goes_round_in_circles() {
        let down = || Failure::Down("x".into());
        let auto = Auto::new(
            HARD,
            vec![
                model("a", "x-8b", vec![down(), down()]),
                model("b", "y-4b", vec![down(), down()]),
            ],
        );
        let (reply, seen) = ask(&auto, "hi");
        let Err(Failure::NothingFree(text)) = reply else {
            panic!("somebody answered");
        };
        assert!(
            text.contains("A (it had a problem), B (it had a problem)"),
            "{text}"
        );
        assert_eq!(seen.len(), 4, "{seen:?}");
        assert!(matches!(
            Auto::new(HARD, vec![]).check(AUTO),
            Err(Failure::NothingFree(_))
        ));
    }

    #[test]
    fn a_short_pause_is_better_than_giving_up() {
        let busy = Failure::Busy { wait: Some(7) };
        let auto = Auto::new(HARD, vec![model("a", "x-8b", vec![busy.clone()])]);
        assert_eq!(ask(&auto, "hi").0.unwrap_err(), busy);
        // After the pause it is asked again.
        assert_eq!(ask(&auto, "hi").0.unwrap().text, "a::x-8b");
    }

    #[test]
    fn a_long_task_goes_to_a_model_that_can_hold_it() {
        let mut small = model("a", "x-120b", vec![]);
        small.context = Some(8_000);
        let auto = Auto::new(HARD, vec![small, model("b", "y-4b", vec![])]);
        assert_eq!(ask(&auto, "hi").0.unwrap().text, "a::x-120b");
        let long = "word ".repeat(10_000);
        assert_eq!(ask(&auto, &long).0.unwrap().text, "b::y-4b");
        // With none that can, the engine is asked to make room, and goes on.
        let mut small = model("a", "x-8b", vec![]);
        small.context = Some(8_000);
        let auto = Auto::new(HARD, vec![small]);
        let full = ask(&auto, &long).0.unwrap_err();
        assert_eq!(full, Failure::ContextTooLong);
        assert_eq!(ask(&auto, "hi").0.unwrap().text, "a::x-8b");
    }

    #[test]
    fn knows_whether_anything_could_leave_the_pc() {
        let here = || model("here", "x-4b", vec![]);
        assert!(Auto::new(HARD, vec![here()]).local());
        let both = Auto::new(
            HARD,
            vec![here(), model("b", "y", vec![]), model("a", "z", vec![])],
        );
        assert!(!both.local());
        assert_eq!(both.places(), "A or B");
    }

    #[cfg(windows)]
    #[test]
    fn never_offers_itself_a_model_that_costs_money() {
        use crate::openai::tests::serve;
        let t = tempfile::tempdir().unwrap();
        let store = Mutex::new(Store::open(&t.path().join("app.db")).unwrap());
        let keys = Keys::new(t.path().join("keys"));
        // The same rules as for OpenRouter, written straight into the list.
        let (_address, _told) = serve(vec![]);
        let models = r#"[{"name":"a:free","title":null,"context":64000,"tools":true,"free":true,"price":[0,0]},
            {"name":"b","title":null,"context":64000,"tools":true,"free":false,"price":[1,2]},
            {"name":"c","title":null,"context":64000,"tools":true,"free":null,"price":null}]"#;
        let now = "CAST(1000 * unixepoch('subsec') AS INTEGER)";
        let insert = |id: &str, address: &str| {
            let sql = format!("INSERT INTO providers VALUES (?1, ?1, ?2, ?3, {now}, 1, 1, 1)");
            let store = store.lock().unwrap();
            store.db.execute(&sql, [id, address, models]).unwrap();
        };
        insert("openrouter", "https://openrouter.ai/api/v1");
        insert("own-1", "https://somewhere.invalid/v1");
        // Not even with a list that calls a model free.
        insert("chatgpt", "https://api.openai.com/v1");
        insert("anthropic", "https://api.anthropic.com/v1");
        insert("opencode", "https://opencode.ai/inference/openai/v1");
        insert("own-2", "http://localhost:9/v1");
        let names = || -> Vec<String> {
            let auto = open(&store, &keys, "hi", 16_384).unwrap();
            let elsewhere = auto.all.into_iter().filter(|c| c.service != "ollama");
            elsewhere.map(|c| c.model).collect()
        };
        // Paid models are allowed here by hand, and still not picked.
        assert_eq!(
            names(),
            [
                "openrouter::a:free",
                "own-2::a:free",
                "own-2::b",
                "own-2::c"
            ]
        );
        store.lock().unwrap().set_local_only(true).unwrap();
        assert_eq!(names(), ["own-2::a:free", "own-2::b", "own-2::c"]);
    }
}
