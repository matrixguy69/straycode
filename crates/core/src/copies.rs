//! A task's own copy of the project, so that two tasks can work at the same
//! time without writing over each other.
//!
//! The copy lies in the app's own folder. The project is not touched until the
//! user brings the changes back; then every file is compared with what it was
//! when the copy was made, and what someone else changed meanwhile is never
//! overwritten without a decision.

use crate::{
    agent::{
        changes::{self, FileChange},
        record::FileDoes,
    },
    files, Error, ErrorCode, Project, Result, Store,
};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

const MOST_FILES: usize = 20_000;
const MOST_BYTES: u64 = 300 * 1024 * 1024;

/// Told to the model and shown to the user when a copy is made.
pub const TITLE: &str = "Another task is working here, so this one got its own copy of the project";
pub const NOTE: &str = "You work in a copy of the project, because another task is changing the project itself. The user brings your changes back later. What .gitignore leaves out, such as node_modules, is not in the copy, and neither is the Git history. If a check needs installed packages, install them here first.";

/// What the files were when the copy was made: path and version.
type Base = BTreeMap<String, String>;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Changed {
    pub path: String,
    pub does: FileDoes,
    /// The project's own file changed since the copy was made.
    pub conflict: bool,
}

struct Kept {
    folder: PathBuf,
    base: Base,
    /// Changes with a higher id were made in the copy.
    since: i64,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

fn kept(store: &Store, task: i64) -> Result<Option<Kept>> {
    let row = store
        .db
        .query_row(
            "SELECT folder, base, since FROM copies WHERE task_id = ?1",
            [task],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            },
        )
        .optional()?;
    row.map(|(folder, base, since)| {
        Ok(Kept {
            folder: folder.into(),
            base: serde_json::from_str(&base).map_err(|_| {
                Error::new(ErrorCode::Storage, "The notes about this copy are damaged.")
            })?,
            since,
        })
    })
    .transpose()
}

/// Where a task works, if it has a copy of its own.
pub fn place(store: &Store, task: i64) -> Result<Option<Project>> {
    let Some(kept) = kept(store, task)? else {
        return Ok(None);
    };
    Project::open(&kept.folder).map(Some).map_err(|_| {
        Error::new(
            ErrorCode::NotFound,
            "This task's copy of the project is gone from the disk. Discard it to go on in the project itself.",
        )
    })
}

/// The same, asked for a project: a task of another one has no place in it.
pub fn place_in(store: &Store, project: i64, task: i64) -> Result<Option<Project>> {
    store.task(project, task)?;
    place(store, task)
}

fn all_files(project: &Project) -> Vec<String> {
    files::walk(project)
        .flatten()
        .filter(|e| e.file_type().is_some_and(|t| t.is_file()))
        .filter_map(|e| files::relative(project, e.path()))
        .collect()
}

/// Copies the project's files for a task. `home` is the app's folder for copies.
/// Nothing is written down until `keep`, so the database is free meanwhile.
pub struct Fresh {
    folder: PathBuf,
    base: Base,
    pub project: Project,
}

pub fn make(project: &Project, home: &Path, task: i64) -> Result<Fresh> {
    let paths = all_files(project);
    let mut size = 0;
    for path in &paths {
        size += project.resolve(path)?.metadata()?.len();
    }
    if paths.len() > MOST_FILES || size > MOST_BYTES {
        return Err(invalid(format!(
            "Another task is working in this project, and the project is too big to copy ({} files, {} MB). Wait until the other task is done.",
            paths.len(),
            size / 1024 / 1024
        )));
    }
    let name = project
        .root()
        .file_name()
        .map_or("project".into(), |n| n.to_string_lossy().into_owned());
    let outer = home.join(task.to_string());
    if outer.exists() {
        std::fs::remove_dir_all(&outer)?;
    }
    let folder = outer.join(name);
    std::fs::create_dir_all(&folder)?;
    let fill = || -> Result<Fresh> {
        let copy = Project::open(&folder)?;
        let mut base = Base::new();
        for path in &paths {
            let bytes = match project.resolve(path) {
                Ok(from) => std::fs::read(from)?,
                // Deleted while copying.
                Err(e) if e.code == ErrorCode::NotFound => continue,
                Err(e) => return Err(e),
            };
            std::fs::write(copy.resolve_new(path)?, &bytes)?;
            base.insert(path.clone(), files::version_of(&bytes));
        }
        Ok(Fresh {
            folder: folder.clone(),
            base,
            project: copy,
        })
    };
    fill().inspect_err(|_| {
        let _ = std::fs::remove_dir_all(&outer);
    })
}

