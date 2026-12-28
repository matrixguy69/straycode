import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { DiffLine, Run, Step, StepBody, ToolBody } from "./api";
import { versions } from "./finish";
import type { Choice, Knob } from "./playKnobs";
import {
  alone,
  chaptersOf,
  columnsOf,
  fitting,
  freshKnobs,
  inRows,
  pastOf,
  roomFor,
  seenIn,
  standsAt,
  surprise,
  takenBack,
} from "./story";
import { DRAWN, drawingsOf } from "./storyArt";

let id = 0;
const step = (run: number, body: StepBody): Step => ({ id: ++id, run, turn: 0, created: 0, body });
const user = (run: number, text: string) => step(run, { kind: "user", text });
const tool = (more: Partial<ToolBody>): ToolBody => ({
  kind: "tool",
  call: { name: "edit_file", args: {} },
  state: "done",
  title: "",
  result: "",
  ...more,
});
const wrote = (path: string, lines: DiffLine[] = [], cut = false) =>
  tool({ files: [{ path, does: "edit", diff: { added: 1, removed: 0, cut, hunks: [lines] } }] });
const saw = (picture: string) =>
  tool({
    looked: {
      page: "index.html",
      title: "",
      errors: [],
      buttons: 0,
      dead: [],
      phone: true,
      blank: false,
      picture,
    },
  });
const run = (n: number, state: Run["state"] = "done") => ({ id: n, task: 1, state }) as Run;

const range = (id: string, name = id, value = 4, min = 1): Knob => ({
  id,
  name,
  kind: "range",
  min,
  max: 10,
  step: 1,
  value,
});
const hero: Choice = {
  id: "hero",
  name: "Who you are",
  kind: "choice",
  options: [
    ["snake", "Snake"],
    ["cat", "Long cat"],
  ],
  value: "snake",
};
const walls: Knob = { id: "walls", name: "Hard walls", kind: "switch", value: true };
const ink: Knob = { id: "ink", name: "Colour", kind: "colour", value: "#63c176" };

const told = () => {
  const steps = [
    user(1, "Golden apples"),
    step(1, wrote("snake.js")),
    step(1, saw("one.jpg")),
    user(2, "Which keys?"),
    step(2, { kind: "say", text: "The arrows.", cut: false }),
    user(3, "Add a shop\n\nPointed at in index.html: a button"),
    step(3, wrote("shop.js")),
    step(4, wrote("shop.js")),
    step(4, saw("four.jpg")),
  ];
  return { steps, runs: [run(1), run(2), run(3, "stopped"), run(4)] };
};

test("every wish is a chapter, and a run that only went on belongs to the one before", () => {
  const { steps, runs } = told();
  const v = versions(runs, steps, [1, 3, 4], []);
  const all = chaptersOf(runs, steps, v.all, "Golden apples");
  expect(all.map((c) => [c.run?.id, c.wishes, c.version?.run, c.before])).toEqual([
    [1, ["Golden apples"], 1, 0],
    [2, ["Which keys?"], undefined, null],
    [4, ["Add a shop"], 4, 1],
  ]);
  expect(pastOf(all, v.all, v.now, "How it came")).toEqual([
    { run: 0, name: "How it came", picture: null, is: "earlier" },
    { run: 1, name: "Golden apples", picture: "one.jpg", is: "earlier" },
  ]);
  expect(takenBack(all[2]!, v.all, v.now)).toBe(false);
});

test("what was taken back stays in the story and can come again", () => {
  const { steps, runs } = told();
  const v = versions(runs, steps, [1], [3, 4]);
  const all = chaptersOf(runs, steps, v.all, "");
  expect(takenBack(all[2]!, v.all, v.now)).toBe(true);
  expect(pastOf(all, v.all, v.now, "").map((p) => p.is)).toEqual(["earlier", "now"]);
  const none = versions(runs, steps, [], [1, 3, 4]);
  expect(pastOf(all, none.all, none.now, "").map((p) => p.is)).toEqual(["now", "later"]);
});

test("a task that was never started has its wish and nothing else", () => {
  expect(chaptersOf([], [], [], "A cat game")).toEqual([
    { run: undefined, wishes: ["A cat game"], steps: [], version: null, before: null },
  ]);
});

test("a picture counts only when nothing was changed after it", () => {
  const seen = step(1, saw("a.jpg"));
  expect(seenIn([step(1, wrote("a.js")), seen])?.picture).toBe("a.jpg");
  expect(seenIn([seen, step(1, wrote("a.js"))])).toBeNull();
  expect(seenIn([])).toBeNull();
});

