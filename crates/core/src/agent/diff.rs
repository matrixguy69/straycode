//! What a change does, line by line.

use serde::{Deserialize, Serialize};
use similar::{ChangeTag, DiffTag, TextDiff};

const MAX_LINES: usize = 600;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Sign {
    #[serde(rename = " ")]
    Same,
    #[serde(rename = "+")]
    Added,
    #[serde(rename = "-")]
    Removed,
}

/// A line with its sign and its number: the new one, or the old one if removed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Line(pub Sign, pub usize, pub String);

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Diff {
    pub added: usize,
    pub removed: usize,
    /// Groups of lines that belong together, with a little text around them.
    pub hunks: Vec<Vec<Line>>,
    /// There is more than fits; `added` and `removed` still count everything.
    pub cut: bool,
}

/// `before` with only some groups of the change made. The numbers are those of
/// `Diff::hunks`.
pub fn keep(before: &str, after: &str, parts: &[usize]) -> String {
    let compared = TextDiff::from_lines(before, after);
    let wanted: Vec<_> = compared
        .grouped_ops(3)
        .into_iter()
        .enumerate()
        .filter(|(i, _)| parts.contains(i))
        .flat_map(|(_, group)| group)
        .filter(|op| op.tag() != DiffTag::Equal)
        .map(|op| (op.old_range(), op.new_range()))
        .collect();
    let mut out = String::with_capacity(before.len().max(after.len()));
    for op in compared.ops() {
        let chosen = wanted.contains(&(op.old_range(), op.new_range()));
        for change in compared.iter_changes(op) {
            let stays = match change.tag() {
                ChangeTag::Equal => true,
                ChangeTag::Insert => chosen,
                ChangeTag::Delete => !chosen,
            };
            if stays {
                out.push_str(change.value());
            }
        }
    }
    out
}

pub fn diff(before: &str, after: &str) -> Diff {
    let compared = TextDiff::from_lines(before, after);
    let mut out = Diff::default();
    let mut room = MAX_LINES;
    for group in compared.grouped_ops(3) {
        let mut hunk = Vec::new();
        for op in group {
            for change in compared.iter_changes(&op) {
                let (sign, number) = match change.tag() {
                    ChangeTag::Equal => (Sign::Same, change.new_index()),
                    ChangeTag::Insert => {
                        out.added += 1;
                        (Sign::Added, change.new_index())
                    }
                    ChangeTag::Delete => {
                        out.removed += 1;
                        (Sign::Removed, change.old_index())
                    }
                };
                if room == 0 {
                    out.cut = true;
                    continue;
                }
                room -= 1;
                let text = change.value().trim_end_matches(['\n', '\r']);
                hunk.push(Line(sign, number.unwrap_or(0) + 1, text.to_string()));
            }
        }
        if !hunk.is_empty() {
            out.hunks.push(hunk);
        }
    }
    out
}

impl Diff {
    /// The same for the model: plain text with signs.
    pub fn plain(&self) -> String {
        let mut out = String::new();
        for (i, hunk) in self.hunks.iter().enumerate() {
            if i > 0 {
                out.push_str("...\n");
            }
            for Line(sign, _, text) in hunk {
                out.push_str(match sign {
                    Sign::Same => "  ",
                    Sign::Added => "+ ",
                    Sign::Removed => "- ",
                });
                out.push_str(text);
                out.push('\n');
            }
        }
        if self.cut {
            out.push_str("[more not shown]\n");
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_changes_with_numbers_and_some_context() {
        let before: String = (1..=20).map(|i| format!("line {i}\n")).collect();
        let after = before
            .replace("line 10\n", "line ten\nnew\n")
            .replace("line 20\n", "");
        let d = diff(&before, &after);
        assert_eq!((d.added, d.removed, d.hunks.len()), (2, 2, 2));
        assert_eq!(d.hunks[0][0], Line(Sign::Same, 7, "line 7".into()));
        assert!(d.hunks[0].contains(&Line(Sign::Removed, 10, "line 10".into())));
        assert!(d.hunks[0].contains(&Line(Sign::Added, 11, "new".into())));
        assert!(d.plain().contains("- line 10\n+ line ten\n+ new\n"));
    }

    #[test]
    fn keeps_only_the_chosen_parts() {
        let before: String = (1..=40).map(|i| format!("line {i}\n")).collect();
        let after = before
            .replace("line 5\n", "FIVE\nmore\n")
            .replace("line 20\n", "")
            .replace("line 40\n", "line 40\nend");
        let d = diff(&before, &after);
        assert_eq!(d.hunks.len(), 3);
        assert_eq!(keep(&before, &after, &[]), before);
        assert_eq!(keep(&before, &after, &[0, 1, 2]), after);
        assert_eq!(keep(&before, &after, &[1]), before.replace("line 20\n", ""));
        let two = keep(&before, &after, &[0, 2, 99]);
        assert!(
            two.contains("FIVE\nmore\n") && two.contains("line 20\n") && two.ends_with("40\nend")
        );
        // Each part looks the same on its own.
        assert_eq!(diff(&before, &keep(&before, &after, &[1])).hunks.len(), 1);
    }

    #[test]
    fn counts_everything_even_when_the_text_is_cut() {
        let d = diff("", &"x\n".repeat(5000));
        assert_eq!((d.added, d.cut), (5000, true));
        assert_eq!(d.hunks[0].len(), MAX_LINES);
        assert_eq!(diff("same", "same"), Diff::default());
    }
}
