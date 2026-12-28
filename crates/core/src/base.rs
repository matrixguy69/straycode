//! What a new small game or page stands on. Small free models write plain games
//! with mistakes when they have to write everything. So the app puts the screen,
//! the drawings, the keys and the card there first, and the model writes only
//! the game itself. All of it belongs to the user's project: readable, without
//! the internet, and it works without the app.
//!
//! Which base it is, the app decides by the words of the wish. For everything
//! that none of them fits, nothing is laid and the model works as before.

use crate::{agent::intent, Project};

/// The marks in the first line of `kit.js`, by which a base is known again.
const GAME: &str = "// Straycode base: game";
const PAGE: &str = "// Straycode base: page";
pub const KIT: &str = "kit.js";

/// The starters' tools and the kit in one function, so that a game may use any
/// name for its own things.
const GAME_KIT: &str = concat!(
    "// Straycode base: game\n",
    "// The screen, keys, sounds and the card. The game is in game.js, you rarely need to change anything here.\n",
    "(() => {\n",
    include_str!("../starters/snake/tools.js"),
    include_str!("../base/game/kit.js"),
    "})();\n"
);

const RULES_KIT: &str = include_str!("../base/rules-kit.txt");
const RULES_KNOBS: &str = include_str!("../base/rules-knobs.txt");

macro_rules! example {
    ($name:literal) => {
        (
            include_str!(concat!("../base/examples/", $name, ".knobs.js")),
            include_str!(concat!("../base/examples/", $name, ".game.js")),
        )
    };
}

/// Games that are made in the same way. Small models copy an example better
/// than they follow rules, so each kind has one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Play {
    /// Things come, and you catch, dodge or shoot them.
    Catch,
    /// You run and jump.
    Jump,
    /// You flap through gaps.
    Fly,
    /// Something goes from square to square.
    Board,
    /// You click squares or things.
    Tap,
    /// Buttons, points to spend, choices.
    Menu,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Game(Play),
    Quiz,
    Page,
}

/// The base a project stands on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Laid {
    Game,
    Page,
}

fn any(words: &[String], of: &[&str]) -> bool {
    words.iter().any(|w| of.contains(&w.as_str()))
}

/// Which base a wish gets. `None`: none of them would help.
pub fn kind(wish: &str) -> Option<Kind> {
    let (words, what) = intent::page_wish(wish)?;
    let any = |of: &[&str]| any(&words, of);
    let pair = |a: &str, b: &str| words.windows(2).any(|w| w[0] == a && w[1] == b);
    // They need more than squares and pictures, or rules of their own.
    if any(&[
        "3d",
        "animation",
        "checkers",
        "chess",
        "multiplayer",
        "online",
        "solitaire",
        "threejs",
        "vr",
        "webgl",
    ]) {
        return None;
    }
    const SITES: &[&str] = &[
        "app",
        "application",
        "blog",
        "calculator",
        "card",
        "clock",
        "countdown",
        "dashboard",
        "generator",
        "homepage",
        "invitation",
        "list",
        "page",
        "piano",
        "portfolio",
        "site",
        "soundboard",
        "stopwatch",
        "timer",
        "tracker",
        "webapp",
        "webpage",
        "website",
        "widget",
    ];
    // Made of letters and fields, which a page does better.
    const LETTERS: &[&str] = &["crossword", "hangman", "sudoku", "wordle"];
    let site = SITES.contains(&what.as_str());
    if any(&["quiz", "trivia"]) && !site {
        // "which pizza are you" has no right answers.
        let person = any(&["personality"]) || pair("are", "you") || pair("are", "u");
        return Some(if person { Kind::Page } else { Kind::Quiz });
    }
    let games = &[
        "game",
        "minigame",
        "maze",
        "obby",
        "platformer",
        "clicker",
        "tycoon",
        "shooter",
    ];
    if any(LETTERS) || site && !any(games) {
        return Some(Kind::Page);
    }
    let sort = [
        (
            Play::Menu,
            &[
                "adventure",
                "bakery",
                "choices",
                "clicker",
                "cooking",
                "farm",
                "idle",
                "pet",
                "restaurant",
                "scissors",
                "shop",
                "simulator",
                "story",
                "tamagotchi",
                "tycoon",
            ][..],
        ),
        (
            Play::Tap,
            &[
                "battleship",
                "connect",
                "match",
                "matching",
                "memory",
                "minesweeper",
                "mole",
                "moles",
                "pairs",
                "puzzle",
                "simon",
                "tac",
                "whack",
            ],
        ),
        (
            Play::Board,
            &[
                "2048", "board", "grid", "maze", "pacman", "snake", "sokoban", "tetris",
            ],
        ),
        (
            Play::Fly,
            &["flap", "flappy", "flapping", "helicopter", "jetpack"],
        ),
        (
            Play::Jump,
            &[
                "climb",
                "dash",
                "dino",
                "jump",
                "jumping",
                "jumps",
                "obby",
                "obstacle",
                "parkour",
                "platformer",
                "run",
                "runner",
                "running",
                "runs",
            ],
        ),
    ];
    let through = ["fly", "flies", "flying"]
        .iter()
        .any(|fly| pair(fly, "through"));
    let play = if through {
        Some(Play::Fly)
    } else {
        sort.iter().find(|(_, of)| any(of)).map(|(play, _)| *play)
    };
    Some(Kind::Game(play.unwrap_or(Play::Catch)))
}

