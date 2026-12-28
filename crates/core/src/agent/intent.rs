//! What a message wants: a word back, a conversation, or work in the project.
//!
//! Talking is the default. A message only counts as work when its words say so
//! plainly. A wrong guess costs little: while talking the model has one tool,
//! `open_project`, and gets the others when it asks for them.

/// The one tool while talking.
pub const DOOR: &str = "open_project";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    /// "hi", "thanks": one or two sentences back, no tools at all.
    Chat,
    /// Anything a person would ask an AI.
    Talk,
    /// Something in the project is to be looked at, made or changed.
    Work,
}

const HELLO: &[&str] = &[
    "hi",
    "hii",
    "hey",
    "heya",
    "hello",
    "yo",
    "sup",
    "howdy",
    "hiya",
    "morning",
    "evening",
    "thanks",
    "thank",
    "thx",
    "ty",
    "bye",
    "goodnight",
    "hallo",
    "hola",
    "salam",
];

const FILLER: &[&str] = &[
    "there",
    "bro",
    "dude",
    "man",
    "mate",
    "buddy",
    "you",
    "u",
    "so",
    "much",
    "very",
    "a",
    "lot",
    "good",
    "night",
    "again",
    "how",
    "are",
    "r",
    "doing",
    "is",
    "it",
    "going",
    "what",
    "whats",
    "s",
    "up",
    "everyone",
    "all",
    "friend",
    "cat",
    "straycode",
];

/// What a request for work begins with.
const VERBS: &[&str] = &[
    "add",
    "build",
    "change",
    "check",
    "clean",
    "code",
    "connect",
    "convert",
    "create",
    "delete",
    "design",
    "develop",
    "edit",
    "find",
    "finish",
    "fix",
    "implement",
    "improve",
    "install",
    "launch",
    "make",
    "move",
    "open",
    "optimise",
    "optimize",
    "program",
    "put",
    "read",
    "redesign",
    "remove",
    "rename",
    "replace",
    "review",
    "rewrite",
    "run",
    "search",
    "set",
    "start",
    "test",
    "turn",
    "update",
    "use",
    "want",
    "need",
    "write",
];

/// What a wish to change something begins with.
const CHANGES: &[&str] = &[
    "clean",
    "draw",
    "write",
    "add",
    "build",
    "change",
    "connect",
    "create",
    "delete",
    "edit",
    "finish",
    "fix",
    "implement",
    "improve",
    "install",
    "make",
    "move",
    "put",
    "redesign",
    "remove",
    "rename",
    "replace",
    "rewrite",
    "run",
    "set",
    "start",
    "test",
    "turn",
    "undo",
    "update",
];

/// Things that are made of files. Words that mean something else just as often
/// (page, class, test, program, title, menu) are left out: they are for the
/// model to judge.
const THINGS: &[&str] = &[
    "animation",
    "api",
    "app",
    "application",
    "apps",
    "backend",
    "bot",
    "browser",
    "bug",
    "bugs",
    "button",
    "buttons",
    "calculator",
    "code",
    "codebase",
    "component",
    "css",
    "dashboard",
    "database",
    "endpoint",
    "file",
    "files",
    "folder",
    "footer",
    "frontend",
    "function",
    "game",
    "header",
    "homepage",
    "html",
    "javascript",
    "js",
    "json",
    "layout",
    "navbar",
    "plugin",
    "project",
    "python",
    "readme",
    "repo",
    "repository",
    "script",
    "server",
    "sidebar",
    "site",
    "sql",
    "parser",
    "tests",
    "stylesheet",
    "typescript",
    "webapp",
    "webpage",
    "website",
    "widget",
];

/// Said only about code.
const PLAIN_WORK: &[&str] = &[
    "commit",
    "compile",
    "crash",
    "crashes",
    "debug",
    "gitignore",
    "lint",
    "npm",
    "null",
    "refactor",
    "skill",
    "undefined",
];

/// Texts and tasks of everyday life. They are written into the answer.
const TEXTS: &[&str] = &[
    "answer",
    "article",
    "assignment",
    "blog",
    "caption",
    "email",
    "essay",
    "exam",
    "flashcards",
    "grammar",
    "homework",
    "joke",
    "jokes",
    "letter",
    "lyrics",
    "message",
    "mail",
    "paragraph",
    "plan",
    "poem",
    "presentation",
    "rap",
    "recipe",
    "schedule",
    "sentence",
    "song",
    "speech",
    "story",
    "summary",
    "text",
    "tweet",
    "workout",
];

/// Beginnings of questions about the world, not about this project.
const ASKS: &[&str] = &[
    "are there",
    "are you",
    "can i",
    "can you explain",
    "can you tell",
    "did you",
    "do i",
    "do you",
    "does",
    "explain",
    "give me ideas",
    "how can i",
    "how did",
    "how do",
    "how does",
    "how is",
    "how long",
    "how many",
    "how much",
    "how old",
    "how should",
    "how to",
    "how would",
    "is it",
    "is there",
    "should i",
    "tell me",
    "what are",
    "what can",
    "what do",
    "what does",
    "what is",
    "what s",
    "what should",
    "what was",
    "what would",
    "whats",
    "when",
    "where can",
    "where do i",
    "which",
    "who",
    "why",
];