/// From now on the task works in the copy.
pub fn keep(store: &Store, task: i64, fresh: &Fresh) -> Result<()> {
    let folder = fresh
        .folder
        .to_str()
        .ok_or_else(|| invalid("This folder's name contains characters the app cannot store."))?;
    store.db.execute(
        "INSERT INTO copies (task_id, folder, base, since, created)
         VALUES (?1, ?2, ?3, (SELECT coalesce(max(id), 0) FROM changes),
                 CAST(1000 * unixepoch('subsec') AS INTEGER))",
        params![
            task,
            folder,
            serde_json::to_string(&fresh.base).unwrap_or_default()
        ],
    )?;
    Ok(())
}

/// Everything that is different in the copy, whoever or whatever changed it.
fn different(kept: &Kept, copy: &Project, project: &Project) -> Result<Vec<(FileChange, bool)>> {
    let mut paths = all_files(copy);
    // Gone from the copy. Not only ignored since: then it is still there.
    paths.extend(kept.base.keys().filter(|p| !copy.exists(p)).cloned());
    paths.sort();
    paths.dedup();
    let mut out = Vec::new();
    for path in paths {
        let base = kept.base.get(&path);
        let after = if copy.exists(&path) {
            Some(std::fs::read(copy.resolve(&path)?)?)
        } else {
            None
        };
        if after.as_deref().map(files::version_of).as_ref() == base {
            continue;
        }
        let before = changes::on_disk(project, &path)?;
        if before == after {
            continue;
        }
        let conflict = before.as_deref().map(files::version_of).as_ref() != base;
        out.push((
            FileChange {
                path,
                before,
                after,
            },
            conflict,
        ));
    }
    Ok(out)
}

/// What bringing the changes back would do.
pub fn preview(store: &Store, project: &Project, task: i64) -> Result<Vec<Changed>> {
    let (Some(kept), Some(copy)) = (kept(store, task)?, place(store, task)?) else {
        return Ok(Vec::new());
    };
    Ok(different(&kept, &copy, project)?
        .into_iter()
        .map(|(c, conflict)| Changed {
            does: match (&c.before, &c.after) {
                (None, _) => FileDoes::Create,
                (_, None) => FileDoes::Delete,
                _ => FileDoes::Edit,
            },
            path: c.path,
            conflict,
        })
        .collect())
}

/// Brings the copy's changes into the project, as one change that can be undone.
/// `seen` is what the user was shown: anything else means looking again first.
/// `mine` keeps the project's own version of files both sides changed.
pub fn bring_back(
    store: &Store,
    project: &Project,
    task: i64,
    seen: &[String],
    mine: bool,
) -> Result<usize> {
    let (Some(kept), Some(copy)) = (kept(store, task)?, place(store, task)?) else {
        return Err(Error::new(
            ErrorCode::NotFound,
            "This task has no copy of the project any more.",
        ));
    };
    let all = different(&kept, &copy, project)?;
    let marks: Vec<String> = all.iter().map(|(c, x)| mark(&c.path, *x)).collect();
    if marks != seen {
        return Err(Error::new(
            ErrorCode::Conflict,
            "Files changed after this list was made, so nothing was brought in. The list is new now: look again.",
        ));
    }
    let wanted: Vec<FileChange> = all
        .into_iter()
        .filter(|(_, conflict)| !(mine && *conflict))
        .map(|(c, _)| c)
        .collect();
    let run: i64 = store
        .db
        .query_row("SELECT max(id) FROM runs WHERE task_id = ?1", [task], |r| {
            r.get::<_, Option<i64>>(0)
        })?
        .ok_or_else(|| invalid("This task has not done anything yet."))?;
    // Reserved first: what `apply` writes down belongs to the project.
    let upto: i64 = store
        .db
        .query_row("SELECT coalesce(max(id), 0) FROM changes", [], |r| r.get(0))?;
    changes::apply(store, project, run, &wanted)?;
    let tx = store.db.unchecked_transaction()?;
    forget_changes(store, task, kept.since, upto)?;
    store
        .db
        .execute("DELETE FROM copies WHERE task_id = ?1", [task])?;
    tx.commit()?;
    clear(&kept.folder);
    Ok(wanted.len())
}

