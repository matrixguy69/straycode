//! What somebody types into a field stays in that field.
//!
//! The browser in the window (WebView2) remembers what was typed into forms, so
//! that it can offer it again, in plain text in its own profile. That would be a
//! second home for keys, which belong in the key store alone. Every window has
//! that switched off since 0.4.0; this deletes what earlier versions left.

use rusqlite::{Connection, OpenFlags};
use std::{path::Path, time::Duration};

/// Forgets it all. `profile` is the folder that holds "EBWebView". Call it
/// before the first window opens: afterwards the browser holds the file. Says
/// how many entries are gone; none, if there is nothing or it is in use.
pub fn forget(profile: &Path) -> usize {
    let file = profile.join("EBWebView").join("Default").join("Web Data");
    clean(&file).unwrap_or(0)
}

fn clean(file: &Path) -> rusqlite::Result<usize> {
    // Never made here: without the browser's own file there is nothing to do.
    let db = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    db.busy_timeout(Duration::from_millis(200))?;
    // Overwrites what is deleted instead of only marking its place as free.
    db.pragma_update(None, "secure_delete", "ON")?;
    let tables: Vec<String> = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'autofill%'")?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let mut gone = 0;
    for table in tables {
        gone += db.execute(
            &format!("DELETE FROM \"{}\"", table.replace('"', "\"\"")),
            [],
        )?;
    }
    if gone > 0 {
        // What lay in pages that were free already.
        db.execute_batch("VACUUM")?;
    }
    Ok(gone)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_was_typed_is_gone_from_the_file_and_the_rest_stays() {
        let t = tempfile::tempdir().unwrap();
        assert_eq!(forget(t.path()), 0, "nothing there");
        let folder = t.path().join("EBWebView/Default");
        std::fs::create_dir_all(&folder).unwrap();
        assert!(!folder.join("Web Data").exists(), "and nothing is made");
        let file = folder.join("Web Data");
        let db = Connection::open(&file).unwrap();
        db.execute_batch(
            "CREATE TABLE autofill (name TEXT, value TEXT);
             CREATE TABLE autofill_edge_field_values (field_id TEXT, value TEXT);
             CREATE TABLE meta (key TEXT, value TEXT);
             INSERT INTO autofill VALUES ('key', 'token-not-for-disk-1');
             INSERT INTO autofill_edge_field_values VALUES ('1', 'token-not-for-disk-2');
             INSERT INTO meta VALUES ('version', '151');",
        )
        .unwrap();
        drop(db);
        assert_eq!(forget(t.path()), 2);
        let raw = std::fs::read(&file).unwrap();
        let text = String::from_utf8_lossy(&raw);
        assert!(!text.contains("not-for-disk"));
        let db = Connection::open(&file).unwrap();
        let version: String = db
            .query_row("SELECT value FROM meta", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, "151");
        drop(db);
        assert_eq!(forget(t.path()), 0);
    }

    #[test]
    fn a_file_in_use_or_broken_never_stops_the_start() {
        let t = tempfile::tempdir().unwrap();
        let folder = t.path().join("EBWebView/Default");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("Web Data"), "no database").unwrap();
        assert_eq!(forget(t.path()), 0);
    }
}