/// Names of tools that look like files.
const NOT_FILES: &[&str] = &[
    "d3.js",
    "express.js",
    "next.js",
    "node.js",
    "nuxt.js",
    "p5.js",
    "react.js",
    "three.js",
    "vue.js",
];

const ENDINGS: &[&str] = &[
    "bat", "c", "cfg", "cpp", "cs", "css", "csv", "go", "h", "html", "ini", "java", "js", "json",
    "jsx", "kt", "lua", "md", "mjs", "php", "ps1", "py", "rb", "rs", "sh", "sql", "svelte",
    "swift", "toml", "ts", "tsx", "txt", "vue", "xml", "yaml", "yml",
];

fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(mend)
        .collect()
}

/// Slips that hide what a wish is about: "mkae a gaem", "a webiste". Only for
/// a few words, and never when the slip is a word of its own ("crate", "sake").
fn mend(word: &str) -> String {
    const SLIPS: &[(&str, &str)] = &[
        ("bild", "build"),
        ("buld", "build"),
        ("creat", "create"),
        ("gam", "game"),
        ("gamee", "game"),
        ("gme", "game"),
        ("mak", "make"),
        ("quizz", "quiz"),
        ("wanna", "want"),
        ("wana", "want"),
        ("wnat", "want"),
        ("websight", "website"),
    ];
    const SWAPPED: &[&str] = &["build", "create", "game", "make", "quiz", "snake"];
    const LONG: &[&str] = &["calculator", "platformer", "puzzle", "webpage", "website"];
    if let Some((_, right)) = SLIPS.iter().find(|(slip, _)| *slip == word) {
        return right.to_string();
    }
    let w: Vec<char> = word.chars().collect();
    let without = |all: &[char], i: usize| -> String {
        let (a, b) = all.split_at(i);
        a.iter().chain(&b[1..]).collect()
    };
    let swapped = |right: &str| {
        let r: Vec<char> = right.chars().collect();
        r.len() == w.len()
            && (1..r.len()).any(|i| {
                let mut r = r.clone();
                r.swap(i - 1, i);
                r == w
            })
    };
    let near = |right: &str| {
        let r: Vec<char> = right.chars().collect();
        r.len() == w.len() + 1 && (0..r.len()).any(|i| without(&r, i) == word)
            || w.len() == r.len() + 1 && (0..w.len()).any(|i| without(&w, i) == right)
    };
    // "websites" is no slip.
    let plural = word.ends_with('s');
    SWAPPED
        .iter()
        .find(|r| swapped(r))
        .or_else(|| LONG.iter().find(|r| swapped(r) || !plural && near(r)))
        .map_or_else(|| word.to_string(), |r| r.to_string())
}

fn among(list: &[&str], word: &str) -> bool {
    list.contains(&word)
}

/// "hi", "thanks bro", "good morning": nothing to work on. Words that could mean
/// "go on" (ok, yes, do it) are left out on purpose.
fn small_talk(words: &[String]) -> bool {
    (1..=8).contains(&words.len())
        && words.iter().any(|w| among(HELLO, w))
        && words.iter().all(|w| among(HELLO, w) || among(FILLER, w))
}

/// Things to play or use that people ask for, and that become a page or a
/// program of their own.
const MADE: &[&str] = &[
    "animation",
    "app",
    "application",
    "bot",
    "calculator",
    "chatbot",
    "clicker",
    "countdown",
    "dashboard",
    "game",
    "generator",
    "homepage",
    "maze",
    "minigame",
    "obby",
    "platformer",
    "plugin",
    "portfolio",
    "puzzle",
    "quiz",
    "shooter",
    "simulator",
    "site",
    "soundboard",
    "stopwatch",
    "timer",
    "tracker",
    "trivia",
    "tycoon",
    "webapp",
    "webpage",
    "website",
    "widget",
];

/// Games everybody knows by their name.
const KNOWN: &[&str] = &[
    "2048",
    "asteroids",
    "breakout",
    "checkers",
    "chess",
    "frogger",
    "hangman",
    "minesweeper",
    "pacman",
    "pong",
    "snake",
    "solitaire",
    "sudoku",
    "tetris",
    "wordle",
];

/// Two words for one thing. The first is found again as part of the name.
const PAIRS: &[(&str, &str)] = &[
    ("birthday", "card"),
    ("birthday", "page"),
    ("dress", "up"),
    ("escape", "room"),
    ("fan", "page"),
    ("flappy", "bird"),
    ("geometry", "dash"),
    ("home", "page"),
    ("landing", "page"),
    ("obstacle", "course"),
    ("paper", "scissors"),
    ("space", "invaders"),
    ("tac", "toe"),
    ("todo", "list"),
    ("tower", "defence"),
    ("tower", "defense"),
    ("treasure", "hunt"),
];

/// They mean something else just as often, so only after "make" or "build".
const MADE_IF_TOLD: &[&str] = &["card", "clock", "invitation", "page", "piano"];

/// Making something, in the user's words.
const MAKING: &[&str] = &[
    "build", "code", "create", "design", "develop", "make", "program",
];