/// One line for each file as the user saw it.
pub fn mark(path: &str, conflict: bool) -> String {
    format!("{}{path}", if conflict { "!" } else { " " })
}

/// Changes made in the copy: they happened there, so nothing in the project can
/// be undone with them.
fn forget_changes(store: &Store, task: i64, since: i64, upto: i64) -> Result<()> {
    store.db.execute(
        "UPDATE changes SET state = 'in_copy' WHERE id > ?2 AND id <= ?3
         AND run_id IN (SELECT id FROM runs WHERE task_id = ?1)",
        params![task, since, upto],
    )?;
    Ok(())
}

/// Throws the copy away. The project stays as it is.
pub fn discard(store: &Store, task: i64) -> Result<()> {
    let row: Option<(String, i64)> = store
        .db
        .query_row(
            "SELECT folder, since FROM copies WHERE task_id = ?1",
            [task],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((folder, since)) = row else {
        return Ok(());
    };
    let tx = store.db.unchecked_transaction()?;
    forget_changes(store, task, since, i64::MAX)?;
    store
        .db
        .execute("DELETE FROM copies WHERE task_id = ?1", [task])?;
    tx.commit()?;
    clear(Path::new(&folder));
    Ok(())
}

/// Puts a project's folder and its tasks' copies into the bin, through `bin`.
/// A copy is only let go of once it is there: what was not brought in yet is
/// work too. When the bin refuses, nothing more is touched.
pub fn throw_away(
    store: &Store,
    project: i64,
    folder: &Path,
    bin: &mut dyn FnMut(&Path) -> Result<()>,
) -> Result<()> {
    bin(folder)?;
    for task in store.tasks(project)?.into_iter().filter(|t| t.copy) {
        // One whose folder is gone already has nothing to keep.
        if let Ok(Some(copy)) = place(store, task.id) {
            bin(copy.root())?;
        }
        discard(store, task.id)?;
    }
    Ok(())
}

/// Removes `<home>/<task>`, the folder around a copy. What a program still
/// holds open stays until the next start of the app, see `sweep`.
fn clear(folder: &Path) {
    if let Some(outer) = folder.parent() {
        let _ = std::fs::remove_dir_all(outer);
    }
}

/// Removes copies that no task has any more.
pub fn sweep(store: &Store, home: &Path) {
    let Ok(folders) = std::fs::read_dir(home) else {
        return;
    };
    for entry in folders.flatten() {
        let Some(task) = entry
            .file_name()
            .to_str()
            .and_then(|n| n.parse::<i64>().ok())
        else {
            continue;
        };
        let used = store.db.query_row(
            "SELECT count(*) FROM copies WHERE task_id = ?1",
            [task],
            |r| r.get::<_, i64>(0),
        );
        if matches!(used, Ok(0)) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{agent::policy::Mode, store::TaskInput};
    use std::fs;

    struct Desk {
        t: tempfile::TempDir,
        main: Project,
        copy: Project,
        s: Store,
        task: i64,
        run: i64,
    }

    impl Desk {
        fn new() -> Self {
            let t = tempfile::tempdir().unwrap();
            let root = t.path().join("shop");
            fs::create_dir_all(root.join("src")).unwrap();
            fs::create_dir_all(root.join("node_modules/x")).unwrap();
            fs::create_dir_all(root.join(".git")).unwrap();
            for (path, text) in [
                ("src/a.txt", "a\n"),
                ("b.txt", "b\n"),
                ("old.txt", "old\n"),
                (".gitignore", "secret.txt\n"),
                ("secret.txt", "key\n"),
                ("node_modules/x/i.js", "x\n"),
                (".git/config", "x\n"),
            ] {
                fs::write(root.join(path), text).unwrap();
            }
            let main = Project::open(&root).unwrap();
            let s = Store::open(&t.path().join("app.db")).unwrap();
            let id = s.touch_project(&root).unwrap();
            let input = TaskInput {
                request: "x".into(),
                ..Default::default()
            };
            let task = s.save_task(id, None, &input).unwrap().id;
            let fresh = make(&main, &t.path().join("copies"), task).unwrap();
            keep(&s, task, &fresh).unwrap();
            let run = s.start_run(task, "m", Mode::Edits, 8192).unwrap().id;
            let copy = place(&s, task).unwrap().unwrap();
            Desk {
                t,
                main,
                copy,
                s,
                task,
                run,
            }
        }
        fn see(&self) -> Vec<String> {
            preview(&self.s, &self.main, self.task)
                .unwrap()
                .iter()
                .map(|c| mark(&c.path, c.conflict))
                .collect()
        }
        fn main_has(&self, path: &str) -> Option<String> {
            fs::read_to_string(self.main.root().join(path)).ok()
        }
    }

    #[test]
    fn work_in_a_copy_is_not_lost_when_the_bin_refuses() {
        let d = Desk::new();
        let root = d.copy.root().to_path_buf();
        fs::write(root.join("b.txt"), "new work").unwrap();
        let project = d.s.all_tasks().unwrap()[0].0;
        let mut refuse = |_: &Path| Err(invalid("The bin said no."));
        assert!(throw_away(&d.s, project, d.main.root(), &mut refuse).is_err());
        assert_eq!(fs::read_to_string(root.join("b.txt")).unwrap(), "new work");
        assert!(d.s.task(project, d.task).unwrap().copy);
        // And when it works, the copy goes into the bin as well.
        let mut binned = Vec::new();
        let mut bin = |p: &Path| {
            binned.push(p.to_path_buf());
            Ok(())
        };
        throw_away(&d.s, project, d.main.root(), &mut bin).unwrap();
        assert_eq!(binned, [d.main.root().to_path_buf(), root]);
    }

    #[test]
    fn a_copy_leaves_out_git_and_what_is_ignored() {
        let d = Desk::new();
        let has = |p: &str| d.copy.root().join(p).exists();
        assert!(has("src/a.txt") && has(".gitignore"));
        assert!(!has("secret.txt") && !has("node_modules") && !has(".git"));
        assert!(d.see().is_empty());
        assert!(d.s.task(1, d.task).unwrap().copy);
    }

    #[test]
    fn changes_come_back_as_one_and_can_be_undone() {
        let d = Desk::new();
        let edit = |before: &str, after: &str| FileChange {
            path: "src/a.txt".into(),
            before: Some(before.into()),
            after: Some(after.into()),
        };
        // Twice by the agent, the rest by a command it ran.
        changes::apply(&d.s, &d.copy, d.run, &[edit("a\n", "a2\n")]).unwrap();
        changes::apply(&d.s, &d.copy, d.run, &[edit("a2\n", "a3\n")]).unwrap();
        fs::create_dir(d.copy.root().join("new")).unwrap();
        fs::write(d.copy.root().join("new/c.txt"), "c\n").unwrap();
        fs::remove_file(d.copy.root().join("old.txt")).unwrap();
        // The other task changes another file meanwhile.
        fs::write(d.main.root().join("b.txt"), "other\n").unwrap();
        assert_eq!(d.main_has("src/a.txt").unwrap(), "a\n");

        let seen = d.see();
        assert_eq!(seen, [" new/c.txt", " old.txt", " src/a.txt"]);
        assert_eq!(bring_back(&d.s, &d.main, d.task, &seen, false).unwrap(), 3);
        assert_eq!(d.main_has("src/a.txt").unwrap(), "a3\n");
        assert_eq!(d.main_has("new/c.txt").unwrap(), "c\n");
        assert_eq!(d.main_has("old.txt"), None);
        assert_eq!(d.main_has("b.txt").unwrap(), "other\n");
        assert!(place(&d.s, d.task).unwrap().is_none());
        assert!(!d.t.path().join("copies").join(d.task.to_string()).exists());

        let moved = changes::undo_task(&d.s, &d.main, d.task, None).unwrap();
        assert!(moved.skipped.is_empty());
        assert_eq!(d.main_has("src/a.txt").unwrap(), "a\n");
        assert_eq!(d.main_has("old.txt").unwrap(), "old\n");
        assert_eq!(d.main_has("new/c.txt"), None);
    }

    #[test]
    fn what_both_changed_needs_a_decision() {
        for mine in [true, false] {
            let d = Desk::new();
            fs::write(d.copy.root().join("b.txt"), "copy\n").unwrap();
            fs::write(d.copy.root().join("src/a.txt"), "copy\n").unwrap();
            let early = d.see();
            fs::write(d.main.root().join("b.txt"), "mine\n").unwrap();
            // Shown before the other side changed it: look again first.
            let e = bring_back(&d.s, &d.main, d.task, &early, false).unwrap_err();
            assert_eq!(e.code, ErrorCode::Conflict);
            assert_eq!(d.main_has("b.txt").unwrap(), "mine\n");
            let seen = d.see();
            assert_eq!(seen, ["!b.txt", " src/a.txt"]);
            bring_back(&d.s, &d.main, d.task, &seen, mine).unwrap();
            assert_eq!(
                d.main_has("b.txt").unwrap(),
                if mine { "mine\n" } else { "copy\n" }
            );
            assert_eq!(d.main_has("src/a.txt").unwrap(), "copy\n");
            // Undo gives the user's own version back, not the one before it.
            changes::undo_task(&d.s, &d.main, d.task, None).unwrap();
            assert_eq!(d.main_has("b.txt").unwrap(), "mine\n");
        }
    }

    #[test]
    fn a_task_of_another_project_has_no_place_here() {
        let d = Desk::new();
        let mine = d.s.touch_project(d.main.root()).unwrap();
        let other = d.s.touch_project(&d.t.path().join("other")).unwrap();
        let here = place_in(&d.s, mine, d.task).unwrap().unwrap();
        assert_eq!(here.root(), d.copy.root());
        assert!(place_in(&d.s, other, d.task).is_err());
    }

    #[test]
    fn a_discarded_copy_leaves_no_trace_in_the_project() {
        let d = Desk::new();
        let change = FileChange {
            path: "b.txt".into(),
            before: Some("b\n".into()),
            after: Some("agent\n".into()),
        };
        changes::apply(&d.s, &d.copy, d.run, &[change]).unwrap();
        discard(&d.s, d.task).unwrap();
        assert_eq!(d.main_has("b.txt").unwrap(), "b\n");
        let task = d.s.task(1, d.task).unwrap();
        assert!(task.changed.is_empty() && !task.copy);
        assert!(d.s.history(d.task).unwrap().undoable.is_empty());
        assert!(!d.copy.root().exists());
    }

    #[test]
    fn only_copies_without_a_task_are_swept_away() {
        let d = Desk::new();
        let home = d.t.path().join("copies");
        fs::create_dir_all(home.join("999/x")).unwrap();
        fs::create_dir_all(home.join("notes")).unwrap();
        sweep(&d.s, &home);
        assert!(!home.join("999").exists());
        assert!(home.join("notes").exists() && d.copy.root().exists());
    }

    /// A copy may hold links the agent's commands made. They never lead anything
    /// from outside into the project, and cleaning up does not follow them.
    #[cfg(windows)]
    #[test]
    fn links_in_a_copy_are_not_followed() {
        let d = Desk::new();
        let outside = d.t.path().join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("private.txt"), "private\n").unwrap();
        let link = d.copy.root().join("link");
        let made = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .arg(&link)
            .arg(&outside)
            .output()
            .unwrap();
        assert!(made.status.success());
        assert!(d.see().is_empty(), "{:?}", d.see());
        discard(&d.s, d.task).unwrap();
        assert!(!link.exists());
        assert!(outside.join("private.txt").exists());
    }
}
