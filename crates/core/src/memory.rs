//! Short notes for later tasks in a project: how to build and test it, what the
//! user prefers, what took long to find out. Like the memory files of other
//! agents, but kept in the app's database, so the project's files stay clean.
//!
//! The agent saves a note only through the `remember` tool, which asks the
//! user unless edits are allowed. The user sees, edits and deletes every note.
//! Notes go with every task in the project, so they are short and few.

use crate::{Error, ErrorCode, Result, Store};
use rusqlite::params;
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

/// Characters in one note at most.
pub const MAX_NOTE: usize = 400;
/// Notes in one project at most.
pub const MAX_NOTES: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Author {
    Agent,
    User,
}

impl Author {
    fn as_str(self) -> &'static str {
        match self {
            Self::Agent => "agent",
            Self::User => "user",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Memory {
    pub id: i64,
    pub text: String,
    pub author: Author,
    /// The task it was saved in, if any.
    pub task: Option<i64>,
    /// Milliseconds since 1970.
    pub created: i64,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

/// One line of plain text, without control characters, or a reason why not.
pub fn tidy(text: &str) -> Result<String> {
    let text: String = text
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if text.is_empty() {
        return Err(invalid("A note needs some text."));
    }
    if text.chars().count() > MAX_NOTE {
        return Err(invalid(format!(
            "A note can have at most {MAX_NOTE} characters. Make it shorter."
        )));
    }
    Ok(text)
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

impl Store {
    pub fn memories(&self, project: i64) -> Result<Vec<Memory>> {
        let mut q = self.db.prepare(
            "SELECT id, text, author, task, created FROM memories WHERE project_id = ?1 ORDER BY id",
        )?;
        let rows = q.query_map([project], |r| {
            Ok(Memory {
                id: r.get(0)?,
                text: r.get(1)?,
                author: if r.get::<_, String>(2)? == "user" {
                    Author::User
                } else {
                    Author::Agent
                },
                task: r.get(3)?,
                created: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Saves a note. The same text twice is kept once.
    pub fn add_memory(
        &self,
        project: i64,
        text: &str,
        author: Author,
        task: Option<i64>,
    ) -> Result<Memory> {
        let text = tidy(text)?;
        let all = self.memories(project)?;
        if let Some(same) = all.iter().find(|m| m.text.eq_ignore_ascii_case(&text)) {
            return Ok(same.clone());
        }
        if all.len() >= MAX_NOTES {
            return Err(invalid(format!(
                "This project already has {MAX_NOTES} notes. Delete some in Settings first."
            )));
        }
        let created = now();
        self.db.execute(
            "INSERT INTO memories (project_id, text, author, task, created) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![project, text, author.as_str(), task, created],
        )?;
        Ok(Memory {
            id: self.db.last_insert_rowid(),
            text,
            author,
            task,
            created,
        })
    }

    /// Changes a note's text. Whoever changes it, it is the user's now.
    pub fn set_memory(&self, project: i64, id: i64, text: &str) -> Result<()> {
        let text = tidy(text)?;
        let changed = self.db.execute(
            "UPDATE memories SET text = ?3, author = 'user' WHERE project_id = ?1 AND id = ?2",
            params![project, id, text],
        )?;
        if changed == 0 {
            return Err(Error::new(
                ErrorCode::NotFound,
                "This note no longer exists.",
            ));
        }
        Ok(())
    }

    pub fn remove_memory(&self, project: i64, id: i64) -> Result<()> {
        self.db.execute(
            "DELETE FROM memories WHERE project_id = ?1 AND id = ?2",
            [project, id],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Store, i64) {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        (t, s, p)
    }

    #[test]
    fn notes_are_tidied_kept_once_and_limited() {
        let (_t, s, p) = store();
        let m = s
            .add_memory(
                p,
                "  Tests run with\n npm test \u{7}",
                Author::Agent,
                Some(3),
            )
            .unwrap();
        assert_eq!(m.text, "Tests run with npm test");
        let again = s
            .add_memory(p, "tests run with npm test", Author::User, None)
            .unwrap();
        assert_eq!(again.id, m.id);
        assert!(s.add_memory(p, "   ", Author::User, None).is_err());
        assert!(s
            .add_memory(p, &"x".repeat(MAX_NOTE + 1), Author::User, None)
            .is_err());
        for i in 1..MAX_NOTES {
            s.add_memory(p, &format!("note {i}"), Author::User, None)
                .unwrap();
        }
        let full = s.add_memory(p, "one more", Author::User, None).unwrap_err();
        assert!(full.message.contains("Delete some"));
    }

    #[test]
    fn notes_belong_to_one_project_and_can_be_changed() {
        let (t, s, p) = store();
        let other = s.touch_project(&t.path().join("data")).unwrap();
        let m = s.add_memory(p, "Use tabs", Author::Agent, None).unwrap();
        assert!(s.set_memory(other, m.id, "Use spaces").is_err());
        s.remove_memory(other, m.id).unwrap();
        assert_eq!(s.memories(p).unwrap().len(), 1);
        s.set_memory(p, m.id, "Use spaces").unwrap();
        let all = s.memories(p).unwrap();
        assert_eq!(
            (all[0].text.as_str(), all[0].author),
            ("Use spaces", Author::User)
        );
        s.remove_memory(p, m.id).unwrap();
        assert!(s.memories(p).unwrap().is_empty());
        assert!(s.memories(other).unwrap().is_empty());
    }
}