/// The wish as single words, with pairs that are often written apart put together.
fn wished(text: &str) -> Vec<String> {
    let mut line = format!(" {} ", words(text).join(" "));
    for (apart, together) in [
        (" to do list ", " todo list "),
        (" pac man ", " pacman "),
        (" web site ", " website "),
        (" web page ", " webpage "),
        (" mini game ", " minigame "),
    ] {
        line = line.replace(apart, together);
    }
    line.split(' ')
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}

/// Something new is wished for: where the words about it begin, and which word
/// says what it is. "a snake game where the snake is a cat" is a wish as much
/// as "make me a snake game", "a good game is hard to find" is not.
fn new_thing(words: &[String]) -> Option<(usize, usize)> {
    const BEFORE: &[&str] = &[
        "alright", "and", "bro", "dude", "just", "maybe", "now", "ok", "okay", "please", "pls",
        "plz", "so", "um", "hmm",
    ];
    /// Longer ones first.
    const OPENERS: &[&str] = &[
        "i would like",
        "i have an idea",
        "something like",
        "my idea is",
        "can i have",
        "can i get",
        "i d like",
        "how about",
        "what about",
        "can we",
        "can you",
        "can u",
        "could we",
        "could you",
        "could u",
        "would you",
        "id like",
        "i want",
        "i need",
        "we want",
        "we need",
        "give me",
        "let s",
        "lets",
        "gimme",
        "idea",
        "imagine",
        "want",
        "need",
    ];
    /// Between "a" and the thing they show that it is about something else.
    const BREAKS: &[&str] = &[
        "about", "are", "buy", "for", "help", "how", "i", "in", "is", "learn", "of", "play",
        "played", "that", "to", "was", "where", "with", "you",
    ];
    const NO_WISH: &[&str] = &[
        "best",
        "bought",
        "favorite",
        "favourite",
        "love",
        "played",
        "tomorrow",
        "tonight",
        "worst",
        "yesterday",
    ];
    const TWISTS: &[&str] = &[
        "about", "but", "crossed", "except", "for", "in", "like", "meets", "mixed", "only", "plus",
        "that", "where", "with",
    ];
    const ARTICLES: &[&str] = &["a", "an", "my", "our", "the", "this", "that"];
    let mut at = 0;
    let mut opened = false;
    loop {
        let word = words.get(at)?;
        if among(HELLO, word) || among(BEFORE, word) {
            at += 1;
            continue;
        }
        let opener = OPENERS.iter().find_map(|o| {
            let n = o.split(' ').count();
            let same = words.len() >= at + n && o.split(' ').eq(words[at..at + n].iter());
            same.then_some(n)
        });
        let Some(n) = opener else { break };
        at += n;
        opened = true;
    }
    // "help me make", "to make", "you to build me"
    let told = words[at..]
        .iter()
        .take(4)
        .position(|w| among(MAKING, w))
        .filter(|n| {
            words[at..at + n]
                .iter()
                .all(|w| among(&["help", "me", "to", "us", "you", "u"], w))
        });
    if let Some(n) = told {
        at += n + 1;
    }
    let told = told.is_some();
    while words.get(at).is_some_and(|w| among(&["me", "us"], w)) {
        at += 1;
    }
    let begins = at;
    while words.get(at).is_some_and(|w| {
        among(&["a", "an", "another", "new", "one", "some"], w)
            || (told || opened) && among(&["my", "our"], w)
    }) {
        at += 1;
    }
    let article = at > begins;
    let is_made = |i: usize| {
        let word = words[i].as_str();
        among(MADE, word)
            || i > at && PAIRS.contains(&(words[i - 1].as_str(), word))
            || told && among(MADE_IF_TOLD, word)
    };
    let end = words[at..]
        .iter()
        .position(|w| among(BREAKS, w))
        .map_or(words.len(), |n| at + n)
        .min(at + 7);
    // "a snake game" is a game, "snake but with cats" is snake.
    let made = (at..end)
        .find(|i| is_made(*i))
        .or_else(|| (at..end).find(|i| among(KNOWN, &words[*i])))?;
    // "a quiz game", "a maze app"
    let made = match words.get(made + 1) {
        Some(_) if made + 1 < end && is_made(made + 1) => made + 1,
        _ => made,
    };
    let next = words.get(made + 1).map(String::as_str);
    if next.is_some_and(|n| {
        among(
            &[
                "advice", "are", "bite", "has", "idea", "ideas", "is", "name", "names", "tips",
                "was",
            ],
            n,
        )
    }) {
        return None;
    }
    if told {
        // "make my game faster", "make the website blue": there is one already.
        let old = made > 0 && matches!(words[made - 1].as_str(), "my" | "our" | "the" | "this");
        let more = next.is_some_and(|n| !among(TWISTS, n));
        return (!(old && more)).then_some((at, made));
    }
    if words.iter().any(|w| among(NO_WISH, w)) {
        return None;
    }
    let known = among(KNOWN, &words[made]);
    if article || opened && !known {
        return (!known || article && made > at || next.is_some_and(|n| among(TWISTS, n)))
            .then_some((at, made));
    }
    // Neither "a" nor "I want": "cat quiz", "snake but with cats".
    let twist = next.is_some_and(|n| {
        if known {
            among(
                &[
                    "but", "crossed", "except", "meets", "mixed", "plus", "where",
                ],
                n,
            )
        } else {
            among(TWISTS, n)
        }
    });
    let kind = made > at && !among(&["cool", "good", "great", "nice", "video"], &words[at]);
    let odd = |w: &String| {
        among(VERBS, w)
            || among(ARTICLES, w)
            || among(
                &[
                    "any",
                    "board",
                    "every",
                    "last",
                    "me",
                    "next",
                    "no",
                    "recommend",
                    "solve",
                    "suggest",
                    "what",
                    "which",
                    "who",
                    "whose",
                ],
                w,
            )
    };
    let bare = next.is_none() && kind && !known && !words[at..made].iter().any(odd);
    (made - at < 4 && (twist && (known || kind || made == at) || bare)).then_some((at, made))
}

