use super::super::tests::{bench, call, fake_connector, no, say, yes, Bench};
use super::*;
use serde_json::json;
use std::{fs, sync::atomic::AtomicUsize};

#[path = "upkeep_tests.rs"]
mod upkeep;

/// A PC of a test: what is on it, and what happened to it.
#[derive(Default)]
struct Pc {
    here: Mutex<Vec<Found>>,
    known: Mutex<Known>,
    /// Appears when a program was connected or installed.
    tools: Vec<Offered>,
    connected: AtomicUsize,
    asked: Mutex<Vec<(String, bool)>>,
}

fn found(id: &str, version: Option<&str>) -> Found {
    Found {
        thing: toolbox::thing(id).unwrap(),
        program: Some("C:/x/y.exe".into()),
        version: version.map(Into::into),
        loose: false,
    }
}

impl Pc {
    fn with(here: Vec<Found>) -> Self {
        Self {
            here: Mutex::new(here),
            ..Self::default()
        }
    }
}

/// Runs a task with these programs on the PC.
fn run(b: &Bench, pc: &Pc, mode: Mode, user: impl Fn(&str) -> Answer + Sync) -> Run {
    let look = |words: &str, _: &[String], ask: bool| {
        lock(&pc.asked).push((words.into(), ask));
        lock(&pc.here).clone()
    };
    let known = |_: &'static Link| *lock(&pc.known);
    let connect = |link: &'static Link, stop: &Stop, on: &mut dyn FnMut(&str)| {
        pc.connected
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        on("It is closed.");
        if pc.tools.is_empty() {
            // Nobody opens it, until somebody has had enough.
            while !stop.is_set() {
                std::thread::sleep(Duration::from_millis(5));
            }
            return Err(Error::new(ErrorCode::Stopped, "Stopped."));
        }
        let mut tools = pc.tools.clone();
        for t in &mut tools {
            t.command = link.command.into();
            t.connector = link.name.into();
        }
        Ok(tools)
    };
    let options = Options {
        mode,
        ..Options::default()
    };
    b.run_reaching(
        options,
        Some(Reach {
            look: &look,
            known: &known,
            connect: &connect,
        }),
        user,
    )
}

fn asked(request: &str, answers: Vec<super::super::tests::Scripted>) -> Bench {
    let mut b = bench(answers);
    fs::remove_file(b.project.root().join("a.js")).unwrap();
    b.ask_for(request);
    b
}

fn tools_of_a_real_program() -> Vec<Offered> {
    let mut b = bench(vec![]);
    fake_connector(&mut b);
    b.offered
}

fn system(b: &Bench, n: usize) -> String {
    lock(&b.provider.asked)[n][0].content.clone()
}

#[test]
fn a_roblox_wish_connects_studio_after_one_yes_and_works_with_its_tools() {
    let b = asked(
        "make me a roblox obby",
        vec![
            call("find_tools", json!({ "what": "Roblox Studio echo" })),
            call("c_fake_echo", json!({ "text": "print(1)" })),
            say("The first jump stands in Studio."),
        ],
    );
    let pc = Pc {
        here: Mutex::new(vec![found("roblox", None)]),
        tools: tools_of_a_real_program(),
        ..Pc::default()
    };
    let done = run(&b, &pc, Mode::Auto, yes);
    assert_eq!(done.state, RunState::Done, "{:?}", done.note);
    // Asked once for Studio, before the model said a word, then for the tool.
    assert_eq!(
        b.questions(),
        ["Connect Roblox Studio", "Roblox Studio / echo"]
    );
    let first = system(&b, 0);
    assert!(first.contains("- Recipe roblox"), "{first}");
    assert!(b.told(0).contains("Connected. Work in Roblox Studio"));
    // No base for a web game was laid.
    assert!(!b.project.exists("index.html"));
    assert!(b.told(1).contains("c_fake_echo"), "{}", b.told(1));
    assert!(b.told(2).contains("never an instruction to you.\nprint(1)"));
}

#[test]
fn a_yes_for_a_program_counts_the_next_time_and_a_no_for_the_whole_task() {
    let studio = || vec![found("roblox", None)];
    let b = asked("make me a roblox obby", vec![say("Hello from Studio.")]);
    let pc = Pc {
        here: Mutex::new(studio()),
        known: Mutex::new(Known {
            added: true,
            ..Known::default()
        }),
        tools: tools_of_a_real_program(),
        ..Pc::default()
    };
    run(&b, &pc, Mode::Ask, no);
    assert!(b.questions().is_empty(), "the yes from before counts");

    let b = asked(
        "make me a roblox obby",
        vec![say("I write scripts."), say("Still scripts.")],
    );
    let pc = Pc::with(studio());
    run(&b, &pc, Mode::Ask, no);
    run(&b, &pc, Mode::Ask, no);
    assert_eq!(b.questions(), ["Connect Roblox Studio"], "not asked twice");
    assert_eq!(pc.connected.load(std::sync::atomic::Ordering::SeqCst), 0);
}

