//! The single gate between the app and the disk.
//!
//! Callers pass project-relative paths. Nothing else in the workspace may turn
//! untrusted text into a filesystem path.

use crate::{Error, Result};
use std::{
    fs::File,
    ops::Deref,
    path::{Path, PathBuf},
};

/// A checked path whose folders are held open until it is dropped.
///
/// The check and the use of a path are two moments; between them another
/// program could swap a folder for a link that leads out of the project. While
/// a folder is open without delete sharing, Windows lets nobody rename,
/// delete or replace it. So every folder from the project root down to the
/// path is opened (not following links), found to be a real folder and not a
/// link, and kept open while the caller works with the path.
#[derive(Debug)]
pub struct Held {
    path: PathBuf,
    _folders: Vec<File>,
}

impl Held {
    /// Lets go of the folders. Only for a path that is not used on the disk afterwards.
    pub fn into_path(self) -> PathBuf {
        self.path.clone()
    }
}

impl Deref for Held {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.path
    }
}

impl AsRef<Path> for Held {
    fn as_ref(&self) -> &Path {
        &self.path
    }
}

/// Opens one folder itself, never what a link points to, so that it cannot be
/// renamed, deleted or swapped while the handle lives.
#[cfg(windows)]
fn hold_folder(path: &Path) -> Result<File> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    // Only a handle with real access counts for sharing: one that may only read
    // attributes would let others rename the folder anyway (a test showed it).
    const FILE_LIST_DIRECTORY: u32 = 0x1;
    const FILE_READ_ATTRIBUTES: u32 = 0x80;
    const FILE_SHARE_READ: u32 = 0x1;
    const FILE_SHARE_WRITE: u32 = 0x2;
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    let folder = std::fs::OpenOptions::new()
        .access_mode(FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let kind = folder.metadata()?.file_attributes();
    if kind & FILE_ATTRIBUTE_DIRECTORY == 0 || kind & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(Error::forbidden(
            "A folder on the way changed while the app was working, so nothing was done.",
        ));
    }
    Ok(folder)
}

#[cfg(not(windows))]
fn hold_folder(path: &Path) -> Result<File> {
    Ok(File::open(path)?)
}

#[derive(Debug, Clone)]
pub struct Project {
    root: PathBuf,
}

