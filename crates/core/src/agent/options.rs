//! What the user chose in Settings. Every value is brought into safe bounds
//! here, because it comes from the interface.

use super::policy::Mode;
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use serde::Deserialize;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Commands {
    /// Ask, except for commands the user always allows.
    #[default]
    Ask,
    /// The agent cannot run anything.
    Never,
}

/// Whether the agent may send out helpers. Each one takes several requests.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Helpers {
    Never,
    #[default]
    Ask,
    Always,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct Options {
    pub mode: Mode,
    pub commands: Commands,
    /// Tokens the model may hold at once.
    pub context: u64,
    /// The user's wishes for every project.
    pub instructions: String,
    /// Answers of the model in one run.
    pub rounds: i64,
    /// Minutes a command may take. 0: it depends on what it does.
    pub command_minutes: u64,
    /// Remind the model to check its work before it finishes.
    pub check: bool,
    /// File names and patterns the agent may not open, as in .gitignore.
    pub closed: Vec<String>,
    /// `None` leaves it to the model.
    pub think: Option<bool>,
    /// 0 is the most predictable.
    pub temperature: f64,
    /// Minutes the model stays in memory after an answer. Negative: until Ollama closes.
    pub keep_minutes: i64,
    pub keep_awake: bool,
    pub helpers: Helpers,
    /// The model for helpers, or the one of the task.
    pub helper_model: Option<String>,
    /// The user was warned that the model may not fit into memory, and wants it anyway.
    pub any_memory: bool,
    /// Commands must run protected. The run does not start before that is ready.
    pub protect: bool,
    /// The model writes a summary when room is made, besides the app's own.
    pub model_summary: bool,
    /// Which skills were switched, see `skills.rs`.
    pub skills: Vec<String>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            mode: Mode::Ask,
            commands: Commands::Ask,
            context: 16_384,
            instructions: String::new(),
            rounds: 60,
            command_minutes: 0,
            check: true,
            closed: Vec::new(),
            think: None,
            temperature: 0.1,
            keep_minutes: 5,
            keep_awake: true,
            helpers: Helpers::Ask,
            helper_model: None,
            any_memory: false,
            protect: false,
            model_summary: false,
            skills: Vec::new(),
        }
    }
}

const MAX_INSTRUCTIONS: usize = 4_000;

/// The start of a text, cut between characters.
/// The end of a text, at most this many bytes, never cut inside a letter.
pub fn tail(text: &str, most: usize) -> &str {
    let mut at = text.len().saturating_sub(most);
    while !text.is_char_boundary(at) {
        at += 1;
    }
    &text[at..]
}

pub fn clip(text: &str, most: usize) -> &str {
    let mut end = text.len().min(most);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

impl Options {
    pub fn bounded(mut self) -> Self {
        self.context = self.context.clamp(4_096, 131_072);
        self.rounds = self.rounds.clamp(5, 200);
        self.command_minutes = self.command_minutes.min(60);
        self.temperature = if self.temperature.is_finite() {
            self.temperature.clamp(0.0, 1.5)
        } else {
            0.1
        };
        self.keep_minutes = self.keep_minutes.clamp(-1, 24 * 60);
        self.instructions = clip(self.instructions.trim(), MAX_INSTRUCTIONS).to_string();
        self.closed.truncate(100);
        self.skills.truncate(300);
        self
    }

    /// What the person chose. Zero is "Automatic", see `command::patience`.
    pub fn command_limit(&self) -> Duration {
        Duration::from_secs(self.command_minutes * 60)
    }
}

/// Files the user has closed to the agent's own tools.
pub struct Closed(Gitignore);

impl Closed {
    /// Lines that are not valid patterns are left out.
    pub fn new(patterns: &[String]) -> Self {
        let mut builder = GitignoreBuilder::new("");
        let _ = builder.case_insensitive(true);
        for p in patterns.iter().map(|p| p.trim()) {
            // "!" would open files again, which nobody expects from this list.
            if !p.is_empty() && !p.starts_with(['#', '!']) {
                let _ = builder.add_line(None, p);
            }
        }
        Self(builder.build().unwrap_or_else(|_| Gitignore::empty()))
    }

    pub fn covers(&self, path: &str) -> bool {
        !path.is_empty() && self.0.matched_path_or_any_parents(path, false).is_ignore()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closed_files_are_matched_like_gitignore() {
        let closed = Closed::new(&[
            "*.env".into(),
            "private/".into(),
            "!keep.env".into(),
            " ".into(),
        ]);
        for path in ["a.env", "x/keep.env", "X/A.ENV", "private/a/b.txt"] {
            assert!(closed.covers(path), "{path}");
        }
        for path in ["env.js", "src/private.js", ""] {
            assert!(!closed.covers(path), "{path}");
        }
    }

    #[test]
    fn odd_values_are_brought_into_bounds() {
        let o: Options = serde_json::from_str(
            r#"{"context":1,"rounds":9999,"command_minutes":0,"temperature":99,"keep_minutes":-50}"#,
        )
        .unwrap();
        let o = o.bounded();
        assert_eq!((o.context, o.rounds, o.command_minutes), (4096, 200, 0));
        assert_eq!((o.temperature, o.keep_minutes), (1.5, -1));
        assert_eq!(clip("a\u{e9}", 2), "a");
    }
}
