//! Puts the agent's changes on the disk and takes them back.
//!
//! Every change is the content before and the content after. Both are stored
//! before the disk is touched, so a crash at any moment can be sorted out, and
//! undo never depends on Git. A file is only written when it is still exactly
//! what the change was made for; anything else is the user's work. The one
//! exception are values in `knobs.js`: setting them is play, see `aim`.

use super::record::{FileDiff, FileDoes};
use crate::{files, knobs, Error, ErrorCode, Project, Result, Store};
use rusqlite::params;
use serde::Serialize;

/// `None` means the file does not exist at that point.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileChange {
    pub path: String,
    pub before: Option<Vec<u8>>,
    pub after: Option<Vec<u8>>,
}

/// Text without the marks of its file format, or `None` if it is not text.
fn plain(bytes: &[u8]) -> Option<String> {
    std::str::from_utf8(bytes)
        .ok()
        .map(|t| t.trim_start_matches('\u{feff}').replace("\r\n", "\n"))
}

impl FileChange {
    /// The same change with only some of its parts. `None` when the file is not
    /// text, or is created or deleted as a whole.
    pub fn only(&self, parts: &[usize]) -> Option<FileChange> {
        let (before, after) = (self.before.as_ref()?, self.after.as_ref()?);
        let kept = super::diff::keep(&plain(before)?, &plain(after)?, parts);
        let eol = if after.windows(2).any(|w| w == b"\r\n") {
            files::Eol::Crlf
        } else {
            files::Eol::Lf
        };
        let bom = after.starts_with("\u{feff}".as_bytes());
        Some(FileChange {
            path: self.path.clone(),
            before: self.before.clone(),
            after: Some(files::encode(&kept, eol, bom).into_bytes()),
        })
    }

    pub fn describe(&self) -> FileDiff {
        let text = |b: &Option<Vec<u8>>| match b {
            None => Some(String::new()),
            Some(b) => plain(b),
        };
        FileDiff {
            path: self.path.clone(),
            does: match (&self.before, &self.after) {
                (None, _) => FileDoes::Create,
                (_, None) => FileDoes::Delete,
                _ => FileDoes::Edit,
            },
            diff: match (text(&self.before), text(&self.after)) {
                (Some(a), Some(b)) => super::diff::diff(&a, &b),
                _ => Default::default(),
            },
        }
    }
}

pub(crate) fn on_disk(project: &Project, path: &str) -> Result<Option<Vec<u8>>> {
    if !project.exists(path) {
        return Ok(None);
    }
    let real = project.resolve(path)?;
    if std::fs::metadata(&real)?.len() > files::MAX_TEXT_BYTES * 4 {
        return Err(Error::new(ErrorCode::TooLarge, "The file is too large."));
    }
    Ok(Some(std::fs::read(real)?))
}

/// Puts one file into the wanted state. The caller has checked what is there.
fn put(project: &Project, path: &str, content: &Option<Vec<u8>>) -> Result<()> {
    match content {
        Some(bytes) => {
            let to = if project.exists(path) {
                let to = project.resolve_for_write(path)?;
                if std::fs::metadata(&to)?.permissions().readonly() {
                    return Err(Error::new(
                        ErrorCode::Io,
                        format!("{path} is read-only, so it was not changed."),
                    ));
                }
                to
            } else {
                project.resolve_new(path)?
            };
            files::replace_file(&to, bytes)
        }
        None => {
            let gone = project.resolve_entry(path)?;
            if std::fs::metadata(&gone)?.permissions().readonly() {
                return Err(Error::new(
                    ErrorCode::Io,
                    format!("{path} is read-only, so it was not deleted."),
                ));
            }
            Ok(std::fs::remove_file(gone)?)
        }
    }
}

fn conflict(path: &str) -> Error {
    Error::new(
        ErrorCode::Conflict,
        format!("{path} was changed by someone else in the meantime, so it was left alone."),
    )
}