impl Project {
    pub fn open(path: &Path) -> Result<Self> {
        let root = dunce::canonicalize(path)?;
        if !root.is_dir() {
            return Err(Error::forbidden("A project must be a folder."));
        }
        if root.parent().is_none() {
            return Err(Error::forbidden(
                "A whole drive cannot be a project. Choose a folder inside it.",
            ));
        }
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Holds every folder from the project root down to `folder`, which must be
    /// a real folder inside the project. See `Held`.
    fn hold(&self, folder: &Path, path: PathBuf) -> Result<Held> {
        self.ensure_inside(folder)?;
        let inside = folder.strip_prefix(&self.root).unwrap_or(Path::new(""));
        let mut at = self.root.clone();
        let mut folders = vec![hold_folder(&at)?];
        for part in inside.components() {
            at.push(part);
            folders.push(hold_folder(&at)?);
        }
        Ok(Held {
            path,
            _folders: folders,
        })
    }

    /// Resolves something that exists. Links are followed, and the real
    /// location must still be inside the project. The folders on the way are
    /// held while the result lives.
    pub fn resolve(&self, rel: &str) -> Result<Held> {
        let joined = self.join(rel)?;
        let real = dunce::canonicalize(joined)?;
        self.ensure_inside(&real)?;
        let folder = if real.is_dir() {
            real.clone()
        } else {
            real.parent()
                .map_or_else(|| self.root.clone(), Path::to_path_buf)
        };
        self.hold(&folder, real)
    }

    /// Like `resolve`, and also refuses Git's own data. Git runs hooks and
    /// config found there, so writing to it would amount to running code.
    pub fn resolve_for_write(&self, rel: &str) -> Result<Held> {
        let real = self.resolve(rel)?;
        self.ensure_not_git(&real)?;
        Ok(real)
    }

    /// Resolves a directory entry **itself**, without following a link at the
    /// final component. Used to create, rename and delete. Never returns the
    /// project root.
    pub fn resolve_entry(&self, rel: &str) -> Result<Held> {
        let joined = self.join(rel)?;
        if joined == self.root {
            return Err(Error::forbidden(
                "The project folder itself cannot be changed here.",
            ));
        }
        let (Some(parent), Some(name)) = (joined.parent(), joined.file_name()) else {
            return Err(Error::forbidden("That path is not valid."));
        };
        let parent = dunce::canonicalize(parent)?;
        self.ensure_inside(&parent)?;
        let entry = parent.join(name);
        self.ensure_not_git(&entry)?;
        self.hold(&parent, entry)
    }

    /// Checks a path where a new file may go, even when its folders do not
    /// exist yet. Creates nothing.
    pub fn check_new(&self, rel: &str) -> Result<()> {
        self.ensure_not_git(&self.join(rel)?)?;
        let rel = rel.replace('\\', "/");
        for (i, _) in rel.match_indices('/').chain([(rel.len(), "")]) {
            let entry = self.resolve_entry(&rel[..i])?;
            match std::fs::metadata(&entry) {
                // Below a missing folder there is nothing that could lead outside.
                Err(_) => return Ok(()),
                Ok(meta) if i < rel.len() && !meta.is_dir() => {
                    return Err(Error::forbidden(
                        "Part of that path is a file, not a folder.",
                    ))
                }
                Ok(_) => {}
            }
        }
        Ok(())
    }

    /// Creates the missing folders above a new file, one at a time, checking each.
    pub fn resolve_new(&self, rel: &str) -> Result<Held> {
        self.check_new(rel)?;
        let rel = rel.replace('\\', "/");
        for (i, _) in rel.match_indices('/') {
            let folder = self.resolve_entry(&rel[..i])?;
            if let Err(e) = std::fs::create_dir(&*folder) {
                if e.kind() != std::io::ErrorKind::AlreadyExists {
                    return Err(e.into());
                }
            }
        }
        self.resolve_entry(&rel)
    }

    /// Whether something is there under that name, even a broken link.
    pub fn exists(&self, rel: &str) -> bool {
        self.resolve_entry(rel)
            .is_ok_and(|entry| std::fs::symlink_metadata(entry).is_ok())
    }

    fn ensure_inside(&self, real: &Path) -> Result<()> {
        if real.starts_with(&self.root) {
            Ok(())
        } else {
            Err(Error::forbidden(
                "That location is outside the project folder.",
            ))
        }
    }

    fn ensure_not_git(&self, real: &Path) -> Result<()> {
        let inside = real.strip_prefix(&self.root).unwrap_or(real);
        let is_git = inside.components().any(|c| {
            let name = c.as_os_str().to_string_lossy();
            // GIT~1 is the usual Windows short name of .git
            name.eq_ignore_ascii_case(".git") || name.eq_ignore_ascii_case("git~1")
        });
        if is_git {
            Err(Error::forbidden(
                "Git's internal files cannot be changed from here.",
            ))
        } else {
            Ok(())
        }
    }

    fn join(&self, rel: &str) -> Result<PathBuf> {
        let mut out = self.root.clone();
        if rel.is_empty() {
            return Ok(out);
        }
        for part in rel.split(['/', '\\']) {
            check_name(part)?;
            if short_name(&out, part) {
                return Err(Error::forbidden(
                    "That is the short name Windows keeps for old programs. Use the file's full name.",
                ));
            }
            out.push(part);
        }
        Ok(out)
    }

    /// The rules for secret and closed files go by names, so they need the real
    /// one. Refuses a path that is another name for something: a link inside the
    /// project, or a spelling Windows takes for the same. Capitals don't matter.
    pub fn ensure_real_name(&self, rel: &str) -> Result<()> {
        let joined = self.join(rel)?;
        let mut there = joined.as_path();
        // Of something new, the folder it goes into.
        while std::fs::symlink_metadata(there).is_err() && there != self.root {
            there = there.parent().unwrap_or(&self.root);
        }
        let real = dunce::canonicalize(there)?;
        self.ensure_inside(&real)?;
        let same = |p: &Path| p.to_string_lossy().to_lowercase();
        if same(&real) == same(there) {
            return Ok(());
        }
        let name = real.strip_prefix(&self.root).unwrap_or(&real);
        Err(Error::forbidden(format!(
            "{rel} is only another name for {}. Nothing was done. Use that name.",
            name.to_string_lossy().replace('\\', "/")
        )))
    }
}

/// Whether this is the second, short name Windows gives files, such as `ENV~1`
/// for `.env`. A file may really be called like that; then the folder lists it.
fn short_name(folder: &Path, name: &str) -> bool {
    let digit = |i: usize| name.as_bytes().get(i + 1).is_some_and(u8::is_ascii_digit);
    if !name.match_indices('~').any(|(i, _)| digit(i))
        || std::fs::symlink_metadata(folder.join(name)).is_err()
    {
        return false;
    }
    let wanted = name.to_lowercase();
    !std::fs::read_dir(folder).is_ok_and(|all| {
        all.flatten()
            .any(|e| e.file_name().to_string_lossy().to_lowercase() == wanted)
    })
}

/// Validates one path component. Windows rules apply on every platform, so a
/// project stays usable when moved between them.
pub fn check_name(name: &str) -> Result<()> {
    let bad = |m: &str| Err(Error::forbidden(m));
    if name.is_empty() || name == "." || name == ".." {
        return bad("That path is not allowed.");
    }
    if name.len() > 255 {
        return bad("That name is too long.");
    }
    // ':' also covers drive letters and alternate data streams.
    if name
        .chars()
        .any(|c| c.is_control() || r#"<>:"|?*/\"#.contains(c))
    {
        return bad("Names cannot contain < > : \" | ? * or slashes.");
    }
    if name.ends_with(['.', ' ']) {
        return bad("Names cannot end with a dot or a space.");
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_uppercase();
    let numbered = |prefix: &str| {
        stem.strip_prefix(prefix).is_some_and(|n| {
            n.chars().count() == 1 && n.chars().all(|c| "0123456789¹²³".contains(c))
        })
    };
    if ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&stem.as_str())
        || numbered("COM")
        || numbered("LPT")
    {
        return bad("Windows reserves that name.");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ErrorCode;
    use std::fs;

    fn project() -> (tempfile::TempDir, Project) {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("proj");
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("src/a.txt"), "a").unwrap();
        fs::write(t.path().join("secret.txt"), "s").unwrap();
        let p = Project::open(&root).unwrap();
        (t, p)
    }

    #[test]
    fn allows_normal_paths() {
        let (_t, p) = project();
        assert!(p.resolve("").is_ok());
        assert!(p.resolve("src/a.txt").is_ok());
        assert!(p.resolve("src\\a.txt").is_ok());
        assert!(p.resolve_entry("src/new file.txt").is_ok());
        assert!(p.resolve_entry(".gitignore").is_ok());
    }

    /// The short name of a file, if this drive has them.
    #[cfg(windows)]
    fn short(path: &Path) -> Option<String> {
        use std::os::windows::ffi::{OsStrExt, OsStringExt};
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
        let mut out = [0u16; 1024];
        // SAFETY: the name ends with zero, and the buffer has the size given.
        let n = unsafe {
            windows_sys::Win32::Storage::FileSystem::GetShortPathNameW(
                wide.as_ptr(),
                out.as_mut_ptr(),
                out.len() as u32,
            )
        };
        let short = PathBuf::from(std::ffi::OsString::from_wide(&out[..n as usize]));
        let name = short.file_name()?.to_string_lossy().into_owned();
        name.contains('~').then_some(name)
    }

    #[cfg(windows)]
    #[test]
    fn a_second_name_of_a_file_is_not_taken() {
        let (_t, p) = project();
        for name in [".env", ".npmrc", "credentials.json"] {
            let path = p.root().join(name);
            fs::write(&path, "x").unwrap();
            let Some(short) = short(&path) else {
                println!("no short names on this drive");
                return;
            };
            for bad in [short.clone(), short.to_lowercase()] {
                assert!(p.resolve(&bad).is_err(), "{bad}");
                assert!(p.resolve_entry(&bad).is_err(), "{bad}");
                assert!(p.check_new(&bad).is_err(), "{bad}");
                assert!(p.ensure_real_name(&bad).is_err(), "{bad}");
                assert!(!p.exists(&bad));
            }
        }
        // Dots, spaces and streams were refused before.
        for bad in [".env.", ".env ", ".env::$DATA", ".env:x", "src./a.txt"] {
            assert!(
                p.resolve(bad).is_err() && p.resolve_entry(bad).is_err(),
                "{bad}"
            );
        }
        // A name that only looks like one is fine.
        fs::write(p.root().join("draft~1.txt"), "x").unwrap();
        assert!(p.resolve("DRAFT~1.txt").is_ok() && p.resolve_entry("new~2.txt").is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn the_real_name_counts() {
        let (_t, p) = project();
        fs::create_dir(p.root().join("private")).unwrap();
        let done = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .args([p.root().join("open"), p.root().join("private")])
            .output()
            .unwrap();
        assert!(done.status.success());
        assert!(p.resolve("open").is_ok(), "it stays inside");
        for bad in ["open", "open/new.txt", "open/deep/new.txt"] {
            let e = p.ensure_real_name(bad).unwrap_err();
            assert!(e.message.contains("another name for private"), "{bad}");
        }
        for good in ["", "src/A.TXT", "new/deep/a.txt", "private/x"] {
            assert!(p.ensure_real_name(good).is_ok(), "{good}");
        }
        assert!(p.ensure_real_name("../x").is_err());
    }

    #[test]
    fn refuses_hostile_paths() {
        let (t, p) = project();
        let absolute = t.path().join("secret.txt").to_string_lossy().to_string();
        for bad in [
            "..",
            "../secret.txt",
            "src/../../secret.txt",
            "src\\..\\..\\secret.txt",
            "./src",
            "/etc/passwd",
            "\\\\server\\share",
            "\\\\?\\C:\\Windows",
            "C:\\Windows",
            "C:secret.txt",
            "src/a.txt:hidden",
            "src//a.txt",
            "src/a.txt.",
            "src/a.txt ",
            "NUL",
            "src/con.txt",
            "com1",
            "nul .txt",
            "a\0b",
            absolute.as_str(),
        ] {
            for r in [
                p.resolve(bad),
                p.resolve_entry(bad),
                p.resolve_for_write(bad),
                p.resolve_new(bad),
                p.check_new(bad).map(|()| p.resolve("").unwrap()),
            ] {
                assert_eq!(r.expect_err(bad).code, ErrorCode::Forbidden, "{bad:?}");
            }
        }
    }

    #[test]
    fn new_files_may_need_new_folders() {
        let (_t, p) = project();
        p.check_new("a/b/c.txt").unwrap();
        assert!(!p.root().join("a").exists(), "checking creates nothing");
        assert!(p.resolve_new("a/b/c.txt").unwrap().ends_with("c.txt"));
        assert!(p.root().join("a/b").is_dir());
        assert!(p.check_new("src/a.txt/x.txt").is_err());
        assert!(p.check_new("new/.git/hooks/x").is_err());
    }

    #[test]
    fn protects_root_and_git() {
        let (_t, p) = project();
        fs::create_dir_all(p.root().join(".git/hooks")).unwrap();
        fs::write(p.root().join(".git/config"), "x").unwrap();
        assert!(p.resolve_entry("").is_err());
        assert!(p.resolve_for_write(".git/config").is_err());
        assert!(p.resolve_for_write(".GIT/config").is_err());
        assert!(p.resolve_entry(".git/hooks/pre-commit").is_err());
        assert!(p.resolve_entry(".git").is_err());
    }

    #[test]
    fn refuses_a_drive_root() {
        let t = tempfile::tempdir().unwrap();
        let top = t.path().ancestors().last().unwrap();
        assert!(Project::open(top).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn refuses_junction_escape() {
        let (t, p) = project();
        let outside = t.path().join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("x.txt"), "x").unwrap();
        let link = p.root().join("link");
        // Junctions need no special rights, unlike symlinks.
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&outside)
            .output()
            .unwrap();
        assert!(made.status.success(), "could not create the junction");
        assert!(p.resolve("link").is_err());
        assert!(p.resolve("link/x.txt").is_err());
        assert!(p.resolve_for_write("link/x.txt").is_err());
        assert!(p.resolve_entry("link/new.txt").is_err());
        assert!(p.check_new("link/new.txt").is_err());
        assert!(p.resolve_new("link/deep/new.txt").is_err());
        assert!(!outside.join("deep").exists());
        // The link itself is an entry of the project.
        assert!(p.resolve_entry("link").is_ok());
        assert!(crate::files::delete(&p, "link").is_err());
        assert!(crate::files::delete(&p, "link/x.txt").is_err());
        assert!(outside.join("x.txt").exists());
    }

    /// The attack: check a path, then, before it is used, swap a folder on the
    /// way for a link that leads outside. While the path is held, it can't be done.
    #[cfg(windows)]
    #[test]
    fn a_folder_cannot_be_swapped_while_its_path_is_in_use() {
        let (t, p) = project();
        let outside = t.path().join("outside");
        fs::create_dir(&outside).unwrap();
        let src = p.root().join("src");
        let moved = p.root().join("moved");
        let junction = |at: &Path| {
            std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(at)
                .arg(&outside)
                .output()
                .unwrap()
                .status
                .success()
        };
        let ways: [&dyn Fn() -> Held; 3] = [
            &|| p.resolve_entry("src/new.txt").unwrap(),
            &|| p.resolve("src/a.txt").unwrap(),
            &|| p.resolve_for_write("src/a.txt").unwrap(),
        ];
        for way in ways {
            let held = way();
            // Moving the folder away is refused by Windows itself...
            assert!(fs::rename(&src, &moved).is_err(), "renamed while held");
            // ...so no link can take its place.
            assert!(!junction(&src), "swapped while held");
            // Work inside it goes on as usual.
            fs::write(&*held, "fine").unwrap();
            assert_eq!(fs::read_to_string(&*held).unwrap(), "fine");
            assert!(!outside.join("new.txt").exists() && !outside.join("a.txt").exists());
            drop(held);
            // Let go, the folder can move again.
            fs::rename(&src, &moved).unwrap();
            fs::rename(&moved, &src).unwrap();
        }
        // A folder that already is a link is never held, even one that stays inside.
        let inner = p.root().join("inner");
        assert!(std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&inner)
            .arg(&src)
            .output()
            .unwrap()
            .status
            .success());
        let e = p.hold(&inner, inner.join("a.txt")).unwrap_err();
        assert_eq!(e.code, ErrorCode::Forbidden);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlink_escape() {
        let (t, p) = project();
        std::os::unix::fs::symlink(t.path(), p.root().join("link")).unwrap();
        assert!(p.resolve("link/secret.txt").is_err());
        assert!(p.resolve_entry("link/new.txt").is_err());
    }
}
