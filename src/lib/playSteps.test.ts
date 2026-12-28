import { expect, test } from "vitest";
import type { FileDiff, Live, Run, Step, StepBody, ToolBody } from "./api";
import type { Version } from "./finish";
import {
  brokenIn,
  finishesFirst,
  firstRun,
  laid,
  making,
  patience,
  plainAnswer,
  plainFacts,
  plainStep,
  plainSteps,
  plainTrouble,
  quietFiles,
  shortAnswer,
  thingOf,
  workedBefore,
  worthShowing,
} from "./playSteps";

const file = (path: string, does: FileDiff["does"] = "create"): FileDiff => ({
  path,
  does,
  diff: { added: 1, removed: 0, hunks: [], cut: false },
});
const tool = (more: Partial<ToolBody>): ToolBody => ({
  kind: "tool",
  call: { name: "write_file", args: {} },
  state: "done",
  title: "",
  result: "",
  ...more,
});
const looked = (errors: string[] = []) =>
  tool({
    looked: {
      page: "index.html",
      title: "Snake",
      errors,
      buttons: 0,
      dead: [],
      phone: true,
      blank: false,
    },
  });
let id = 0;
const step = (run: number, body: StepBody): Step => ({ id: ++id, run, turn: 0, created: 0, body });
const run = (n: number, more: Partial<Run> = {}): Run => ({
  id: n,
  task: 1,
  state: "done",
  model: "m",
  mode: "edits",
  context: 1,
  started: 0,
  ended: 1,
  note: null,
  check: { result: "nothing_changed" },
  tokens_read: null,
  tokens_written: null,
  write_ms: null,
  filled: null,
  ...more,
});
const live = (phase: Live["phase"]): Live => ({
  phase,
  since: 0,
  thinking: "",
  text: "",
  output: "",
  waits_until: null,
  wait_reason: null,
});
const words = /index|\.js|\.css|\.html|model|token|agent|folder|project/i;

test("only what really happened gets a tick", () => {
  expect(making([], live("thinking"), true, "game")).toEqual([
    { id: "other", text: "Thinking it through", done: false },
  ]);
  const some = [
    step(1, { kind: "thought", text: "", ms: 5 }),
    step(1, tool({ files: [file("index.html")] })),
    step(1, tool({ files: [file("game.js")] })),
    step(1, tool({ files: [file("game.js", "edit")] })),
    step(1, tool({ state: "failed", files: [file("style.css")] })),
  ];
  expect(making(some, live("writing"), true, "game").map((m) => [m.text, m.done])).toEqual([
    ["Thought it through", true],
    ["Built the page", true],
    ["Wrote the game", true],
    ["Writing the next part", false],
  ]);
  // Over: nothing is under way any more.
  expect(making(some, null, false, "game").every((m) => m.done)).toBe(true);
});

test("a step under way is named by what it is", () => {
  const some = [step(1, tool({ state: "running", files: [file("style.css")] }))];
  expect(making(some, live("acting"), true, "game").at(-1)?.text).toBe("Making it pretty");
});

test("the floor grows with the work and never beyond its end", () => {
  const done = (ids: string[]) => ids.map((i) => ({ id: i, text: "", done: true }) as never);
  expect(laid([])).toBe(0);
  expect(laid(done(["page"]))).toBeLessThan(laid(done(["page", "game"])));
  expect(laid(done(["think", "page", "game", "looks", "knobs", "try"]))).toBe(1);
});

test("steps are told without names of files", () => {
  const some = [
    step(1, tool({ call: { name: "read_file", args: { path: "index.html" } } })),
    step(1, tool({ call: { name: "list_files", args: {} } })),
    step(1, tool({ files: [file("src/game.js", "edit")] })),
    step(1, looked(["game.js:3 x is not defined"])),
  ];
  const all = plainSteps(some, "game").map((p) => p.text);
  expect(all).toEqual([
    "Looked at what is there",
    "Changed the game",
    "Tried it out and found something to repair",
  ]);
  for (const t of all) expect(t).not.toMatch(words);
});

test("what leaves the made thing keeps its exact words", () => {
  const ran = plainStep(tool({ call: { name: "run_command", args: {} }, command: "npm i left" }));
  expect(ran?.exact).toBe("npm i left");
  const web = plainStep(tool({ call: { name: "read_web_page", args: { url: "https://a.b" } } }));
  expect(web?.exact).toBe("https://a.b");
  const outside = plainStep(
    tool({ call: { name: "c_1_x", args: { q: 1 } }, title: "Notes / add" }),
  );
  expect(outside?.exact).toContain('"q": 1');
});

test("an answer without code and names of files", () => {
  const said = plainAnswer(
    "The `index.html` file now loads `game.js`.\n\n```js\nlet a = 1;\n```\n\nUse `speed` to go faster.\n\nNext: Add levels",
  );
  expect(said).toBe("The page now loads the inner workings.\n\nUse speed to go faster.");
  expect(plainAnswer("I changed style.css and your knobs.js.")).toBe(
    "I changed the looks and the controls.",
  );
  expect(plainAnswer("It costs 3.50 and starts at 9.")).toBe("It costs 3.50 and starts at 9.");
});

test("a short answer ends with a sentence", () => {
  const long = `Your snake is a cat now. ${"It eats fish and grows. ".repeat(20)}`;
  const short = shortAnswer(long, 100);
  expect(short.length).toBeLessThanOrEqual(100);
  expect(short).toMatch(/\.$/);
  expect(shortAnswer("# Done\n- one\n- two\n\nPlay it.")).toBe("Done Play it.");
});

test("a glance leaves out sentences about files", () => {
  expect(shortAnswer("It is a cat now. I wrote `index.html` and game.js. Have fun!")).toBe(
    "It is a cat now. Have fun!",
  );
  expect(shortAnswer("I changed style.css.")).toBe("I changed the looks.");
});

