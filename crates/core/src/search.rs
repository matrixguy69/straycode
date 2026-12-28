//! Finds words in what was said in the tasks of a project.
//!
//! The database keeps a full-text index of the messages (see the last
//! migrations in `store.rs`), so this stays fast with a long history.

use crate::{Result, Store};
use rusqlite::params;
use serde::Serialize;

const MOST: usize = 12;
/// So one long conversation does not hide all the others.
const MOST_PER_TASK: usize = 3;
/// Marks the found words. Neither can be typed or written by a model as text.
const OPEN: char = '\u{1}';
const CLOSE: char = '\u{2}';

#[derive(Debug, Serialize)]
pub struct Found {
    pub task: i64,
    pub step: i64,
    /// Said by the user, not by the agent.
    pub by_user: bool,
    /// The place in the message, in pieces: text, and whether it was searched for.
    pub text: Vec<(String, bool)>,
}

/// What the user typed, as a query that can't be anything but words.
fn words(query: &str) -> Option<String> {
    let all: Vec<String> = query
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .take(12)
        .map(|w| format!("\"{w}\"*"))
        .collect();
    (!all.is_empty()).then(|| all.join(" "))
}

fn pieces(marked: &str) -> Vec<(String, bool)> {
    let flat = marked.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out = Vec::new();
    for part in flat.split_inclusive([OPEN, CLOSE]) {
        let hit = part.ends_with(CLOSE);
        let text = part.trim_end_matches([OPEN, CLOSE]);
        if !text.is_empty() {
            out.push((text.to_string(), hit));
        }
    }
    out
}

impl Store {
    pub fn search_messages(&self, project: i64, query: &str) -> Result<Vec<Found>> {
        let Some(words) = words(query) else {
            return Ok(Vec::new());
        };
        let mut hits = self.db.prepare_cached(
            "SELECT t.id, s.id FROM said JOIN steps s ON s.id = said.rowid
             JOIN runs r ON r.id = s.run_id JOIN tasks t ON t.id = r.task_id
             WHERE said MATCH ?1 AND t.project_id = ?2 ORDER BY s.id DESC",
        )?;
        let mut places: Vec<(i64, i64)> = Vec::new();
        let rows = hits.query_map(params![words, project], |r| Ok((r.get(0)?, r.get(1)?)))?;
        for row in rows {
            let (task, step) = row?;
            if places.iter().filter(|p| p.0 == task).count() < MOST_PER_TASK {
                places.push((task, step));
            }
            if places.len() == MOST {
                break;
            }
        }
        // The pieces of text only for what is shown: they are the slow part.
        let mut piece = self.db.prepare_cached(
            "SELECT json_extract(s.body, '$.kind') = 'user', snippet(said, 0, ?3, ?4, '…', 14)
             FROM said JOIN steps s ON s.id = said.rowid WHERE said MATCH ?1 AND said.rowid = ?2",
        )?;
        let mut out = Vec::new();
        for (task, step) in places {
            let marks = (OPEN.to_string(), CLOSE.to_string());
            out.push(
                piece.query_row(params![words, step, marks.0, marks.1], |r| {
                    Ok(Found {
                        task,
                        step,
                        by_user: r.get(0)?,
                        text: pieces(&r.get::<_, String>(1)?),
                    })
                })?,
            );
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{agent::record::Body, store::TaskInput};

    fn setup() -> (tempfile::TempDir, Store, i64) {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        (t, s, p)
    }
    fn run(s: &Store, project: i64) -> (i64, i64) {
        let input = TaskInput {
            request: "x".into(),
            ..Default::default()
        };
        let task = s.save_task(project, None, &input).unwrap().id;
        s.db.execute(
            "INSERT INTO runs (task_id, state, model, mode, context, started) VALUES (?1, 'done', 'm', 'ask', 1, 1)",
            [task],
        )
        .unwrap();
        (task, s.db.last_insert_rowid())
    }
    fn user(text: &str) -> Body {
        Body::User {
            text: text.into(),
            pictures: vec![],
        }
    }

    #[test]
    fn finds_messages_by_the_beginning_of_words_and_marks_them() {
        let (_t, s, p) = setup();
        let (task, r) = run(&s, p);
        let asked = s
            .add_step(r, 0, user("Why does the Überweisung fail?"))
            .unwrap();
        let mut said = s
            .add_step(
                r,
                1,
                Body::Say {
                    text: "Because of rounding.".into(),
                    cut: false,
                },
            )
            .unwrap();
        let hits = s.search_messages(p, "uberw fail").unwrap();
        assert_eq!(
            (hits[0].task, hits[0].step, hits[0].by_user),
            (task, asked.id, true)
        );
        assert!(hits[0].text.contains(&("Überweisung".into(), true)));
        assert!(hits[0].text.contains(&("Why does the ".into(), false)));
        // A message that changes is found by its new words only.
        said.body = Body::Say {
            text: "Because of cents.".into(),
            cut: false,
        };
        s.save_step(&said).unwrap();
        assert!(s.search_messages(p, "rounding").unwrap().is_empty());
        assert_eq!(s.search_messages(p, "cents").unwrap().len(), 1);
    }

    #[test]
    fn stays_inside_the_project_and_forgets_deleted_tasks() {
        let (t, s, p) = setup();
        let (task, r) = run(&s, p);
        s.add_step(r, 0, user("a secret plan")).unwrap();
        std::fs::create_dir(t.path().join("other")).unwrap();
        let other = s.touch_project(&t.path().join("other")).unwrap();
        assert!(s.search_messages(other, "secret").unwrap().is_empty());
        s.delete_task(p, task).unwrap();
        let left: i64 =
            s.db.query_row(
                "SELECT count(*) FROM said WHERE said MATCH 'secret'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0, "the index still knows the deleted text");
    }

    #[test]
    fn nothing_typed_can_be_a_command_of_the_index() {
        let (_t, s, p) = setup();
        let (_, r) = run(&s, p);
        s.add_step(r, 0, user("plain words")).unwrap();
        for odd in [
            "\"",
            "*",
            "text:",
            "a OR",
            "NEAR(",
            "'; DROP TABLE steps; --",
            "^",
            "-x",
            "",
        ] {
            assert!(s.search_messages(p, odd).is_ok(), "{odd}");
        }
        assert_eq!(s.search_messages(p, "\"plain\" -words").unwrap().len(), 1);
    }

    #[test]
    fn a_long_history_is_searched_at_once() {
        let (_t, s, p) = setup();
        let tx = s.db.unchecked_transaction().unwrap();
        for n in 0..20 {
            let (_, r) = run(&s, p);
            for i in 0..1000 {
                s.add_step(
                    r,
                    0,
                    user(&format!("message {i} of task {n} about ordinary things")),
                )
                .unwrap();
            }
        }
        tx.commit().unwrap();
        // The best of five: a busy PC slows one down, a bad search all of them.
        let best = (0..5)
            .map(|_| {
                let began = std::time::Instant::now();
                let hits = s.search_messages(p, "ordin message").unwrap();
                assert_eq!(hits.len(), MOST);
                began.elapsed().as_millis()
            })
            .min();
        assert!(best < Some(500), "{best:?}");
    }
}
