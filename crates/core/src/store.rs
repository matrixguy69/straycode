//! Local app data. Never holds secrets: API keys belong in the OS credential store.

use crate::{Error, ErrorCode, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Applied in order, once each. Never edit an entry that has shipped; add a new one.
const MIGRATIONS: &[&str] = &[
    "
    CREATE TABLE projects (
        id INTEGER PRIMARY KEY,
        path TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        last_opened INTEGER NOT NULL,
        workspace TEXT
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    ",
    "
    CREATE TABLE tasks (
        id INTEGER PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        request TEXT NOT NULL,
        files TEXT NOT NULL,
        created INTEGER NOT NULL,
        updated INTEGER NOT NULL
    );
    CREATE INDEX tasks_by_project ON tasks(project_id, updated DESC);
    ",
    "
    ALTER TABLE tasks ADD COLUMN line INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tasks ADD COLUMN model TEXT;
    UPDATE tasks SET line = id % 6;
    ",
    "
    CREATE TABLE runs (
        id INTEGER PRIMARY KEY,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        state TEXT NOT NULL,
        model TEXT NOT NULL,
        mode TEXT NOT NULL,
        context INTEGER NOT NULL,
        started INTEGER NOT NULL,
        ended INTEGER,
        note TEXT,
        outcome_check TEXT,
        tokens_read INTEGER,
        tokens_written INTEGER,
        filled INTEGER
    );
    CREATE INDEX runs_by_task ON runs(task_id, id);
    CREATE TABLE steps (
        id INTEGER PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        turn INTEGER NOT NULL,
        body TEXT NOT NULL,
        created INTEGER NOT NULL
    );
    CREATE INDEX steps_by_run ON steps(run_id, id);
    CREATE TABLE changes (
        id INTEGER PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        before BLOB,
        after BLOB,
        state TEXT NOT NULL,
        created INTEGER NOT NULL
    );
    CREATE INDEX changes_by_run ON changes(run_id, id);
    CREATE TABLE allowed_commands (
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        command TEXT NOT NULL,
        allowed INTEGER NOT NULL,
        PRIMARY KEY (project_id, command)
    );
    ",
    "
    ALTER TABLE tasks ADD COLUMN title TEXT;
    ALTER TABLE tasks ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE projects ADD COLUMN instructions TEXT NOT NULL DEFAULT '';
    ALTER TABLE projects ADD COLUMN instructions_file INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE runs ADD COLUMN write_ms INTEGER;
    -- Numbers only, and not tied to a task, so deleting tasks keeps the totals right.
    CREATE TABLE usage (
        id INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        model TEXT NOT NULL,
        project TEXT NOT NULL,
        tokens_read INTEGER NOT NULL DEFAULT 0,
        tokens_written INTEGER NOT NULL DEFAULT 0,
        write_ms INTEGER NOT NULL DEFAULT 0,
        work_ms INTEGER NOT NULL DEFAULT 0,
        edits INTEGER NOT NULL DEFAULT 0,
        added INTEGER NOT NULL DEFAULT 0,
        removed INTEGER NOT NULL DEFAULT 0,
        commands INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX usage_by_time ON usage(at);
    INSERT INTO usage (at, model, project, tokens_read, tokens_written, work_ms)
        SELECT r.started, r.model, p.name, coalesce(r.tokens_read, 0),
               coalesce(r.tokens_written, 0), max(0, r.ended - r.started)
        FROM runs r JOIN tasks t ON t.id = r.task_id JOIN projects p ON p.id = t.project_id
        WHERE r.ended IS NOT NULL;
    ",
    "
    -- Services the user connected. Keys are not here, see keys.rs.
    CREATE TABLE providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        models TEXT NOT NULL,
        fetched INTEGER NOT NULL,
        paid INTEGER NOT NULL,
        training INTEGER NOT NULL,
        added INTEGER NOT NULL
    );
    ",
    "
    -- Every question to a model, and how it ended. Numbers and names only.
    CREATE TABLE requests (
        id INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        service TEXT NOT NULL,
        model TEXT NOT NULL,
        project TEXT NOT NULL,
        task INTEGER,
        -- Null when it worked, otherwise the kind of problem and its text.
        problem TEXT,
        note TEXT,
        ms INTEGER NOT NULL,
        tokens_read INTEGER NOT NULL,
        tokens_written INTEGER NOT NULL,
        dollars REAL NOT NULL
    );
    CREATE INDEX requests_by_time ON requests(at);
    CREATE INDEX requests_by_service ON requests(service, at);
    -- A run with several models has one row for each. Only the last counts as a run.
    ALTER TABLE usage ADD COLUMN part INTEGER NOT NULL DEFAULT 0;
    -- What a service last said about its free amount.
    CREATE TABLE meters (
        service TEXT PRIMARY KEY,
        used INTEGER,
        most INTEGER,
        empty INTEGER NOT NULL,
        renews INTEGER,
        seen INTEGER NOT NULL
    );
    ",
    "
    -- Notes for later tasks in a project, kept by the agent or the user.
    CREATE TABLE memories (
        id INTEGER PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        -- 'agent' or 'user'.
        author TEXT NOT NULL,
        task INTEGER,
        created INTEGER NOT NULL
    );
    CREATE INDEX memories_by_project ON memories(project_id, id);
    ",
    "
    -- The user's own commands: a saved message run with /name. No project: for all.
    CREATE TABLE prompts (
        id INTEGER PRIMARY KEY,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        text TEXT NOT NULL,
        created INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX prompts_by_name ON prompts(IFNULL(project_id, 0), name);
    ",
    "
    -- Connectors (MCP) the user added by hand. Never read from a project.
    CREATE TABLE connectors (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        command TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        created INTEGER NOT NULL
    );
    ",
    "
    -- The words of what was said, kept in step with the messages by the database itself.
    CREATE VIRTUAL TABLE said USING fts5(text, tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3');
    INSERT INTO said (rowid, text)
        SELECT id, json_extract(body, '$.text') FROM steps
        WHERE json_extract(body, '$.kind') IN ('user', 'say');
    CREATE TRIGGER said_new AFTER INSERT ON steps
        WHEN json_extract(new.body, '$.kind') IN ('user', 'say')
    BEGIN
        INSERT INTO said (rowid, text) VALUES (new.id, json_extract(new.body, '$.text'));
    END;
    CREATE TRIGGER said_changed AFTER UPDATE OF body ON steps
        WHEN json_extract(new.body, '$.kind') IN ('user', 'say')
    BEGIN
        UPDATE said SET text = json_extract(new.body, '$.text') WHERE rowid = new.id;
    END;
    CREATE TRIGGER said_gone AFTER DELETE ON steps
    BEGIN
        DELETE FROM said WHERE rowid = old.id;
    END;
    ",
    "
    -- A command the user wants to pass before the agent is finished. Only typed by the user.
    ALTER TABLE projects ADD COLUMN check_command TEXT NOT NULL DEFAULT '';
    ",
    "
    -- Tasks that work in a copy of the project, see copies.rs.
    CREATE TABLE copies (
        task_id INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
        folder TEXT NOT NULL,
        -- Every file's version when the copy was made, as JSON.
        base TEXT NOT NULL,
        since INTEGER NOT NULL,
        created INTEGER NOT NULL
    );
    ",
    "
    -- A command that runs after every change, such as a formatter. Only typed by the user.
    ALTER TABLE projects ADD COLUMN after_command TEXT NOT NULL DEFAULT '';
    ",
    "
    -- Two more moments for a command of the user: a task starts, a task is done.
    ALTER TABLE projects ADD COLUMN start_command TEXT NOT NULL DEFAULT '';
    ALTER TABLE projects ADD COLUMN done_command TEXT NOT NULL DEFAULT '';
    ",
    "
    -- One entry of this list is no project: chats without a folder belong to it.
    ALTER TABLE projects ADD COLUMN chats INTEGER NOT NULL DEFAULT 0;
    ",
    "
    -- Pictures the app took of pages the agent made, see looked.rs.
    CREATE TABLE shots (
        id INTEGER PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        page TEXT NOT NULL,
        title TEXT NOT NULL,
        picture TEXT NOT NULL,
        at INTEGER NOT NULL
    );
    CREATE INDEX shots_by_project ON shots(project_id, page, at);
    ",
    "
    -- What the user calls a thing. The folder keeps its name. Empty: not named.
    ALTER TABLE projects ADD COLUMN given_name TEXT NOT NULL DEFAULT '';
    ",
];

/// When a command of the user's own runs by itself in a project.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Moment {
    /// Before a new task begins.
    Start,
    /// After every change, such as a formatter.
    Change,
    /// Before the agent is finished; it has to pass.
    Check,
    /// When the work is done.
    Done,
}

impl Moment {
    pub const ALL: [Self; 4] = [Self::Start, Self::Change, Self::Check, Self::Done];

    fn column(self) -> &'static str {
        match self {
            Self::Start => "start_command",
            Self::Change => "after_command",
            Self::Check => "check_command",
            Self::Done => "done_command",
        }
    }
}

/// Copies the database before a new version of the app changes its shape, so
/// there is a way back. Only the newest copy is kept.
fn copy_first(db: &Connection, file: &Path, version: usize) -> Result<()> {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    let start = format!("{name}.before-");
    let copy = file.with_file_name(format!("{start}{version}"));
    let old = |keep: &Path| {
        let folder = file.parent().and_then(|d| std::fs::read_dir(d).ok());
        for entry in folder.into_iter().flatten().flatten() {
            let is_copy = entry.file_name().to_string_lossy().starts_with(&start);
            if is_copy && entry.path() != keep {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    };
    if !copy.exists() {
        // Under another name until it is complete.
        let part = file.with_file_name(format!("{name}.copying"));
        let _ = std::fs::remove_file(&part);
        db.execute("VACUUM INTO ?1", [part.to_string_lossy()])
            .map_err(|e| {
                Error::new(
                    ErrorCode::Storage,
                    format!("Your data could not be copied before the update, so nothing was changed. Is the disk full? ({e})"),
                )
            })?;
        std::fs::rename(&part, &copy)?;
    }
    old(&copy);
    Ok(())
}

pub const MAX_REQUEST_BYTES: usize = 100_000;
const MAX_TASK_FILES: usize = 50;
/// The longest name a user can give a thing, in letters.
const MAX_NAME: usize = 60;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Task {
    pub id: i64,
    pub request: String,
    /// Project-relative paths the user attached.
    pub files: Vec<String>,
    /// Which of the line colours this task has.
    pub line: i64,
    /// The model the user picked for it: `service::model`, or a name in Ollama.
    pub model: Option<String>,
    /// Milliseconds since 1970.
    pub created: i64,
    pub updated: i64,
    /// How its newest run stands. `None` when it was never started.
    pub state: Option<String>,
    /// Files its runs changed and that were not undone.
    pub changed: Vec<String>,
    /// The user's own name for it.
    pub title: Option<String>,
    pub pinned: bool,
    /// It works in a copy of the project.
    pub copy: bool,
}

/// What the user can set on a task.
#[derive(Debug, Default, Deserialize)]
pub struct TaskInput {
    pub request: String,
    pub files: Vec<String>,
    pub line: i64,
    pub model: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProjectRow {
    pub id: i64,
    pub path: String,
    /// The folder's name.
    pub name: String,
    /// What the user calls it, where they renamed it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub given: Option<String>,
    /// False when the folder was deleted or its drive is not connected.
    pub available: bool,
}

pub struct Store {
    pub(crate) db: Connection,
}

impl Store {
    pub fn open(file: &Path) -> Result<Self> {
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let mut db = Connection::open(file)?;
        db.busy_timeout(std::time::Duration::from_secs(3))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "foreign_keys", true)?;
        let done = db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? as usize;
        if done > MIGRATIONS.len() {
            return Err(Error::new(
                ErrorCode::Storage,
                "Your data was saved by a newer version of this app. Install the latest version to open it.",
            ));
        }
        if done > 0 && done < MIGRATIONS.len() {
            copy_first(&db, file, done)?;
        }
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(done) {
            let tx = db.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", (i + 1) as i64)?;
            tx.commit()?;
        }
        Ok(Self { db })
    }

    /// Records a project as opened now and returns its id.
    pub fn touch_project(&self, root: &Path) -> Result<i64> {
        let path = root.to_str().ok_or_else(|| {
            Error::new(
                ErrorCode::Invalid,
                "This folder's name contains characters the app cannot store.",
            )
        })?;
        let name = root
            .file_name()
            .map_or(path.into(), |n| n.to_string_lossy());
        Ok(self.db.query_row(
            "INSERT INTO projects (path, name, last_opened)
             VALUES (?1, ?2, CAST(1000 * unixepoch('subsec') AS INTEGER))
             ON CONFLICT(path) DO UPDATE SET last_opened = excluded.last_opened
             RETURNING id",
            params![path, name],
            |r| r.get(0),
        )?)
    }

    pub fn projects(&self) -> Result<Vec<ProjectRow>> {
        // A renamed one is never cut off, or its old name would come back.
        let mut q = self.db.prepare(
            "SELECT id, path, name, nullif(given_name, '') FROM projects
             WHERE chats = 0 AND (given_name <> '' OR id IN
                 (SELECT id FROM projects WHERE chats = 0 ORDER BY last_opened DESC, id DESC LIMIT 50))
             ORDER BY last_opened DESC, id DESC",
        )?;
        let rows = q.query_map([], |r| {
            let path: String = r.get(1)?;
            Ok(ProjectRow {
                id: r.get(0)?,
                available: Path::new(&path).is_dir(),
                path,
                name: r.get(2)?,
                given: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// The place of chats without a folder. `room` is an empty folder of the
    /// app's own; nothing in such a chat can reach a file, see `agent`.
    pub fn chats(&self, room: &Path) -> Result<i64> {
        let path = room.to_string_lossy();
        let old: Option<i64> = self
            .db
            .query_row("SELECT id FROM projects WHERE chats = 1", [], |r| r.get(0))
            .optional()?;
        const NOW: &str = "CAST(1000 * unixepoch('subsec') AS INTEGER)";
        Ok(match old {
            // The data folder may have moved since.
            Some(id) => self.db.query_row(
                &format!("UPDATE projects SET path = ?2, last_opened = {NOW} WHERE id = ?1 RETURNING id"),
                params![id, path],
                |r| r.get(0),
            )?,
            None => self.db.query_row(
                &format!("INSERT INTO projects (path, name, last_opened, chats) VALUES (?1, 'Chats', {NOW}, 1) RETURNING id"),
                [path],
                |r| r.get(0),
            )?,
        })
    }

    pub fn is_chats(&self, id: i64) -> Result<bool> {
        Ok(self
            .db
            .query_row("SELECT chats FROM projects WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .optional()?
            .unwrap_or(false))
    }

    /// The user was last in a chat without a folder, or has no project yet.
    pub fn last_in_chats(&self) -> Result<bool> {
        Ok(self
            .db
            .query_row(
                "SELECT chats FROM projects ORDER BY last_opened DESC, id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(true))
    }

    /// The newest tasks of all projects, each with its project.
    pub fn all_tasks(&self) -> Result<Vec<(i64, bool, Task)>> {
        let mut q = self.db.prepare(&format!(
            "SELECT {TASK}, project_id, (SELECT chats FROM projects p WHERE p.id = project_id) AS chat FROM tasks ORDER BY pinned DESC, updated DESC, id DESC LIMIT 400"
        ))?;
        let rows = q.query_map([], |r| {
            Ok((r.get("project_id")?, r.get("chat")?, read_task(r)?))
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// A chat without a folder becomes a task of a project. Never the other
    /// way, and never between projects: what it says about files would be wrong.
    pub fn settle_chat(&self, task: i64, project: i64) -> Result<Task> {
        let moved = self.db.execute(
            "UPDATE tasks SET project_id = ?2 WHERE id = ?1
             AND project_id IN (SELECT id FROM projects WHERE chats = 1)
             AND ?2 IN (SELECT id FROM projects WHERE chats = 0)",
            [task, project],
        )?;
        if moved == 0 {
            return Err(Error::new(
                ErrorCode::NotFound,
                "This chat belongs to a project already.",
            ));
        }
        self.task(project, task)
    }

    pub fn project_path(&self, id: i64) -> Result<PathBuf> {
        self.db
            .query_row("SELECT path FROM projects WHERE id = ?1", [id], |r| {
                r.get::<_, String>(0)
            })
            .optional()?
            .map(PathBuf::from)
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "That project is not in your list."))
    }

    /// Gives a thing a name of the user's own. The folder is not touched.
    pub fn rename_thing(&self, id: i64, name: &str) -> Result<String> {
        let plain: String = name
            .chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            // Marks that turn the direction of the text around, or cannot be seen.
            .filter(|c| !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}'))
            .collect();
        let name: String = plain
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(MAX_NAME)
            .collect();
        let name = name.trim_end();
        if name.is_empty() {
            return Err(Error::new(ErrorCode::Invalid, "It needs a name."));
        }
        let changed = self.db.execute(
            "UPDATE projects SET given_name = ?2 WHERE id = ?1 AND chats = 0",
            params![id, name],
        )?;
        if changed == 0 {
            return Err(Error::new(
                ErrorCode::NotFound,
                "That project is not in your list.",
            ));
        }
        Ok(name.into())
    }

    /// Removes the list entry only. Files are never touched.
    pub fn forget_project(&self, id: i64) -> Result<()> {
        self.db
            .execute("DELETE FROM projects WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Open tabs and similar state, as JSON owned by the interface.
    pub fn workspace(&self, id: i64) -> Result<Option<String>> {
        Ok(self
            .db
            .query_row("SELECT workspace FROM projects WHERE id = ?1", [id], |r| {
                r.get::<_, Option<String>>(0)
            })
            .optional()?
            .flatten())
    }

    pub fn set_workspace(&self, id: i64, json: &str) -> Result<()> {
        self.db.execute(
            "UPDATE projects SET workspace = ?2 WHERE id = ?1",
            params![id, json],
        )?;
        Ok(())
    }

    pub fn tasks(&self, project: i64) -> Result<Vec<Task>> {
        let mut q = self.db.prepare(
            &format!("SELECT {TASK} FROM tasks WHERE project_id = ?1 ORDER BY pinned DESC, updated DESC, id DESC LIMIT 500"),
        )?;
        let rows = q.query_map([project], read_task)?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn task(&self, project: i64, id: i64) -> Result<Task> {
        self.db
            .query_row(
                &format!("SELECT {TASK} FROM tasks WHERE project_id = ?1 AND id = ?2"),
                [project, id],
                read_task,
            )
            .optional()?
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "That task no longer exists."))
    }

    /// Creates a task, or updates `id` when it belongs to the same project.
    pub fn save_task(&self, project: i64, id: Option<i64>, input: &TaskInput) -> Result<Task> {
        let request = input.request.trim();
        if request.is_empty()
            || request.len() > MAX_REQUEST_BYTES
            || input.files.len() > MAX_TASK_FILES
            || input.model.as_ref().is_some_and(|m| m.len() > 300)
        {
            return Err(Error::new(
                ErrorCode::Invalid,
                "A task needs some text, at most 100 KB of it, and at most 50 files.",
            ));
        }
        let files = serde_json::to_string(&input.files).unwrap_or_else(|_| "[]".into());
        let line = input.line.clamp(0, 5);
        const NOW: &str = "CAST(1000 * unixepoch('subsec') AS INTEGER)";
        let saved = match id {
            None => self.db.query_row(
                &format!(
                    "INSERT INTO tasks (project_id, request, files, line, model, created, updated)
                     VALUES (?1, ?2, ?3, ?4, ?5, {NOW}, {NOW}) RETURNING {TASK}"
                ),
                params![project, request, files, line, input.model],
                read_task,
            ),
            // The line is the task's identity, so an edit never changes it.
            Some(id) => self.db.query_row(
                &format!(
                    "UPDATE tasks SET request = ?3, files = ?4, model = ?5, updated = {NOW}
                     WHERE id = ?2 AND project_id = ?1 RETURNING {TASK}"
                ),
                params![project, id, request, files, input.model],
                read_task,
            ),
        };
        saved
            .optional()?
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "That task no longer exists."))
    }

    /// The opening message of a task was changed and sent again.
    pub(crate) fn set_request(&self, id: i64, request: &str) -> Result<()> {
        self.db.execute(
            "UPDATE tasks SET request = ?2 WHERE id = ?1",
            params![id, request],
        )?;
        Ok(())
    }

    /// Names and pins a task, without making it look newer.
    pub fn label_task(&self, project: i64, id: i64, title: &str, pinned: bool) -> Result<Task> {
        let title: String = title.trim().chars().take(200).collect();
        self.db.execute(
            "UPDATE tasks SET title = nullif(?3, ''), pinned = ?4 WHERE id = ?2 AND project_id = ?1",
            params![project, id, title, pinned],
        )?;
        self.task(project, id)
    }

    /// The user's wishes for one project, and whether its own instruction file counts.
    pub fn instructions(&self, project: i64) -> Result<(String, bool)> {
        Ok(self.db.query_row(
            "SELECT instructions, instructions_file FROM projects WHERE id = ?1",
            [project],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }

    pub fn set_instructions(&self, project: i64, text: &str, file: bool) -> Result<()> {
        self.db.execute(
            "UPDATE projects SET instructions = ?2, instructions_file = ?3 WHERE id = ?1",
            params![project, crate::agent::options::clip(text, 4_000), file],
        )?;
        Ok(())
    }

    /// The user's own command for a moment of the work, or nothing.
    pub fn own_command(&self, project: i64, when: Moment) -> Result<String> {
        let sql = format!("SELECT {} FROM projects WHERE id = ?1", when.column());
        Ok(self.db.query_row(&sql, [project], |r| r.get(0))?)
    }

    /// Sets it. The user typed it for exactly this, so it is allowed as well;
    /// that can be taken back like any other, and then it asks.
    pub fn set_own_command(&self, project: i64, when: Moment, line: &str) -> Result<()> {
        let line = line.trim();
        if !line.is_empty() {
            crate::agent::command::split(line)?;
        }
        let before = self.own_command(project, when)?;
        if before == line {
            return Ok(());
        }
        let mut needed = false;
        for other in Moment::ALL.into_iter().filter(|m| *m != when) {
            needed |= self.own_command(project, other)? == before;
        }
        if !before.is_empty() && !needed {
            self.forget_command(project, &before)?;
        }
        let sql = format!("UPDATE projects SET {} = ?2 WHERE id = ?1", when.column());
        self.db.execute(&sql, params![project, line])?;
        if !line.is_empty() {
            self.allow_command(project, line)?;
        }
        Ok(())
    }

    pub fn delete_task(&self, project: i64, id: i64) -> Result<()> {
        self.db.execute(
            "DELETE FROM tasks WHERE id = ?2 AND project_id = ?1",
            [project, id],
        )?;
        Ok(())
    }

    pub fn setting(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .db
            .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()?)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.db.execute(
            "INSERT INTO settings VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }
}

/// The columns of a task, with what its runs say about it.
const TASK: &str = "id, request, files, created, updated, line, model,
    (SELECT state FROM runs WHERE task_id = tasks.id ORDER BY runs.id DESC LIMIT 1),
    (SELECT json_group_array(DISTINCT c.path) FROM changes c
     WHERE c.state = 'applied' AND c.run_id IN (SELECT r.id FROM runs r WHERE r.task_id = tasks.id)),
    title, pinned, EXISTS (SELECT 1 FROM copies WHERE task_id = tasks.id)";

fn read_task(r: &rusqlite::Row) -> rusqlite::Result<Task> {
    Ok(Task {
        id: r.get(0)?,
        request: r.get(1)?,
        files: serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default(),
        created: r.get(3)?,
        updated: r.get(4)?,
        line: r.get(5)?,
        model: r.get(6)?,
        state: r.get(7)?,
        changed: serde_json::from_str(&r.get::<_, String>(8)?).unwrap_or_default(),
        title: r.get(9)?,
        pinned: r.get(10)?,
        copy: r.get(11)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_data_is_copied_before_its_shape_changes() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("app.db");
        let db = Connection::open(&file).unwrap();
        db.execute_batch(MIGRATIONS[0]).unwrap();
        db.execute_batch(
            "INSERT INTO projects VALUES (7, 'C:/x', 'x', 1, NULL); PRAGMA user_version = 1;",
        )
        .unwrap();
        drop(db);
        std::fs::write(t.path().join("app.db.before-0"), "older").unwrap();
        drop(Store::open(&file).unwrap());
        let copy = Connection::open(t.path().join("app.db.before-1")).unwrap();
        let (n, version): (i64, i64) = copy
            .query_row(
                "SELECT (SELECT id FROM projects), (SELECT user_version FROM pragma_user_version)",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((n, version), (7, 1));
        assert!(!t.path().join("app.db.before-0").exists());
        // Nothing to change: no copy. Nothing there before: no copy.
        drop(copy);
        std::fs::remove_file(t.path().join("app.db.before-1")).unwrap();
        drop(Store::open(&file).unwrap());
        drop(Store::open(&t.path().join("new.db")).unwrap());
        let copies = std::fs::read_dir(t.path())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".before-"))
            .count();
        assert_eq!(copies, 0);
    }

    #[test]
    fn the_check_command_is_allowed_until_it_changes() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        assert_eq!(s.own_command(p, Moment::Check).unwrap(), "");
        s.set_own_command(p, Moment::Check, " npm test ").unwrap();
        assert_eq!(s.allowed_commands(p).unwrap(), ["npm test"]);
        assert!(s.set_own_command(p, Moment::Check, "a\nb").is_err());
        // One line used for both stays allowed until neither needs it.
        s.set_own_command(p, Moment::Done, "npm test").unwrap();
        s.set_own_command(p, Moment::Check, "").unwrap();
        assert_eq!(s.allowed_commands(p).unwrap(), ["npm test"]);
        s.set_own_command(p, Moment::Done, "").unwrap();
        assert!(s.allowed_commands(p).unwrap().is_empty());
    }

    #[test]
    fn a_given_name_is_trimmed_limited_and_never_empty() {
        let t = tempfile::tempdir().unwrap();
        let store = Store::open(&t.path().join("app.db")).unwrap();
        let id = store.touch_project(&t.path().join("snake")).unwrap();
        assert_eq!(store.projects().unwrap()[0].given, None);
        let name = store.rename_thing(id, "  My\n\u{202e}cat   game ").unwrap();
        assert_eq!(name, "My cat game");
        let long = store.rename_thing(id, &"x".repeat(500)).unwrap();
        assert_eq!(long.len(), MAX_NAME);
        for bad in ["", "   ", "\n\u{200b}"] {
            assert!(store.rename_thing(id, bad).is_err(), "{bad:?}");
        }
        assert!(store.rename_thing(id + 1, "x").is_err());
        let chats = store.chats(t.path()).unwrap();
        assert!(store.rename_thing(chats, "x").is_err());
        let row = &store.projects().unwrap()[0];
        assert_eq!(
            (row.name.as_str(), row.given.as_deref()),
            ("snake", Some(long.as_str()))
        );
        // Opened twice, in other letters, it is the same one and keeps the name.
        assert_eq!(store.touch_project(&t.path().join("SNAKE")).unwrap(), id);
        store.touch_project(&t.path().join("snake")).unwrap();
        assert!(store.projects().unwrap()[0].given.is_some());
    }

    #[test]
    fn survives_reopening() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("data/app.db");
        let id = {
            let s = Store::open(&file).unwrap();
            s.set_setting("ui", "light").unwrap();
            let id = s.touch_project(t.path()).unwrap();
            assert_eq!(s.workspace(id).unwrap(), None);
            s.set_workspace(id, "{}").unwrap();
            id
        };
        let s = Store::open(&file).unwrap();
        assert_eq!(s.setting("ui").unwrap().unwrap(), "light");
        assert_eq!(s.workspace(id).unwrap().unwrap(), "{}");
        assert_eq!(s.project_path(id).unwrap(), t.path());
    }

    #[test]
    fn orders_by_last_opened_without_duplicates() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let (a, b) = (t.path().join("a"), t.path().join("b"));
        std::fs::create_dir(&a).unwrap();
        let wait = || std::thread::sleep(std::time::Duration::from_millis(5));
        let first = s.touch_project(&a).unwrap();
        wait();
        s.touch_project(&b).unwrap();
        wait();
        assert_eq!(s.touch_project(&a).unwrap(), first);
        let list = s.projects().unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!((list[0].name.as_str(), list[0].available), ("a", true));
        assert!(!list[1].available);
        s.forget_project(first).unwrap();
        assert!(a.exists());
        assert!(s.project_path(first).is_err());
    }

    #[test]
    fn refuses_data_from_a_newer_version() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("app.db");
        let db = Connection::open(&file).unwrap();
        db.pragma_update(None, "user_version", 99).unwrap();
        drop(db);
        assert!(Store::open(&file).is_err());
    }

    #[test]
    fn upgrades_a_version_one_database_without_losing_projects() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("app.db");
        let db = Connection::open(&file).unwrap();
        db.execute_batch(MIGRATIONS[0]).unwrap();
        db.execute_batch(
            "INSERT INTO projects VALUES (7, 'C:/x', 'x', 1, NULL); PRAGMA user_version = 1;",
        )
        .unwrap();
        drop(db);
        let s = Store::open(&file).unwrap();
        assert_eq!(s.projects().unwrap()[0].id, 7);
        assert!(s.tasks(7).unwrap().is_empty());
        s.save_task(7, None, &task("hi", &[])).unwrap();
    }

    #[test]
    fn upgrades_tasks_from_version_two() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("app.db");
        let db = Connection::open(&file).unwrap();
        db.execute_batch(MIGRATIONS[0]).unwrap();
        db.execute_batch(MIGRATIONS[1]).unwrap();
        db.execute_batch(
            "INSERT INTO projects VALUES (1, 'C:/x', 'x', 1, NULL);
             INSERT INTO tasks VALUES (8, 1, 'old task', '[\"a.js\"]', 5, 6);
             PRAGMA user_version = 2;",
        )
        .unwrap();
        drop(db);
        let s = Store::open(&file).unwrap();
        let old = &s.tasks(1).unwrap()[0];
        assert_eq!((old.request.as_str(), old.line), ("old task", 2));
        assert_eq!(old.files, ["a.js"]);
        assert_eq!(old.model, None);
    }

    #[test]
    fn upgrades_tasks_from_version_three() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("app.db");
        let db = Connection::open(&file).unwrap();
        for sql in &MIGRATIONS[..3] {
            db.execute_batch(sql).unwrap();
        }
        db.execute_batch(
            "INSERT INTO projects VALUES (1, 'C:/x', 'x', 1, NULL);
             INSERT INTO tasks VALUES (8, 1, 'kept', '[]', 5, 6, 3, 'm:1');
             PRAGMA user_version = 3;",
        )
        .unwrap();
        drop(db);
        let s = Store::open(&file).unwrap();
        let kept = s.task(1, 8).unwrap();
        assert_eq!((kept.request.as_str(), kept.line), ("kept", 3));
        assert_eq!(kept.model.as_deref(), Some("m:1"));
        assert_eq!((kept.state, kept.changed.len()), (None, 0));
        assert_eq!((kept.title, kept.pinned), (None, false));
        assert!(s.history(8).unwrap().runs.is_empty());
    }

    #[test]
    fn upgrades_from_version_four_and_keeps_the_usage() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("app.db");
        let db = Connection::open(&file).unwrap();
        for sql in &MIGRATIONS[..4] {
            db.execute_batch(sql).unwrap();
        }
        db.execute_batch(
            "INSERT INTO projects VALUES (1, 'C:/x', 'x', 1, NULL);
             INSERT INTO tasks VALUES (8, 1, 'kept', '[]', 5, 6, 3, 'm:1');
             INSERT INTO runs VALUES (1, 8, 'done', 'm:1', 'ask', 8192, 1000, 4000, NULL, NULL, 70, 5, 75);
             PRAGMA user_version = 4;",
        )
        .unwrap();
        drop(db);
        let s = Store::open(&file).unwrap();
        s.delete_task(1, 8).unwrap();
        let all = s.usage().unwrap();
        assert_eq!(
            (all[0].tokens_read, all[0].work_ms, all[0].runs),
            (70, 3000, 1)
        );
        assert_eq!(s.instructions(1).unwrap(), (String::new(), false));
    }

    #[test]
    fn names_and_pins_do_not_change_the_age() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        let old = s.save_task(p, None, &task("old", &[])).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        s.save_task(p, None, &task("new", &[])).unwrap();
        let named = s.label_task(p, old.id, " My name ", true).unwrap();
        assert_eq!(
            (named.title.as_deref(), named.updated),
            (Some("My name"), old.updated)
        );
        assert_eq!(s.tasks(p).unwrap()[0].id, old.id, "pinned ones come first");
        assert_eq!(s.label_task(p, old.id, "  ", false).unwrap().title, None);
        assert!(s.label_task(p + 1, old.id, "x", true).is_err());
    }

    fn task(request: &str, files: &[&str]) -> TaskInput {
        TaskInput {
            request: request.into(),
            files: files.iter().map(|f| f.to_string()).collect(),
            ..Default::default()
        }
    }

    #[test]
    fn a_task_keeps_its_line_when_edited() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        let mut input = task("a", &[]);
        input.line = 4;
        let id = s.save_task(p, None, &input).unwrap().id;
        input.line = 1;
        input.model = Some("qwen3.5:4b".into());
        let edited = s.save_task(p, Some(id), &input).unwrap();
        assert_eq!(edited.line, 4);
        assert_eq!(edited.model.as_deref(), Some("qwen3.5:4b"));
        input.line = 99;
        assert_eq!(s.save_task(p, None, &input).unwrap().line, 5);
    }

    #[test]
    fn tasks_belong_to_their_project() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let a = s.touch_project(&t.path().join("a")).unwrap();
        let b = s.touch_project(&t.path().join("b")).unwrap();
        let saved = s
            .save_task(a, None, &task("  fix it ", &["src/x.rs"]))
            .unwrap();
        assert_eq!(saved.request, "fix it");
        assert_eq!(saved.files, ["src/x.rs"]);
        assert!(s.tasks(b).unwrap().is_empty());
        assert!(s
            .save_task(b, Some(saved.id), &task("stolen", &[]))
            .is_err());
        s.delete_task(b, saved.id).unwrap();
        assert_eq!(s.tasks(a).unwrap(), [saved]);
        assert!(s.save_task(a, None, &task("   ", &[])).is_err());
        assert!(s.save_task(999, None, &task("no project", &[])).is_err());
        s.forget_project(a).unwrap();
        assert!(s.tasks(a).unwrap().is_empty());
    }
}