test("the first version is the run that made a page", () => {
  const steps = [
    step(1, { kind: "say", text: "Let's go", cut: false }),
    step(2, tool({ files: [file("index.html")] })),
    step(3, tool({ files: [file("index.html", "edit")] })),
  ];
  expect(firstRun([run(1), run(2), run(3)], steps)).toBe(2);
  const all = [run(1), run(2, { state: "stuck" }), run(3), run(4)];
  const more = [...steps, step(4, tool({ files: [file("index.html", "edit")] }))];
  expect(all.map((r) => finishesFirst(all, more, r))).toEqual([false, false, true, false]);
  // A starter had its page before.
  const starter = [step(4, tool({ files: [file("index.html", "edit")] }))];
  expect(firstRun([run(4)], starter)).toBeNull();
});

test("goes back to what opened without errors", () => {
  const v = (n: number): Version => ({ run: n, name: "", picture: null });
  const all = [v(0), v(1), v(2), v(3)];
  expect(workedBefore(all, [step(1, looked()), step(2, looked(["x"]))], 3)).toBe(1);
  expect(workedBefore(all, [], 3)).toBe(2);
  expect(workedBefore([v(1)], [], 1)).toBeNull();
  expect(workedBefore(all, [], 9)).toBeNull();
  expect(worthShowing(all, 1).map((x) => x.run)).toEqual([1, 2, 3]);
  expect(worthShowing(all, null)).toHaveLength(4);
});

test("trouble in plain words", () => {
  const say = (state: Run["state"], note: string | null) => plainTrouble({ state, note });
  expect(say("stuck", "The score never went up, and two repairs did not help.").text).toBe(
    "The score never went up, and two repairs did not help.",
  );
  expect(say("stuck", "I tried twice, but it still doesn't work. You can go back").title).toBe(
    "The cat could not repair it",
  );
  expect(say("stuck", "It gave up after 4 steps in a row, or use another model.").text).toMatch(
    /tried a few times/,
  );
  expect(
    say("failed", "X says your free amount is used up. It is renewed in about 5 hours. Pick").text,
  ).toContain("in about 5 hours");
  for (const note of ["X doesn't accept the key.", "Close other programs, memory", "odd", null])
    expect(Object.values(say("failed", note)).join(" ")).not.toMatch(words);
});

test("waiting is told honestly", () => {
  expect(patience(3_000)).toBeNull();
  expect(patience(6_000)).toBe("This often takes a few minutes.");
  expect(patience(6_000, false)).toBeNull();
  expect(patience(31_000, false)).toMatch(/not done yet/);
  expect(patience(121_000)).toMatch(/takes long/);
});

test("what is broken is said without names of files", () => {
  const bad = step(4, looked(["game.js:3 boom is not defined."]));
  expect(brokenIn([bad], 4)).toEqual({ badly: true, what: "boom is not defined" });
  // Another run, or a later look that found nothing.
  expect(brokenIn([bad], 5)).toBeNull();
  expect(brokenIn([bad, step(4, looked())], 4)).toBeNull();
  const seen = looked().looked;
  if (!seen) throw new Error();
  const dead = step(4, tool({ looked: { ...seen, dead: ["Shop"] } }));
  expect(brokenIn([dead], 4)).toEqual({ badly: false, what: '"Shop" does nothing' });
  // Too wide for a phone is no breakage.
  expect(brokenIn([step(4, tool({ looked: { ...seen, phone: false } }))], 4)).toBeNull();
});

test("what works is said in a few words", () => {
  const seen = looked().looked;
  if (!seen) throw new Error();
  const say = (buttons: number) => plainFacts({ ...seen, buttons }).map((f) => f.text)[1];
  expect([1, 2, 5].map(say)).toEqual([
    "The button works",
    "Both buttons work",
    "All 5 buttons work",
  ]);
});

test("what it is called", () => {
  expect(thingOf("a snake with a hat")).toBe("game");
  expect(thingOf("flappy bird but with a ghost")).toBe("game");
  expect(shortAnswer("Done. Reaching the goal wins the game.")).toBe(
    "Reaching the goal wins the game.",
  );
  expect(shortAnswer("Done.")).toBe("Done.");
  expect(thingOf("a page about my dog")).toBe("page");
  expect(thingOf("something nice", null)).toBe("thing");
  expect(thingOf(null, "Pet cat")).toBe("game");
});

test("a game on a base is ready only when the game itself is written", () => {
  const knobs = step(1, tool({ files: [file("knobs.js")] }));
  const game = step(2, tool({ files: [file("game.js")] }));
  expect(firstRun([run(1)], [knobs])).toBeNull();
  expect(finishesFirst([run(1)], [knobs], run(1))).toBe(false);
  expect(firstRun([run(1), run(2)], [knobs, game])).toBe(2);
  expect(finishesFirst([run(1), run(2)], [knobs, game], run(2))).toBe(true);
});

test("the files of the base say nothing to a beginner until the model writes them", () => {
  const left = tool({ title: "Kept index.html as it is" });
  expect(plainStep(left)).toBeNull();
  const steps = [step(1, tool({ files: [file("style.css", "edit")] }))];
  expect(quietFiles(["kit.js", "style.css", "game.js"], steps)).toEqual(["style.css", "game.js"]);
});

test("what playing showed is said only when there is something to say", () => {
  const seen = looked().looked;
  if (!seen) return;
  const before = plainFacts(seen).length;
  const after = plainFacts({ ...seen, empty: true, still: true, controls: ["Speed"] });
  expect(after.slice(before).map((f) => f.text)).toEqual([
    "Speed is also a control inside the page",
    "The game shows only one colour",
  ]);
});
