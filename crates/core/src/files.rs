use crate::{sandbox::check_name, Error, ErrorCode, Project, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, io::Write, path::Path};

pub const MAX_TEXT_BYTES: u64 = 2 * 1024 * 1024;
const MAX_ENTRIES: usize = 5_000;
const MAX_INDEX: usize = 20_000;
const BOM: &str = "\u{feff}";

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EntryKind {
    Folder,
    File,
    /// A symlink or junction. Shown, but not opened from the explorer.
    Link,
}

#[derive(Debug, Serialize)]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub kind: EntryKind,
}

#[derive(Debug, Serialize)]
pub struct Listing {
    pub entries: Vec<Entry>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Eol {
    Lf,
    Crlf,
    Mixed,
}

#[derive(Debug, Serialize)]
pub struct TextFile {
    /// Always uses `\n`; `eol` records what is on disk.
    pub text: String,
    pub eol: Eol,
    pub bom: bool,
    /// Identifies the exact bytes that were read.
    pub version: String,
}

#[derive(Debug, Serialize)]
pub struct FileIndex {
    pub files: Vec<String>,
    pub truncated: bool,
}

pub(crate) fn version_of(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn join_rel(parent: &str, name: &str) -> String {
    if parent.is_empty() {
        name.to_string()
    } else {
        format!("{}/{name}", parent.replace('\\', "/"))
    }
}

/// Lists one folder level. Never recurses, so large repositories stay cheap.
pub fn list(project: &Project, rel: &str) -> Result<Listing> {
    let dir = project.resolve(rel)?;
    let mut entries = Vec::new();
    let mut truncated = false;
    for item in fs::read_dir(dir)? {
        let item = item?;
        let Ok(name) = item.file_name().into_string() else {
            continue;
        };
        if name.eq_ignore_ascii_case(".git") {
            continue;
        }
        if entries.len() == MAX_ENTRIES {
            truncated = true;
            break;
        }
        // file_type does not follow links; Rust reports junctions as symlinks.
        let kind = match item.file_type()? {
            t if t.is_symlink() => EntryKind::Link,
            t if t.is_dir() => EntryKind::Folder,
            _ => EntryKind::File,
        };
        entries.push(Entry {
            path: join_rel(rel, &name),
            name,
            kind,
        });
    }
    entries.sort_by_cached_key(|e| (e.kind != EntryKind::Folder, e.name.to_lowercase()));
    Ok(Listing { entries, truncated })
}

fn read_limited(path: &Path) -> Result<Vec<u8>> {
    let meta = fs::metadata(path)?;
    if !meta.is_file() {
        return Err(Error::new(ErrorCode::Invalid, "That is not a file."));
    }
    if meta.len() > MAX_TEXT_BYTES {
        return Err(Error::new(
            ErrorCode::TooLarge,
            format!(
                "This file is {:.1} MB. Files over {} MB are not opened, to keep the app responsive.",
                meta.len() as f64 / 1_048_576.0,
                MAX_TEXT_BYTES / 1_048_576
            ),
        ));
    }
    Ok(fs::read(path)?)
}

pub fn read_text(project: &Project, rel: &str) -> Result<TextFile> {
    let bytes = read_limited(&project.resolve(rel)?)?;
    let version = version_of(&bytes);
    let not_text = || {
        Error::new(
            ErrorCode::NotText,
            "This is a binary file, or its text is not UTF-8, so it cannot be edited here.",
        )
    };
    if bytes.contains(&0) {
        return Err(not_text());
    }
    let raw = String::from_utf8(bytes).map_err(|_| not_text())?;
    let (bom, body) = match raw.strip_prefix(BOM) {
        Some(rest) => (true, rest),
        None => (false, raw.as_str()),
    };
    let crlf = body.matches("\r\n").count();
    let lf = body.matches('\n').count() - crlf;
    let lone_cr = body.matches('\r').count() - crlf;
    let eol = match (crlf, lf, lone_cr) {
        (0, _, 0) => Eol::Lf,
        (_, 0, 0) => Eol::Crlf,
        _ => Eol::Mixed,
    };
    Ok(TextFile {
        text: body.replace("\r\n", "\n").replace('\r', "\n"),
        eol,
        bom,
        version,
    })
}

#[derive(Debug, Deserialize)]
pub struct WriteRequest {
    pub text: String,
    /// `Mixed` is written as `Lf`; the interface says so before saving.
    pub eol: Eol,
    pub bom: bool,
    /// Version the edit was based on. `None` overwrites whatever is there, and
    /// is sent only after the user chooses to.
    pub base_version: Option<String>,
}

/// Saves an existing file and returns its new version.
pub fn write_text(project: &Project, rel: &str, req: WriteRequest) -> Result<String> {
    let path = project.resolve_for_write(rel)?;
    if let Some(base) = &req.base_version {
        if &version_of(&fs::read(&path)?) != base {
            return Err(Error::new(
                ErrorCode::Conflict,
                "Another program changed this file after you opened it. Nothing was saved.",
            ));
        }
    }
    if fs::metadata(&path)?.permissions().readonly() {
        return Err(Error::new(
            ErrorCode::Io,
            "This file is read-only. Nothing was saved.",
        ));
    }
    let body = encode(&req.text, req.eol, req.bom);
    if body.len() as u64 > MAX_TEXT_BYTES {
        return Err(Error::new(
            ErrorCode::TooLarge,
            "The text is too large to save here. Nothing was saved.",
        ));
    }
    replace_file(&path, body.as_bytes())?;
    Ok(version_of(body.as_bytes()))
}

/// Turns editor text back into what belongs on disk.
pub(crate) fn encode(text: &str, eol: Eol, bom: bool) -> String {
    let mut body = text.replace("\r\n", "\n");
    if eol == Eol::Crlf {
        body = body.replace('\n', "\r\n");
    }
    if bom {
        body.insert_str(0, BOM);
    }
    body
}

/// Writes beside the target, then swaps it in, so a crash never leaves half a file.
pub(crate) fn replace_file(path: &Path, bytes: &[u8]) -> Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| Error::forbidden("That path is not valid."))?;
    let mut tmp = tempfile::Builder::new()
        .prefix(".patchbay-")
        .suffix(".tmp")
        .tempfile_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    #[cfg(unix)]
    if let Ok(meta) = fs::metadata(path) {
        fs::set_permissions(tmp.path(), meta.permissions())?;
    }
    tmp.persist(path).map_err(|e| Error::from(e.error))?;
    Ok(())
}

