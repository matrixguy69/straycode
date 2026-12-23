import { writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { lay } from "../components/Poster";
import type { StepBody } from "./api";
import { BODY, CAT, FACE, INK, inked, paths, sharp } from "./brand";
import {
  EDGE,
  frames,
  HEIGHT,
  isThanks,
  type Look,
  lookAt,
  type Mood,
  moodOf,
  rowsOf,
  SPECIES,
  type Species,
  WIDTH,
  wants,
} from "./pets";

const moods: Mood[] = [
  "idle",
  "sleeping",
  "thinking",
  "working",
  "waiting",
  "wave",
  "celebrate",
  "pounce",
  "walk",
  "failed",
];

test("every pet has at least six pictures for every mood, inside its canvas", () => {
  const all: Record<string, unknown> = {};
  for (const kind of Object.keys(SPECIES) as Species[]) {
    const rows = rowsOf(SPECIES[kind]);
    expect(rows.length).toBeLessThanOrEqual(17);
    for (const row of rows) expect(row).toHaveLength(16);
    for (const mood of moods) {
      const six = frames(kind, mood);
      expect(six.length).toBeGreaterThanOrEqual(6);
      for (const f of six)
        for (const p of f) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThan(WIDTH);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeLessThan(HEIGHT);
        }
      all[`${kind}-${mood}`] = six;
    }
  }
  // For looking at them: PET_DUMP=file npx vitest run src/lib/pets.test.ts
  if (process.env.PET_DUMP) writeFileSync(process.env.PET_DUMP, JSON.stringify(all));
});

test("the pet's mood follows the agent, the most pressing first", () => {
  expect(moodOf({ state: "working", phase: "writing", since: 0 })).toBe("working");
  expect(moodOf({ state: "working", phase: "thinking", since: 0 })).toBe("thinking");
  expect(moodOf({ state: "waiting", since: 0 })).toBe("waiting");
  expect(moodOf({ state: "done", since: 1000 })).toBe("wave");
  expect(moodOf({ state: "done", since: 1000, planDone: true })).toBe("celebrate");
  expect(moodOf({ state: "done", since: 1000, planDone: true, passed: true })).toBe("pounce");
  expect(moodOf({ state: "done", since: 60_000 })).toBe("idle");
  expect(moodOf({ state: "failed", since: 0 })).toBe("failed");
  expect(moodOf({ state: null, since: 3600_000 })).toBe("sleeping");
  expect(moodOf({ state: "working", since: 0, cheer: true })).toBe("wave");
});

test("nothing is done while a question, an offer or a plan waits", () => {
  const run = (mode: "auto" | "plan", state: "done" | "working" = "done") => ({
    id: 7,
    mode,
    state,
  });
  const step = (body: StepBody, of = 7) => ({ run: of, body });
  const say = (text: string) => step({ kind: "say", text, cut: false });
  const offer = step({ kind: "offer", name: "Frogs" });
  const mood = (left: ReturnType<typeof wants>, since = 1000) =>
    moodOf({ state: "done", since, planDone: true, passed: true, wants: left });

  expect(wants(run("auto"), [say("It is ready."), offer])).toBe("choice");
  // The offer was taken: the conversation is in a project now.
  expect(wants(run("auto"), [say("It is ready."), offer], false)).toBeNull();
  expect(wants(run("plan"), [step({ kind: "plan", steps: ["a"], done: 0 })])).toBe("choice");
  expect(wants(run("auto"), [say("Which colour?**\n")])).toBe("words");
  expect(wants(run("auto"), [say("Which colour?"), say("Blue it is.")])).toBeNull();
  // Neither an earlier run nor one still at work counts.
  expect(wants(run("auto"), [step({ kind: "offer", name: "Frogs" }, 6)])).toBeNull();
  expect(wants(run("plan", "working"), [])).toBeNull();
  expect(wants(undefined, [offer])).toBeNull();

  expect(mood("choice")).toBe("waiting");
  expect(mood("choice", 60_000)).toBe("waiting");
  expect(mood("choice", 3600_000)).toBe("sleeping");
  expect(mood("words")).toBe("idle");
  expect(mood(null)).toBe("pounce");
});

