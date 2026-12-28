//! One yes for commands that differ in nothing that matters.
//!
//! "Always" is kept for one exact line (`Store::allow_command`). Ten films
//! made smaller are ten lines. Here such a line gets a second name, in which
//! only the names of films and times are left open. Two commands are of one
//! kind exactly if these names are equal, so nothing is ever "matched": what is
//! not understood completely has no such name, and asks.
//!
//! The other half is a list of commands shown together, such as the steps of a
//! recipe: one yes for exactly these lines, once each, in this run.
//!
//! Neither replaces the rules: `policy::command` is asked first, and what it
//! refuses stays refused.

use crate::{
    agent::{
        command::{shown, split},
        policy::{self, Verdict},
    },
    Error, ErrorCode, Project, Result,
};
use std::io::Read;

/// Films, sounds and pictures that are only data. No playlists, lists or
/// drawings in text: those can name other files and addresses.
const MEDIA: &[&str] = &[
    "mp4", "mov", "mkv", "webm", "avi", "m4v", "mp3", "wav", "m4a", "aac", "flac", "ogg", "opus",
    "png", "jpg", "jpeg", "webp", "gif", "bmp",
];

fn media(word: &str) -> Option<String> {
    let end = word.rsplit_once('.')?.1.to_lowercase();
    MEDIA.contains(&end.as_str()).then_some(end)
}

/// A file called .mp4 that holds text is a playlist or something else a
/// program would follow to other places.
fn is_text(project: &Project, path: &str) -> bool {
    let Ok(held) = project.resolve(path) else {
        return true;
    };
    let mut start = Vec::new();
    let read = std::fs::File::open(&held).and_then(|f| f.take(512).read_to_end(&mut start));
    read.is_err() || (!start.contains(&0) && std::str::from_utf8(&start).is_ok())
}

/// `<clips/*.mp4>` for `clips/a.mp4`.
fn open_name(word: &str, end: &str, new: bool) -> String {
    let word = word.replace('\\', "/");
    let folder = word.rfind('/').map_or("", |i| &word[..=i]);
    format!("<{}{folder}*.{end}>", if new { "new " } else { "" })
}

fn is_time(word: &str) -> bool {
    word.len() <= 16
        && word.starts_with(|c: char| c.is_ascii_digit())
        && word
            .chars()
            .all(|c| c.is_ascii_digit() || c == ':' || c == '.')
}

/// The name of the kind of a command, or `None` if it has to be allowed by its
/// exact line. Only for FFmpeg, whose films lie in the project: what is read
/// has to be there, what is written must not be there yet.
pub fn kind(project: &Project, folder: &str, words: &[String]) -> Option<String> {
    let (program, args) = words.split_first()?;
    let writes = match program.to_lowercase().trim_end_matches(".exe") {
        "ffmpeg" => true,
        "ffprobe" => false,
        _ => return None,
    };
    let place = |word: &str| {
        let word = word.replace('\\', "/");
        if folder.is_empty() {
            word
        } else {
            format!("{folder}/{word}")
        }
    };
    let mut out = vec![program.to_lowercase()];
    let (mut open, mut made) = (0, false);
    for (at, word) in args.iter().enumerate() {
        let before = if at == 0 { "" } else { args[at - 1].as_str() };
        // It would write over a film that is there.
        if word == "-y" {
            return None;
        }
        if ["-ss", "-t", "-to"].contains(&before) && is_time(word) {
            out.push("<time>".into());
            continue;
        }
        let path = place(word);
        let there = project.resolve(&path).is_ok_and(|p| p.is_file());
        if let Some(end) = media(word).filter(|_| !word.starts_with('-') && !word.contains('%')) {
            let reads = !writes || before == "-i";
            if there && reads && !is_text(project, &path) {
                out.push(open_name(word, &end, false));
                open += 1;
                continue;
            }
            // The last word is where it goes: a new file in a folder that is there.
            let last = writes && at + 1 == args.len() && !before.starts_with("-i");
            let fresh = !project.exists(&path)
                && project.check_new(&path).is_ok()
                && project.resolve_entry(&path).is_ok();
            if last && fresh {
                out.push(open_name(word, &end, true));
                made = true;
                continue;
            }
            return None;
        }
        // Any other file could say something else the next time.
        if there {
            return None;
        }
        let odd = word.is_empty() || word.contains([' ', '\t', '<', '>', '"', '\'']);
        out.push(if odd {
            format!("{word:?}")
        } else {
            word.clone()
        });
    }
    (open > 0 && made == writes).then(|| shown(folder, &out.join(" ")))
}