pub fn create_file(project: &Project, rel: &str) -> Result<()> {
    let path = project.resolve_entry(rel)?;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    Ok(())
}

pub fn create_folder(project: &Project, rel: &str) -> Result<()> {
    Ok(fs::create_dir(project.resolve_entry(rel)?)?)
}

/// Renames within the same folder and returns the new relative path.
pub fn rename(project: &Project, rel: &str, new_name: &str) -> Result<String> {
    check_name(new_name)?;
    let rel = rel.replace('\\', "/");
    let new_rel = match rel.rsplit_once('/') {
        Some((parent, _)) => format!("{parent}/{new_name}"),
        None => new_name.to_string(),
    };
    let from = project.resolve_entry(&rel)?;
    let to = project.resolve_entry(&new_rel)?;
    fs::symlink_metadata(&from)?;
    // A change of letter case names the same file on Windows; allow only that.
    let same = cfg!(windows) && rel.to_lowercase() == new_rel.to_lowercase();
    if !same && fs::symlink_metadata(&to).is_ok() {
        return Err(Error::new(
            ErrorCode::AlreadyExists,
            "Something with that name already exists.",
        ));
    }
    fs::rename(from, to)?;
    Ok(new_rel)
}

/// Moves an entry to the Recycle Bin. Never deletes permanently by itself;
/// Windows asks first when a drive has no Recycle Bin.
pub fn delete(project: &Project, rel: &str) -> Result<()> {
    let path = project.resolve_entry(rel)?;
    if fs::symlink_metadata(&path)?.file_type().is_symlink() {
        return Err(Error::forbidden(
            "Links are not deleted from here, to protect what they point to. Use File Explorer.",
        ));
    }
    recycle(&path)
}

/// Only for a path that was checked: see `delete` and `sample::removable`.
pub fn recycle(path: &Path) -> Result<()> {
    trash::delete(path).map_err(|e| {
        Error::new(
            ErrorCode::Io,
            format!("It could not be moved to the Recycle Bin. ({e})"),
        )
    })
}

/// Every file Git would track. Skips what .gitignore skips, and never follows links.
pub(crate) fn walk(project: &Project) -> ignore::Walk {
    ignore::WalkBuilder::new(project.root())
        .hidden(false)
        .follow_links(false)
        .require_git(false)
        .parents(false)
        .git_global(false)
        .filter_entry(|e| {
            let n = e.file_name().to_string_lossy();
            n != ".git" && n != "node_modules"
        })
        .build()
}

pub(crate) fn relative(project: &Project, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(project.root()).ok()?;
    Some(rel.to_str()?.replace('\\', "/"))
}

