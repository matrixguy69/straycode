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
        .map(String::from)
        .collect()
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
    // In the middle of work "the plan" is the one being carried out.
    let writes = words
        .iter()
        .position(|w| among(TEXTS, w) && !(before && w == "plan"));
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
    match (verb, thing) {
        (Some(verb), Some(thing)) if verb < thing => Kind::Work,
        _ if before => Kind::Work,
        _ => Kind::Talk,
    }
}

/// Something new with files of its own is wanted, and a name for its folder.
/// Only for chats without a folder.
pub fn wants_project(text: &str) -> Option<String> {
    const MAKES: &[&str] = &[
        "build", "code", "create", "design", "develop", "make", "need", "program", "want",
    ];
    const MADE: &[&str] = &[
        "app",
        "application",
        "bot",
        "calculator",
        "dashboard",
        "game",
        "homepage",
        "plugin",
        "site",
        "webapp",
        "webpage",
        "website",
        "widget",
    ];
    const EMPTY: &[&str] = &[
        "a", "an", "and", "bro", "can", "cool", "for", "good", "i", "in", "just", "kind", "like",
        "little", "me", "my", "new", "nice", "of", "please", "pls", "simple", "small", "some",
        "that", "the", "to", "u", "with", "you",
    ];
    if of(text, false) != Kind::Work {
        return None;
    }
    let words = words(text);
    let verb = words.iter().position(|w| among(MAKES, w))?;
    let made = words.iter().skip(verb).position(|w| among(MADE, w))? + verb;
    if made - verb > 8 {
        return None;
    }
    let mut name: Vec<&str> = words[verb + 1..=made]
        .iter()
        .map(String::as_str)
        .filter(|w| !among(EMPTY, w))
        .collect();
    // "a website for my bakery": what comes after says more than "website".
    if name.len() == 1 {
        let after = words[made + 1..].iter().map(String::as_str).take(5);
        name.extend(after.filter(|w| !among(EMPTY, w)).take(1));
    }
    let from = name.len().saturating_sub(3);
    Some(name[from..].join("-"))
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
    fn a_wish_for_something_new_gets_a_folder_with_a_name() {
        for (text, name) in [
            ("make a snake game", Some("snake-game")),
            (
                "bro can you make me a cool website for my bakery",
                Some("website-bakery"),
            ),
            ("i want a discord bot", Some("discord-bot")),
            ("build an app that tracks my habits", Some("app-tracks")),
            ("write python code that sorts a list", None),
            ("my game is too fast", None),
            ("how do i make a website", None),
            ("give me ideas for an app", None),
            ("hi", None),
        ] {
            assert_eq!(wants_project(text).as_deref(), name, "{text}");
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