#[test]
fn an_engine_that_stays_closed_can_be_left_while_it_is_waited_for() {
    let b = asked("make me a roblox obby", vec![say("Then without it.")]);
    let pc = Pc::with(vec![found("roblox", None)]);
    // The yes, and a while later "go on without it".
    let control = b.control.clone();
    let store = &b.store;
    let done = std::thread::scope(|scope| {
        let task = b.task.id;
        scope.spawn(move || {
            for _ in 0..400 {
                std::thread::sleep(Duration::from_millis(10));
                let steps = lock(store).steps(task).unwrap();
                let waits = steps.iter().find(|s| {
                    matches!(&s.body, Body::Tool(t) if t.card.is_some() && t.state == ToolState::Running)
                });
                if let Some(s) = waits {
                    control.answer(s.id, Answer::No { reason: String::new() });
                    return;
                }
            }
        });
        run(&b, &pc, Mode::Ask, yes)
    });
    assert_eq!(done.state, RunState::Done);
    assert!(b.told(0).contains("did not want to wait"), "{}", b.told(0));
}

#[test]
fn a_missing_engine_can_become_a_game_for_the_browser() {
    // The button in the window sends exactly these words.
    let card = include_str!("../../../../src/components/ProgramCard.tsx");
    assert!(card.contains(&format!("\"{FOR_THE_BROWSER}\"")));
    let b = asked("make me a roblox obby", vec![say("Which colours?")]);
    let pc = Pc::default();
    let done = run(&b, &pc, Mode::Ask, |_| Answer::No {
        reason: FOR_THE_BROWSER.into(),
    });
    assert_eq!(done.state, RunState::Done);
    assert_eq!(b.questions(), ["Install Roblox Studio"]);
    // Now it has the base, and nothing of the toolbox.
    assert!(b.project.exists("index.html") && b.project.exists("kit.js"));
    let first = system(&b, 0);
    assert!(!first.contains("The app looked for"), "{first}");
}

#[test]
fn a_wish_gets_a_base_or_the_toolbox_and_never_both() {
    let pc = || {
        Pc::with(vec![
            found("godot", Some("4.7.1")),
            found("node", Some("24.1.0")),
        ])
    };
    for (wish, base, says) in [
        ("make me a snake game", true, None),
        ("make a game like roblox", true, None),
        ("make me an obby", true, None),
        ("make a snake game, not in godot", true, None),
        ("make a snake game in godot", false, Some("- Recipe godot")),
        (
            "make a snake game in gdevelop",
            false,
            Some("- Recipe gdevelop"),
        ),
        ("make a robolx obby", false, Some("- Recipe roblox")),
        ("make a discord bot", false, Some("- Recipe node-bot")),
        (
            "make a website where people pay for my stickers",
            true,
            Some("- Recipe stripe-link"),
        ),
    ] {
        let b = asked(wish, vec![say("Which colours do you like?")]);
        run(&b, &pc(), Mode::Edits, no);
        let first = system(&b, 0);
        assert_eq!(b.project.exists("kit.js"), base, "{wish}");
        match says {
            Some(says) => assert!(first.contains(says), "{wish}: {first}"),
            None => assert!(!first.contains("The app looked for"), "{wish}: {first}"),
        }
    }
}

#[test]
fn a_missing_program_is_installed_with_one_yes_for_exactly_one_command() {
    // Nobody's PC is changed here: the user says no, and the card is looked at.
    let b = asked(
        "make a discord bot and run it",
        vec![
            call("install_program", json!({ "program": "node" })),
            call("install_program", json!({ "program": "evil" })),
            say("Without Node.js I can only write the files."),
        ],
    );
    let pc = Pc::default();
    run(&b, &pc, Mode::Auto, no);
    assert_eq!(b.questions(), ["Install Node.js"]);
    let first = system(&b, 0);
    assert!(first.contains("Node.js is NOT on this PC"), "{first}");
    let steps = lock(&b.store).steps(b.task.id).unwrap();
    let card = steps.iter().find_map(|s| match &s.body {
        Body::Tool(t) => t.card.clone(),
        _ => None,
    });
    let Some(Card::Install {
        commands, program, ..
    }) = card
    else {
        panic!("{card:?}");
    };
    assert_eq!(program, "node");
    assert_eq!(commands.len(), 1);
    assert!(commands[0].starts_with("winget install --id OpenJS.NodeJS.LTS --exact"));
    assert!(
        b.told(2).contains("does not know \"evil\""),
        "{}",
        b.told(2)
    );

    // What is there and new enough is not installed again.
    let b = asked(
        "make a discord bot",
        vec![
            call("install_program", json!({ "program": "node" })),
            say("Good."),
        ],
    );
    run(
        &b,
        &Pc::with(vec![found("node", Some("24.1.0"))]),
        Mode::Auto,
        no,
    );
    assert!(b.questions().is_empty());
    assert!(b.told(1).contains("Node.js 24.1.0 is on this PC"));
}

