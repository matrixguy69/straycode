import { writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  frames,
  HEIGHT,
  isThanks,
  type Mood,
  moodOf,
  rowsOf,
  SPECIES,
  type Species,
  WIDTH,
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

test("every pet has six pictures for every mood, inside its canvas", () => {
  const all: Record<string, unknown> = {};
  for (const kind of Object.keys(SPECIES) as Species[]) {
    const rows = rowsOf(SPECIES[kind]);
    expect(rows).toHaveLength(16);
    for (const row of rows) expect(row).toHaveLength(16);
    for (const mood of moods) {
      const six = frames(kind, mood);
      expect(six).toHaveLength(6);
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

test("kind words are noticed, other words are not", () => {
  for (const t of ["thanks!", "Thank you so much", "good bot", "ty", "nice one", "❤"])
    expect(isThanks(t), t).toBe(true);
  for (const t of ["fix the thanks page", "type check", "nicely done code?"])
    expect(isThanks(t), t).toBe(false);
});
