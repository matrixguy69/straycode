import { expect, test } from "vitest";
import type { Run, Step, StepBody } from "./api";
import { facts, ideas, takeApart, versions } from "./finish";

let id = 0;
const step = (body: StepBody, run = 1): Step => ({ id: ++id, run, turn: 1, created: 0, body });
const user = (text: string, run = 1) => step({ kind: "user", text }, run);
const say = (text: string) => step({ kind: "say", text, cut: false });
const tool = (name: string, run = 1, picture?: string) =>
  step(
    {
      kind: "tool",
      call: { name, args: {} },
      state: "done",
      title: "",
      result: "",
      looked: picture
        ? {
            page: "",
            title: "",
            errors: [],
            buttons: 0,
            dead: [],
            phone: true,
            blank: false,
            picture,
          }
        : undefined,
    },
    run,
  );
const run = (id: number, mode: Run["mode"] = "edits") => ({ id, mode }) as Run;

test("the work folds, what was said does not", () => {
  const steps = [
    user("a game"),
    say("I look."),
    tool("read_file"),
    user("how long"),
    say("Ready."),
  ];
  const parts = takeApart(run(1), steps);
  expect(parts?.head).toEqual([steps[0]]);
  expect(parts?.work).toEqual([steps[1], steps[2], steps[3]]);
  expect(parts?.end).toBe(steps[4]);
  // Words before the last step are no answer.
  expect(takeApart(run(1), [user("a"), say("Now I start"), tool("x")])?.end).toBeNull();
  // Unless it was done: then the app only had a look at the result.
  const done = { ...run(1), state: "done" } as Run;
  const looked = [user("a"), tool("x"), say("Ready."), tool("look_at_page")];
  expect(takeApart(done, looked)?.end).toBe(looked[2]);
  // A conversation has nothing to fold.
  const talk = [user("hi"), step({ kind: "thought", text: "", ms: 1 }), say("Hi!")];
  expect(takeApart(run(1), talk)).toBeNull();
});

test("a plan that was asked for stays in sight", () => {
  const plan = step({ kind: "plan", steps: ["a"], done: 0 });
  const steps = [user("plan it"), tool("read_file"), plan, say("That is it.")];
  expect(takeApart(run(1, "plan"), steps)?.head).toContain(plan);
  expect(takeApart(run(1), steps)?.work).toContain(plan);
});

test("ideas come out of the text only at its end", () => {
  expect(ideas("Done.\n\nNext: Add sound\n- **Next:** Add levels\n")).toEqual({
    text: "Done.",
    next: ["Add sound", "Add levels"],
  });
  expect(ideas("Next: this stays\n\nbecause more follows")).toEqual({
    text: "Next: this stays\n\nbecause more follows",
    next: [],
  });
  expect(ideas("Next: a\nNext: b\nNext: c\nNext: d").next).toHaveLength(3);
});

test("an idea is something for the thing itself", () => {
  // Written by a real free model: whoever reads it plays inside this app.
  const said =
    "Done.\nNext: Open `index.html` in a browser to play it and confirm rocks fall.\nNext: add lives so hitting yourself costs a life.";
  expect(ideas(said).next).toEqual(["Add lives so hitting yourself costs a life"]);
});

test("only what was seen is called fine", () => {
  const seen = {
    page: "",
    title: "",
    errors: [],
    buttons: 2,
    dead: ["Buy"],
    phone: true,
    blank: false,
  };
  expect(facts(seen).map((f) => [f.ok, f.text])).toEqual([
    [true, "Opens without errors"],
    [false, '"Buy" does nothing yet'],
    [true, "Fits on a phone"],
  ]);
  expect(facts({ ...seen, buttons: 0, dead: [] }).map((f) => f.text)).not.toContain(
    "All 0 buttons do something",
  );
});

test("versions follow what is undone", () => {
  const steps = [
    user("one", 1),
    tool("w", 1, "1.jpg"),
    user("talk", 2),
    user("two", 3),
    tool("w", 3),
  ];
  const runs = [run(1), run(2), run(3)];
  expect(versions(runs, steps, [1, 3], [])).toEqual({
    all: [
      { run: 0, name: "Before", picture: null },
      { run: 1, name: "one", picture: "1.jpg" },
      { run: 3, name: "two", picture: null },
    ],
    now: 3,
  });
  expect(versions(runs, steps, [1], [3]).now).toBe(1);
  expect(versions(runs, steps, [], [1, 3]).now).toBe(0);
  expect(versions(runs, steps, [], []).all).toEqual([]);
});