/// It asks for words, such as an essay or a joke.
pub fn is_text(text: &str) -> bool {
    words(text).iter().any(|w| among(TEXTS, w))
}

/// "app.js", "src/main.rs", "`total`"
fn names_a_file(text: &str) -> bool {
    text.to_lowercase()
        .split(|c: char| c.is_whitespace() || "\"'`(),;:!?".contains(c))
        .map(|w| w.trim_end_matches('.'))
        .filter(|w| !w.contains("//") && !among(NOT_FILES, w))
        .any(|w| {
            w.rsplit_once('.')
                .is_some_and(|(name, end)| !name.is_empty() && among(ENDINGS, end))
        })
}

/// "this code", "my snake game", "the app"
fn means_the_project(words: &[String], asks: bool) -> bool {
    let pair = |a: &str, b: &[&str]| words.windows(2).any(|w| w[0] == a && among(b, &w[1]));
    if pair("in", &["here"]) || words[0] == "where" && pair("are", &["the", "my"]) {
        return true;
    }
    words.iter().enumerate().any(|(i, w)| {
        let own = matches!(w.as_str(), "this" | "my" | "our" | "these");
        if !own && w != "the" {
            return false;
        }
        words
            .iter()
            .skip(i + 1)
            .take(if own { 3 } else { 2 })
            .any(|t| {
                if own || !asks {
                    among(THINGS, t)
                } else {
                    // "the best game" is about the world, "the code" is not.
                    matches!(
                        t.as_str(),
                        "code" | "codebase" | "files" | "folder" | "project" | "repo"
                    )
                }
            })
    })
}

/// `before`: something was already done in the project in this conversation.
pub fn of(text: &str, before: bool) -> Kind {
    let words = words(text);
    if small_talk(&words) {
        return Kind::Chat;
    }
    if words.is_empty() {
        return if before { Kind::Work } else { Kind::Talk };
    }
    let start = words
        .iter()
        .skip_while(|w| among(HELLO, w) || among(&["bro", "dude", "ok", "okay", "so", "and"], w))
        .map(String::as_str)
        .collect::<Vec<_>>()
        .join(" ");
    let asks = ASKS
        .iter()
        .any(|a| start == *a || start.strip_prefix(a).is_some_and(|r| r.starts_with(' ')));
    if names_a_file(text) || text.contains("```") && before {
        return Kind::Work;
    }
    let thing = words.iter().position(|w| among(THINGS, w));
    // In the middle of work "the plan" is the one being carried out. And "a
    // story game" is a game.
    let writes = words.iter().enumerate().position(|(i, w)| {
        among(TEXTS, w)
            && !(before && w == "plan")
            && !words
                .get(i + 1)
                .is_some_and(|n| among(MADE, n) || among(&["adventure", "page"], n))
    });
    let wish = wished(text);
    if let Some((_, made)) = new_thing(&wish) {
        if !wish[..made].iter().any(|w| among(TEXTS, w)) || writes.is_none() {
            return Kind::Work;
        }
    }
    // "an email about the website" is a text, "a website for my essay" is not.
    if let Some(at) = writes {
        if thing.is_none_or(|t| at < t) {
            return Kind::Talk;
        }
    }
    if means_the_project(&words, asks) {
        return Kind::Work;
    }
    if asks {
        return Kind::Talk;
    }
    if words.iter().any(|w| among(PLAIN_WORK, w)) {
        return Kind::Work;
    }
    let verb = words.iter().position(|w| among(VERBS, w));
    // "make the board purple": a folder is open, and it begins with something
    // to do. "Make me laugh" does not mean the folder.
    let first = start
        .split(' ')
        .skip_while(|w| {
            among(
                &[
                    "can", "could", "u", "you", "please", "pls", "plz", "now", "just", "i", "we",
                    "should",
                ],
                w,
            )
        })
        .collect::<Vec<_>>();
    let told = first.first().is_some_and(|w| among(CHANGES, w)) && first.get(1) != Some(&"me");
    if told && first.len() > 1 {
        return Kind::Work;
    }
    // "i want to play a game" is no wish to make one.
    let plays = |a: usize, b: usize| words[a..b].iter().any(|w| w == "play");
    match (verb, thing) {
        (Some(verb), Some(thing)) if verb < thing && (before || !plays(verb, thing)) => Kind::Work,
        _ if before => Kind::Work,
        _ => Kind::Talk,
    }
}

