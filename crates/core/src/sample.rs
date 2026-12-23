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

#[cfg(test)]
mod tests {
    #[test]
    fn never_overwrites_the_users_work() {
        let t = tempfile::tempdir().unwrap();
        let dir = super::ensure(t.path()).unwrap();
        std::fs::write(dir.join("app.js"), "mine").unwrap();
        super::ensure(t.path()).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("app.js")).unwrap(), "mine");
    }
}
