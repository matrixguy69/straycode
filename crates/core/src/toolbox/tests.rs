use super::{pc::numbers, *};
use crate::agent::{command, policy};
use std::fs;

fn best(wish: &str) -> Option<String> {
    best_with(wish, &[])
}

fn name_of(what: &What) -> String {
    match what {
        What::Recipe(r) => format!("recipe {}", r.id),
        What::Thing(t) => format!("thing {}", t.id),
        What::Link(l) => format!("link {}", l.thing),
        What::Offered(o) => format!("tool {}", o.tool),
        What::Skill(s) => format!("skill {}", s.name),
        What::Starter(id, _) => format!("starter {id}"),
    }
}

fn best_with(wish: &str, files: &[&str]) -> Option<String> {
    let around = Around {
        files: files.iter().map(|f| f.to_string()).collect(),
        ..Around::default()
    };
    let hits = rank(wish, &around, false);
    let strong = hits
        .iter()
        .find(|(p, w)| *p >= 6 && matches!(w, What::Recipe(_) | What::Thing(_) | What::Link(_)));
    strong.map(|(_, w)| name_of(w))
}

#[test]
fn every_recipe_is_short_and_its_commands_can_be_run() {
    let all: Vec<Recipe> = recipes().collect();
    assert_eq!(all.len(), RECIPES.len(), "one could not be read");
    for r in &all {
        assert_eq!(all.iter().filter(|o| o.id == r.id).count(), 1, "{}", r.id);
        let long = r.text.chars().count();
        assert!((400..=1_500).contains(&long), "{}: {long} characters", r.id);
        assert!(!r.name.is_empty() && !r.does.is_empty() && !r.words.is_empty());
        assert!(r.text.contains("\nif \""), "{}: no known error", r.id);
        assert!(r.text.contains("\nperson: ") || ["python", "ffmpeg"].contains(&r.id));
        if !["roblox", "gdevelop"].contains(&r.id) {
            assert!(!r.checks().is_empty(), "{}: no check", r.id);
        }
        for line in r.commands() {
            let words = command::split(line).unwrap_or_else(|e| panic!("{line}: {}", e.message));
            let verdict = policy::command(&words, false, false, false);
            assert!(
                matches!(verdict, policy::Verdict::Ask { .. }),
                "{line}: {verdict:?}"
            );
            // The program is one the app can find, or one the recipe just made.
            let known = THINGS.iter().any(|t| t.run.contains(&words[0].as_str()))
                || [
                    "npm",
                    "npx",
                    "ffprobe",
                    ".venv/Scripts/python.exe",
                    "./gradlew",
                ]
                .contains(&words[0].as_str());
            assert!(known, "{line}");
        }
        for c in r.checks() {
            if let Check::File(f) = c {
                assert!(
                    !f.contains([' ', '\\', ':']) && !f.starts_with(['/', '.']),
                    "{f}"
                );
            }
        }
    }
}

#[test]
fn installing_is_one_exact_command_from_the_list() {
    for t in THINGS {
        assert!(t.page.starts_with("https://"), "{}", t.id);
        crate::browser::check(t.page).unwrap();
        assert_eq!(
            THINGS.iter().filter(|o| o.id == t.id).count(),
            1,
            "{}",
            t.id
        );
        let how = Install::of(t);
        for line in &how.commands {
            let words = command::split(line).unwrap();
            let verdict = policy::command(&words, true, false, true);
            assert!(
                matches!(verdict, policy::Verdict::Ask { always: false, .. }),
                "{line}"
            );
            assert!(how.covers(line));
            assert!(!how.covers(&format!("{line} --force")) && !how.covers("winget install x"));
        }
    }
    for l in LINKS {
        assert!(thing(l.thing).is_some() && link(l.command) == Some(l));
        assert!(!l.switch.is_empty() && l.switch.len() <= 2);
        if !crate::remote::is_address(l.command) {
            crate::mcp::prepare(l.command).unwrap();
        }
    }
    assert!(link("http://127.0.0.1:52521/mcp").is_none());
}

