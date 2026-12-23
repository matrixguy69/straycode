//! Small things that already work, to play with and then to change by talking.
//! They are part of the app, need no internet (except the bot, once it is in
//! Discord) and are written into a new folder of the user's.

use crate::{sample, Error, ErrorCode, Result};
use std::{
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
    starter!("chat-bot": "index.html", "style.css", "page.js", "answers.js", "bot.js",
        "package.json", ".gitignore", "README.md"),
];

/// Writes a starter into a new folder inside `home` and returns that folder.
pub fn make(home: &Path, id: &str) -> Result<PathBuf> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_is_complete_and_stays_on_this_pc() {
        let t = tempfile::tempdir().unwrap();
        for (id, files) in ALL {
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
    /// By the contract in our notes: strict JSON after `window.KNOBS =`,
    /// known kinds, and a value that the knob itself allows.
    #[test]
    fn knobs_are_valid() {
        use serde_json::Value;
        let mut tools = None;
        for (id, files) in ALL.iter().filter(|(id, _)| *id != "chat-bot") {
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
