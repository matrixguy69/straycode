//! Facts about a project for the home screen. Reads names, sizes and dates,
//! plus the current Git branch; never file contents.

use crate::Project;
use serde::Serialize;
use std::{collections::HashMap, fs, path::Path, time::UNIX_EPOCH};

const MAX_FILES: usize = 20_000;
const RECENT: usize = 8;

#[derive(Debug, Serialize)]
pub struct RecentFile {
    pub path: String,
    /// Milliseconds since 1970.
    pub modified: i64,
}

#[derive(Debug, Serialize)]
pub struct Overview {
    pub branch: Option<String>,
    pub files: usize,
    /// True when counting stopped early in a very large project.
    pub truncated: bool,
    /// File endings, most common first.
    pub endings: Vec<(String, usize)>,
    pub recent: Vec<RecentFile>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct FileInfo {
    pub path: String,
    pub exists: bool,
    pub size: u64,
    pub modified: i64,
}

fn modified(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as i64)
}

pub fn overview(project: &Project) -> Overview {
    let mut files = 0;
    let mut truncated = false;
    let mut endings: HashMap<String, usize> = HashMap::new();
    let mut recent: Vec<RecentFile> = Vec::new();
    for item in crate::files::walk(project).flatten() {
        if !item.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        if files == MAX_FILES {
            truncated = true;
            break;
        }
        files += 1;
        if let Some(ending) = item.path().extension().and_then(|e| e.to_str()) {
            *endings.entry(ending.to_lowercase()).or_default() += 1;
        }
        let Some(path) = crate::files::relative(project, item.path()) else {
            continue;
        };
        let at = item.metadata().map_or(0, |m| modified(&m));
        if recent.len() < RECENT || recent.last().is_some_and(|r| r.modified < at) {
            recent.push(RecentFile { path, modified: at });
            recent.sort_by(|a, b| b.modified.cmp(&a.modified).then(a.path.cmp(&b.path)));
            recent.truncate(RECENT);
        }
    }
    let mut endings: Vec<_> = endings.into_iter().collect();
    endings.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    endings.truncate(4);
    Overview {
        branch: branch(project.root()),
        files,
        truncated,
        endings,
        recent,
    }
}

/// Reads the branch name from `.git/HEAD` without running Git. Worktrees and
/// submodules, where `.git` is a file, are not resolved.
fn branch(root: &Path) -> Option<String> {
    let head = root.join(".git").join("HEAD");
    if fs::symlink_metadata(&head).ok()?.len() > 1024 {
        return None;
    }
    let text = fs::read_to_string(head).ok()?;
    let name = text.trim().strip_prefix("ref: refs/heads/")?;
    let safe = !name.is_empty() && name.len() <= 200 && !name.chars().any(char::is_control);
    safe.then(|| name.to_string())
}

/// Current facts about attached files. Anything outside the project is reported as missing.
pub fn file_info(project: &Project, paths: &[String]) -> Vec<FileInfo> {
    paths
        .iter()
        .take(50)
        .map(|path| {
            let meta = project
                .resolve(path)
                .ok()
                .and_then(|p| fs::metadata(p).ok())
                .filter(|m| m.is_file());
            FileInfo {
                path: path.clone(),
                exists: meta.is_some(),
                size: meta.as_ref().map_or(0, |m| m.len()),
                modified: meta.as_ref().map_or(0, modified),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_files_and_finds_the_branch() {
        let t = tempfile::tempdir().unwrap();
        let write = |f: &str, text: &str| {
            let f = t.path().join(f);
            fs::create_dir_all(f.parent().unwrap()).unwrap();
            fs::write(f, text).unwrap();
        };
        write(".git/HEAD", "ref: refs/heads/feat/new-thing\n");
        write(".gitignore", "build/\n");
        write("src/a.TS", "");
        write("src/b.ts", "");
        write("c.md", "");
        write("build/out.js", "");
        let o = overview(&Project::open(t.path()).unwrap());
        assert_eq!(o.branch.as_deref(), Some("feat/new-thing"));
        assert_eq!(o.files, 4);
        assert_eq!(o.endings[0], ("ts".to_string(), 2));
        assert!(o.recent.iter().all(|r| !r.path.starts_with("build")));
        assert!(o.recent.iter().any(|r| r.path == "src/b.ts"));
    }

    #[test]
    fn newest_files_come_first() {
        let t = tempfile::tempdir().unwrap();
        for i in 0..12u64 {
            let path = t.path().join(format!("{i:02}.txt"));
            let f = fs::File::create(path).unwrap();
            f.set_modified(UNIX_EPOCH + std::time::Duration::from_secs(1000 + i))
                .unwrap();
        }
        let o = overview(&Project::open(t.path()).unwrap());
        assert_eq!(o.recent.len(), RECENT);
        assert_eq!(o.recent[0].path, "11.txt");
        assert_eq!(o.branch, None);
    }

    #[test]
    fn file_info_never_looks_outside() {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("p");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("a.txt"), "abc").unwrap();
        fs::write(t.path().join("secret.txt"), "s").unwrap();
        let p = Project::open(&root).unwrap();
        let info = file_info(&p, &["a.txt".into(), "../secret.txt".into(), "gone".into()]);
        assert!(info[0].exists && info[0].size == 3 && info[0].modified > 0);
        assert!(!info[1].exists && info[1].size == 0);
        assert!(!info[2].exists);
    }
}