/// Something new with files of its own is wanted, and a short title for it,
/// such as "Snake cat". Only for chats without a folder.
pub fn wants_project(text: &str) -> Option<String> {
    let (words, from, made) = wish(text)?;
    Some(title(&words, from, made))
}

/// The words of a wish for something new, where those about it begin, and which
/// one says what it is.
fn wish(text: &str) -> Option<(Vec<String>, usize, usize)> {
    if of(text, false) != Kind::Work {
        return None;
    }
    let words = wished(text);
    let (from, made) = new_thing(&words).or_else(|| {
        // "my teacher wants us to make a little website for our class"
        let verb = words
            .iter()
            .position(|w| among(MAKING, w) || among(&["need", "want"], w))?;
        let made = words.iter().skip(verb).position(|w| among(MADE, w))? + verb;
        let between = &words[verb + 1..made];
        let other = [
            "buy", "help", "in", "learn", "my", "our", "play", "the", "this", "with",
        ];
        let clear = made - verb <= 8 && !between.iter().any(|w| among(&other, w));
        clear.then_some((verb + 1, made))
    })?;
    Some((words, from, made))
}

/// Words that say nothing about what it is.
const EMPTY: &[&str] = &[
    "a", "an", "and", "another", "awesome", "bro", "can", "cool", "easy", "for", "fun", "funny",
    "good", "great", "i", "in", "just", "kind", "like", "little", "me", "my", "new", "nice", "of",
    "one", "our", "please", "pls", "simple", "small", "some", "super", "that", "the", "tiny", "to",
    "u", "very", "wit", "with", "you",
];

/// Words of a wish that make no name: "where you drive a banana" is about a banana.
const NO_NAME: &[&str] = &[
    "about",
    "all",
    "are",
    "as",
    "at",
    "avoid",
    "be",
    "big",
    "but",
    "by",
    "catch",
    "choose",
    "collect",
    "crossed",
    "dodge",
    "drive",
    "each",
    "eat",
    "every",
    "everyone",
    "everything",
    "except",
    "fight",
    "find",
    "fly",
    "friend",
    "friends",
    "from",
    "get",
    "happens",
    "has",
    "have",
    "he",
    "help",
    "helps",
    "his",
    "her",
    "if",
    "instead",
    "into",
    "is",
    "it",
    "its",
    "jump",
    "keep",
    "keeps",
    "lets",
    "lots",
    "made",
    "make",
    "many",
    "meets",
    "mixed",
    "more",
    "move",
    "must",
    "not",
    "on",
    "only",
    "out",
    "over",
    "people",
    "piece",
    "play",
    "player",
    "plus",
    "really",
    "run",
    "s",
    "save",
    "she",
    "shoot",
    "should",
    "show",
    "shows",
    "t",
    "tell",
    "tells",
    "than",
    "their",
    "them",
    "there",
    "they",
    "thing",
    "things",
    "this",
    "track",
    "tracks",
    "two",
    "under",
    "up",
    "use",
    "was",
    "we",
    "what",
    "when",
    "where",
    "which",
    "who",
    "will",
    "your",
];

/// "Snake cat", "Bakery website", "Red car game".
fn title(words: &[String], from: usize, made: usize) -> String {
    let what = words[made].as_str();
    let before: Vec<&str> = words[from..made]
        .iter()
        .map(String::as_str)
        .filter(|w| !among(EMPTY, w))
        .collect();
    let after = &words[made + 1..];
    let says = |w: &str| {
        !among(EMPTY, w)
            && !among(NO_NAME, w)
            && !before.contains(&w)
            && w != what
            && w.chars().count() > 1
    };
    let about = after.iter().take(12).position(|w| says(w)).map(|i| {
        match (after.get(i + 1).map(String::as_str), after.get(i + 2)) {
            (Some("vs" | "versus" | "against"), Some(other)) => format!("{} vs {other}", after[i]),
            _ => after[i].clone(),
        }
    });
    // "for my brother" is who gets it, "where the snake is a cat" what it is.
    let twist = after
        .first()
        .is_some_and(|w| w != "for" && w != "in" && w != "that");
    let last = before.len().saturating_sub(2);
    let mut name: Vec<&str> = before[last..].to_vec();
    match &about {
        Some(about) if among(KNOWN, what) => name.extend([what, about]),
        Some(about) if !name.is_empty() && twist && matches!(what, "game" | "minigame") => {
            name.push(about)
        }
        Some(about) if name.is_empty() => name.extend([about, what]),
        None if name.is_empty() && !among(KNOWN, what) => name.extend(["my", what]),
        _ => name.push(what),
    }
    as_title(&name.join(" "))
}

/// "snake-game" as people write it: "Snake game".
pub fn as_title(name: &str) -> String {
    let name = name.replace(['-', '_'], " ");
    let mut letters = name.trim().chars().take(40);
    letters
        .next()
        .map(|c| c.to_uppercase().chain(letters).collect())
        .unwrap_or_default()
}