/// Makes all the changes, or none of them.
pub fn apply(store: &Store, project: &Project, run: i64, all: &[FileChange]) -> Result<()> {
    for c in all {
        if on_disk(project, &c.path)? != c.before {
            return Err(conflict(&c.path));
        }
    }
    let tx = store.db.unchecked_transaction()?;
    let mut ids = Vec::new();
    for c in all {
        ids.push(tx.query_row(
            "INSERT INTO changes (run_id, path, before, after, state, created)
             VALUES (?1, ?2, ?3, ?4, 'applying', CAST(1000 * unixepoch('subsec') AS INTEGER))
             RETURNING id",
            params![run, c.path, c.before, c.after],
            |r| r.get::<_, i64>(0),
        )?);
    }
    tx.commit()?;
    for (i, c) in all.iter().enumerate() {
        if let Err(e) = put(project, &c.path, &c.after) {
            for done in all[..i].iter().rev() {
                // If this fails too, the disk decides below what is kept.
                let _ = put(project, &done.path, &done.before);
            }
            // Files are replaced in one go, so this one and the later ones did not happen.
            for id in &ids[i..] {
                store
                    .db
                    .execute("DELETE FROM changes WHERE id = ?1", [id])?;
            }
            recover(store, project, run)?;
            let left: Vec<String> = changed_paths(store, run)?
                .into_iter()
                .filter(|p| {
                    all[..i]
                        .iter()
                        .any(|c| c.path == *p && on_disk(project, p).is_ok_and(|d| d == c.after))
                })
                .collect();
            if left.is_empty() {
                return Err(e);
            }
            return Err(Error::new(
                e.code,
                format!(
                    "{} Part of it had already happened and could not be taken back: {}. Undo can do that later.",
                    e.message,
                    left.join(", ")
                ),
            ));
        }
    }
    for id in &ids {
        store
            .db
            .execute("UPDATE changes SET state = 'applied' WHERE id = ?1", [id])?;
    }
    Ok(())
}

/// Writes down what a command of the user's did to a file the agent had just
/// changed, so that undo takes both back. Nothing is written to the project.
pub fn note(store: &Store, run: i64, c: &FileChange) -> Result<()> {
    store.db.execute(
        "INSERT INTO changes (run_id, path, before, after, state, created)
         VALUES (?1, ?2, ?3, ?4, 'applied', CAST(1000 * unixepoch('subsec') AS INTEGER))",
        params![run, c.path, c.before, c.after],
    )?;
    Ok(())
}

struct Saved {
    id: i64,
    change: FileChange,
}

