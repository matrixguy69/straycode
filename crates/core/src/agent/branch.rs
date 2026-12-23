//! Going on from an earlier point of a conversation: in the same task (a
//! message is changed and sent again) or in a new one (a fork).
//!
//! Nothing is ever deleted. What a changed message replaces stays in the
//! history, only the model no longer gets it.

use super::{
    changes,
    record::{Body, Run, RunState, Step, ToolState},
};
use crate::{
    store::{Task, TaskInput},
    Error, ErrorCode, Project, Result, Store,
};
use rusqlite::params;

/// Commands named to the model at most.
const MOST_COMMANDS: usize = 20;

/// The user changed an earlier message and sends it again.
pub struct Rewind<'a> {
    /// The step of the message that is replaced.
    pub step: i64,
    /// Also takes back the file changes made since, in this project.
    pub undo: Option<&'a Project>,
}

/// Where a rewind begins, checked before anything is written.
pub(super) struct Point {
    from: i64,
    run: i64,
    /// It is what the task began with.
    pub opening: bool,
}

/// Steps that still count, without those replaced by a changed message.
pub fn current(steps: Vec<Step>) -> Vec<Step> {
    let gone: Vec<_> = steps
        .iter()
        .filter_map(|s| match s.body {
            Body::Rewound { from, .. } if from < s.id => Some(from..s.id),
            _ => None,
        })
        .collect();
    if gone.is_empty() {
        return steps;
    }
    steps
        .into_iter()
        .filter(|s| !gone.iter().any(|g| g.contains(&s.id)))
        .collect()
}

/// What the model has to know about the part that was set aside, so it neither
/// trusts old file contents nor repeats what already happened.
pub fn rewound_note(kept: &[String], ran: &[String]) -> Option<String> {
    if kept.is_empty() && ran.is_empty() {
        return None;
    }
    let mut out = String::from("The user went back and changed an earlier message. What followed it was set aside, but some of it has already happened.");
    if !kept.is_empty() {
        out.push_str(&format!(
            " These files still have the changes made then: {}. Read them before you change them.",
            kept.join(", ")
        ));
    }
    if !ran.is_empty() {
        out.push_str(&format!(
            " These commands already ran: {}. Run one again only if the task needs it now.",
            ran.join("; ")
        ));
    }
    Some(out)
}

pub(super) fn point(store: &Store, task: i64, step: i64) -> Result<Point> {
    let steps = current(store.steps(task)?);
    let refuse = |m: &str| Err(Error::new(ErrorCode::Invalid, m));
    let Some(at) = steps.iter().position(|s| s.id == step) else {
        return refuse("That message is no longer part of this conversation.");
    };
    let run = steps[at].run;
    if steps[at].turn != 0 || !matches!(steps[at].body, Body::User { .. }) {
        return refuse("Only a message that started the agent can be changed.");
    }
    let is_user = |s: &Step| matches!(s.body, Body::User { .. });
    // A task that was written down first and started with another message has
    // two messages in one run. Changing the second keeps the first.
    let alone = !steps[..at].iter().any(|s| s.run == run && is_user(s));
    let from = if alone {
        steps.iter().find(|s| s.run == run).map_or(step, |s| s.id)
    } else {
        step
    };
    Ok(Point {
        from,
        run,
        opening: !steps[..at].iter().any(is_user),
    })
}

/// Sets everything from `point` on aside, as the first step of the new run.
pub(super) fn rewind(store: &Store, task: i64, new: &Run, point: &Point, r: &Rewind) -> Result<()> {
    if let Some(project) = r.undo {
        let runs = store.history(task)?.runs;
        let since = |id: i64| (point.run..new.id).contains(&id);
        for run in runs.iter().rev().filter(|run| since(run.id)) {
            changes::undo(store, project, run.id, None)?;
        }
    }
    let mut kept = changed_since(store, task, point.run)?;
    let all_changed = changed_since(store, task, 0)?;
    let mut ran: Vec<String> = Vec::new();
    for step in store
        .steps(task)?
        .into_iter()
        .filter(|s| s.id >= point.from)
    {
        match step.body {
            Body::Tool(t) => {
                let started = t.call.name == "start_program" && t.state == ToolState::Done;
                if t.outcome.is_some() || started {
                    ran.extend(t.command);
                }
            }
            // This message was changed before: what was true then still is.
            Body::Rewound {
                kept: k, ran: r, ..
            } => {
                kept.extend(k.into_iter().filter(|p| all_changed.contains(p)));
                ran.extend(r);
            }
            _ => {}
        }
    }
    kept.sort();
    kept.dedup();
    let mut seen = std::collections::HashSet::new();
    ran.retain(|c| seen.insert(c.clone()));
    ran.truncate(MOST_COMMANDS);
    store.add_step(
        new.id,
        0,
        Body::Rewound {
            from: point.from,
            kept,
            ran,
        },
    )?;
    Ok(())
}