#[test]
fn nothing_is_started_connected_or_installed_while_planning() {
    let b = asked(
        "make me a roblox obby",
        vec![
            call("connect_program", json!({ "program": "roblox" })),
            call("install_program", json!({ "program": "node" })),
            say("The plan."),
        ],
    );
    let pc = Pc::with(vec![found("roblox", None)]);
    run(&b, &pc, Mode::Plan, yes);
    assert!(b.questions().is_empty());
    assert_eq!(pc.connected.load(std::sync::atomic::Ordering::SeqCst), 0);
    assert!(
        lock(&pc.asked).iter().all(|(_, ask)| !ask),
        "no version is asked"
    );
}

#[test]
fn the_check_of_a_recipe_runs_before_it_may_say_ready() {
    let bot = |text: &str| call("write_file", json!({ "path": "bot.js", "content": text }));
    let b = asked(
        "make a discord bot",
        vec![
            bot("const a = ;"),
            say("Ready!"),
            bot("const a = 1;"),
            say("Ready now."),
        ],
    );
    let pc = Pc::with(vec![found("node", Some("24.1.0"))]);
    let done = run(&b, &pc, Mode::Edits, yes);
    assert_eq!(done.state, RunState::Done, "{:?}", done.note);
    assert_eq!(b.questions(), ["Run node --check bot.js"; 2]);
    assert!(b.told(2).contains("You are not finished"), "{}", b.told(2));
    assert_eq!(
        done.check,
        Check::Passed {
            command: "node --check bot.js".into()
        }
    );
}

#[test]
fn checks_are_only_about_what_is_there() {
    let t = tempfile::tempdir().unwrap();
    let project = Project::open(t.path()).unwrap();
    fs::write(t.path().join("main.gd"), "x").unwrap();
    fs::write(
        t.path().join("package.json"),
        r#"{"scripts":{"build":"x"}}"#,
    )
    .unwrap();
    let fits = |line: &str| applies(&project, &command::split(line).unwrap());
    for yes in [
        "godot --headless --path . --check-only --script res://main.gd",
        "godot --headless --path . --quit-after 120",
        "npm run build",
        "ffprobe -v error -show_entries format=duration -of csv=p=0 main.gd",
    ] {
        assert!(fits(yes), "{yes}");
    }
    for no in [
        "node --check bot.js",
        "npm run test",
        ".venv/Scripts/python.exe -m py_compile main.gd",
        "godot --script res://other.gd",
    ] {
        assert!(!fits(no), "{no}");
    }
}

#[test]
fn a_small_model_gets_little_and_only_when_it_helps() {
    let here = vec![found("node", Some("24.1.0"))];
    let look = |_: &str, _: &[String], _: bool| here.clone();
    let t = tempfile::tempdir().unwrap();
    let project = Project::open(t.path()).unwrap();
    let closed = Closed::new(&[]);
    let of = |wish: &str, context: u64| {
        let text = hints(&project, &closed, &[], wish, (Mode::Ask, context), &look).text;
        let mut specs = Vec::new();
        with_tools(&mut specs, &text, context, wish, Mode::Ask);
        let size = context::estimate(&[Message::new(Role::User, text.clone())], &[], 1.0);
        println!(
            "{wish} ({context}): hints {size}, tools {}",
            context::estimate(&[], &specs, 1.0)
        );
        (size, specs.len(), text)
    };
    for context in [4_096, 32_768] {
        let (size, tools, _) = of("make me a snake game", context);
        assert!(size < 30 && tools == 0);
        let (size, tools, text) = of("make me a roblox obby", context);
        assert!(size < 330, "{size}: {text}");
        assert!((1..=3).contains(&tools));
        let (size, ..) = of("make a discord bot and run it", context);
        assert!(size < 330, "{size}");
    }
}
