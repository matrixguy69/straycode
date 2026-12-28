//! Measures the parts of the core that could get slow. Uses temporary folders.
//!
//!     cargo run --release -p patchbay-core --example speed

use patchbay_core::{
    agent::{
        changes::{self, FileChange},
        context::{self, Pressure},
        options::Closed,
        policy::Mode,
        provider::ToolCall,
        record::{Body, ToolState, ToolStep},
        tools,
    },
    overview,
    store::TaskInput,
    Project, Store,
};
use std::{fs, time::Instant};

fn time<T>(name: &str, times: u32, mut work: impl FnMut() -> T) -> T {
    let mut worst = 0.0_f64;
    let mut sum = 0.0;
    let mut last = None;
    for _ in 0..times {
        let start = Instant::now();
        last = Some(work());
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        worst = worst.max(ms);
        sum += ms;
    }
    println!(
        "{name:<58} {:>9.2} ms, worst {worst:>9.2}",
        sum / f64::from(times)
    );
    last.unwrap()
}

fn read(i: usize) -> Body {
    let path = format!("src/folder{}/file{i}.ts", i % 100);
    Body::Tool(Box::new(ToolStep {
        call: ToolCall {
            name: "read_file".into(),
            args: serde_json::json!({ "path": path }),
        },
        state: ToolState::Done,
        title: format!("Read {path}"),
        result: "const value = compute(1, 2, 3);\n".repeat(60),
        question: None,
        decision: None,
        files: vec![],
        command: None,
        outcome: None,
        left_out: 0,
        touched: vec![],
        helper: None,
        card: None,
        pictures: Vec::new(),
        looked: None,
    }))
}

fn main() {
    let t = tempfile::tempdir().unwrap();
    let root = t.path().join("big");
    let text = "export const value = compute(1, 2, 3); // a line of code\n".repeat(40);
    for i in 0..20_000 {
        let dir = root.join(format!("src/folder{}", i % 100));
        if i < 100 {
            fs::create_dir_all(&dir).unwrap();
        }
        fs::write(dir.join(format!("file{i}.ts")), &text).unwrap();
    }
    let project = Project::open(&root).unwrap();
    let closed = Closed::new(&["private/".into()]);

    println!("Project with 20,000 files of {} bytes", text.len());
    time("list the whole project", 3, || {
        tools::list(&project, "", &closed).unwrap()
    });
    time("find a file by name", 3, || {
        tools::find(&project, "file19999", &closed).unwrap()
    });
    time("search text in all files, found nowhere", 3, || {
        tools::search(&project, "does not exist", "", &closed).unwrap()
    });
    time("facts for the window", 3, || overview::overview(&project));
    time("first look at the project for the model", 3, || {
        let task = "Fix the parser so the config loader stops failing";
        context::system(&project, &context::Wishes::default(), &closed, task)
    });
    // Different lines on purpose: the virus scanner of Windows can hang for
    // minutes on a large file that repeats a single line.
    let big: String = (0..90_000)
        .map(|i| format!("const a{i} = {};\n", i * 7))
        .collect();
    fs::write(root.join("big.ts"), &big).unwrap();
    println!("\nFile of {:.1} MB", big.len() as f64 / 1_048_576.0);
    time("read its first part", 5, || {
        tools::read(&project, "big.ts", 1).unwrap()
    });

    let store = Store::open(&t.path().join("app.db")).unwrap();
    let id = store.touch_project(&root).unwrap();
    let input = TaskInput {
        request: "x".into(),
        ..TaskInput::default()
    };
    let task = store.save_task(id, None, &input).unwrap().id;
    let run = store.start_run(task, "m", Mode::Ask, 16_384).unwrap().id;
    println!("\nOne change to a file of 2 KB, with its copy for undo");
    let mut before = text.clone().into_bytes();
    let mut n = 0;
    time("write it", 50, || {
        n += 1;
        let after = format!("{text}// {n}\n").into_bytes();
        let change = FileChange {
            path: "src/folder1/file1.ts".into(),
            before: Some(std::mem::replace(&mut before, after.clone())),
            after: Some(after),
        };
        changes::apply(&store, &project, run, &[change]).unwrap();
    });
    time("undo all 50", 1, || {
        changes::undo(&store, &project, run, None).unwrap()
    });

    println!("\nTask with 5,000 saved steps");
    for i in 0..5_000 {
        store.add_step(run, i as i64 / 2 + 1, read(i)).unwrap();
    }
    time("load them", 3, || store.steps(task).unwrap());
    let mut steps = store.steps(task).unwrap();
    time("build the question", 3, || context::messages("s", &steps));
    let specs = tools::specs();
    for _ in 0..3 {
        let room = time("make room", 1, || {
            context::room("s", &steps, &specs, 16_384, 1.0, Pressure::None)
        });
        let context::Room::Shorten(body) = room else {
            break;
        };
        steps.push(store.add_step(run, 2_501, body).unwrap());
    }
    let left = context::estimate(&context::messages("s", &steps), &specs, 1.0);
    println!("what is sent then: about {left} tokens");
    time("list all tasks of the project", 20, || {
        store.tasks(id).unwrap()
    });
}