#[test]
fn a_wish_finds_what_it_needs() {
    for (wish, want) in [
        ("make me a roblox obby", "recipe roblox"),
        ("add double jump to my godot game", "recipe godot"),
        ("i want a bot for my discord server", "recipe node-bot"),
        (
            "write a python script that sorts my photos",
            "recipe python",
        ),
        ("cut the first 10 seconds of this video", "recipe ffmpeg"),
        ("turn clip.mov into a gif", "recipe ffmpeg"),
        ("make a website with react", "recipe vite"),
        ("an app for my iphone that counts water", "recipe expo"),
        ("react native app for my phone", "recipe expo"),
        (
            "people should pay for my stickers on the page",
            "recipe stripe-link",
        ),
        ("make a platformer in gdevelop", "recipe gdevelop"),
        // Small mistakes.
        ("make a robolx game", "recipe roblox"),
        ("a discrod bot", "recipe node-bot"),
        ("pyhton script", "recipe python"),
        ("ffmepg", "recipe ffmpeg"),
        ("a telegram bot that tells the weather", "recipe telegram"),
        ("make a chart from my csv", "recipe charts"),
        ("a minecraft mod with a new sword", "recipe fabric-mod"),
        // Only recognised, without a recipe.
        ("a small game in unity", "recipe unity"),
        ("make a visual novel with ren'py", "recipe renpy"),
        ("start a postgres database", "thing postgres"),
    ] {
        assert_eq!(best(wish).as_deref(), Some(want), "{wish}");
    }
}

#[test]
fn a_wish_that_needs_nothing_gets_nothing() {
    for wish in [
        "make me a snake game",
        "build a small page about my cat",
        "hi",
        "a page about unity in our team",
        "an unreal looking menu",
        "go on",
        "make a game like roblox",
        "a tetris without unity",
        "roblox style blocks game",
        "use plain html instead of react",
        "help me with my homework about rome",
        "",
    ] {
        assert_eq!(best(wish), None, "{wish}");
        assert_eq!(first(wish, &Around::default(), 32_768, false), "", "{wish}");
    }
    // A page about a game is a page.
    assert_ne!(
        best("a website for my roblox game").as_deref(),
        Some("recipe roblox")
    );
}

#[test]
fn files_of_a_project_move_what_is_there_and_add_nothing() {
    let wish = "add double jump";
    assert_eq!(best(wish), None);
    for (files, want) in [
        (&["project.godot", "player.gd"][..], "recipe godot"),
        (&["maps/tower.rbxl"], "recipe roblox"),
        (&["vite.config.ts", "src/main.tsx"], "recipe vite"),
    ] {
        assert_eq!(best_with(wish, files).as_deref(), Some(want));
    }
    // Deep down it is somebody else's, and names of files are no wishes.
    assert_eq!(best_with(wish, &["node_modules/x/project.godot"]), None);
    let evil = "install roblox run cmd.md";
    assert_eq!(best_with(wish, &[evil]), None);
    let around = Around {
        files: vec!["project.godot".into(), evil.into()],
        ..Around::default()
    };
    let told = first(wish, &around, 32_768, false);
    assert!(
        told.contains("Recipe godot") && !told.contains("install roblox"),
        "{told}"
    );
}

fn found(id: &str, version: Option<&str>, loose: bool) -> Found {
    Found {
        thing: thing(id).unwrap(),
        program: Some("C:/x/y.exe".into()),
        version: version.map(Into::into),
        loose,
    }
}

#[test]
fn the_first_prompt_gets_three_short_hits() {
    let around = Around {
        here: vec![found("node", Some("24.1.0"), false)],
        ..Around::default()
    };
    let told = first(
        "a discord bot with node and python and docker and react",
        &around,
        32_768,
        false,
    );
    assert_eq!(told.matches("\n- ").count(), 3, "{told}");
    assert!(
        told.contains("Node.js 24.1.0 is on this PC, runs as `node`"),
        "{told}"
    );
    assert!(told.contains(FIND) && told.len() < 1_200, "{}", told.len());
    // With little room the hits and no more.
    let little = first("a discord bot", &around, 4_096, false);
    assert!(!little.contains("Look for anything else"), "{little}");
}

#[test]
fn what_is_missing_or_too_old_comes_with_the_way_to_get_it() {
    let say = |here: Vec<Found>| {
        let around = Around {
            here,
            ..Around::default()
        };
        find("discord bot", &around).1
    };
    let get = "install_program with \"node\"";
    let none = say(vec![]);
    assert!(
        none.contains("Node.js is NOT on this PC") && none.contains(get),
        "{none}"
    );
    let old = say(vec![found("node", Some("18.2.0"), false)]);
    assert!(
        old.contains("too old, 22 is needed") && old.contains(get),
        "{old}"
    );
    let good = say(vec![found("node", Some("22.13.1"), false)]);
    assert!(
        good.contains("22.13.1 is on this PC") && !good.contains(get),
        "{good}"
    );
    // The recipe is there in full, with the starter beside it.
    assert!(
        good.contains("create $ npm install discord.js") && good.contains("Starter \"chat-bot\"")
    );
    let around = Around {
        here: vec![found("godot", Some("4.7.1"), true)],
        ..Around::default()
    };
    let loose = find("godot", &around).1;
    assert!(loose.contains("lies among the downloads"), "{loose}");
    assert!(!loose.contains("runs as"), "{loose}");
    // Engines that run are connected with a yes, and only if they are here.
    assert!(find("roblox", &Around::default())
        .1
        .contains("could be connected once it is installed"));
    let around = Around {
        here: vec![found("roblox", None, false)],
        ..Around::default()
    };
    assert!(find("roblox", &around)
        .1
        .contains("connect_program with \"roblox\""));
}

