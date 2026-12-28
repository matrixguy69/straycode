//! Small things that already work, to play with and then to change by talking.
//! They are part of the app, need no internet (except the bot, once it is in
//! Discord) and are written into a new folder of the user's. Opening one again
//! goes back to that folder.

use crate::{knobs, sample, Error, ErrorCode, Result};
use std::{
    cmp::Reverse,
    fs,
    path::{Path, PathBuf},
};

type Files = &'static [(&'static str, &'static str)];

macro_rules! starter {
    ($id:literal: $($file:literal),+) => {
        ($id, &[$(($file, include_str!(concat!("../starters/", $id, "/", $file)))),+] as Files)
    };
}

const ALL: &[(&str, Files)] = &[
    starter!("rooftop-cat": "index.html", "style.css", "knobs.js", "tools.js",
        "game.js", "README.md"),
    starter!("night-drive": "index.html", "style.css", "knobs.js", "tools.js",
        "game.js", "README.md"),
    starter!("taco-shop": "index.html", "style.css", "knobs.js", "tools.js",
        "game.js", "README.md"),
    starter!("snake": "index.html", "style.css", "knobs.js", "tools.js", "snake.js", "README.md"),
    starter!("pet-cat": "index.html", "style.css", "knobs.js", "tools.js", "cat.js", "README.md"),
    starter!("flag-quiz": "index.html", "style.css", "knobs.js", "tools.js", "flags.js",
        "quiz.js", "README.md"),
    starter!("school-quiz": "index.html", "style.css", "knobs.js", "tools.js",
        "quiz.js", "README.md"),
    starter!("about-me": "index.html", "style.css", "knobs.js", "tools.js", "page.js", "README.md"),
    starter!("habit-tracker": "index.html", "style.css", "knobs.js", "tools.js",
        "habits.js", "README.md"),
    starter!("grade-calculator": "index.html", "style.css", "knobs.js", "tools.js",
        "grades.js", "README.md"),
    starter!("flashcards": "index.html", "style.css", "knobs.js", "tools.js",
        "cards.js", "README.md"),
    starter!("stream-overlay": "index.html", "style.css", "knobs.js", "tools.js",
        "overlay.js", "README.md"),
    starter!("chat-bot": "index.html", "style.css", "page.js", "answers.js", "bot.js",
        "package.json", ".gitignore", "README.md"),
    starter!("react-site": "index.html", "main.tsx", "App.tsx", "Timer.tsx", "content.ts",
        "style.css", "vite.config.ts", "tsconfig.json", "package.json", ".gitignore", "README.md"),
    starter!("small-api": "server.js", "app.js", "app.test.js", "package.json", "README.md"),
    starter!("command-tool": "cli.js", "count.js", "cli.test.js", "package.json", "README.md"),
    starter!("browser-extension": "manifest.json", "popup.html", "popup.css", "popup.js",
        "clean.js", "clean.test.js", "package.json", "README.md"),
    starter!("portfolio": "index.html", "style.css", "script.js", "README.md"),
];

/// The folder to open for a starter.
pub struct Opened {
    pub folder: PathBuf,
    /// The person's files are no longer as the starter wrote them.
    pub changed: bool,
}

/// Goes back to the copy of a starter in `home`, or writes one into a new folder
/// there. `recent` are the project folders, the last used first: of several
/// copies the one used last is meant. With `fresh`, only a copy that nobody
/// changed will do. Nothing that exists is ever written to.
pub fn open(home: &Path, id: &str, fresh: bool, recent: &[PathBuf]) -> Result<Opened> {
    let (id, files) = ALL
        .iter()
        .find(|(name, _)| *name == id)
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "There is no such starter."))?;
    for folder in copies(home, id, files, recent) {
        let changed = !unchanged(&folder, files);
        if !(fresh && changed) {
            return Ok(Opened { folder, changed });
        }
    }
    let folder = sample::new_folder(home, id)?;
    for (name, text) in *files {
        fs::write(folder.join(name), text)?;
    }
    Ok(Opened {
        folder,
        changed: false,
    })
}