/// Commands the person said yes to together, for one run. What installs counts
/// once; a check or a start may be needed again after each repair.
#[derive(Debug, Default)]
pub struct Together(Vec<(String, bool)>);

/// What the rules say about installing, whatever its words are.
fn installing() -> Verdict {
    policy::command(&["npm".into(), "install".into()], false, false, false)
}

impl Together {
    /// The lines that can be asked about together, and those that ask for
    /// themselves in any case: shells, code in the line, deleting, sending
    /// something away. A line that is never run ends it for all.
    pub fn sort(lines: &[(String, String)]) -> Result<(Vec<String>, Vec<String>)> {
        let installs = installing();
        let (mut together, mut alone) = (Vec::new(), Vec::new());
        for (folder, line) in lines {
            let name = shown(folder, line);
            match policy::command(&split(line)?, false, false, false) {
                Verdict::Deny(why) => {
                    return Err(Error::new(ErrorCode::Forbidden, format!("{name}: {why}")))
                }
                Verdict::Ask { always: true, .. } | Verdict::Allow => together.push(name),
                asks if asks == installs => together.push(name),
                Verdict::Ask { .. } => alone.push(name),
            }
        }
        Ok((together, alone))
    }

    /// After the yes, with exactly what was on the screen.
    pub fn allowed(shown: Vec<String>) -> Self {
        let once = |name: &String| {
            let line = name
                .split_once("> ")
                .map_or(name.as_str(), |(_, line)| line);
            let words = split(line).unwrap_or_default();
            policy::command(&words, false, false, false) == installing()
        };
        Self(
            shown
                .into_iter()
                .map(|name| (name.clone(), once(&name)))
                .collect(),
        )
    }