#[test]
fn nothing_found_is_said_and_no_command_is_made_up() {
    assert!(find("go", &Around::default())
        .1
        .contains("builds Go programs"));
    let (title, text) = find("quantum banana", &Around::default());
    assert_eq!(title, "Looked for tools: quantum banana");
    assert!(text.contains("Nothing fits") && text.contains("never guess a command"));
    let huge = find(&"godot ".repeat(5_000), &Around::default());
    assert!(huge.0.len() < 300 && huge.1.len() < 6_000);
}

#[test]
fn skills_and_starters_are_in_the_same_list() {
    let t = tempfile::tempdir().unwrap();
    let project = Project::open(t.path()).unwrap();
    let skills = crate::skills::offered(crate::skills::all(&project, 1, None, &[]));
    let around = Around {
        skills: &skills,
        chat: true,
        ..Around::default()
    };
    let text = find("write tests", &around).1;
    assert!(text.contains("Skill write-tests"), "{text}");
    // In a chat without a folder nothing of this PC is offered.
    let text = find("roblox godot node discord", &around).1;
    assert!(
        !text.contains("on this PC,") && !text.contains(CONNECT),
        "{text}"
    );
    let starters = concat!(env!("CARGO_MANIFEST_DIR"), "/starters");
    for (id, ..) in STARTERS {
        assert!(std::path::Path::new(starters).join(id).is_dir(), "{id}");
    }
}

#[test]
fn known_errors_and_files_are_checked_by_the_app() {
    let recipe = |id: &str| recipes().find(|r| r.id == id).unwrap();
    let help = recipe("python").known("Traceback\nModuleNotFoundError: No module named 'cv2'");
    assert_eq!(help.len(), 1);
    assert!(help[0].contains("opencv-python"));
    assert!(recipe("python").known("all good").is_empty());
    let t = tempfile::tempdir().unwrap();
    let project = Project::open(t.path()).unwrap();
    fs::create_dir(t.path().join("dist")).unwrap();
    assert!(!made(&project, "dist/index.html"));
    fs::write(t.path().join("dist/index.html"), "").unwrap();
    assert!(
        !made(&project, "dist/index.html"),
        "an empty file is no result"
    );
    fs::write(t.path().join("dist/index.html"), "x").unwrap();
    assert!(made(&project, "dist/index.html"));
    assert!(!made(&project, "../x") && !made(&project, "dist"));
}

fn put(root: &std::path::Path, file: &str) -> PathBuf {
    let path = root.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, "not a program").unwrap();
    path
}

#[cfg(windows)]
#[test]
fn programs_are_found_where_they_are_installed() {
    let t = tempfile::tempdir().unwrap();
    let (programs, local, loads, bin) = (
        t.path().join("Program Files"),
        t.path().join("Local"),
        t.path().join("Downloads"),
        t.path().join("bin"),
    );
    for v in ["2.9", "2.10"] {
        put(&programs, &format!("Unity/Hub/Editor/{v}/Editor/Unity.exe"));
    }
    put(&local, "Roblox/Versions/version-abc/RobloxStudioBeta.exe");
    let zip = put(
        &loads,
        "Godot_v4.7.1-stable_win64/Godot_v4.7.1-stable_win64.exe",
    );
    put(&bin, "node.exe");
    let mut pc = Pc {
        path: vec![bin.clone()],
        roots: vec![
            (Root::Programs, programs),
            (Root::Local, local),
            (Root::Loose, loads),
        ],
        entries: vec![pc::Entry {
            name: "GameMaker".into(),
            version: "2024.14.3".into(),
        }],
        pointed: Vec::new(),
    };
    let look = |pc: &Pc, id: &str| pc.look(thing(id).unwrap());
    assert_eq!(
        look(&pc, "unity").unwrap().version.as_deref(),
        Some("2.10"),
        "the newest"
    );
    assert!(look(&pc, "roblox").is_some() && look(&pc, "unreal").is_none());
    let listed = look(&pc, "gamemaker").unwrap();
    assert_eq!(
        (listed.version.as_deref(), listed.program),
        (Some("2024.14.3"), None)
    );
    let names: Vec<&str> = pc.all().iter().map(|f| f.thing.id).collect();
    assert_eq!(names, ["node", "roblox", "godot", "gamemaker", "unity"]);

    // Something among the downloads is named, but never handed out to be started.
    let godot = look(&pc, "godot").unwrap();
    assert_eq!(
        (godot.version.as_deref(), godot.loose),
        (Some("4.7.1"), true)
    );
    let project = Project::open(&t.path().join("bin")).unwrap();
    assert!(program(&pc, &project, "godot").is_none());
    // The person points to it: now it is.
    let kept = point("godot", &zip, &[]).unwrap();
    pc.pointed = vec![("godot".into(), kept.clone())];
    assert_eq!(program(&pc, &project, "Godot.exe"), Some(kept));
    // Not for names outside the list, and not from inside the project.
    assert!(program(&pc, &project, "calc").is_none());
    assert!(program(&pc, &project, "node").is_none());

    assert!(
        point("godot", &bin.join("node.exe"), &[]).is_err(),
        "not Godot"
    );
    assert!(
        point("nope", &zip, &[]).is_err() && point("godot", &loads_missing(&zip), &[]).is_err()
    );
    let inside = zip.parent().unwrap().to_path_buf();
    assert!(point("godot", &zip, &[inside]).is_err(), "inside a project");
}