/// The folders in `home` that hold this starter: named like it, "snake" or
/// "snake-2", and with all its files but the ones nothing runs on. A folder of
/// the same name with something else in it is left alone, and so is a link.
fn copies(home: &Path, id: &str, files: Files, recent: &[PathBuf]) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(home) else {
        return Vec::new();
    };
    let same = |p: &Path| fs::canonicalize(p).ok();
    let recent: Vec<_> = recent.iter().filter_map(|p| same(p)).collect();
    let mut found: Vec<_> = entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| {
            let name = e.file_name();
            let rest = name.to_str()?.strip_prefix(id)?;
            let number: u32 = match rest.strip_prefix('-') {
                Some(n) => n.parse().ok()?,
                None if rest.is_empty() => 1,
                None => return None,
            };
            let folder = e.path();
            let whole = files
                .iter()
                .filter(|(n, _)| !["README.md", ".gitignore"].contains(n))
                .all(|(n, _)| folder.join(n).is_file());
            if !whole {
                return None;
            }
            let used = same(&folder).and_then(|f| recent.iter().position(|r| *r == f));
            Some((used.unwrap_or(usize::MAX), Reverse(number), folder))
        })
        .collect();
    found.sort();
    found.into_iter().map(|(_, _, folder)| folder).collect()
}

