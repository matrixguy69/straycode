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
    starter!("snake": "index.html", "style.css", "snake.js", "README.md"),
    starter!("pet-cat": "index.html", "style.css", "cat.js", "README.md"),
    starter!("school-quiz": "index.html", "style.css", "quiz.js", "README.md"),
    starter!("about-me": "index.html", "style.css", "page.js", "README.md"),
    starter!("habit-tracker": "index.html", "style.css", "habits.js", "README.md"),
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
}
