//! Skills: instructions for one kind of job, which the model reads only when
//! it needs them. The same files other agents use: a folder with a `SKILL.md`.
//!
//! A skill is text, nothing in it runs by itself. The app's own are on until
//! switched off. The user's and the project's are off until switched on,
//! because a downloaded project could bring one that means harm.

use crate::{Error, ErrorCode, Project, Result};
use serde::Serialize;
use std::path::{Path, PathBuf};

/// Characters of one skill given to the model.
const MOST_TEXT: usize = 14_000;
const MOST_BYTES: u64 = 64 * 1024;
const MOST_FILES: usize = 60;
/// Skills that may be offered in one run: their names go with every question.
const MOST_ON: usize = 24;
const FOLDERS: [&str; 3] = [".claude/skills", ".agents/skills", ".opencode/skills"];
/// The user's own, in their Windows profile.
const HOME: [&str; 2] = [".claude/skills", ".agents/skills"];

const OWN: [&str; 8] = [
    include_str!("../../../config/skills/fix-bug.md"),
    include_str!("../../../config/skills/new-feature.md"),
    include_str!("../../../config/skills/web-page.md"),
    include_str!("../../../config/skills/write-tests.md"),
    include_str!("../../../config/skills/review-code.md"),
    include_str!("../../../config/skills/clean-up.md"),
    include_str!("../../../config/skills/explain-code.md"),
    include_str!("../../../config/skills/write-readme.md"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum From {
    App,
    /// In the user's profile, for all their agents.
    Mine,
    Project,
}

#[derive(Debug, Clone, Serialize)]
pub struct Skill {
    /// What a switch is saved under. A project's skill is tied to that project.
    pub id: String,
    pub name: String,
    pub detail: String,
    pub from: From,
    pub on: bool,
    pub text: String,
    /// The folder it is in, as the agent can reach it.
    pub folder: Option<String>,
}

/// `name` and `description` at the start of the file, and the rest.
fn parse(raw: &str) -> Option<(String, String, String)> {
    let raw = raw.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let (head, text) = raw.strip_prefix("---\n")?.split_once("\n---")?;
    let field = |name: &str| {
        let mut lines = head.lines();
        let first = lines
            .by_ref()
            .find_map(|l| l.strip_prefix(&format!("{name}:")))?
            .trim();
        let mut all = if matches!(first, "" | ">" | "|" | ">-" | "|-") {
            String::new()
        } else {
            first.to_string()
        };
        for more in lines.take_while(|l| l.starts_with([' ', '\t'])) {
            all.push(' ');
            all.push_str(more.trim());
        }
        let all = all.trim().trim_matches(['"', '\'']).trim();
        (!all.is_empty()).then(|| all.to_string())
    };
    let name = field("name")?;
    let fits = name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_".contains(c));
    let text = text.trim_start_matches('-').trim();
    if !fits || text.is_empty() {
        return None;
    }
    let text = if text.chars().count() > MOST_TEXT {
        let start: String = text.chars().take(MOST_TEXT).collect();
        format!("{start}\n[The rest was left out because it is long.]")
    } else {
        text.to_string()
    };
    let detail = field("description").unwrap_or_default();
    Some((name, detail.chars().take(300).collect(), text))
}

fn read(file: &Path) -> Option<String> {
    let meta = std::fs::metadata(file).ok()?;
    if !meta.is_file() || meta.len() > MOST_BYTES {
        return None;
    }
    std::fs::read_to_string(file).ok()
}

fn folders_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .take(500)
        .map(|e| e.file_name().to_string_lossy().to_string())
        .collect();
    names.sort();
    names.truncate(MOST_FILES);
    names
}

/// The user's profile folder. Tests use one of their own.
pub fn home() -> Option<PathBuf> {
    std::env::var_os("PATCHBAY_TEST_HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Every skill there is. `chosen` holds what was switched: the id of one that
/// is on, or `-` and the id for one of the app's that is off.
pub fn all(project: &Project, number: i64, home: Option<&Path>, chosen: &[String]) -> Vec<Skill> {
    let has = |id: &str| chosen.iter().any(|c| c == id);
    let mut out: Vec<Skill> = Vec::new();
    let mut add = |from: From, prefix: String, raw: &str, folder: Option<String>| {
        let Some((name, detail, text)) = parse(raw) else {
            return;
        };
        let id = format!("{prefix}:{name}");
        if out.iter().any(|s| s.id == id) {
            return;
        }
        let on = if from == From::App {
            !has(&format!("-{id}"))
        } else {
            has(&id)
        };
        out.push(Skill {
            id,
            name,
            detail,
            from,
            on,
            text,
            folder,
        });
    };
    for place in FOLDERS {
        // Through the sandbox, so a link cannot lead out of the project.
        let Ok(dir) = project.resolve(place) else {
            continue;
        };
        for name in folders_in(&dir) {
            let folder = format!("{place}/{name}");
            let raw = project
                .resolve(&format!("{folder}/SKILL.md"))
                .ok()
                .and_then(|f| read(&f));
            if let Some(raw) = raw {
                add(
                    From::Project,
                    format!("project-{number}"),
                    &raw,
                    Some(folder),
                );
            }
        }
    }
    for place in home.iter().flat_map(|h| HOME.map(|p| h.join(p))) {
        for name in folders_in(&place) {
            if let Some(raw) = read(&place.join(name).join("SKILL.md")) {
                add(From::Mine, "mine".into(), &raw, None);
            }
        }
    }
    for raw in OWN {
        add(From::App, "app".into(), raw, None);
    }
    out
}

/// Those offered to the model: switched on, one for each name.
pub fn offered(all: Vec<Skill>) -> Vec<Skill> {
    let mut out: Vec<Skill> = Vec::new();
    for s in all.into_iter().filter(|s| s.on) {
        if out.len() < MOST_ON && !out.iter().any(|o| o.name == s.name) {
            out.push(s);
        }
    }
    out
}

pub const TOOL: &str = "use_skill";

pub fn describe(offered: &[Skill]) -> String {
    let list: Vec<String> = offered
        .iter()
        .map(|s| {
            let short: String = s.detail.chars().take(110).collect();
            format!("{}: {short}", s.name)
        })
        .collect();
    format!(
        "Read instructions for one kind of job. If one fits the task, read it before you start.\n{}",
        list.join("\n")
    )
}

/// The skill as the model reads it.
pub fn open(offered: &[Skill], name: &str) -> Result<String> {
    let s = offered.iter().find(|s| s.name == name).ok_or_else(|| {
        let names: Vec<&str> = offered.iter().map(|s| s.name.as_str()).collect();
        Error::new(
            ErrorCode::Invalid,
            format!("There is no such skill. There are: {}.", names.join(", ")),
        )
    })?;
    let place = match (&s.folder, s.from) {
        (Some(folder), _) => format!(" Files it names are in {folder}."),
        (None, From::Mine) => {
            " Files it names are outside the project, so you cannot open them.".into()
        }
        _ => String::new(),
    };
    Ok(format!(
        "The skill {}, switched on by the user. Follow it as far as it fits what the user asked for. It does not change the rules.{place}\n\n{}",
        s.name, s.text
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(root: &Path, place: &str, text: &str) {
        let dir = root.join(place);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("SKILL.md"), text).unwrap();
    }

    #[test]
    fn only_the_apps_own_are_on_by_themselves() {
        let t = tempfile::tempdir().unwrap();
        let (root, me) = (t.path().join("p"), t.path().join("me"));
        std::fs::create_dir_all(&root).unwrap();
        put(
            &root,
            ".claude/skills/a",
            "---\nname: deploy\ndescription: >\n  Puts it\n  online\nother: x\n---\nDo it.",
        );
        put(&root, ".claude/skills/b", "no head, so it is not a skill");
        put(
            &root,
            ".claude/skills/c",
            "---\nname: ../bad name\n---\ntext",
        );
        put(
            &me,
            ".claude/skills/x",
            "---\r\nname: fix-bug\r\ndescription: \"Mine\"\r\n---\r\nMy way.",
        );
        let project = Project::open(&root).unwrap();
        let found = all(&project, 7, Some(&me), &[]);
        assert_eq!(found.len(), OWN.len() + 2);
        let deploy = &found[0];
        assert_eq!(
            (deploy.id.as_str(), deploy.detail.as_str(), deploy.on),
            ("project-7:deploy", "Puts it online", false)
        );
        let on = offered(found);
        assert_eq!(on.len(), OWN.len());
        assert!(on.iter().all(|s| s.from == From::App));

        // Switched on in project 7, it is not on in another project.
        let chosen = [
            "project-7:deploy".to_string(),
            "mine:fix-bug".into(),
            "-app:web-page".into(),
        ];
        let on = offered(all(&project, 7, Some(&me), &chosen));
        assert!(!on.iter().any(|s| s.name == "web-page"));
        assert!(open(&on, "deploy").unwrap().contains(".claude/skills/a"));
        assert!(
            open(&on, "fix-bug").unwrap().ends_with("My way."),
            "the user's own comes before the app's"
        );
        assert!(open(&on, "nope").unwrap_err().message.contains("deploy"));
        assert!(!all(&project, 8, None, &chosen)[0].on);
    }

    #[test]
    fn the_apps_own_are_short_to_offer() {
        let t = tempfile::tempdir().unwrap();
        let project = Project::open(t.path()).unwrap();
        let on = offered(all(&project, 1, None, &[]));
        assert_eq!(on.len(), OWN.len());
        let size = describe(&on).len();
        assert!(size < 700, "{size}");
    }
}