/// A new game or page that a browser shows as it is, so the rules for making
/// one help. Not a bot, and nothing for which another language was named.
pub fn makes_page(text: &str) -> bool {
    page_wish(text).is_some()
}

/// The words of such a wish, and the one that says what it is.
pub(crate) fn page_wish(text: &str) -> Option<(Vec<String>, String)> {
    let (words, _, made) = wish(text)?;
    let what = words[made].clone();
    (!names_another(text)).then_some((words, what))
}

/// It speaks of a language or a tool that a page alone is not made with.
pub(crate) fn names_another(text: &str) -> bool {
    const OTHER: &[&str] = &[
        "android",
        "api",
        "backend",
        "bot",
        "cli",
        "discord",
        "django",
        "electron",
        "excel",
        "extension",
        "flask",
        "flutter",
        "godot",
        "ios",
        "java",
        "kotlin",
        "mod",
        "node",
        "npm",
        "plugin",
        "pygame",
        "python",
        "react",
        "roblox",
        "rust",
        "server",
        "svelte",
        "swift",
        "tauri",
        "telegram",
        "typescript",
        "unity",
        "unreal",
        "vite",
        "vue",
    ];
    words(text).iter().any(|w| among(OTHER, w))
}

/// "how long", "are u working?": the app knows the answer, so nobody waits for
/// the model. Only for short messages about nothing else.
pub fn asks_how_it_goes(text: &str) -> bool {
    const ABOUT: &[&str] = &[
        "how long",
        "how much longer",
        "how far",
        "are you working",
        "are u working",
        "r u working",
        "u working",
        "you working",
        "still working",
        "whats taking",
        "what s taking",
        "why so long",
        "are you there",
        "are u there",
        "u there",
        "you there",
        "is it done",
        "are you done",
        "are u done",
        "u done",
        "done yet",
        "almost done",
        "whats the progress",
        "what s the progress",
        "whats the prog",
        "are you stuck",
        "are u stuck",
        "is it stuck",
    ];
    let words = words(text);
    if words.is_empty() || words.len() > 8 {
        return false;
    }
    let line = format!(" {} ", words.join(" "));
    matches!(
        line.trim(),
        "working" | "workin" | "progress" | "status" | "done"
    ) || ABOUT.iter().any(|a| line.contains(&format!(" {a} ")))
        && !words.iter().any(|w| among(THINGS, w))
}