/// File paths for quick open.
pub fn index(project: &Project) -> Result<FileIndex> {
    let mut files = Vec::new();
    let mut truncated = false;
    for item in walk(project).flatten() {
        if !item.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        if files.len() == MAX_INDEX {
            truncated = true;
            break;
        }
        files.extend(relative(project, item.path()));
    }
    files.sort_unstable();
    Ok(FileIndex { files, truncated })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> (tempfile::TempDir, Project) {
        let t = tempfile::tempdir().unwrap();
        let p = Project::open(t.path()).unwrap();
        (t, p)
    }

    fn save(text: &str, eol: Eol, bom: bool, base: Option<String>) -> WriteRequest {
        WriteRequest {
            text: text.into(),
            eol,
            bom,
            base_version: base,
        }
    }

    #[test]
    fn keeps_crlf_and_bom() {
        let (t, p) = project();
        let original = "\u{feff}one\r\ntwo\r\n";
        fs::write(t.path().join("a.txt"), original).unwrap();
        let f = read_text(&p, "a.txt").unwrap();
        assert_eq!(f.text, "one\ntwo\n");
        assert_eq!((f.eol, f.bom), (Eol::Crlf, true));
        write_text(&p, "a.txt", save(&f.text, f.eol, f.bom, Some(f.version))).unwrap();
        let after = fs::read_to_string(t.path().join("a.txt")).unwrap();
        assert_eq!(after, original);
    }

    #[test]
    fn reports_mixed_line_endings() {
        let (t, p) = project();
        fs::write(t.path().join("a.txt"), "a\r\nb\nc").unwrap();
        assert_eq!(read_text(&p, "a.txt").unwrap().eol, Eol::Mixed);
    }

    #[test]
    fn refuses_to_overwrite_outside_changes() {
        let (t, p) = project();
        let file = t.path().join("a.txt");
        fs::write(&file, "v1").unwrap();
        let f = read_text(&p, "a.txt").unwrap();
        fs::write(&file, "theirs").unwrap();
        let e = write_text(&p, "a.txt", save("mine", Eol::Lf, false, Some(f.version))).unwrap_err();
        assert_eq!(e.code, ErrorCode::Conflict);
        assert_eq!(fs::read_to_string(&file).unwrap(), "theirs");
        write_text(&p, "a.txt", save("mine", Eol::Lf, false, None)).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "mine");
        assert_eq!(
            fs::read_dir(t.path()).unwrap().count(),
            1,
            "temp file left behind"
        );
    }

    #[test]
    fn version_after_save_allows_next_save() {
        let (t, p) = project();
        fs::write(t.path().join("a.txt"), "1\r\n").unwrap();
        let f = read_text(&p, "a.txt").unwrap();
        let v = write_text(&p, "a.txt", save("2\n", f.eol, f.bom, Some(f.version))).unwrap();
        write_text(&p, "a.txt", save("3\n", f.eol, f.bom, Some(v))).unwrap();
    }

    #[test]
    fn refuses_binary_and_large_files() {
        let (t, p) = project();
        fs::write(t.path().join("b.bin"), [1, 0, 2]).unwrap();
        fs::write(t.path().join("latin.txt"), [0x63, 0xe9]).unwrap();
        let big = vec![b'a'; MAX_TEXT_BYTES as usize + 1];
        fs::write(t.path().join("big.txt"), big).unwrap();
        let code = |f| read_text(&p, f).unwrap_err().code;
        assert_eq!(code("b.bin"), ErrorCode::NotText);
        assert_eq!(code("latin.txt"), ErrorCode::NotText);
        assert_eq!(code("big.txt"), ErrorCode::TooLarge);
    }

    #[test]
    fn create_and_rename_never_overwrite() {
        let (t, p) = project();
        create_file(&p, "a.txt").unwrap();
        fs::write(t.path().join("b.txt"), "keep").unwrap();
        let exists = ErrorCode::AlreadyExists;
        assert_eq!(create_file(&p, "b.txt").unwrap_err().code, exists);
        assert_eq!(rename(&p, "a.txt", "b.txt").unwrap_err().code, exists);
        assert_eq!(fs::read_to_string(t.path().join("b.txt")).unwrap(), "keep");
        assert!(rename(&p, "a.txt", "../out.txt").is_err());
        assert!(rename(&p, "a.txt", "x/y.txt").is_err());
        create_folder(&p, "d").unwrap();
        create_file(&p, "d/c.txt").unwrap();
        assert_eq!(rename(&p, "d/c.txt", "C.txt").unwrap(), "d/C.txt");
        assert_eq!(list(&p, "d").unwrap().entries[0].name, "C.txt");
    }

    #[test]
    fn delete_refuses_root_git_and_outside() {
        let (t, p) = project();
        fs::create_dir(t.path().join(".git")).unwrap();
        for bad in ["", "..", ".git", "missing.txt"] {
            assert!(delete(&p, bad).is_err(), "{bad:?}");
        }
        assert!(t.path().join(".git").exists());
    }

    #[test]
    fn lists_folders_first_and_hides_git() {
        let (t, p) = project();
        fs::create_dir(t.path().join(".git")).unwrap();
        fs::create_dir(t.path().join("zeta")).unwrap();
        fs::write(t.path().join("Alpha.txt"), "").unwrap();
        let entries = list(&p, "").unwrap().entries;
        let names: Vec<_> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["zeta", "Alpha.txt"]);
    }

    #[test]
    fn index_respects_gitignore() {
        let (t, p) = project();
        fs::write(t.path().join(".gitignore"), "build/\n").unwrap();
        for f in ["src/a.ts", "build/x.js", "node_modules/m/i.js"] {
            let f = t.path().join(f);
            fs::create_dir_all(f.parent().unwrap()).unwrap();
            fs::write(f, "").unwrap();
        }
        assert_eq!(index(&p).unwrap().files, [".gitignore", "src/a.ts"]);
    }
}