/// Whether a wish is about a game, also one without a base.
pub fn is_game(wish: &str) -> bool {
    match kind(wish) {
        Some(kind) => kind != Kind::Page,
        None => wish
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .any(|w| ["game", "minigame", "snake", "pong", "tetris"].contains(&w)),
    }
}

/// A text between tags.
fn in_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// The files that are laid before the model begins.
pub fn files(kind: Kind, title: &str) -> Vec<(&'static str, String)> {
    let line: String = title.chars().filter(|c| !c.is_control()).collect();
    let titled = |text: &str| text.replace("{title}", &line);
    match kind {
        Kind::Page => vec![
            ("base.css", include_str!("../base/page/base.css").into()),
            (KIT, include_str!("../base/page/kit.js").into()),
            ("README.md", titled(include_str!("../base/page/README.md"))),
        ],
        Kind::Game(_) | Kind::Quiz => vec![
            (
                "index.html",
                include_str!("../base/game/index.html").replace("{title}", &in_html(&line)),
            ),
            ("style.css", include_str!("../base/game/style.css").into()),
            (
                "pictures.js",
                include_str!("../base/game/pictures.js").into(),
            ),
            (KIT, GAME_KIT.into()),
            ("README.md", titled(include_str!("../base/game/README.md"))),
        ],
    }
}

/// The base a project stands on, if it has one.
pub fn laid(project: &Project) -> Option<Laid> {
    if !project.exists(KIT) {
        return None;
    }
    let kit = crate::files::read_text(project, KIT).ok()?.text;
    match kit.lines().next()?.trim_end() {
        GAME => Some(Laid::Game),
        PAGE => Some(Laid::Page),
        _ => None,
    }
}

impl Laid {
    /// A file of the base, which the model neither needs to read nor to write.
    pub fn owns(self, path: &str) -> bool {
        let own: &[&str] = match self {
            Self::Game => &["index.html", "style.css", "pictures.js", KIT, "README.md"],
            Self::Page => &["base.css", KIT, "README.md"],
        };
        own.iter().any(|name| name.eq_ignore_ascii_case(path))
    }

    /// The file without which there is nothing to see yet.
    fn main(self) -> &'static str {
        match self {
            Self::Game => "game.js",
            Self::Page => "index.html",
        }
    }

    /// The model has not written its part yet.
    pub fn fresh(self, project: &Project) -> bool {
        !project.exists(self.main())
    }

    /// What the model writes in the beginning, for a sentence.
    pub fn wanted(self) -> &'static str {
        match self {
            Self::Game => "knobs.js and game.js",
            Self::Page => "knobs.js, index.html and page.js",
        }
    }

    /// What the model has to know. `wish`: what the user asked for.
    pub fn rules(self, project: &Project, wish: &str) -> String {
        if !self.fresh(project) {
            return match self {
                Self::Game => [
                    include_str!("../base/rules-later.txt"),
                    RULES_KIT,
                    RULES_KNOBS,
                ]
                .concat(),
                Self::Page => include_str!("../base/rules-later-page.txt").into(),
            };
        }
        match (self, kind(wish)) {
            (Self::Page, _) => making(Kind::Page),
            (Self::Game, Some(kind @ (Kind::Game(_) | Kind::Quiz))) => making(kind),
            (Self::Game, _) => making(Kind::Game(Play::Catch)),
        }
    }
}