fn saved(store: &Store, run: i64, state: &str) -> Result<Vec<Saved>> {
    let mut q = store.db.prepare(
        "SELECT id, path, before, after FROM changes WHERE run_id = ?1 AND state = ?2 ORDER BY id",
    )?;
    let rows = q.query_map(params![run, state], |r| {
        Ok(Saved {
            id: r.get(0)?,
            change: FileChange {
                path: r.get(1)?,
                before: r.get(2)?,
                after: r.get(3)?,
            },
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// After a crash: finds out for each unfinished change whether it happened.
pub fn recover(store: &Store, project: &Project, run: i64) -> Result<()> {
    for s in saved(store, run, "applying")? {
        // A file that cannot be read now keeps its copy: undo looks again later.
        if on_disk(project, &s.change.path).is_ok_and(|now| now == s.change.before) {
            store
                .db
                .execute("DELETE FROM changes WHERE id = ?1", [s.id])?;
        } else {
            store
                .db
                .execute("UPDATE changes SET state = 'applied' WHERE id = ?1", [s.id])?;
        }
    }
    Ok(())
}

/// The paths a run changed and that are not undone.
pub fn changed_paths(store: &Store, run: i64) -> Result<Vec<String>> {
    let mut paths: Vec<String> = saved(store, run, "applied")?
        .into_iter()
        .map(|s| s.change.path)
        .collect();
    paths.sort();
    paths.dedup();
    Ok(paths)
}

/// What a whole task did to one file, from its first change to its last.
#[derive(Debug, Serialize)]
pub struct Net {
    pub file: FileDiff,
    /// Names the content the task left behind.
    pub version: Option<String>,
    /// The file is still as the task left it.
    pub untouched: bool,
    /// Someone else changed it between two changes of the task.
    pub mixed: bool,
}

struct Chain {
    run: i64,
    change: FileChange,
    mixed: bool,
}

/// All changes of a task that are not undone, one for each file.
fn chains(store: &Store, task: i64) -> Result<Vec<Chain>> {
    let mut q = store.db.prepare(
        "SELECT c.run_id, c.path, c.before, c.after FROM changes c JOIN runs r ON r.id = c.run_id
         WHERE r.task_id = ?1 AND c.state = 'applied' ORDER BY c.id",
    )?;
    let rows = q.query_map([task], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            FileChange {
                path: r.get(1)?,
                before: r.get(2)?,
                after: r.get(3)?,
            },
        ))
    })?;
    let mut all: Vec<Chain> = Vec::new();
    for row in rows {
        let (run, change) = row?;
        match all.iter_mut().find(|c| c.change.path == change.path) {
            Some(c) => {
                c.mixed |= !same(&change.path, &c.change.after, &change.before);
                c.change.after = change.after;
                c.run = run;
            }
            None => all.push(Chain {
                run,
                change,
                mixed: false,
            }),
        }
    }
    // Changed and changed back is no change.
    all.retain(|c| c.change.before != c.change.after);
    all.sort_by(|a, b| a.change.path.cmp(&b.change.path));
    Ok(all)
}

pub fn net(store: &Store, project: &Project, task: i64) -> Result<Vec<Net>> {
    Ok(chains(store, task)?
        .into_iter()
        .map(|c| Net {
            file: c.change.describe(),
            version: c.change.after.as_deref().map(files::version_of),
            untouched: on_disk(project, &c.change.path)
                .is_ok_and(|now| same(&c.change.path, &now, &c.change.after)),
            mixed: c.mixed,
        })
        .collect())
}

/// Takes one part of a task's change back. `version` is the content the user
/// was looking at. This is a change of its own, so it can be undone too.
pub fn drop_part(
    store: &Store,
    project: &Project,
    task: i64,
    path: &str,
    version: &str,
    part: usize,
) -> Result<()> {
    let changed = || {
        Error::new(
            ErrorCode::Conflict,
            format!("{path} has changed since you opened this page. Look at it again first."),
        )
    };
    let chain = chains(store, task)?
        .into_iter()
        .find(|c| c.change.path == path)
        .ok_or_else(changed)?;
    if chain
        .change
        .after
        .as_deref()
        .map(files::version_of)
        .as_deref()
        != Some(version)
    {
        return Err(changed());
    }
    let count = chain.change.describe().diff.hunks.len();
    let rest: Vec<usize> = (0..count).filter(|i| *i != part).collect();
    let kept = chain
        .change
        .only(&rest)
        .filter(|_| part < count)
        .ok_or_else(|| {
            Error::new(
                ErrorCode::Invalid,
                "This file can only be taken back as a whole.",
            )
        })?;
    let change = FileChange {
        path: path.into(),
        before: chain.change.after,
        after: kept.after,
    };
    apply(store, project, chain.run, &[change])
}

/// Takes everything a task did back, or only what it did to one file.
pub fn undo_task(store: &Store, project: &Project, task: i64, only: Option<&str>) -> Result<Moved> {
    let mut q = store
        .db
        .prepare("SELECT id FROM runs WHERE task_id = ?1 ORDER BY id DESC")?;
    let runs: Vec<i64> = q
        .query_map([task], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let mut all = Moved::default();
    for run in runs {
        let moved = undo(store, project, run, only)?;
        for path in moved.files {
            if !all.files.contains(&path) {
                all.files.push(path);
            }
        }
        for path in moved.skipped {
            if !all.skipped.contains(&path) {
                all.skipped.push(path);
            }
        }
    }
    Ok(all)
}

/// Puts the files where they were after `run` was done, or before the first run
/// for 0. What came later is taken back, not deleted: a later run can be gone to
/// in the same way. Files somebody else changed since are left alone.
pub fn go_to(store: &Store, project: &Project, task: i64, run: i64) -> Result<Moved> {
    let mut q = store.db.prepare(
        "SELECT r.id, max(c.state = 'applied') FROM runs r JOIN changes c ON c.run_id = r.id
         WHERE r.task_id = ?1 GROUP BY r.id ORDER BY r.id",
    )?;
    let runs: Vec<(i64, bool)> = q
        .query_map([task], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    if run != 0 && !runs.iter().any(|(id, _)| *id == run) {
        return Err(Error::new(
            ErrorCode::NotFound,
            "That version no longer exists.",
        ));
    }
    // Only what was taken back at the end comes again. A run undone before later
    // work was done is not part of it, nor one whose message was replaced.
    let newest = runs.iter().rfind(|(_, on)| *on).map_or(0, |(id, _)| *id);
    let steps = super::branch::current(store.steps(task)?);
    let counts = |id: i64| steps.iter().any(|s| s.run == id);
    let mut out = Moved::default();
    let mut add = |moved: Moved| {
        for (all, more) in [
            (&mut out.files, moved.files),
            (&mut out.skipped, moved.skipped),
        ] {
            for path in more {
                if !all.contains(&path) {
                    all.push(path);
                }
            }
        }
    };
    for (id, _) in runs.iter().rev().filter(|(id, on)| *on && *id > run) {
        add(undo(store, project, *id, None)?);
    }
    for (id, _) in runs
        .iter()
        .filter(|(id, on)| !*on && *id > newest && *id <= run && counts(*id))
    {
        add(redo(store, project, *id, None)?);
    }
    Ok(out)
}

#[derive(Debug, Default, Serialize)]
pub struct Moved {
    pub files: Vec<String>,
    /// Left alone, because someone else changed them since.
    pub skipped: Vec<String>,
}

/// Takes a run's changes back, the newest first, or only those of one file.
pub fn undo(store: &Store, project: &Project, run: i64, only: Option<&str>) -> Result<Moved> {
    let mut all = saved(store, run, "applied")?;
    all.reverse();
    shift(store, project, all, only, "undone", |c| (c.after, c.before))
}

/// Makes undone changes again.
pub fn redo(store: &Store, project: &Project, run: i64, only: Option<&str>) -> Result<Moved> {
    let all = saved(store, run, "undone")?;
    shift(store, project, all, only, "applied", |c| {
        (c.before, c.after)
    })
}

type Content = Option<Vec<u8>>;

/// Nobody has worked on the file between these two states. Values the user set
/// by hand in `knobs.js` do not count.
fn same(path: &str, a: &Content, b: &Content) -> bool {
    match (a, b) {
        (Some(a), Some(b)) if path == knobs::FILE => knobs::only_values_differ(a, b),
        _ => a == b,
    }
}

/// What to write to bring a file from `from` to `to`, when `here` is on the
/// disk. `None`: somebody worked on it, so it is left alone.
///
/// Values the user set beside the game go along, except those the step itself
/// changes: "make it faster" taken back means the old speed.
fn aim(path: &str, here: &Content, from: &Content, to: &Content) -> Option<Content> {
    if here == from || here == to {
        return Some(to.clone());
    }
    if same(path, here, from) {
        return Some(match (here, from, to) {
            (Some(here), Some(from), Some(to)) => Some(knobs::carry(here, from, to)),
            _ => to.clone(),
        });
    }
    // It was written before a crash, values and all, but not noted.
    same(path, here, to).then(|| here.clone())
}

fn shift(
    store: &Store,
    project: &Project,
    all: Vec<Saved>,
    only: Option<&str>,
    state: &str,
    ways: impl Fn(FileChange) -> (Content, Content),
) -> Result<Moved> {
    let mut out = Moved::default();
    for s in all {
        let path = s.change.path.clone();
        if only.is_some_and(|p| p != path) || out.skipped.contains(&path) {
            continue;
        }
        let (from, to) = ways(s.change);
        let here = on_disk(project, &path);
        // A crash during undo may have written the file but not the note about it.
        let goal = here
            .as_ref()
            .ok()
            .and_then(|here| Some((here, aim(&path, here, &from, &to)?)));
        let Some((here, goal)) =
            goal.filter(|(here, goal)| *here == goal || put(project, &path, goal).is_ok())
        else {
            out.files.retain(|f| *f != path);
            out.skipped.push(path);
            continue;
        };
        // The file goes back, and with it something the user may have set by hand
        // where the step changed it too. Kept for when the step is made again.
        if state == "undone" && here.is_some() && *here != from && *here != goal {
            store.db.execute(
                "UPDATE changes SET after = ?2 WHERE id = ?1",
                params![s.id, here],
            )?;
        }
        store.db.execute(
            "UPDATE changes SET state = ?2 WHERE id = ?1",
            params![s.id, state],
        )?;
        if !out.files.contains(&path) {
            out.files.push(path);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{agent::policy::Mode, store::TaskInput};
    use std::fs;

    struct Desk {
        t: tempfile::TempDir,
        p: Project,
        s: Store,
        run: i64,
    }

    fn desk() -> Desk {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("p");
        fs::create_dir(&root).unwrap();
        let p = Project::open(&root).unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let project = s.touch_project(&root).unwrap();
        let input = TaskInput {
            request: "x".into(),
            ..Default::default()
        };
        let task = s.save_task(project, None, &input).unwrap().id;
        let run = s.start_run(task, "m", Mode::Ask, 8192).unwrap().id;
        Desk { t, p, s, run }
    }

    fn change(path: &str, before: Option<&str>, after: Option<&str>) -> FileChange {
        let bytes = |s: Option<&str>| s.map(|s| s.as_bytes().to_vec());
        FileChange {
            path: path.into(),
            before: bytes(before),
            after: bytes(after),
        }
    }

    impl Desk {
        fn read(&self, path: &str) -> Option<String> {
            fs::read_to_string(self.p.root().join(path)).ok()
        }
        fn write(&self, path: &str, text: &str) {
            fs::write(self.p.root().join(path), text).unwrap();
        }
        fn apply(&self, c: FileChange) -> Result<()> {
            apply(&self.s, &self.p, self.run, &[c])
        }
    }

    #[test]
    fn undo_and_redo_cover_edits_new_files_and_deletions() {
        let d = desk();
        d.write("a.txt", "one");
        d.write("gone.txt", "bye");
        d.apply(change("a.txt", Some("one"), Some("two"))).unwrap();
        d.apply(change("a.txt", Some("two"), Some("three")))
            .unwrap();
        d.apply(change("new/b.txt", None, Some("b"))).unwrap();
        d.apply(change("gone.txt", Some("bye"), None)).unwrap();
        assert_eq!(d.read("gone.txt"), None);
        let r = undo(&d.s, &d.p, d.run, None).unwrap();
        assert!(r.skipped.is_empty() && r.files.len() == 3);
        assert_eq!(d.read("a.txt").as_deref(), Some("one"));
        assert_eq!(d.read("new/b.txt"), None);
        assert_eq!(d.read("gone.txt").as_deref(), Some("bye"));
        redo(&d.s, &d.p, d.run, None).unwrap();
        assert_eq!(d.read("a.txt").as_deref(), Some("three"));
        assert_eq!(d.read("new/b.txt").as_deref(), Some("b"));
        assert_eq!(d.read("gone.txt"), None);
        undo(&d.s, &d.p, d.run, Some("a.txt")).unwrap();
        assert_eq!(d.read("a.txt").as_deref(), Some("one"));
        assert_eq!(
            d.read("new/b.txt").as_deref(),
            Some("b"),
            "only one file was asked for"
        );
    }

    #[test]
    fn other_peoples_work_is_never_overwritten() {
        let d = desk();
        d.write("a.txt", "theirs");
        let e = d
            .apply(change("a.txt", Some("old"), Some("new")))
            .unwrap_err();
        assert_eq!(e.code, ErrorCode::Conflict);
        assert!(d.apply(change("a.txt", None, Some("new"))).is_err());
        assert_eq!(d.read("a.txt").as_deref(), Some("theirs"));
        d.apply(change("a.txt", Some("theirs"), Some("agent")))
            .unwrap();
        d.write("a.txt", "agent, then me");
        let r = undo(&d.s, &d.p, d.run, None).unwrap();
        assert_eq!((r.files.len(), r.skipped), (0, vec!["a.txt".to_string()]));
        assert_eq!(d.read("a.txt").as_deref(), Some("agent, then me"));
    }

    fn game(speed: i32, hero: &str, more: &str) -> String {
        format!(
            r#"window.KNOBS = {{
  "speed": {{ "name": "Speed", "kind": "range", "min": 1, "max": 10, "step": 1, "value": {speed} }},
  "hero": {{ "name": "Hero", "kind": "text", "max": 9, "value": "{hero}" }}{more}
}};
"#
        )
    }

    const WALLS: &str = r#",
  "walls": { "name": "Walls", "kind": "switch", "value": true }"#;

    #[test]
    fn playing_with_the_knobs_never_stands_in_the_way() {
        let d = desk();
        let task = d.s.run_owner(d.run).unwrap().0;
        let (first, second) = (game(4, "cat", ""), game(6, "cat", WALLS));
        d.apply(change("knobs.js", None, Some(&first))).unwrap();
        d.write("knobs.js", &game(5, "cat", ""));
        // The agent sees what the user set and goes on from there.
        let begun = game(5, "cat", "");
        let run = d.s.start_run(task, "m", Mode::Ask, 8192).unwrap().id;
        let faster = [change("knobs.js", Some(&begun), Some(&second))];
        apply(&d.s, &d.p, run, &faster).unwrap();
        d.write("knobs.js", &game(9, "dog", WALLS));
        let all = net(&d.s, &d.p, task).unwrap();
        assert!(all[0].untouched && !all[0].mixed);
        // The run made it faster and added walls; the dog is the user's.
        let r = undo(&d.s, &d.p, run, None).unwrap();
        assert!(r.skipped.is_empty());
        assert_eq!(d.read("knobs.js").unwrap(), game(5, "dog", ""));
        // Made again, it is as the user left it, their own speed too.
        redo(&d.s, &d.p, run, None).unwrap();
        assert_eq!(d.read("knobs.js").unwrap(), game(9, "dog", WALLS));
        for r in [d.run, run] {
            let said = super::super::record::Body::Note {
                title: "x".into(),
                text: "x".into(),
            };
            d.s.add_step(r, 0, said).unwrap();
        }
        // To the very beginning and back: the game comes again as it was played.
        let gone = go_to(&d.s, &d.p, task, 0).unwrap();
        assert!(gone.skipped.is_empty());
        assert_eq!(d.read("knobs.js"), None);
        assert!(go_to(&d.s, &d.p, task, run).unwrap().skipped.is_empty());
        assert_eq!(d.read("knobs.js").unwrap(), game(9, "dog", WALLS));
        // Real work on it still counts, and so does the same in another file.
        let mine = game(6, "dog", WALLS).replace("Speed", "How fast");
        d.write("knobs.js", &mine);
        assert_eq!(undo(&d.s, &d.p, run, None).unwrap().skipped, ["knobs.js"]);
        assert_eq!(d.read("knobs.js").unwrap(), mine);
        d.apply(change("other.js", None, Some(&first))).unwrap();
        d.write("other.js", &begun);
        assert!(undo(&d.s, &d.p, d.run, None)
            .unwrap()
            .skipped
            .contains(&"other.js".to_string()));
    }

    #[test]
    fn a_crash_while_values_are_carried_along_is_sorted_out() {
        let d = desk();
        let (before, after) = (game(4, "cat", ""), game(4, "cat", WALLS));
        d.write("knobs.js", &before);
        d.apply(change("knobs.js", Some(&before), Some(&after)))
            .unwrap();
        // Undo wrote the file, with the user's dog, and then the power went.
        d.write("knobs.js", &game(4, "dog", ""));
        assert!(undo(&d.s, &d.p, d.run, None).unwrap().skipped.is_empty());
        assert_eq!(d.read("knobs.js").unwrap(), game(4, "dog", ""));
        assert!(changed_paths(&d.s, d.run).unwrap().is_empty());
    }

    #[test]
    fn all_changes_of_one_step_or_none() {
        let d = desk();
        d.write("a.txt", "a");
        d.write("locked.txt", "l");
        let locked = d.p.root().join("locked.txt");
        let mut rights = fs::metadata(&locked).unwrap().permissions();
        rights.set_readonly(true);
        fs::set_permissions(&locked, rights.clone()).unwrap();
        let both = [
            change("a.txt", Some("a"), Some("b")),
            change("locked.txt", Some("l"), Some("m")),
        ];
        assert!(apply(&d.s, &d.p, d.run, &both).is_err());
        assert_eq!(d.read("a.txt").as_deref(), Some("a"));
        assert!(changed_paths(&d.s, d.run).unwrap().is_empty());
        #[allow(clippy::permissions_set_readonly_false)]
        rights.set_readonly(false);
        fs::set_permissions(&locked, rights).unwrap();
    }

    #[test]
    fn a_task_is_reviewed_and_taken_back_in_parts() {
        let d = desk();
        let task = d.s.run_owner(d.run).unwrap().0;
        let old: String = (1..=30).map(|i| format!("line {i}\r\n")).collect();
        let mid = old.replace("line 3\r\n", "THREE\r\n");
        let new = mid.replace("line 25\r\n", "");
        d.write("a.txt", &old);
        d.apply(change("a.txt", Some(&old), Some(&mid))).unwrap();
        let second = d.s.start_run(task, "m", Mode::Ask, 8192).unwrap().id;
        apply(
            &d.s,
            &d.p,
            second,
            &[change("a.txt", Some(&mid), Some(&new))],
        )
        .unwrap();
        d.apply(change("same.txt", None, Some("x"))).unwrap();
        d.apply(change("same.txt", Some("x"), None)).unwrap();
        let all = net(&d.s, &d.p, task).unwrap();
        assert_eq!(all.len(), 1, "created and deleted again is nothing");
        assert_eq!(
            (all[0].file.diff.hunks.len(), all[0].untouched, all[0].mixed),
            (2, true, false)
        );
        let version = all[0].version.clone().unwrap();
        assert!(drop_part(&d.s, &d.p, task, "a.txt", "old", 0).is_err());
        assert!(drop_part(&d.s, &d.p, task, "a.txt", &version, 7).is_err());
        drop_part(&d.s, &d.p, task, "a.txt", &version, 0).unwrap();
        assert_eq!(d.read("a.txt").unwrap(), old.replace("line 25\r\n", ""));
        assert_eq!(net(&d.s, &d.p, task).unwrap()[0].file.diff.hunks.len(), 1);
        // The user's own edit afterwards is noticed and never overwritten.
        let version = net(&d.s, &d.p, task).unwrap()[0].version.clone().unwrap();
        let kept = d.read("a.txt").unwrap();
        d.write("a.txt", "mine");
        assert!(!net(&d.s, &d.p, task).unwrap()[0].untouched);
        assert!(drop_part(&d.s, &d.p, task, "a.txt", &version, 0).is_err());
        assert_eq!(
            undo_task(&d.s, &d.p, task, None).unwrap().skipped,
            ["a.txt"]
        );
        assert_eq!(d.read("a.txt").as_deref(), Some("mine"));
        d.write("a.txt", &kept);
        undo_task(&d.s, &d.p, task, None).unwrap();
        assert_eq!(d.read("a.txt").unwrap(), old);
        assert!(net(&d.s, &d.p, task).unwrap().is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn a_file_that_cannot_be_read_keeps_its_copy() {
        use std::os::windows::fs::OpenOptionsExt;
        let d = desk();
        d.write("a.txt", "after");
        d.s.db
            .execute(
                "INSERT INTO changes (run_id, path, before, after, state, created)
                 VALUES (?1, 'a.txt', ?2, ?3, 'applying', 0)",
                params![d.run, b"before".to_vec(), b"after".to_vec()],
            )
            .unwrap();
        let held = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(d.p.root().join("a.txt"))
            .unwrap();
        recover(&d.s, &d.p, d.run).unwrap();
        drop(held);
        undo(&d.s, &d.p, d.run, None).unwrap();
        assert_eq!(d.read("a.txt").as_deref(), Some("before"));
    }

    #[cfg(windows)]
    #[test]
    fn a_file_locked_by_another_program_stays_whole() {
        use std::os::windows::fs::OpenOptionsExt;
        let d = desk();
        d.write("a.txt", "a");
        d.write("busy.txt", "b");
        let lock = |share: u32| {
            fs::OpenOptions::new()
                .read(true)
                .share_mode(share)
                .open(d.p.root().join("busy.txt"))
                .unwrap()
        };
        // Others may read it but not replace it (1 is FILE_SHARE_READ).
        let held = lock(1);
        let rename = [
            change("new.txt", None, Some("b")),
            change("busy.txt", Some("b"), None),
        ];
        let e = apply(&d.s, &d.p, d.run, &rename).unwrap_err();
        assert!(e.message.contains("in use"), "{}", e.message);
        assert_eq!(d.read("new.txt"), None, "the first half was taken back");
        assert!(d.apply(change("busy.txt", Some("b"), Some("c"))).is_err());
        drop(held);
        // Nobody else may even read it.
        let held = lock(0);
        assert!(d.apply(change("busy.txt", Some("b"), Some("c"))).is_err());
        drop(held);
        assert_eq!(d.read("busy.txt").as_deref(), Some("b"));
        assert!(changed_paths(&d.s, d.run).unwrap().is_empty());
        let left = fs::read_dir(d.p.root()).unwrap().count();
        assert_eq!(left, 2, "no temporary files left behind");
        d.apply(change("busy.txt", Some("b"), Some("c"))).unwrap();
        assert_eq!(d.read("busy.txt").as_deref(), Some("c"));
    }

    #[test]
    fn a_crash_while_writing_is_sorted_out() {
        let d = desk();
        d.write("did.txt", "after");
        d.write("didnt.txt", "before");
        for path in ["did.txt", "didnt.txt"] {
            d.s.db
                .execute(
                    "INSERT INTO changes (run_id, path, before, after, state, created)
                     VALUES (?1, ?2, ?3, ?4, 'applying', 0)",
                    params![d.run, path, b"before".to_vec(), b"after".to_vec()],
                )
                .unwrap();
        }
        recover(&d.s, &d.p, d.run).unwrap();
        assert_eq!(changed_paths(&d.s, d.run).unwrap(), ["did.txt"]);
        undo(&d.s, &d.p, d.run, None).unwrap();
        assert_eq!(d.read("did.txt").as_deref(), Some("before"));
        assert!(d.t.path().exists());
    }
}