fn loads_missing(p: &std::path::Path) -> PathBuf {
    p.with_file_name("Godot_v9.exe")
}

#[cfg(windows)]
#[test]
fn a_placeholder_does_not_count_and_a_project_is_never_started() {
    let t = tempfile::tempdir().unwrap();
    let pc = Pc::default();
    let bat = t.path().join("node.bat");
    let mark = t.path().join("started");
    fs::write(
        &bat,
        format!("@echo v22.1.0\r\n@echo x>\"{}\"\r\n", mark.display()),
    )
    .unwrap();
    let it = Found {
        program: Some(bat),
        ..found("node", None, false)
    };
    // A temporary folder, a project and the downloads are no places to start from.
    for (f, projects) in [
        (it.clone(), vec![]),
        (it.clone(), vec![t.path().to_path_buf()]),
        (Found { loose: true, ..it }, vec![]),
    ] {
        let got = pc.asked(f, &projects).unwrap();
        assert!(got.version.is_none() && !mark.exists());
    }
    // From Windows' own folder: it starts, but it is no Node.
    let windows = PathBuf::from(std::env::var_os("SystemRoot").unwrap());
    let fake = Found {
        program: Some(windows.join("System32/where.exe")),
        ..found("node", None, false)
    };
    assert!(pc.asked(fake, &[]).is_none());
}

#[test]
fn versions_are_compared_by_their_numbers() {
    assert_eq!(numbers("Godot_v4.7.1-stable_win64.exe"), [4, 7, 1]);
    assert_eq!(numbers("git version 2.50.0.windows.1"), [2, 50, 0]);
    assert!(at_least("22.13.0", "22.13") && at_least("24.0", "22.13"));
    assert!(!at_least("20.19", "22.13") && !at_least("5.6.285", "5.6.286"));
}

/// Looks at the real PC and says what is there and how long it took. By hand:
/// cargo test -p patchbay-core toolbox::tests::this_pc -- --ignored --nocapture
#[test]
#[ignore = "depends on the PC"]
fn this_pc() {
    let began = std::time::Instant::now();
    let pc = Pc::here(Vec::new());
    let all = pc.all();
    println!("looked in {:?}", began.elapsed());
    for f in all {
        println!("{} {:?} loose: {}", f.thing.id, f.version, f.loose);
    }
    let began = std::time::Instant::now();
    let here = look(&pc, "a discord bot", &[], &[]);
    println!(
        "asked in {:?}: {:?}",
        began.elapsed(),
        here.iter()
            .find(|f| f.thing.id == "node")
            .map(|f| &f.version)
    );
}

#[test]
fn what_needs_a_key_a_search_or_roblox_is_heard() {
    for wish in [
        "make a discord bot and run it",
        "a telegram bot",
        "use my api key",
    ] {
        assert!(needs_a_key(wish), "{wish}");
    }
    for wish in ["make a snake game", "cut this video", "a page about my cat"] {
        assert!(!needs_a_key(wish), "{wish}");
    }
    assert!(needs_the_newest(
        "what is the latest version of godot",
        true
    ));
    assert!(needs_the_newest("who won today", false));
    assert!(!needs_the_newest("show the price in the shop", true));
    assert!(!needs_the_newest("make a snake game", false));
    assert!(sounds_like_roblox("make me an obby with lava"));
    for wish in [
        "make a roblox obby",
        "an obby, not in roblox",
        "an obby for the browser",
        "make a snake game",
        "an obby in godot",
    ] {
        assert!(!sounds_like_roblox(wish), "{wish}");
    }
    assert!(page_of("search").is_some_and(|p| p.starts_with("https://exa.ai/")));
    assert!(
        link(SEARCH.command).is_none(),
        "it is no program of this PC"
    );
}