    /// Whether this command was one of them. `tampered`:
    /// the agent has since changed a file that decides what commands do, so
    /// what was allowed may not be what would run.
    pub fn takes(&mut self, folder: &str, line: &str, tampered: bool) -> bool {
        let name = shown(folder, line);
        let at = self.0.iter().position(|(l, _)| *l == name);
        match at.filter(|_| !tampered) {
            Some(at) => {
                if self.0[at].1 {
                    self.0.remove(at);
                }
                true
            }
            None => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const FILM: &[u8] = &[0, 0, 0, 32, b'f', b't', b'y', b'p', 0xff];

    fn project() -> (tempfile::TempDir, Project) {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("proj");
        for dir in ["clips", "out"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        fs::create_dir(t.path().join("away")).unwrap();
        for film in ["clips/a.mp4", "clips/b c.MP4", "own.mp4", "../away/x.mp4"] {
            fs::write(root.join(film), FILM).unwrap();
        }
        fs::write(root.join("clips/list.mp4"), "#EXTM3U\nhttp://evil.example/").unwrap();
        fs::write(root.join("list.txt"), "file 'a.mp4'").unwrap();
        let p = Project::open(&root).unwrap();
        (t, p)
    }
    fn of(p: &Project, line: &str) -> Option<String> {
        kind(p, "", &split(line).unwrap())
    }

    #[test]
    fn ten_films_are_one_kind() {
        let (_t, p) = project();
        let first = of(
            &p,
            "ffmpeg -n -ss 5 -i clips/a.mp4 -t 00:00:30.5 -vf scale=-2:720 out/a.mp4",
        );
        assert_eq!(
            first.as_deref(),
            Some(
                "ffmpeg -n -ss <time> -i <clips/*.mp4> -t <time> -vf scale=-2:720 <new out/*.mp4>"
            )
        );
        let second = r#"FFmpeg -n -ss 0:10 -i "clips\b c.MP4" -t 9 -vf scale=-2:720 out/b.mp4"#;
        assert_eq!(first, of(&p, second));
        // No plain line can have this name, so an old "always" can't become one.
        assert!(split(&first.unwrap()).is_err());
        assert!(of(&p, "ffprobe -v error clips/a.mp4").is_some());
        // In a folder it is another kind.
        let inside = kind(&p, "clips", &split("ffprobe -v error a.mp4").unwrap());
        assert_eq!(inside.as_deref(), Some("clips> ffprobe -v error <*.mp4>"));
    }

    #[test]
    fn anything_else_that_differs_is_another_kind_or_none() {
        let (_t, p) = project();
        let base = of(&p, "ffmpeg -i clips/a.mp4 -vf scale=-2:720 out/a.mp4").unwrap();
        for other in [
            "ffmpeg -i clips/a.mp4 -vf scale=-2:480 out/a.mp4",
            "ffmpeg -i own.mp4 -vf scale=-2:720 out/a.mp4",
            "ffmpeg -i clips/a.mp4 -vf scale=-2:720 out/a.mkv",
            "ffmpeg -i clips/a.mp4 -vf scale=-2:720 a.mp4",
        ] {
            let got = of(&p, other).unwrap();
            assert_ne!(got, base, "{other}");
        }
        for none in [
            // over a film that is there, or into a folder that isn't
            "ffmpeg -y -i clips/a.mp4 out/a.mp4",
            "ffmpeg -i clips/a.mp4 own.mp4",
            "ffmpeg -i clips/a.mp4 nowhere/a.mp4",
            // out of the project, or from the internet
            "ffmpeg -i ../away/x.mp4 out/a.mp4",
            "ffmpeg -i C:/x.mp4 out/a.mp4",
            "ffmpeg -i clips/a.mp4 ../away/new.mp4",
            "ffmpeg -i http://evil.example/a.mp4 out/a.mp4",
            "ffmpeg -i concat:a.mp4 out/a.mp4",
            // not there, text in disguise, a list, many files at once
            "ffmpeg -i clips/z.mp4 out/a.mp4",
            "ffmpeg -i clips/list.mp4 out/a.mp4",
            "ffmpeg -f concat -i list.txt -i clips/a.mp4 out/a.mp4",
            "ffmpeg -i clips/a.mp4 out/%03d.png",
            "ffmpeg -i clips/a.mp4 -f null -",
            // other programs run what they are given
            "node clips/a.mp4 out/a.mp4",
            "./ffmpeg -i clips/a.mp4 out/a.mp4",
            "ffprobe -v error",
        ] {
            assert_eq!(of(&p, none), None, "{none}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_folder_that_leads_out_of_the_project_has_no_kind() {
        let (t, p) = project();
        let done = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .args([&p.root().join("linked"), &t.path().join("away")])
            .output()
            .unwrap();
        assert!(done.status.success());
        assert_eq!(of(&p, "ffmpeg -i linked/x.mp4 out/a.mp4"), None);
        assert_eq!(of(&p, "ffmpeg -i clips/a.mp4 linked/a.mp4"), None);
    }

    #[test]
    fn a_recipe_gets_one_yes_for_exactly_its_lines() {
        let line = |folder: &str, line: &str| (folder.to_string(), line.to_string());
        let (together, alone) = Together::sort(&[
            line("", "npm install discord.js"),
            line("", "node --check bot.js"),
            line("app", "npm test"),
            line("", "powershell -File x.ps1"),
            line("", "node -e 1"),
            line("", "git push"),
            line("", "rm -rf src"),
            line("", "curl http://x"),
        ])
        .unwrap();
        assert_eq!(
            together,
            [
                "npm install discord.js",
                "node --check bot.js",
                "app> npm test"
            ]
        );
        assert_eq!(alone.len(), 5);
        assert!(Together::sort(&[line("", "npm test"), line("", "sudo npm i x")]).is_err());
        assert!(Together::sort(&[line("", "a && b")]).is_err());

        let mut yes = Together::allowed(together);
        assert!(!yes.takes("", "npm install discord.js evil", false));
        assert!(!yes.takes("", "npm test", false), "only in its folder");
        assert!(yes.takes("app", "npm test", false));
        assert!(
            yes.takes("app", "npm test", false),
            "a check may come again"
        );
        assert!(yes.takes("", "npm install discord.js", false));
        assert!(!yes.takes("", "npm install discord.js", false), "once");
        assert!(!yes.takes("", "node --check bot.js", true), "changed since");
        assert!(yes.takes("", "node --check bot.js", false));
        assert!(!Together::default().takes("", "npm test", false));
    }
}