test("it looks towards what is near, and ahead when that is far or in front of it", () => {
  expect(lookAt(-200, 0)).toEqual([-1, 0]);
  expect(lookAt(200, 100)).toEqual([1, 1]);
  expect(lookAt(0, -100)).toEqual([0, -1]);
  expect(lookAt(10, 10)).toEqual([0, 0]);
  expect(lookAt(900, 0)).toEqual([0, 0]);
  const eyes = (look: Look) => JSON.stringify(frames("cat", "idle", look)[0]);
  expect(eyes([1, 0])).not.toBe(eyes([-1, 0]));
});

test("at rest only the paws lie over the edge", () => {
  for (const kind of Object.keys(SPECIES) as Species[]) {
    const over = frames(kind, "idle")[0]!.filter((p) => p.y >= EDGE).length;
    expect(over > 0, kind).toBe(kind === "cat");
  }
});

test("every pixel of a drawing is a whole number of the screen's own", () => {
  for (const ratio of [1, 1.1, 1.25, 1.5, 1.75, 2, 3])
    for (const size of [1, 2, 2.5, 3, 4, 6]) {
      const own = sharp(size, ratio) * ratio;
      expect(Math.abs(own - Math.round(own))).toBeLessThan(1e-9);
      expect(own).toBeGreaterThanOrEqual(1);
      // Never further from what was asked than half a pixel.
      if (size * ratio >= 1) expect(Math.abs(own - size * ratio)).toBeLessThanOrEqual(0.5);
    }
  expect(sharp(2, 1)).toBe(2);
  expect(sharp(2, 1.25) * 1.25).toBe(3);
  expect(sharp(2, 1.5) * 1.5).toBe(3);
  expect(sharp(4, 1.25)).toBe(4);
  expect(sharp(0.2, 1)).toBe(1);
});

test("the drawings are even, and become few paths", () => {
  for (const [rows, w] of [
    [CAT, 16],
    [BODY, 16],
    [FACE, 12],
  ] as const)
    for (const row of rows) {
      expect(row).toHaveLength(w);
      for (const c of row) expect(c === "." || c in INK, c).toBe(true);
    }
  expect(paths(inked(["bb.d", ".b.."], { b: "red", d: "blue" }))).toEqual([
    { colour: "red", d: "M0 0h2v1h-2zM1 1h1v1h-1z" },
    { colour: "blue", d: "M3 0h1v1h-1z" },
  ]);
  // What comes later covers what is below.
  expect(paths([...inked(["b"], { b: "red" }), ...inked(["b"], { b: "blue" })])).toEqual([
    { colour: "blue", d: "M0 0h1v1h-1z" },
  ]);
});

test("a starter's picture fills its frame with whole pixels and keeps its middle", () => {
  for (const [w, h] of [
    [179, 112],
    [224, 140],
    [269, 168],
    [300, 128],
    [369, 220],
  ] as const) {
    const { unit, cols, rows, left, top } = lay(w, h);
    expect(Number.isInteger(unit)).toBe(true);
    expect(cols * unit).toBeGreaterThanOrEqual(w);
    expect(rows * unit).toBeGreaterThanOrEqual(h);
    // At most its margin of 5 is cut off on a side.
    expect(left).toBeGreaterThanOrEqual(-5);
    expect(top).toBeGreaterThanOrEqual(-5);
  }
});

test("kind words are noticed, other words are not", () => {
  for (const t of ["thanks!", "Thank you so much", "good bot", "ty", "nice one", "❤"])
    expect(isThanks(t), t).toBe(true);
  for (const t of ["fix the thanks page", "type check", "nicely done code?"])
    expect(isThanks(t), t).toBe(false);
});
