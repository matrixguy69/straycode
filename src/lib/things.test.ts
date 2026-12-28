import { expect, test } from "vitest";
import type { Played } from "./api";
import { PLAIN, STARTERS } from "./starters";
import { bareScore, factsOf, lastAt, type Thing, untried, when } from "./things";
import { answerLine, chatName, question } from "./thingsChats";
import { layFilm, moment, shotOf } from "./thingsShots";

// ---------- Pictures of the starters ----------

test("every starter for beginners has a picture, and all of them are small", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  for (const s of PLAIN) expect(shotOf(s.id), s.id).toBeTruthy();
  expect(shotOf("nobody")).toBeUndefined();
  const dir = "src/assets/starters";
  const sum = readdirSync(dir).reduce((n, f) => n + statSync(`${dir}/${f}`).size, 0);
  expect(sum).toBeLessThan(1_000_000);
});

test("a film begins at its best moment and has no jump at its end", () => {
  for (const { id } of STARTERS) {
    const shot = shotOf(id);
    if (!shot) continue;
    expect(shot.still, id).toBeLessThan(shot.frames);
  }
  const frames = 36;
  const seen = Array.from({ length: 200 }, (_, i) => moment(i, frames));
  for (const [i, m] of seen.entries()) {
    expect(m.at).toBeLessThan(frames);
    const next = seen[i + 1];
    if (!next || next.at === m.at + 1) continue;
    // It goes back exactly to the moment after the one that lay over the last.
    expect(next.at).toBe((m.over ?? Number.NaN) + 1);
    expect(m.share).toBeGreaterThan(0.8);
  }
});

test("a film fills every frame in whole pixels of the screen", () => {
  for (const { id } of PLAIN) {
    const shot = shotOf(id);
    if (!shot || shot.frames === 1) continue;
    for (const [w, h] of [
      [440, 260],
      [648, 480],
      [791, 480],
      [1408, 936],
      [2112, 1404],
      [2976, 1300],
    ] as const) {
      const f = layFilm(w, h, shot);
      expect(Number.isInteger(f.unit)).toBe(true);
      expect(f.cols * f.unit).toBeGreaterThanOrEqual(w);
      expect(f.rows * f.unit).toBeGreaterThanOrEqual(h);
      expect(f.left + f.cols).toBeLessThanOrEqual(shot.w);
      expect(f.top + f.rows).toBeLessThanOrEqual(shot.h);
      expect(Math.min(f.left, f.top)).toBeGreaterThanOrEqual(0);
    }
  }
});

// ---------- What is said about a thing ----------

test("when it was is said as one says it", () => {
  const now = new Date(2026, 11, 28, 18, 0).getTime();
  const at = (...when: [number, number, number, number, number]) => new Date(...when).getTime();
  expect(when(now - 20_000, now)).toBe("just now");
  // A clock that was put back.
  expect(when(now + 60_000, now)).toBe("just now");
  expect(when(now - 60_000, now)).toBe("1 minute ago");
  expect(when(now - 20 * 60_000, now)).toBe("20 minutes ago");
  expect(when(at(2026, 11, 28, 1, 0), now)).toBe("17 hours ago");
  expect(when(at(2026, 11, 27, 23, 0), now)).toBe("yesterday");
  expect(when(at(2026, 11, 26, 23, 0), now)).toBe("2 days ago");
  expect(when(at(2026, 11, 20, 9, 0), now)).toBe("last week");
  expect(when(at(2026, 10, 3, 9, 0), now)).toBe("3 Nov");
  expect(when(at(2025, 10, 3, 9, 0), now)).toBe("3 Nov 2025");
  // Eleven at night, looked at half an hour after midnight.
  expect(when(at(2026, 11, 27, 23, 0), at(2026, 11, 28, 0, 30))).toBe("yesterday");
});

const played = (more: Partial<Played>): Played => ({
  project: 1,
  best: null,
  last: null,
  unit: "",
  rounds: 0,
  opened: 0,
  played: null,
  ...more,
});

test("only what is known is said: no zeros and no guesses", () => {
  expect(factsOf(undefined)).toEqual([]);
  expect(factsOf(played({}))).toEqual([]);
  expect(factsOf(played({ opened: 9 }))).toEqual([["Used", "9 times"]]);
  expect(factsOf(played({ last: 0, unit: "points", rounds: 1, opened: 1 }))).toEqual([
    ["Last time", "0"],
    ["Played", "Once"],
  ]);
  expect(factsOf(played({ best: 612, last: 240, unit: "m", rounds: 2 }))).toEqual([
    ["Best", "612 m"],
    ["Last time", "240 m"],
    ["Played", "Twice"],
  ]);
  expect(bareScore({ score: 1240, unit: "points" })).toBe("1,240");
  expect(bareScore({ score: 1, unit: "points" })).toBe("1");
});

const thing = (starter: string | undefined, more: Partial<Thing> = {}): Thing => ({
  key: "1",
  project: 1,
  name: "Snake",
  starter: STARTERS.find((s) => s.id === starter),
  task: null,
  page: null,
  picture: null,
  at: null,
  ...more,
});

test("what was not tried yet leaves out what is there, and what is for coders", () => {
  const left = untried([thing("snake"), thing(undefined)]).map((s) => s.id);
  expect(left).not.toContain("snake");
  expect(left).toHaveLength(PLAIN.length - 1);
  expect(left).not.toContain("small-api");
  expect(lastAt(thing("snake", { at: 5 }), played({ played: 9 }))).toBe(9);
  expect(lastAt(thing("snake"), undefined)).toBeNull();
});

// ---------- Chats ----------

test.each([
  ["hi", ""],
  ["Heyy!!", ""],
  ["yo whats up", ""],
  ["hello there :)", ""],
  ["test", ""],
  ["", ""],
  ["hi, why is the sky blue?", "Why is the sky blue?"],
  ["Hey! Can you help me? I have a test on Monday.", "Can you help me?"],
  ["History of Rome in short", "History of Rome in short"],
  ["Yoga for beginners", "Yoga for beginners"],
  ["okayish names for a band pls", "Okayish names for a band"],
  ["what is 3.5 in binary", "What is 3.5 in binary"],
  ["你好，请解释递归", "你好，请解释递归"],
])("%s is called %s", (said, name) => {
  expect(question(said)).toBe(name);
});

test("a chat is never called hi, and a name somebody gave it stays", () => {
  expect(chatName(null, ["hi", "why do cats purr"])).toBe("Why do cats purr");
  expect(chatName(null, ["hi", "hey"])).toBe("Short chat");
  expect(chatName("hi", ["why do cats purr"])).toBe("hi");
  const long = chatName(null, ["word ".repeat(80)]);
  expect(long.length).toBeLessThanOrEqual(91);
  expect(long.endsWith("word…")).toBe(true);
});

test("an answer is one plain line", () => {
  expect(answerLine("## Late drive\n\n- **Start** with `these` five, [slowest](x) first\n")).toBe(
    "Start with these five, slowest first",
  );
  expect(answerLine("Here:\n```js\nlet a = 1;\n```\nThat is *it*.")).toBe("Here: That is it.");
  expect(answerLine("2 * 3 * 4 is 24, and snake_case_name stays")).toBe(
    "2 * 3 * 4 is 24, and snake_case_name stays",
  );
  expect(answerLine("```\nonly code")).toBe("");
});
