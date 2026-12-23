//! A tiny project for people who have nothing to open yet.

use crate::Result;
use std::{
    fs,
    path::{Path, PathBuf},
};

const FILES: &[(&str, &str)] = &[
    ("README.md", include_str!("../sample/README.md")),
    ("index.html", include_str!("../sample/index.html")),
    ("style.css", include_str!("../sample/style.css")),
    ("app.js", include_str!("../sample/app.js")),
];

/// Creates the sample if it is missing. An existing one is left exactly as it is.
pub fn ensure(parent: &Path) -> Result<PathBuf> {
    let dir = parent.join("Sample project");
    if !dir.exists() {
        fs::create_dir_all(&dir)?;
        for (name, text) in FILES {
            fs::write(dir.join(name), text)?;
        }
    }
    Ok(dir)
}

/// Makes an empty folder for a new project and returns it. The name comes from
/// a model or the user, so only letters, digits and a few signs are kept; one
/// that is taken gets a number. Nothing that exists is ever used or changed.
pub fn new_folder(parent: &Path, name: &str) -> Result<PathBuf> {
    let mut plain = String::new();
    for c in name.trim().chars().take(60) {
        let keep = c.is_alphanumeric() || c == '-' || c == '_' || c == ' ';
        plain.push(if keep { c } else { '-' });
    }
    let plain = plain.trim_matches(['-', ' ', '_']);
    // Names Windows keeps for devices.
    let device = matches!(
        plain.to_lowercase().as_str(),
        "con" | "prn" | "aux" | "nul" | "com1" | "com2" | "com3" | "com4" | "lpt1" | "lpt2"
    );
    let plain = if plain.is_empty() || device {
        "my-project"
    } else {
        plain
    };
    fs::create_dir_all(parent)?;
    for n in 1..1000 {
        let dir = parent.join(if n == 1 {
            plain.to_string()
        } else {
            format!("{plain}-{n}")
        });
        match fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
    }
    Err(crate::Error::new(
        crate::ErrorCode::AlreadyExists,
        "There are too many folders with this name.",
    ))
}

#[cfg(test)]
mod tests {
    #[test]
    fn new_folders_stay_where_they_belong_and_never_take_an_old_one() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("Straycode");
        for (name, folder) in [
            ("snake-game", "snake-game"),
            ("snake-game", "snake-game-2"),
            ("../../evil", "evil"),
            ("C:\\Windows", "C--Windows"),
            ("a/b:c", "a-b-c"),
            ("..", "my-project"),
            ("CON", "my-project-2"),
            ("Mein Spiel", "Mein Spiel"),
        ] {
            let dir = super::new_folder(&home, name).unwrap();
            assert_eq!(dir, home.join(folder), "{name}");
            assert!(dir.is_dir());
        }
    }

    #[test]
    fn never_overwrites_the_users_work() {
        let t = tempfile::tempdir().unwrap();
        let dir = super::ensure(t.path()).unwrap();
        std::fs::write(dir.join("app.js"), "mine").unwrap();
        super::ensure(t.path()).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("app.js")).unwrap(), "mine");
    }
}