/// Files that runs of a task changed, from one run on, and that are not undone.
fn changed_since(store: &Store, task: i64, run: i64) -> Result<Vec<String>> {
    let mut q = store.db.prepare(
        "SELECT DISTINCT c.path FROM changes c JOIN runs r ON r.id = c.run_id
         WHERE r.task_id = ?1 AND r.id >= ?2 AND c.state = 'applied'",
    )?;
    let paths = q.query_map([task, run], |r| r.get(0))?;
    Ok(paths.collect::<rusqlite::Result<_>>()?)
}

/// Copies the conversation before the step `before` into a new task. The
/// original is not touched, and only it can undo its file changes.
pub fn fork(store: &Store, project: i64, task: &Task, before: i64) -> Result<Task> {
    let all = store.steps(task.id)?;
    let cut: Vec<i64> = all
        .iter()
        .filter(|s| s.id >= before)
        .map(|s| s.run)
        .collect();
    let steps = current(all.into_iter().filter(|s| s.id < before).collect());
    if !steps.iter().any(|s| matches!(s.body, Body::User { .. })) {
        return Err(Error::new(
            ErrorCode::Invalid,
            "There is nothing before this message to take along.",
        ));
    }
    let runs = store.history(task.id)?.runs;
    let copied: Vec<&Run> = runs
        .iter()
        .filter(|r| steps.iter().any(|s| s.run == r.id))
        .collect();
    if copied.iter().any(|r| r.state.active()) {
        return Err(Error::new(
            ErrorCode::Invalid,
            "The agent is still working here. Wait until it is done, or stop it first.",
        ));
    }
    let tx = store.db.unchecked_transaction()?;
    let input = TaskInput {
        request: task.request.clone(),
        files: task.files.clone(),
        line: task.line,
        model: task.model.clone(),
    };
    let new = store.save_task(project, None, &input)?;
    let name = task.title.as_deref().unwrap_or(&task.request);
    let name: String = name
        .lines()
        .next()
        .unwrap_or("")
        .chars()
        .take(150)
        .collect();
    // Old step ids and new ones, both growing.
    let mut ids: Vec<(i64, i64)> = Vec::new();
    let mut last = (0, 0);
    for run in copied {
        // A run that is only partly taken along did not end the way it did there.
        let part = cut.contains(&run.id);
        let state = if part { RunState::Stopped } else { run.state };
        let id: i64 = store.db.query_row(
            "INSERT INTO runs (task_id, state, model, mode, context, started, ended, note,
                               outcome_check, tokens_read, tokens_written, filled, write_ms)
             SELECT ?2, ?3, model, mode, context, started, coalesce(ended, started),
                    iif(?4, NULL, note), iif(?4, NULL, outcome_check),
                    tokens_read, tokens_written, filled, write_ms
             FROM runs WHERE id = ?1 RETURNING id",
            params![run.id, new.id, state.name(), part],
            |r| r.get(0),
        )?;
        for step in steps.iter().filter(|s| s.run == run.id) {
            let moved = |upto: i64| {
                ids.iter()
                    .rev()
                    .find(|(old, _)| *old <= upto)
                    .map_or(0, |(_, new)| *new)
            };
            let mut body = step.body.clone();
            match &mut body {
                Body::Trimmed { upto, .. } | Body::Condensed { upto, .. } => *upto = moved(*upto),
                // What it set aside was not taken along.
                Body::Rewound { from, .. } => *from = i64::MAX,
                _ => {}
            }
            let copy = store.add_step(id, step.turn, body)?;
            store.db.execute(
                "UPDATE steps SET created = ?2 WHERE id = ?1",
                [copy.id, step.created],
            )?;
            ids.push((step.id, copy.id));
            last = (id, step.turn);
        }
    }
    store.add_step(
        last.0,
        last.1,
        Body::Note {
            title: "Forked here. The original task stays as it is".into(),
            text: "The user goes on from here in a separate task. Files may have changed since. Read a file again before you change it.".into(),
        },
    )?;
    // A fork of a fork is the second fork, not a "(fork) (fork)".
    let base = match name.rfind(" (fork") {
        Some(at) if name.ends_with(')') => &name[..at],
        _ => &name,
    };
    let title = |n: i64| match n {
        1 => format!("{base} (fork)"),
        n => format!("{base} (fork {n})"),
    };
    let taken = |title: &str| -> Result<bool> {
        Ok(store.db.query_row(
            "SELECT EXISTS (SELECT 1 FROM tasks WHERE project_id = ?1 AND title = ?2)",
            params![project, title],
            |r| r.get(0),
        )?)
    };
    let mut n = 1;
    while taken(&title(n))? {
        n += 1;
    }
    let new = store.label_task(project, new.id, &title(n), false)?;
    tx.commit()?;
    Ok(new)
}