/// The instructions for something new, with one whole small example.
fn making(kind: Kind) -> String {
    let fill = |text: &str, parts: &[(&str, &str)]| {
        parts.iter().fold(text.to_string(), |out, (name, part)| {
            out.replace(name, part)
        })
    };
    let play = match kind {
        Kind::Page => {
            return fill(
                include_str!("../base/rules-page.txt"),
                &[
                    ("{knobs}", include_str!("../base/examples/page.knobs.js")),
                    ("{html}", include_str!("../base/examples/page.index.html")),
                    ("{js}", include_str!("../base/examples/page.page.js")),
                ],
            )
        }
        Kind::Quiz => {
            let (knobs, game) = example!("quiz");
            return fill(
                include_str!("../base/rules-quiz.txt"),
                &[("{knobs}", knobs), ("{game}", game)],
            );
        }
        Kind::Game(play) => play,
    };
    let (knobs, game) = match play {
        Play::Catch => example!("catch"),
        Play::Jump => example!("jump"),
        Play::Fly => example!("fly"),
        Play::Board => example!("board"),
        Play::Tap => example!("tap"),
        Play::Menu => example!("clicker"),
    };
    let first = fill(
        include_str!("../base/rules-game.txt"),
        &[("{knobs}", knobs), ("{game}", game)],
    );
    [&first, RULES_KIT, RULES_KNOBS].concat()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const KINDS: [Kind; 8] = [
        Kind::Game(Play::Catch),
        Kind::Game(Play::Jump),
        Kind::Game(Play::Fly),
        Kind::Game(Play::Board),
        Kind::Game(Play::Tap),
        Kind::Game(Play::Menu),
        Kind::Quiz,
        Kind::Page,
    ];

    fn lay(kind: Kind, title: &str) -> (tempfile::TempDir, Project) {
        let t = tempfile::tempdir().unwrap();
        for (name, text) in files(kind, title) {
            fs::write(t.path().join(name), text).unwrap();
        }
        let project = Project::open(t.path()).unwrap();
        (t, project)
    }

    #[test]
    fn the_words_of_a_wish_decide() {
        use Play::*;
        for (wish, is) in [
            ("a snake game where the snake is a cat", Kind::Game(Board)),
            ("a game where I dodge falling rocks", Kind::Game(Catch)),
            ("make me a space shooter", Kind::Game(Catch)),
            ("flappy bird but with a ghost", Kind::Game(Fly)),
            ("a jetpack game", Kind::Game(Fly)),
            ("a game where i fly through rings", Kind::Game(Fly)),
            ("a game where a cat jumps over cars", Kind::Game(Jump)),
            ("a game where a bird flies and shoots", Kind::Game(Catch)),
            ("a platformer with a frog", Kind::Game(Jump)),
            ("a memory game with food", Kind::Game(Tap)),
            ("make tic tac toe", Kind::Game(Tap)),
            ("a taco clicker", Kind::Game(Menu)),
            ("i want a pizza tycoon", Kind::Game(Menu)),
            ("a quiz about flags", Kind::Quiz),
            ("make a trivia game about space", Kind::Quiz),
            ("a quiz which pizza are you", Kind::Page),
            ("make me a website for my cat", Kind::Page),
            ("a calculator for my grades", Kind::Page),
            ("make a wordle", Kind::Page),
            ("a website with a quiz about bees", Kind::Page),
        ] {
            assert_eq!(kind(wish), Some(is), "{wish}");
        }
        for wish in [
            "a 3d racing game",
            "make a chess game",
            "a multiplayer game",
            "a snake game in python",
            "i want a discord bot",
            "fix the login",
            "hi",
        ] {
            assert_eq!(kind(wish), None, "{wish}");
        }
    }

    #[test]
    fn a_game_is_told_from_a_page() {
        for (wish, is) in [
            ("a 3d racing game", true),
            ("a quiz about flags", true),
            ("make the game faster", true),
            ("a habit tracker", false),
            ("a website for my cat", false),
        ] {
            assert_eq!(is_game(wish), is, "{wish}");
        }
    }

    #[test]
    fn it_is_whole_known_again_and_stays_on_this_pc() {
        for kind in KINDS {
            let (_t, project) = lay(kind, "Snake <cat> & \"co\"");
            let laid = laid(&project).unwrap();
            assert_eq!(laid == Laid::Page, kind == Kind::Page);
            assert!(laid.fresh(&project));
            for (name, text) in files(kind, "x") {
                assert!(laid.owns(name), "{name}");
                let out = ["http://", "https://", "fetch(", "import "]
                    .iter()
                    .any(|w| text.contains(w));
                assert!(!out, "{name} goes to the internet");
                assert!(!text.contains("{title}"), "{name}");
            }
            if laid == Laid::Game {
                let page = fs::read_to_string(project.root().join("index.html")).unwrap();
                assert!(page.contains("<title>Snake &lt;cat&gt; &amp; &quot;co&quot;</title>"));
                for part in page.split('"').filter(|p| p.ends_with(".js")) {
                    assert!(laid.owns(part) || laid.wanted().contains(part), "{part}");
                }
            }
        }
        // Somebody's own file of this name is no base of ours.
        let t = tempfile::tempdir().unwrap();
        fs::write(
            t.path().join(KIT),
            "const mine = 1;\n// Straycode base: game",
        )
        .unwrap();
        assert_eq!(laid(&Project::open(t.path()).unwrap()), None);
    }

    #[test]
    fn it_becomes_one_file_for_a_friend() {
        for kind in KINDS {
            let (_t, project) = lay(kind, "Snake cat");
            let root = project.root();
            let (knobs, game) = example!("catch");
            fs::write(root.join("knobs.js"), knobs).unwrap();
            fs::write(root.join("game.js"), game).unwrap();
            if kind == Kind::Page {
                let page = include_str!("../base/examples/page.index.html");
                fs::write(root.join("index.html"), page).unwrap();
                fs::write(root.join("page.js"), "draw()").unwrap();
            }
            let one = crate::onefile::pack(&project, &[], "index.html", false).unwrap();
            assert!(one.whole && !one.online, "{kind:?}");
            assert!(!one.html.contains("src=\"") && !one.html.contains("<link"));
        }
    }

    #[test]
    fn the_instructions_are_short_and_end_with_the_first_version() {
        // As in context.rs.
        let tokens = |s: &str| (s.len() as f64 / 3.2) as u64;
        for kind in KINDS {
            let new = making(kind);
            assert!(!new.contains('{') || !new.contains("{knobs}"), "{kind:?}");
            // 485 was what a new page cost before; about 900 more, and the
            // model writes a quarter of what it did.
            assert!(tokens(&new) < 1530, "{kind:?}: {}", tokens(&new));
            let (_t, project) = lay(kind, "x");
            let laid = laid(&project).unwrap();
            assert!(laid.rules(&project, "a snake game").contains("knobs.js\n"));
            fs::write(project.root().join(laid.main()), "x").unwrap();
            let later = laid.rules(&project, "a snake game");
            assert!(tokens(&later) < 900, "{}", tokens(&later));
            assert!(!later.contains("Bunny snake"));
        }
        assert!(making(Kind::Game(Play::Board)).contains("Bunny snake"));
    }

    /// The app must be able to read the knobs of every example, or the model
    /// learns a form that does not work.
    #[test]
    fn the_examples_have_knobs_the_app_understands() {
        for kind in KINDS {
            let text = making(kind);
            let from = text.find("window.KNOBS").unwrap();
            let to = from + text[from..].find("\n};").unwrap() + 3;
            let t = tempfile::tempdir().unwrap();
            fs::write(t.path().join("knobs.js"), &text[from..to]).unwrap();
            let project = Project::open(t.path()).unwrap();
            let knobs = crate::knobs::list(&project, &[]);
            assert!((3..=6).contains(&knobs.len()), "{kind:?}");
            for knob in knobs {
                let id = knob.id();
                let own = [
                    "title",
                    "scene",
                    "lives",
                    "count",
                    "questions",
                    "colour",
                    "look",
                ];
                // By its name in the knobs, and once more as a picture.
                let used = text.contains(&format!("KNOBS.{id}."))
                    || text.matches(&format!("\"{id}\"")).count() > 1;
                assert!(used || own.contains(&id), "{kind:?}: {id} does nothing");
            }
        }
    }
}
