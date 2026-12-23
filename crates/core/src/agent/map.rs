//! A cheap first look at a project for the model, so it finds the right files
//! without spending free requests on looking around: a short map of folders
//! for big projects, and the files whose names or text share words with the
//! task. Secret files are never opened, closed files never appear.

use super::policy;
use crate::{files, Project};
use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};

/// Projects up to this many files get every name instead of a map.
pub const SMALL: usize = 60;
/// Lines of the folder map at most.
const MAP_LINES: usize = 30;
/// Files named as "may matter" at most.
const MOST: usize = 8;
/// Time to look into file contents.
const LOOK: Duration = Duration::from_millis(1_500);
/// Files larger than this are not opened for the search.
const BIG: u64 = 64 * 1024;
/// Bytes read for the search at most, all files together.
const BUDGET: u64 = 6 * 1024 * 1024;

/// Folders with the number of files in each, largest first. Top-level files
/// are counted together. A folder that holds most of the project is opened
/// one level further.
pub fn folders(index: &[String]) -> String {
    let mut top: BTreeMap<&str, usize> = BTreeMap::new();
    let mut loose = 0;
    for path in index {
        match path.split_once('/') {
            Some((dir, _)) => *top.entry(dir).or_default() += 1,
            None => loose += 1,
        }
    }
    let mut dirs: Vec<(&str, usize)> = top.into_iter().collect();
    dirs.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
    let mut lines = Vec::new();
    for (dir, count) in &dirs {
        lines.push(format!("{dir}/ ({count} files)"));
        // Most of the project in one folder says little; look one level down.
        if *count * 2 > index.len() {
            let mut inner: BTreeMap<&str, usize> = BTreeMap::new();
            for path in index {
                if let Some(rest) = path.strip_prefix(dir).and_then(|r| r.strip_prefix('/')) {
                    if let Some((sub, _)) = rest.split_once('/') {
                        *inner.entry(sub).or_default() += 1;
                    }
                }
            }
            let mut inner: Vec<(&str, usize)> = inner.into_iter().collect();
            inner.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
            for (sub, n) in inner.into_iter().take(10) {
                lines.push(format!("  {dir}/{sub}/ ({n} files)"));
            }
        }
    }
    if lines.len() > MAP_LINES {
        let more = lines.len() - MAP_LINES;
        lines.truncate(MAP_LINES);
        lines.push(format!("… and {more} more folders"));
    }
    if loose > 0 {
        let names: Vec<&str> = index
            .iter()
            .filter(|p| !p.contains('/'))
            .take(12)
            .map(String::as_str)
            .collect();
        let more = if loose > names.len() { ", …" } else { "" };
        lines.push(format!("At the top: {}{more}", names.join(", ")));
    }
    lines.join("\n")
}

/// Words common in tasks that say nothing about where to look.
const COMMON: &[&str] = &[
    "about", "after", "again", "also", "because", "before", "being", "below", "change", "check",
    "code", "could", "does", "doesn", "done", "each", "file", "files", "find", "from", "have",
    "into", "just", "like", "make", "more", "much", "need", "only", "other", "please", "project",
    "really", "should", "show", "some", "than", "that", "their", "them", "then", "there", "these",
    "they", "thing", "this", "those", "very", "want", "what", "when", "where", "which", "while",
    "will", "with", "work", "works", "would", "write", "your",
];

/// Words of a task worth looking for: four letters or more, not common.
pub fn words(task: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in task
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric() && c != '_')
    {
        if word.chars().count() >= 4 && !COMMON.contains(&word) && !out.iter().any(|w| w == word) {
            out.push(word.to_owned());
        }
    }
    out.truncate(12);
    out
}

/// Files that may matter for the task, best first: names that hold its words,
/// then small text files that do.
pub fn may_matter(project: &Project, index: &[String], task: &str) -> Vec<String> {
    let words = words(task);
    if words.is_empty() {
        return Vec::new();
    }
    let mut scored: Vec<(usize, &String)> = index
        .iter()
        .filter(|p| !policy::is_secret(p))
        .filter_map(|p| {
            let name = p.to_lowercase();
            let hits = words.iter().filter(|w| name.contains(w.as_str())).count();
            (hits > 0).then_some((hits * 10, p))
        })
        .collect();
    let named = scored.len();
    let started = Instant::now();
    let mut read = 0;
    for path in index {
        if started.elapsed() > LOOK || read > BUDGET {
            break;
        }
        if policy::is_secret(path) || scored.iter().any(|(_, p)| *p == path) {
            continue;
        }
        let Ok(real) = project.resolve(path) else {
            continue;
        };
        let size = std::fs::metadata(&real).map_or(u64::MAX, |m| m.len());
        if size > BIG {
            continue;
        }
        let Ok(bytes) = std::fs::read(&real) else {
            continue;
        };
        read += bytes.len() as u64;
        if bytes.contains(&0) {
            continue;
        }
        let text = String::from_utf8_lossy(&bytes).to_lowercase();
        let hits = words.iter().filter(|w| text.contains(w.as_str())).count();
        // One common word in a long file says little; ask for two when the task has several.
        if hits >= words.len().min(2) {
            scored.push((hits, path));
        }
    }
    // Names first, then content, each by how many words it holds.
    scored[..named].sort_by(|a, b| b.0.cmp(&a.0).then(a.1.len().cmp(&b.1.len())));
    scored[named..].sort_by(|a, b| b.0.cmp(&a.0).then(a.1.len().cmp(&b.1.len())));
    scored
        .into_iter()
        .take(MOST)
        .map(|(_, p)| p.clone())
        .collect()
}

/// Every file of the project, sorted.
pub fn index(project: &Project) -> Vec<String> {
    files::index(project).map(|i| i.files).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_words_leave_out_short_and_common_ones() {
        assert_eq!(
            words("Fix the login button, it should show the user's avatar"),
            vec!["login", "button", "user", "avatar"]
        );
        assert!(words("do it now").is_empty());
    }

    #[test]
    fn the_map_counts_files_per_folder() {
        let mut index: Vec<String> = (0..70).map(|i| format!("src/ui/f{i}.ts")).collect();
        index.extend((0..5).map(|i| format!("src/db/d{i}.ts")));
        index.extend((0..3).map(|i| format!("docs/p{i}.md")));
        index.push("package.json".into());
        let map = folders(&index);
        assert!(map.starts_with("src/ (75 files)\n  src/ui/ (70 files)\n  src/db/ (5 files)"));
        assert!(map.contains("docs/ (3 files)"));
        assert!(map.ends_with("At the top: package.json"));
    }

    #[test]
    fn files_that_may_matter_by_name_then_content_never_secrets() {
        let t = tempfile::tempdir().unwrap();
        let root = t.path();
        let write = |rel: &str, text: &str| {
            let at = root.join(rel);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        };
        write("src/login/form.ts", "export const x = 1;");
        write(
            "src/auth.ts",
            "function checkPassword() { /* login and avatar */ }",
        );
        write("src/other.ts", "nothing here");
        write(".env", "LOGIN_AVATAR=secret");
        write("img.bin", "login\0avatar");
        let project = Project::open(root).unwrap();
        let index = index(&project);
        let found = may_matter(&project, &index, "The login page loses the avatar");
        assert_eq!(found, vec!["src/login/form.ts", "src/auth.ts"]);
        assert!(may_matter(&project, &index, "do it").is_empty());
    }
}