/// Every file is as it was written, and nothing was added. A mood that was
/// chosen is no change of one's own: the app itself starts new copies in one. What Windows or a
/// tool puts beside them on its own, hidden by its name, does not count.
fn unchanged(folder: &Path, files: Files) -> bool {
    let written = files.iter().all(|(name, text)| {
        let file = folder.join(name);
        // The size first: a file that grew large is not read.
        let same = |text: &str| {
            fs::metadata(&file).is_ok_and(|m| m.len() == text.len() as u64)
                && fs::read(&file).is_ok_and(|now| now == text.as_bytes())
        };
        same(text) || *name == "knobs.js" && knobs::in_moods(text).iter().any(|t| same(t))
    });
    written
        && fs::read_dir(folder).is_ok_and(|entries| {
            entries.flatten().all(|e| {
                let name = e.file_name();
                let name = name.to_string_lossy();
                name.starts_with('.')
                    || ["desktop.ini", "thumbs.db"].contains(&name.to_lowercase().as_str())
                    || files.iter().any(|(n, _)| *n == name)
            })
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// For people who can code: not each is a page, and they have no knobs.
    const CODE: [&str; 5] = [
        "react-site",
        "small-api",
        "command-tool",
        "browser-extension",
        "portfolio",
    ];

    #[test]
    fn those_for_coders_say_how_to_run_them_and_call_nobody() {
        for id in CODE {
            let files = ALL.iter().find(|(name, _)| *name == id).expect(id).1;
            let readme = files.iter().find(|(n, _)| *n == "README.md").expect(id).1;
            assert!(readme.len() > 200, "{id}");
            for (name, text) in files.iter().filter(|(n, _)| *n != "README.md") {
                // Addresses in tests are only examples, and localhost is this PC.
                let calls = text.contains("fetch(\"http") || text.contains("src=\"http");
                assert!(!calls, "{id}/{name}");
            }
        }
    }

    #[test]
    fn a_chosen_mood_is_no_change_and_a_turned_knob_is() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("Straycode");
        let mine = open(&home, "snake", false, &[]).unwrap().folder;
        let project = crate::Project::open(&mine).unwrap();
        knobs::set_mood(&project, &[], "insane").unwrap();
        let again = open(&home, "snake", true, &[]).unwrap();
        assert_eq!((again.folder, again.changed), (mine.clone(), false));
        knobs::set(&project, &[], "speed", &serde_json::json!(5)).unwrap();
        assert!(open(&home, "snake", false, &[]).unwrap().changed);
        assert_ne!(open(&home, "snake", true, &[]).unwrap().folder, mine);
    }

    /// A copy of its own, whatever is there already.
    fn make(home: &Path, id: &str) -> Result<PathBuf> {
        let (id, files) = ALL
            .iter()
            .find(|(name, _)| *name == id)
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "There is no such starter."))?;
        let folder = sample::new_folder(home, id)?;
        for (name, text) in *files {
            fs::write(folder.join(name), text)?;
        }
        Ok(folder)
    }

    #[test]
    fn each_is_complete_and_stays_on_this_pc() {
        let t = tempfile::tempdir().unwrap();
        for (id, files) in ALL.iter().filter(|(id, _)| !CODE.contains(id)) {
            let folder = make(t.path(), id).unwrap();
            let page = fs::read_to_string(folder.join("index.html")).unwrap();
            // Everything the page asks for is there.
            for part in page
                .split(['"', '\''])
                .filter(|p| p.ends_with(".js") || p.ends_with(".css"))
            {
                assert!(folder.join(part).is_file(), "{id}: {part}");
            }
            assert!(
                page.contains("name=\"viewport\""),
                "{id} is made for phones too"
            );
            for (name, text) in *files {
                let out = text.contains("http://") || text.contains("https://");
                let may = *id == "chat-bot" && ["bot.js", "README.md"].contains(name);
                assert!(!out || may, "{id}/{name} goes to the internet");
            }
        }
        // A second one gets a folder of its own, and what is there stays.
        fs::write(t.path().join("snake/snake.js"), "mine").unwrap();
        let again = make(t.path(), "snake").unwrap();
        assert!(again.ends_with("snake-2"));
        assert_eq!(
            fs::read_to_string(t.path().join("snake/snake.js")).unwrap(),
            "mine"
        );
        assert!(make(t.path(), "../evil").is_err());
    }
    #[test]
    fn opening_again_goes_back_to_the_copy_there_is() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("Straycode");
        for (id, _) in ALL {
            let first = open(&home, id, false, &[]).unwrap();
            assert!(!first.changed, "{id}");
            // Unchanged: the same one, also when a fresh one is asked for.
            for fresh in [false, true] {
                let again = open(&home, id, fresh, &[]).unwrap();
                assert_eq!((again.folder, again.changed), (first.folder.clone(), false));
            }
        }
        assert!(!home.join("snake-2").exists());
        assert!(open(&home, "../evil", false, &[]).is_err());
    }

    #[test]
    fn a_changed_copy_is_opened_and_a_fresh_one_only_when_asked() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("Straycode");
        let mine = open(&home, "snake", false, &[]).unwrap().folder;
        // Turning a knob is a change, even one that keeps the file's size.
        let knobs = mine.join("knobs.js");
        let text = fs::read_to_string(&knobs).unwrap();
        fs::write(&knobs, text.replacen('a', "b", 1)).unwrap();
        let again = open(&home, "snake", false, &[]).unwrap();
        assert_eq!((again.folder, again.changed), (mine.clone(), true));

        let new = open(&home, "snake", true, &[]).unwrap();
        assert_eq!(
            (new.folder.clone(), new.changed),
            (home.join("snake-2"), false)
        );
        assert_ne!(fs::read_to_string(&knobs).unwrap(), text, "kept");
        // Of two, the one used last; without a word, the newer one.
        assert_eq!(open(&home, "snake", false, &[]).unwrap().folder, new.folder);
        let back = open(&home, "snake", false, &[mine.clone(), new.folder]).unwrap();
        assert_eq!((back.folder, back.changed), (mine, true));
    }

    #[test]
    fn a_new_file_is_a_change_and_a_hidden_one_is_not() {
        let t = tempfile::tempdir().unwrap();
        let mine = open(t.path(), "snake", false, &[]).unwrap().folder;
        fs::create_dir(mine.join(".git")).unwrap();
        fs::write(mine.join("desktop.ini"), "Windows").unwrap();
        assert!(!open(t.path(), "snake", false, &[]).unwrap().changed);
        fs::write(mine.join("levels.js"), "mine").unwrap();
        assert!(open(t.path(), "snake", false, &[]).unwrap().changed);
    }

    #[test]
    fn folders_that_are_gone_renamed_or_something_else_do_no_harm() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("Straycode");
        let first = open(&home, "snake", false, &[]).unwrap().folder;
        fs::rename(&first, home.join("My snake")).unwrap();
        let gone = [first.clone()];
        assert_eq!(open(&home, "snake", false, &gone).unwrap().folder, first);
        fs::remove_dir_all(&first).unwrap();
        // The user's own project of this name is neither opened nor touched.
        fs::create_dir(&first).unwrap();
        fs::write(first.join("index.html"), "mine").unwrap();
        let made = open(&home, "snake", false, &gone).unwrap();
        assert_eq!((made.folder, made.changed), (home.join("snake-2"), false));
        assert_eq!(
            fs::read_to_string(first.join("index.html")).unwrap(),
            "mine"
        );
    }

    /// By the contract in our notes: strict JSON after `window.KNOBS =`,
    /// known kinds, and a value that the knob itself allows.
    #[test]
    fn knobs_are_valid() {
        use serde_json::Value;
        let mut tools = None;
        for (id, files) in ALL
            .iter()
            .filter(|(id, _)| *id != "chat-bot" && !CODE.contains(id))
        {
            let file = |name: &str| {
                files
                    .iter()
                    .find(|(n, _)| *n == name)
                    .map(|(_, text)| *text)
            };
            // They all draw with the same tools: a repair belongs in every copy.
            assert_eq!(
                *tools.get_or_insert(file("tools.js")),
                file("tools.js"),
                "{id}"
            );
            let page = file("index.html").unwrap();
            let first = page.split("<script src=\"").nth(1).unwrap();
            assert!(first.starts_with("knobs.js"), "{id}: knobs come first");

            let text = file("knobs.js").expect(id);
            assert!(text.len() <= 64 * 1024, "{id}");
            let json = text.split_once("window.KNOBS =").unwrap().1;
            let json = &json[..json.rfind(';').unwrap()];
            let all: serde_json::Map<String, Value> = serde_json::from_str(json).expect(id);
            assert!((4..=12).contains(&all.len()), "{id}: {} knobs", all.len());
            for (knob, k) in &all {
                let at = format!("{id}: {knob}");
                let mut letters = knob.chars();
                assert!(letters.next().unwrap().is_ascii_lowercase(), "{at}");
                assert!(
                    knob.len() <= 31 && letters.all(|c| c.is_ascii_alphanumeric()),
                    "{at}"
                );
                assert!(!k["name"].as_str().expect(&at).is_empty(), "{at}");
                let value = &k["value"];
                let number = |name: &str| k[name].as_f64().expect(&at);
                let fits = |v: &Value| v.as_str().expect(&at).chars().count() as f64;
                let good = match k["kind"].as_str().expect(&at) {
                    "range" => {
                        let from = value.as_f64().expect(&at) - number("min");
                        from >= 0.0
                            && value.as_f64() <= Some(number("max"))
                            && from % number("step") == 0.0
                    }
                    "choice" => {
                        let options = k["options"].as_array().expect(&at);
                        assert!(options
                            .iter()
                            .all(|o| fits(&o[0]) > 0.0 && fits(&o[1]) > 0.0));
                        options.iter().any(|o| o[0] == *value)
                    }
                    "colour" => {
                        let hex = value.as_str().expect(&at).strip_prefix('#').expect(&at);
                        hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit())
                    }
                    "switch" => value.is_boolean(),
                    "text" => fits(value) <= number("max"),
                    "list" => {
                        let columns = k["columns"].as_array().expect(&at).len();
                        let rows = value.as_array().expect(&at);
                        rows.len() as f64 <= number("max")
                            && rows.iter().all(|row| {
                                let row = row.as_array().expect(&at);
                                row.len() == columns && row.iter().all(Value::is_string)
                            })
                    }
                    other => panic!("{at}: unknown kind {other}"),
                };
                assert!(good, "{at}: {value}");
            }
        }
    }
}
