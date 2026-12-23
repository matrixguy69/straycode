//! The user's own commands: a saved message that `/name` puts into the message
//! box, for every project or for one. Commands in a project's
//! `.claude/commands` folder are offered too, the way other agents keep them.
//!
//! A command only fills the box. Nothing is sent until the user sends it, so a
//! command from a downloaded project can do no more than text the user reads.

use crate::{Error, ErrorCode, Project, Result, Store};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

/// Characters in a command's text at most.
pub const MAX_TEXT: usize = 8_000;
/// Commands from a project's folder at most.
const MAX_FILES: usize = 50;
/// Names the app uses itself.
const TAKEN: &[&str] = &[
    "commit",
    "compact",
    "context",
    "copy",
    "init",
    "instructions",
    "memory",
    "new",
    "plan",
    "review",
    "settings",
    "undo",
    "usage",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    /// Saved in the app, for every project.
    Everywhere,
    /// Saved in the app, for this project.
    Project,
    /// A file in the project's `.claude/commands`. Changed there, not here.
    File,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Prompt {
    /// `None` for a file.
    pub id: Option<i64>,
    pub name: String,
    pub text: String,
    /// A few words to show in the list.
    pub detail: String,
    pub scope: Scope,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

/// Lower-case letters, digits and dashes, starting with a letter or digit.
pub fn check_name(name: &str) -> Result<String> {
    let name = name.trim().trim_start_matches('/').to_lowercase();
    let fits = (1..=30).contains(&name.len())
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        && !name.starts_with('-');
    if !fits {
        return Err(invalid(
            "A name has up to 30 letters, digits or dashes, such as fix-tests.",
        ));
    }
    if TAKEN.contains(&name.as_str()) {
        return Err(invalid(format!(
            "/{name} is already a command of the app. Pick another name."
        )));
    }
    Ok(name)
}

fn check_text(text: &str) -> Result<String> {
    let text = text.trim();
    if text.is_empty() {
        return Err(invalid(
            "A command needs the text it puts into the message box.",
        ));
    }
    if text.chars().count() > MAX_TEXT {
        return Err(invalid(format!(
            "A command can have at most {MAX_TEXT} characters."
        )));
    }
    Ok(text.to_owned())
}

/// The first line, shortened, for the list.
fn detail_of(text: &str) -> String {
    let line = text
        .lines()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("")
        .trim();
    let mut out: String = line.chars().take(80).collect();
    if line.chars().count() > 80 {
        out.push('…');
    }
    out
}

/// A file's text without its front matter, and the description in it, if any.
fn parse_file(raw: &str) -> (String, Option<String>) {
    let raw = raw.trim_start_matches('\u{feff}');
    let Some(rest) = raw.strip_prefix("---") else {
        return (raw.trim().to_owned(), None);
    };
    let Some(end) = rest.find("\n---") else {
        return (raw.trim().to_owned(), None);
    };
    let description = rest[..end].lines().find_map(|l| {
        let value = l.trim().strip_prefix("description:")?.trim();
        let value = value.trim_matches(|c| c == '"' || c == '\'');
        (!value.is_empty()).then(|| value.chars().take(80).collect())
    });
    let body = rest[end + 4..].trim_start_matches(['-', '\r', '\n']);
    (body.trim().to_owned(), description)
}

/// Commands kept as files in the project, as other agents do.
pub fn from_files(project: &Project) -> Vec<Prompt> {
    let Ok(dir) = project.resolve(".claude/commands") else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<Prompt> = Vec::new();
    for entry in entries.flatten().take(500) {
        let file = entry.file_name().to_string_lossy().to_string();
        let Some(stem) = file.strip_suffix(".md") else {
            continue;
        };
        let Ok(name) = check_name(stem) else {
            continue;
        };
        // Through the sandbox, so a link cannot lead out of the project.
        let Ok(path) = project.resolve(&format!(".claude/commands/{file}")) else {
            continue;
        };
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() || meta.len() > (MAX_TEXT * 4) as u64 {
            continue;
        }
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let (text, description) = parse_file(&raw);
        let Ok(text) = check_text(&text) else {
            continue;
        };
        out.push(Prompt {
            id: None,
            detail: description.unwrap_or_else(|| detail_of(&text)),
            name,
            text,
            scope: Scope::File,
        });
        if out.len() == MAX_FILES {
            break;
        }
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

impl Store {
    /// Saved commands for this project and for all, the project's first.
    pub fn prompts(&self, project: i64) -> Result<Vec<Prompt>> {
        let mut q = self.db.prepare(
            "SELECT id, name, text, project_id IS NULL FROM prompts
             WHERE project_id = ?1 OR project_id IS NULL
             ORDER BY project_id IS NULL, name",
        )?;
        let rows = q.query_map([project], |r| {
            let text: String = r.get(2)?;
            Ok(Prompt {
                id: Some(r.get(0)?),
                name: r.get(1)?,
                detail: detail_of(&text),
                text,
                scope: if r.get::<_, bool>(3)? {
                    Scope::Everywhere
                } else {
                    Scope::Project
                },
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Saves a new command, or changes the one with `id`. `project` None: for all.
    pub fn save_prompt(
        &self,
        id: Option<i64>,
        project: Option<i64>,
        name: &str,
        text: &str,
    ) -> Result<Prompt> {
        let (name, text) = (check_name(name)?, check_text(text)?);
        let clash: Option<i64> = self
            .db
            .query_row(
                "SELECT id FROM prompts WHERE IFNULL(project_id, 0) = IFNULL(?1, 0) AND name = ?2",
                params![project, name],
                |r| r.get(0),
            )
            .optional()?;
        if clash.is_some() && clash != id {
            return Err(invalid(format!(
                "You already have a command called /{name}."
            )));
        }
        let id = match id {
            Some(id) => {
                let changed = self.db.execute(
                    "UPDATE prompts SET name = ?2, text = ?3, project_id = ?4 WHERE id = ?1",
                    params![id, name, text, project],
                )?;
                if changed == 0 {
                    return Err(Error::new(
                        ErrorCode::NotFound,
                        "This command no longer exists.",
                    ));
                }
                id
            }
            None => {
                self.db.execute(
                    "INSERT INTO prompts (project_id, name, text, created) VALUES (?1, ?2, ?3, ?4)",
                    params![project, name, text, now()],
                )?;
                self.db.last_insert_rowid()
            }
        };
        Ok(Prompt {
            id: Some(id),
            detail: detail_of(&text),
            name,
            text,
            scope: if project.is_some() {
                Scope::Project
            } else {
                Scope::Everywhere
            },
        })
    }

    pub fn remove_prompt(&self, id: i64) -> Result<()> {
        self.db.execute("DELETE FROM prompts WHERE id = ?1", [id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_short_plain_and_not_the_apps_own() {
        assert_eq!(check_name(" /Fix-Tests ").unwrap(), "fix-tests");
        for bad in ["", "-x", "two words", "ä", "commit", &"a".repeat(31)] {
            assert!(check_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn saved_commands_for_one_project_and_for_all() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        let q = s.touch_project(&t.path().join("other")).unwrap();
        let all = s
            .save_prompt(None, None, "review-pr", "Review my changes.")
            .unwrap();
        let here = s
            .save_prompt(None, Some(p), "tests", "Run the tests\nand fix them")
            .unwrap();
        assert_eq!(here.detail, "Run the tests");
        // The same name may exist once for all and once for a project.
        s.save_prompt(None, Some(p), "review-pr", "Here it differs.")
            .unwrap();
        assert!(s.save_prompt(None, None, "review-pr", "again").is_err());
        assert!(s.save_prompt(None, None, "x", "   ").is_err());
        let names = |id| -> Vec<(String, Scope)> {
            s.prompts(id)
                .unwrap()
                .into_iter()
                .map(|p| (p.name, p.scope))
                .collect()
        };
        assert_eq!(
            names(p),
            [
                ("review-pr".into(), Scope::Project),
                ("tests".into(), Scope::Project),
                ("review-pr".into(), Scope::Everywhere),
            ]
        );
        assert_eq!(names(q), [("review-pr".into(), Scope::Everywhere)]);
        s.save_prompt(all.id, None, "review", "x").unwrap_err();
        s.save_prompt(all.id, None, "look", "Look again.").unwrap();
        s.remove_prompt(here.id.unwrap()).unwrap();
        assert_eq!(names(q), [("look".into(), Scope::Everywhere)]);
        assert_eq!(names(p).len(), 2);
    }

    #[test]
    fn commands_from_the_projects_folder() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join(".claude/commands");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("explain.md"),
            "---\ndescription: \"Explain a file\"\n---\nExplain this file simply.\n",
        )
        .unwrap();
        std::fs::write(dir.join("plain.md"), "\u{feff}Just do it.").unwrap();
        std::fs::write(dir.join("commit.md"), "taken name").unwrap();
        std::fs::write(dir.join("Bad Name.md"), "x").unwrap();
        std::fs::write(dir.join("notes.txt"), "not markdown").unwrap();
        std::fs::write(dir.join("empty.md"), "---\ndescription: x\n---\n").unwrap();
        let project = Project::open(t.path()).unwrap();
        let found = from_files(&project);
        let shown: Vec<(&str, &str, &str)> = found
            .iter()
            .map(|p| (p.name.as_str(), p.text.as_str(), p.detail.as_str()))
            .collect();
        assert_eq!(
            shown,
            [
                ("explain", "Explain this file simply.", "Explain a file"),
                ("plain", "Just do it.", "Just do it."),
            ]
        );
    }
}