test("new controls are those that were not there before", () => {
  const knobs = [range("speed"), walls, ink];
  const line = (sign: "+" | "-", id: string): DiffLine => [sign, 1, `  "${id}": { "name": "x" },`];
  const fresh = (...all: DiffLine[][]) =>
    freshKnobs(
      all.map((lines) => step(1, wrote("knobs.js", lines))),
      knobs,
    );
  expect(fresh([line("+", "walls"), line("+", "gone")])).toEqual(["walls"]);
  // Changed, not new; and taken out and put back.
  expect(fresh([line("-", "speed"), line("+", "speed")])).toEqual([]);
  expect(fresh([line("-", "speed")], [line("+", "speed")])).toEqual([]);
  // Added, then changed once more.
  expect(fresh([line("+", "ink")], [line("-", "ink"), line("+", "ink")])).toEqual(["ink"]);
  expect(freshKnobs([step(1, wrote("knobs.js", [line("+", "ink")], true))], knobs)).toEqual([]);
  expect(freshKnobs([step(1, wrote("other.js", [line("+", "ink")]))], knobs)).toEqual([]);
});

test("the controls in one line", () => {
  expect(standsAt([range("speed", "Speed"), hero, walls, ink])).toBe("Speed 4, Snake and two more");
  expect(standsAt([walls])).toBe("Hard walls");
  expect(standsAt([walls, ink])).toBe("Hard walls and Colour");
  expect(standsAt([])).toBe("");
});

test("sliders stand two by two, everything else keeps its order", () => {
  const all = [range("a"), hero, range("b"), walls, range("c")];
  const ids = (pairs: boolean) => inRows(all, pairs).map((r) => r.map((k) => k.id).join("+"));
  expect(ids(true)).toEqual(["a+b", "hero", "walls", "c"]);
  expect(ids(false)).toEqual(["a", "hero", "b", "walls", "c"]);
});

test("as many controls as fit, and never fewer than two", () => {
  expect(fitting([50, 50, 50, 50], 10, 175)).toBe(3);
  expect(fitting([50, 50, 50], 10, 0)).toBe(2);
  expect(fitting([50], 10, 0)).toBe(1);
  expect(fitting([], 10, 100)).toBe(0);
});

test("long words get fewer columns", () => {
  const of = (...names: string[]): Choice => ({ ...hero, options: names.map((n) => [n, n]) });
  expect(columnsOf(of("Few", "Normal", "Many"), false)).toEqual({ columns: 3, bar: true });
  expect(columnsOf(of("See a flag, find its name", "b"), false)).toEqual({
    columns: 2,
    bar: false,
  });
  expect(columnsOf(of("Ginger", "Night", "Grey", "Cream"), true).columns).toBe(4);
  expect(columnsOf(of("Clear night", "Rain", "Snow", "Fog"), true).columns).toBe(2);
});

test("a surprise changes every look to another one, and nothing that is hard", () => {
  for (const chance of [0, 0.5, 0.999]) {
    const all = surprise([range("speed"), hero, walls, ink], () => chance);
    expect(all.map((s) => s.id)).toEqual(["hero", "ink"]);
    expect(all[0]?.value).toBe("cat");
    expect(all[1]?.value).not.toBe("#63c176");
  }
  expect(surprise([{ ...hero, options: [["snake", "Snake"]] }])).toEqual([]);
});

test("the game stands alone only while somebody plays", () => {
  const s = { thing: "game", told: "playing", inside: true, byHand: false } as const;
  expect(alone(s)).toBe(true);
  expect(alone({ ...s, told: "over" })).toBe(false);
  expect(alone({ ...s, inside: false })).toBe(false);
  expect(alone({ ...s, thing: "page", byHand: true })).toBe(false);
  // A game that says nothing: only whoever went in by hand plays.
  expect(alone({ ...s, told: null })).toBe(false);
  expect(alone({ ...s, told: null, byHand: true })).toBe(true);
});

test("the column finds its place in every window", () => {
  expect(roomFor(1920, 1156)).toMatchObject({ column: "beside", rail: 440, roomy: true });
  expect(roomFor(1000, 656)).toMatchObject({ column: "beside", rail: 344, roomy: false });
  expect(roomFor(720, 436).column).toBe("drawer");
  expect(roomFor(720, 956).column).toBe("below");
  // Half of it is a whole number, or the game would be blurred in the middle.
  for (let h = 700; h < 1400; h += 7) expect(roomFor(720, h).rail % 2).toBe(0);
});

test("a starter's choices have a drawing for every option", () => {
  for (const [starter, id] of DRAWN) {
    const file = readFileSync(`crates/core/starters/${starter}/knobs.js`, "utf8");
    const win: { KNOBS?: Record<string, Omit<Choice, "id">> } = {};
    new Function("window", file)(win);
    const knob = win.KNOBS?.[id];
    expect(knob, `${starter} ${id}`).toBeTruthy();
    expect(drawingsOf(starter, { ...knob, id } as Choice), `${starter} ${id}`).not.toBeNull();
  }
  // One more that nobody drew, or a game of one's own: words alone.
  const more: Choice = { ...hero, options: [...hero.options, ["ufo", "Ufo"]] };
  expect(drawingsOf("snake", more)).toBeNull();
  expect(drawingsOf(undefined, hero)).toBeNull();
});