/// The answer ends by saying what comes next, and then nothing came.
pub fn only_announces(text: &str) -> bool {
    let last = text.trim().lines().rev().find(|l| !l.trim().is_empty());
    let Some(last) = last else { return false };
    let last = last.trim().trim_end_matches(['*', '_']);
    if last.ends_with('?') {
        return false;
    }
    let sentence = last
        .trim_end_matches(['.', ':', '!', '…'])
        .rsplit(['.', '!', ':'])
        .next()
        .unwrap_or("")
        .trim()
        .to_lowercase()
        .replace('\u{2019}', "'");
    if ["let me know", "i'll be ", "i'll wait", "i will wait"]
        .iter()
        .any(|s| sentence.contains(s))
    {
        return false;
    }
    [
        "let me ",
        "now let me ",
        "i'll now ",
        "i will now ",
        "now i'll ",
        "now i will ",
        "next, i'll ",
        "next i'll ",
        "first, i'll ",
        "first, let me ",
        "i'll start ",
        "i will start ",
        "i'm going to ",
        "i am going to ",
        "i'll create ",
        "i will create ",
        "i'll fix ",
        "i'll update ",
        "i'll add ",
    ]
    .iter()
    .any(|s| sentence.starts_with(s))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What people really write. None of the first two groups may ever reach
    /// for the project by itself.
    #[test]
    fn everyday_messages_are_understood() {
        use Kind::*;
        let all: &[(&str, Kind)] = &[
            ("hi", Chat),
            ("Hey bro, whats up?", Chat),
            ("thanks!", Chat),
            ("good morning", Chat),
            ("yo", Chat),
            ("thank you so much bro", Chat),
            // School
            ("can u help me with my homework bro", Talk),
            ("help me with math", Talk),
            ("what is 15% of 80", Talk),
            ("write an essay about world war 2", Talk),
            ("I have a test tomorrow, help me study", Talk),
            ("explain photosynthesis like im 5", Talk),
            ("summary of romeo and juliet pls", Talk),
            ("solve 3x + 5 = 20", Talk),
            // Life
            ("im bored", Talk),
            ("tell me a joke", Talk),
            ("what should i eat today", Talk),
            ("give me a workout plan", Talk),
            ("i feel sad today", Talk),
            ("how do i talk to my crush", Talk),
            ("write a happy birthday message for my mom", Talk),
            ("translate good night to spanish", Talk),
            ("fix the grammar in this: he go to school", Talk),
            ("make me laugh", Talk),
            ("write a rap about cats", Talk),
            ("create a study plan for the summer", Talk),
            ("which phone should i buy", Talk),
            ("how do i make money online", Talk),
            // About the world of code, not about this project
            ("what is node.js", Talk),
            ("how do i learn python", Talk),
            ("what's the best game of all time", Talk),
            ("how to make a website", Talk),
            ("is rust better than c++?", Talk),
            ("write an email to my boss about the website", Talk),
            ("give me ideas for an app", Talk),
            ("who are you", Talk),
            ("what can you do", Talk),
            ("which model are you", Talk),
            ("ok", Talk),
            ("yes do it", Talk),
            ("", Talk),
            ("asdkjasd", Talk),
            ("ayuda con mi tarea", Talk),
            // Work
            ("make a snake game", Work),
            ("make me a website for my essay", Work),
            ("i want a discord bot", Work),
            ("pls build a calculator", Work),
            ("can you make an app that tracks my habits", Work),
            ("hi, fix the bug in a.js", Work),
            ("fix the bug", Work),
            ("What does this project do?", Work),
            ("explain the code", Work),
            ("why is my button not working", Work),
            ("add a dark mode to the site", Work),
            ("refactor everything", Work),
            ("run npm test", Work),
            ("rename the header", Work),
            ("Explain every line of split.test.js", Work),
            ("how do i run this project", Work),
            ("write python code that sorts a list", Work),
            ("my game is too fast", Work),
            ("make the board purple", Work),
            ("can u make it faster", Work),
            ("add sound", Work),
            ("what is in here?", Work),
            ("Where are the notes?", Work),
            ("draw a cat", Work),
            ("return null when nobody is there", Work),
            ("put it in space, with stars", Work),
        ];
        assert!(all.len() >= 40);
        for (text, kind) in all {
            assert_eq!(of(text, false), *kind, "{text}");
        }
    }

    #[test]
    fn a_conversation_that_works_goes_on_working() {
        for (text, kind) in [
            ("now make it blue", Kind::Work),
            ("yes do it", Kind::Work),
            ("ok", Kind::Work),
            ("go on", Kind::Work),
            ("Carry out your plan.", Kind::Work),
            ("it doesn't work", Kind::Work),
            ("bigger", Kind::Work),
            ("thanks, now add tests", Kind::Work),
            ("what about the header?", Kind::Work),
            ("thanks!", Kind::Chat),
            ("why did you do that", Kind::Talk),
            ("btw can you help with my homework", Kind::Talk),
            ("tell me a joke while we wait", Kind::Talk),
        ] {
            assert_eq!(of(text, true), kind, "{text}");
        }
    }

    #[test]
    fn a_wish_for_something_new_gets_a_short_title() {
        for (text, name) in [
            // What young makers asked for, see our notes.
            ("a snake game where the snake is a cat", "Snake cat"),
            ("make a snake game", "Snake game"),
            ("make a game my friends can play at school", "School game"),
            ("chess but every piece is a pokemon", "Chess pokemon"),
            ("a maze game with walls that move", "Maze walls"),
            (
                "pac man crossed with snake, then a platformer",
                "Pacman snake",
            ),
            (
                "a game where you are a storm cloud terrorising a city",
                "Storm game",
            ),
            ("i want a baseball game", "Baseball game"),
            ("an escape room", "Escape room"),
            ("a spaceship game", "Spaceship game"),
            ("make me a word puzzle", "Word puzzle"),
            ("tower defence with sandcastles", "Tower defence"),
            ("a quiz about flags", "Flags quiz"),
            ("trivia about capitals and food", "Capitals trivia"),
            ("a red car game", "Red car game"),
            ("delivery truck maze", "Delivery truck maze"),
            ("a game about cats against dogs", "Cats vs dogs game"),
            ("game with a monkey catching bananas", "Monkey game"),
            ("make an obby", "My obby"),
            ("obby with lava", "Lava obby"),
            ("a dress up game", "Dress up game"),
            ("make me a fruit grill tycoon", "Fruit grill tycoon"),
            (
                "i want something like flappy bird but its a potato",
                "Flappy bird",
            ),
            ("tetris but the blocks are cheese", "Tetris blocks"),
            // Badly spelled, or said in passing.
            ("mkae a gaem", "My game"),
            ("mak me a gme wit cats", "Cats game"),
            ("i wanna make a racing game bro", "Racing game"),
            ("yo can u make a clicker game", "Clicker game"),
            ("biuld me a webiste for my dog", "Dog website"),
            ("gimme a sanke game", "Snake game"),
            ("lets make a zombie shooter", "Zombie shooter"),
            ("pls creat a calcualtor", "My calculator"),
            ("can you help me make a quizz about space", "Space quiz"),
            ("i need a web site for my band", "Band website"),
            (
                "how about a platformer where a frog saves the moon",
                "Frog platformer",
            ),
            (
                "ok so i have an idea a game where fish drive cars",
                "Fish game",
            ),
            ("can i have a game where u jump over cars", "Cars game"),
            ("i want a game like geometry dash", "Geometry game"),
            ("space invaders but with my teachers", "Space invaders"),
            (
                "make a game for my little sister with horses",
                "Sister game",
            ),
            ("math quiz for 5th grade", "Math quiz"),
            ("make a tic tac toe", "Tic tac toe"),
            ("I want a pokemon quiz!!", "Pokemon quiz"),
            // Pages and tools.
            (
                "bro can you make me a cool website for my bakery",
                "Bakery website",
            ),
            ("make a birthday card for my mom", "Birthday card"),
            ("make a page about my cat", "Cat page"),
            ("i want a to do list", "Todo list"),
            ("a story game where i choose what happens", "Story game"),
            ("build an app that tracks my habits", "Habits app"),
            ("i want a discord bot", "Discord bot"),
            ("a countdown for my birthday", "Birthday countdown"),
            (
                "my teacher wants us to make a little website for our class",
                "Class website",
            ),
        ] {
            assert_eq!(of(text, false), Kind::Work, "{text}");
            assert_eq!(wants_project(text).as_deref(), Some(name), "{text}");
        }
    }

    #[test]
    fn a_title_can_name_a_folder() {
        let t = tempfile::tempdir().unwrap();
        for (name, title) in [
            ("snake-game", "Snake game"),
            ("plants", "Plants"),
            ("", ""),
            ("été_2", "Été 2"),
        ] {
            assert_eq!(as_title(name), title);
        }
        let name = wants_project("a snake game where the snake is a cat").unwrap();
        for folder in ["Snake cat", "Snake cat-2"] {
            let made = crate::sample::new_folder(t.path(), &name).unwrap();
            assert_eq!(made, t.path().join(folder));
        }
    }

    #[test]
    fn talk_about_games_and_pages_makes_nothing() {
        for text in [
            "what is a good snake game",
            "whats the best game ever",
            "how do i make a website",
            "how do you make a game",
            "can i make a game with no money?",
            "is a quiz a good way to learn",
            "a good game is hard to find",
            "i want to play a game",
            "wanna play a game?",
            "i love snake games",
            "i played a cool game yesterday",
            "recommend me a game",
            "give me ideas for an app",
            "give me game ideas",
            "snake bite what do i do",
            "chess is hard",
            "chess with my grandpa",
            "i have a quiz tomorrow",
            "i need help with a puzzle",
            "nice game bro",
            "good game",
            "write a story about a game",
            "make me a poem about a game",
            "who made tetris",
            "why do people like flappy bird",
            "i hate this game",
            "solve this puzzle",
            "the snake game",
            "what do you think of tetris",
            "help me study for my quiz",
            "translate game to spanish",
            "my phone needs a new app",
            "is there an app for that",
            "i need to buy a website domain",
            "can you play chess",
            "lets play a game",
            "tell me a story about a maze",
            "which game should i play with my friends",
            "im making a game what should it be about",
            "i lost my game",
            "tell me about pac man",
            "write python code that sorts a list",
            "hi",
        ] {
            assert_eq!(wants_project(text), None, "{text}");
        }
        for text in [
            "what is a good snake game",
            "i want to play a game",
            "chess is hard",
            "a good game is hard to find",
        ] {
            assert_eq!(of(text, false), Kind::Talk, "{text}");
        }
        // There is one already, so no new one is offered.
        for text in [
            "my game is too fast",
            "make my game faster",
            "make the website blue",
        ] {
            assert_eq!(of(text, false), Kind::Work, "{text}");
            assert_eq!(wants_project(text), None, "{text}");
        }
    }

    #[test]
    fn slips_are_mended_only_when_they_are_no_words() {
        for (slip, right) in [
            ("gaem", "game"),
            ("webiste", "website"),
            ("websit", "website"),
            ("wwebsite", "website"),
            ("platfomer", "platformer"),
        ] {
            assert_eq!(mend(slip), right);
        }
        for word in [
            "same", "name", "crate", "sake", "websites", "puzzles", "games", "maker",
        ] {
            assert_eq!(mend(word), word);
        }
    }

    #[test]
    fn knows_what_a_browser_can_show() {
        for text in ["a snake game", "make me a website", "a quiz about flags"] {
            assert!(makes_page(text), "{text}");
        }
        for text in [
            "i want a discord bot",
            "make a snake game in python",
            "build a react app",
            "make the board purple",
            "what is a good snake game",
        ] {
            assert!(!makes_page(text), "{text}");
        }
    }

    #[test]
    fn questions_about_progress_are_told_from_wishes() {
        for text in [
            "how long",
            "are u working?",
            "whats taking so long",
            "working?",
            "bro are you stuck",
            "is it done",
        ] {
            assert!(asks_how_it_goes(text), "{text}");
        }
        for text in [
            "",
            "make it longer",
            "show how long the game takes",
            "how long is the great wall of china in kilometres exactly",
            "stop",
        ] {
            assert!(!asks_how_it_goes(text), "{text}");
        }
    }

    #[test]
    fn an_announcement_is_not_an_end() {
        for text in [
            "I looked at the files. Now I'll create the game.",
            "Let me fix that:",
            "Good.\n\nI\u{2019}ll start with the page.",
        ] {
            assert!(only_announces(text), "{text}");
        }
        for text in [
            "The game is ready. Let me know if it is too fast.",
            "I changed the colour.",
            "Shall I go on? I'll wait.",
            "",
        ] {
            assert!(!only_announces(text), "{text}");
        }
    }
}
