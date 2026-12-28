//! What is kept about a task's runs. The steps are both what the user sees and
//! what the model is told again later, so the two can never disagree.

use super::{command::Outcome, diff::Diff, policy::Mode, provider::ToolCall};
use crate::{Error, ErrorCode, Result, Store};
use rusqlite::{params, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunState {
    Working,
    /// Needs the user's answer.
    Waiting,
    Done,
    Stopped,
    Failed,
    /// Gave up after too many rounds or going in circles.
    Stuck,
    /// The app closed while it was running.
    Interrupted,
}

impl RunState {
    pub fn active(self) -> bool {
        matches!(self, Self::Working | Self::Waiting)
    }

    pub(super) fn name(self) -> String {
        serde_json::to_value(self)
            .ok()
            .and_then(|v| v.as_str().map(str::to_string))
            .unwrap_or_default()
    }

    fn from_name(name: &str) -> Self {
        serde_json::from_value(name.into()).unwrap_or(Self::Interrupted)
    }
}

/// Whether the result was checked, worked out from what really ran.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum Check {
    /// No file was changed, so there is nothing to check.
    #[default]
    NothingChanged,
    Passed {
        command: String,
    },
    Failed {
        command: String,
    },
    /// No command ran after the last change.
    NotRun,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Run {
    pub id: i64,
    pub task: i64,
    pub state: RunState,
    pub model: String,
    pub mode: Mode,
    /// Tokens the model could hold in this run.
    pub context: u64,
    pub started: i64,
    pub ended: Option<i64>,
    /// Why it ended, in words, unless it simply finished.
    pub note: Option<String>,
    pub check: Check,
    /// Counted by the provider. `None` when it did not say.
    pub tokens_read: Option<u64>,
    pub tokens_written: Option<u64>,
    /// How long writing the answers took, measured by the provider.
    pub write_ms: Option<u64>,
    /// How much of the context the last question filled.
    pub filled: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolState {
    Waiting,
    Running,
    Done,
    Failed,
    Refused,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FileDoes {
    Create,
    Edit,
    Delete,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FileDiff {
    pub path: String,
    pub does: FileDoes,
    /// Empty when the file is not text.
    pub diff: Diff,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Question {
    pub why: String,
    pub always: bool,
    /// The kind of this command, see `alike.rs`: "always" is possible for it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alike: Option<String>,
    /// All steps of a recipe that one yes would cover, this one with them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub together: Vec<String>,
}

impl Question {
    pub fn new(why: impl Into<String>, always: bool) -> Self {
        Self {
            why: why.into(),
            always,
            alike: None,
            together: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Decision {
    /// The user said yes to this one.
    Once,
    /// The user said yes to this command from now on.
    Always,
    /// Also to others of its kind.
    Alike,
    /// To the steps of a recipe, for this run.
    Together,
    /// The user had allowed this command, or ordinary changes, before.
    Before,
    Refused,
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolStep {
    pub call: ToolCall,
    pub state: ToolState,
    /// A few words for the user.
    pub title: String,
    /// What the model is told.
    pub result: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub question: Option<Question>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision: Option<Decision>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<FileDiff>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome: Option<Outcome>,
    /// Parts of the proposed change the user did not want.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub left_out: usize,
    /// Files a command changed by itself. Undo does not cover them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub touched: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub helper: Option<Helper>,
    /// What the app saw on a page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub looked: Option<super::looked::Looked>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub card: Option<Card>,
    /// Pictures a tool of a connector gave back.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pictures: Vec<Shown>,
}

impl ToolStep {
    /// The same step with every sign that hides something written out, such as
    /// `[U+202E]`. Only for what is shown: what is carried out is kept apart.
    pub(super) fn with_nothing_hidden(self) -> Self {
        use super::command::plain_to_see;
        use serde_json::Value;
        fn walk(value: &mut Value) {
            match value {
                Value::String(text) => *text = plain_to_see(text),
                Value::Array(all) => all.iter_mut().for_each(walk),
                Value::Object(all) => {
                    let old = std::mem::take(all);
                    for (key, mut value) in old {
                        walk(&mut value);
                        all.insert(plain_to_see(&key), value);
                    }
                }
                _ => {}
            }
        }
        let Ok(mut value) = serde_json::to_value(&self) else {
            return self;
        };
        walk(&mut value);
        serde_json::from_value(value).unwrap_or(self)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HelperKind {
    /// Finds something in the project.
    Scout,
    /// Looks at what was changed with fresh eyes.
    Reviewer,
}

/// The name of a picture a tool gave back, see `pictures.rs`.
pub type Shown = String;

/// What a question about a program of this PC is about, for the window. All of
/// it comes from the app's own list, none of it from the model.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "card", rename_all = "snake_case")]
pub enum Card {
    Connect {
        program: String,
        name: String,
        /// What the yes allows.
        may: String,
        /// What only the person can switch on.
        steps: Vec<String>,
        command: String,
        /// It needs a key the app does not have yet, and where it is found.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        key: Option<String>,
    },
    Install {
        program: String,
        name: String,
        source: String,
        /// Exactly what the yes allows. Empty: only by hand, from the page.
        commands: Vec<String>,
        page: String,
        /// A game engine: the same can be made for the browser.
        engine: bool,
        /// It lies among the downloads, and the person can point to it.
        loose: bool,
    },
    /// Searching the web, which goes through a service on the internet.
    Search {
        name: String,
        /// What happens to what is searched for.
        may: String,
        /// What it would look for first.
        query: String,
        command: String,
    },
}

/// A helper the agent sent out, and where it has been.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Helper {
    pub kind: HelperKind,
    pub looked: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Body {
    User {
        text: String,
        /// Names of pictures added to the message, see `pictures.rs`.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        pictures: Vec<String>,
    },
    /// `cut`: stopped or broken off before the end.
    Say {
        text: String,
        #[serde(default)]
        cut: bool,
    },
    Thought {
        text: String,
        ms: u64,
    },
    Plan {
        steps: Vec<String>,
        done: usize,
        call: ToolCall,
    },
    Tool(Box<ToolStep>),
    /// A chat without a folder needs one now: a card to make it. `call`: the
    /// model asked for it, otherwise the app saw it by itself.
    Offer {
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        call: Option<ToolCall>,
    },
    /// The app told the model something, for example to check its work.
    /// Free Auto picked a model, at the start or because another one gave up.
    Chosen {
        model: String,
        why: String,
    },
    Note {
        /// The same for the user.
        title: String,
        text: String,
    },
    /// Results of steps up to `upto` are no longer sent to the model in full.
    Trimmed {
        upto: i64,
        count: usize,
    },
    /// Everything up to `upto` now reaches the model as a summary by the app.
    Condensed {
        upto: i64,
        count: usize,
        /// What the model wrote about it, when the user wants that. The app's
        /// own summary from facts is sent as well.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        story: Option<String>,
    },
    /// The user changed an earlier message. Steps from `from` up to this one
    /// were replaced: they are shown, but the model no longer gets them.
    Rewound {
        from: i64,
        /// Files that still have changes from the replaced part.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        kept: Vec<String>,
        /// Commands that already ran there.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        ran: Vec<String>,
    },
}

#[derive(Debug, Clone, Serialize)]
pub struct Step {
    pub id: i64,
    pub run: i64,
    /// Which answer of the model it belongs to.
    pub turn: i64,
    pub created: i64,
    pub body: Body,
}

#[derive(Debug, Serialize)]
pub struct History {
    pub runs: Vec<Run>,
    pub steps: Vec<Step>,
    /// Runs with changes that can be undone, and runs whose changes were undone.
    pub undoable: Vec<i64>,
    pub undone: Vec<i64>,
}

const NOW: &str = "CAST(1000 * unixepoch('subsec') AS INTEGER)";
const RUN: &str = "id, task_id, state, model, mode, context, started, ended, note, outcome_check, tokens_read, tokens_written, filled, write_ms";

fn read_run(r: &Row) -> rusqlite::Result<Run> {
    let parsed = |text: String| serde_json::from_str(&text).ok();
    Ok(Run {
        id: r.get(0)?,
        task: r.get(1)?,
        state: RunState::from_name(&r.get::<_, String>(2)?),
        model: r.get(3)?,
        mode: match r.get::<_, String>(4)?.as_str() {
            "edits" => Mode::Edits,
            "auto" => Mode::Auto,
            "plan" => Mode::Plan,
            _ => Mode::Ask,
        },
        context: r.get::<_, i64>(5)? as u64,
        started: r.get(6)?,
        ended: r.get(7)?,
        note: r.get(8)?,
        check: r
            .get::<_, Option<String>>(9)?
            .and_then(parsed)
            .unwrap_or_default(),
        tokens_read: r.get::<_, Option<i64>>(10)?.map(|n| n as u64),
        tokens_written: r.get::<_, Option<i64>>(11)?.map(|n| n as u64),
        filled: r.get::<_, Option<i64>>(12)?.map(|n| n as u64),
        write_ms: r.get::<_, Option<i64>>(13)?.map(|n| n as u64),
    })
}

fn mode_name(mode: Mode) -> &'static str {
    match mode {
        Mode::Edits => "edits",
        Mode::Auto => "auto",
        Mode::Plan => "plan",
        Mode::Ask => "ask",
    }
}

fn to_json(value: &impl Serialize) -> Result<String> {
    serde_json::to_string(value).map_err(|e| Error::new(ErrorCode::Storage, e.to_string()))
}

impl Store {
    pub fn start_run(&self, task: i64, model: &str, mode: Mode, context: u64) -> Result<Run> {
        Ok(self.db.query_row(
            &format!(
                "INSERT INTO runs (task_id, state, model, mode, context, started)
                 VALUES (?1, 'working', ?2, ?3, ?4, {NOW}) RETURNING {RUN}"
            ),
            params![task, model, mode_name(mode), context as i64],
            read_run,
        )?)
    }

    /// Saves a run and returns it as stored.
    pub fn save_run(&self, run: &Run) -> Result<Run> {
        Ok(self.db.query_row(
            &format!(
                "UPDATE runs SET state = ?2, note = ?3, outcome_check = ?4, tokens_read = ?5,
                 tokens_written = ?6, filled = ?7, write_ms = ?9,
                 model = ?10, mode = ?11, context = ?12,
                 ended = CASE WHEN ?8 THEN NULL ELSE coalesce(ended, {NOW}) END
                 WHERE id = ?1 RETURNING {RUN}"
            ),
            params![
                run.id,
                run.state.name(),
                run.note,
                to_json(&run.check)?,
                run.tokens_read.map(|n| n as i64),
                run.tokens_written.map(|n| n as i64),
                run.filled.map(|n| n as i64),
                run.state.active(),
                run.write_ms.map(|n| n as i64),
                run.model,
                mode_name(run.mode),
                run.context as i64,
            ],
            read_run,
        )?)
    }

    pub fn add_step(&self, run: i64, turn: i64, body: Body) -> Result<Step> {
        let (id, created) = self.db.query_row(
            &format!(
                "INSERT INTO steps (run_id, turn, body, created) VALUES (?1, ?2, ?3, {NOW})
                 RETURNING id, created"
            ),
            params![run, turn, to_json(&body)?],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok(Step {
            id,
            run,
            turn,
            created,
            body,
        })
    }

    pub fn save_step(&self, step: &Step) -> Result<()> {
        self.db.execute(
            "UPDATE steps SET body = ?2 WHERE id = ?1",
            params![step.id, to_json(&step.body)?],
        )?;
        Ok(())
    }

    pub fn steps(&self, task: i64) -> Result<Vec<Step>> {
        let mut q = self.db.prepare(
            "SELECT s.id, s.run_id, s.turn, s.created, s.body FROM steps s
             JOIN runs r ON r.id = s.run_id WHERE r.task_id = ?1 ORDER BY s.id",
        )?;
        let rows = q.query_map([task], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get::<_, String>(4)?,
            ))
        })?;
        let mut steps = Vec::new();
        for row in rows {
            let (id, run, turn, created, body) = row?;
            let body = serde_json::from_str(&body).map_err(|e| {
                Error::new(
                    ErrorCode::Storage,
                    format!("A saved step of this task is damaged: {e}"),
                )
            })?;
            steps.push(Step {
                id,
                run,
                turn,
                created,
                body,
            });
        }
        Ok(steps)
    }

    pub fn history(&self, task: i64) -> Result<History> {
        let mut q = self.db.prepare(&format!(
            "SELECT {RUN} FROM runs WHERE task_id = ?1 ORDER BY id"
        ))?;
        let runs = q
            .query_map([task], read_run)?
            .collect::<rusqlite::Result<_>>()?;
        let with = |state: &str| -> Result<Vec<i64>> {
            let mut q = self.db.prepare(
                "SELECT DISTINCT run_id FROM changes WHERE state = ?2
                 AND run_id IN (SELECT id FROM runs WHERE task_id = ?1)",
            )?;
            let ids = q
                .query_map(params![task, state], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            Ok(ids)
        };
        Ok(History {
            runs,
            steps: self.steps(task)?,
            undoable: with("applied")?,
            undone: with("undone")?,
        })
    }

    /// The task and project a run belongs to.
    pub fn run_owner(&self, run: i64) -> Result<(i64, i64)> {
        self.db
            .query_row(
                "SELECT t.id, t.project_id FROM runs r JOIN tasks t ON t.id = r.task_id WHERE r.id = ?1",
                [run],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "That run no longer exists."))
    }

    /// Runs that were still going when the app closed. Their steps get an end,
    /// so nothing looks as if it were still happening.
    pub fn close_interrupted_runs(&self) -> Result<Vec<i64>> {
        let mut q = self
            .db
            .prepare("SELECT id, task_id FROM runs WHERE state IN ('working', 'waiting')")?;
        let open: Vec<(i64, i64)> = q
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        for (run, task) in &open {
            for mut step in self.steps(*task)?.into_iter().filter(|s| s.run == *run) {
                let Body::Tool(tool) = &mut step.body else {
                    continue;
                };
                tool.result = match tool.state {
                    ToolState::Waiting => "The app was closed before the user answered. Nothing was done.",
                    ToolState::Running => "The app was closed while this was going on. Check what is really there before you go on.",
                    _ => continue,
                }
                .into();
                tool.state = ToolState::Failed;
                tool.question = None;
                self.save_step(&step)?;
            }
            self.db.execute(
                &format!(
                    "UPDATE runs SET state = 'interrupted', ended = {NOW},
                     note = 'The app was closed while this was running.' WHERE id = ?1"
                ),
                [run],
            )?;
        }
        Ok(open.into_iter().map(|(run, _)| run).collect())
    }

    pub fn allow_command(&self, project: i64, command: &str) -> Result<()> {
        self.db.execute(
            &format!(
                "INSERT INTO allowed_commands VALUES (?1, ?2, {NOW})
                 ON CONFLICT(project_id, command) DO UPDATE SET allowed = excluded.allowed"
            ),
            params![project, command],
        )?;
        Ok(())
    }

    pub fn allowed_commands(&self, project: i64) -> Result<Vec<String>> {
        let mut q = self.db.prepare(
            "SELECT command FROM allowed_commands WHERE project_id = ?1 ORDER BY command",
        )?;
        let all = q
            .query_map([project], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(all)
    }

    pub fn forget_command(&self, project: i64, command: &str) -> Result<()> {
        self.db.execute(
            "DELETE FROM allowed_commands WHERE project_id = ?1 AND command = ?2",
            params![project, command],
        )?;
        Ok(())
    }

    /// Whether a command is allowed, and which files the agent changed since then.
    pub fn command_permission(&self, project: i64, command: &str) -> Result<Option<Vec<String>>> {
        let Some(since) = self
            .db
            .query_row(
                "SELECT allowed FROM allowed_commands WHERE project_id = ?1 AND command = ?2",
                params![project, command],
                |r| r.get::<_, i64>(0),
            )
            .optional()?
        else {
            return Ok(None);
        };
        let mut q = self.db.prepare(
            "SELECT DISTINCT c.path FROM changes c JOIN runs r ON r.id = c.run_id
             JOIN tasks t ON t.id = r.task_id
             WHERE t.project_id = ?1 AND c.created >= ?2 AND c.state <> 'undone'",
        )?;
        let paths = q
            .query_map(params![project, since], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(Some(paths))
    }
}
