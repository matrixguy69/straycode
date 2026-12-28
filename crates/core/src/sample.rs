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

/// What a copy leaves out: Git's history, what a tool can fetch again, and what
/// the app keeps for itself.
fn left_out(name: &str) -> bool {
    let name = name.to_lowercase();
    name == ".git"
        || name == "node_modules"
        || name.starts_with(".patchbay")
        || name.starts_with(".straycode")
}

/// A link or a junction: what it points to is somebody else's.
fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Every kind of link on Windows is a reparse point.
        if meta.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    meta.file_type().is_symlink()
}

fn too_much(why: &str) -> crate::Error {
    crate::Error::new(crate::ErrorCode::TooLarge, why)
}

const MOST_FILES: usize = 20_000;
const MOST_BYTES: u64 = 500 * 1024 * 1024;
/// Folders inside folders. Far more than a project has, far less than the app can follow.
const MOST_DEEP: usize = 64;

fn copy_into(
    from: &Path,
    to: &Path,
    deep: usize,
    files: &mut usize,
    bytes: &mut u64,
) -> Result<()> {
    if deep > MOST_DEEP {
        return Err(too_much(
            "The folders in this one go too deep to copy here. Copy its folder in the Explorer.",
        ));
    }
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let name = entry.file_name();
        let meta = fs::symlink_metadata(entry.path())?;
        // Links are not followed, so nothing outside is ever copied in.
        if left_out(&name.to_string_lossy()) || is_link(&meta) {
            continue;
        }
        *files += 1;
        *bytes += if meta.is_file() { meta.len() } else { 0 };
        if *files > MOST_FILES || *bytes > MOST_BYTES {
            return Err(too_much(
                "This one is too large to copy here. Copy its folder in the Explorer.",
            ));
        }
        let target = to.join(&name);
        if meta.is_dir() {
            fs::create_dir(&target)?;
            copy_into(&entry.path(), &target, deep + 1, files, bytes)?;
        } else if meta.is_file() {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Copies a project's folder into a new one beside it and returns that.
pub fn copy_beside(folder: &Path) -> Result<PathBuf> {
    let project = crate::Project::open(folder)?;
    let from = project.root();
    let (Some(parent), Some(name)) = (from.parent(), from.file_name()) else {
        return Err(crate::Error::forbidden("This folder can't be copied."));
    };
    let name = name.to_string_lossy();
    // "snake-2" becomes "snake-3", not "snake-2-2".
    let name = match name.rsplit_once('-') {
        Some((start, n)) if n.len() < 4 && n.parse::<u32>().is_ok() => start,
        _ => &name,
    };
    let to = new_folder(parent, name)?;
    if let Err(e) = copy_into(from, &to, 0, &mut 0, &mut 0) {
        // Only what was just written: the folder is new and holds no links.
        let _ = fs::remove_dir_all(&to);
        return Err(e);
    }
    Ok(to)
}

/// The folder, if the app may delete it: a real folder that stands directly in
/// the app's own home. Never the home itself, a link, or anything elsewhere.
pub fn removable(home: &Path, folder: &Path) -> Result<PathBuf> {
    let refused = || {
        crate::Error::forbidden(
            "Only things in your Straycode folder are deleted from here. You can remove it from the list.",
        )
    };
    let meta = fs::symlink_metadata(folder).map_err(|_| refused())?;
    if !meta.is_dir() || is_link(&meta) {
        return Err(refused());
    }
    let home = dunce::canonicalize(home).map_err(|_| refused())?;
    let real = dunce::canonicalize(folder).map_err(|_| refused())?;
    // Where it really is counts, so a link on the way leads nowhere.
    if real.parent() != Some(home.as_path()) {
        return Err(refused());
    }
    Ok(real)
}

#[cfg(test)]
mod tests {
    use std::{fs, path::Path};

    /// A link to a folder, as far as this PC lets a test make one.
    fn link(to: &Path, at: &Path) -> bool {
        #[cfg(windows)]
        return std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(at)
            .arg(to)
            .output()
            .is_ok_and(|o| o.status.success());
        #[cfg(not(windows))]
        return std::os::unix::fs::symlink(to, at).is_ok();
    }

    #[test]
    fn only_a_real_folder_in_the_home_may_be_deleted() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("Straycode");
        let mine = home.join("snake");
        let other = t.path().join("elsewhere");
        fs::create_dir_all(mine.join("sub")).unwrap();
        fs::create_dir_all(other.join("work")).unwrap();
        fs::write(home.join("a.txt"), "").unwrap();
        assert!(super::removable(&home, &mine).is_ok());
        assert!(super::removable(&home, &home.join("SNAKE")).is_ok() || !cfg!(windows));
        for bad in [
            home.clone(),
            home.join("."),
            home.join("snake/.."),
            t.path().to_path_buf(),
            other.clone(),
            home.join("../elsewhere"),
            mine.join("sub"),
            home.join("a.txt"),
            home.join("gone"),
        ] {
            assert!(super::removable(&home, &bad).is_err(), "{bad:?}");
        }
        assert!(link(&other, &home.join("linked")), "no link could be made");
        assert!(super::removable(&home, &home.join("linked")).is_err());
        assert!(super::removable(&home, &home.join("linked/work")).is_err());
    }

    #[test]
    fn a_copy_goes_only_so_deep() {
        let t = tempfile::tempdir().unwrap();
        let mine = t.path().join("deep");
        let mut at = mine.clone();
        for _ in 0..70 {
            at.push("a");
        }
        fs::create_dir_all(&at).unwrap();
        let e = super::copy_beside(&mine).unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::TooLarge);
        assert!(
            !t.path().join("deep-2").exists(),
            "nothing half copied stays"
        );
    }

    #[test]
    fn a_copy_stands_beside_and_leaves_history_tools_and_links_behind() {
        let t = tempfile::tempdir().unwrap();
        let mine = t.path().join("snake-2");
        let other = t.path().join("elsewhere");
        for dir in [
            "snake-2/.git",
            "snake-2/node_modules/x",
            "snake-2/art",
            "elsewhere",
        ] {
            fs::create_dir_all(t.path().join(dir)).unwrap();
        }
        fs::write(mine.join("game.js"), "go").unwrap();
        fs::write(mine.join("art/cat.svg"), "<svg/>").unwrap();
        fs::write(mine.join(".gitignore"), "").unwrap();
        fs::write(mine.join(".patchbay-1.tmp"), "").unwrap();
        fs::write(other.join("secret"), "").unwrap();
        assert!(link(&other, &mine.join("linked")));
        let copy = super::copy_beside(&mine).unwrap();
        assert_eq!(copy.file_name().unwrap(), "snake");
        assert_eq!(fs::read_to_string(copy.join("game.js")).unwrap(), "go");
        assert!(copy.join("art/cat.svg").exists() && copy.join(".gitignore").exists());
        for out in [".git", "node_modules", ".patchbay-1.tmp", "linked"] {
            assert!(!copy.join(out).exists(), "{out}");
        }
        assert_ne!(super::copy_beside(&mine).unwrap(), copy);
    }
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
