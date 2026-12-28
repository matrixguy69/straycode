import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { defaultSettings, parseSettings, type Settings } from "../state/settings";
import type { Mood } from "./api";
import { decideMood, moodDecided } from "./freshMood";
import {
  type Best,
  bestAfter,
  callName,
  type GameNow,
  overText,
  readGame,
  scoreText,
  wishes,
  withSound,
} from "./gameTalk";
import { inMood, type Knob, moodOf } from "./playKnobs";

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

const game = (more: object = {}) => ({
  straycode: "game",
  state: "playing",
  score: 3,
  unit: "points",
  ...more,
});

test("what a game says is taken only in the agreed form", () => {
  expect(readGame(game())).toEqual({ state: "playing", score: 3, unit: "points" });
  expect(readGame(game({ state: "over", score: null, unit: "" }))).toEqual({
    state: "over",
    score: null,
    unit: "",
  });
  for (const bad of [
    null,
    undefined,
    7,
    "game",
    [],
    {},
    game({ straycode: "prefs" }),
    game({ state: "won" }),
    game({ state: ["over"] }),
    game({ state: undefined }),
  ])
    expect(readGame(bad)).toBeNull();
});

test("a forged score or unit is left out, and nothing else comes along", () => {
  for (const score of ["12", Number.NaN, Number.POSITIVE_INFINITY, 1e13, -1e13, {}, [5], true])
    expect(readGame(game({ score }))?.score).toBeNull();
  for (const unit of ["<b>m</b>", "points ", 4, null, ["m"], "toString"])
    expect(readGame(game({ unit }))?.unit).toBe("");
  expect(readGame(game({ html: "<img>", name: "x" }))).toEqual({
    state: "playing",
    score: 3,
    unit: "points",
  });
});

test.each([
  [12, "points", "12 points"],
  [1, "points", "1 point"],
  [1234.567, "m", "1,234.57 m"],
  [25, "$", "$25"],
  [-3, "$", "-$3"],
  [-0.001, "", "0"],
  [80, "%", "80 %"],
  [9, "", "9"],
  [9, "call 555 now", "9"],
])("%s %s reads as %s", (score, unit, text) => {
  expect(scoreText({ score, unit })).toBe(text);
});

test("the best score follows the rules of the core", () => {
  const over = (score: number | null, unit: GameNow["unit"] = "points"): GameNow => ({
    state: "over",
    score,
    unit,
  });
  const ten: Best = { score: 10, unit: "points" };
  expect(bestAfter(null, over(0))).toBeNull();
  expect(bestAfter(null, over(null))).toBeNull();
  expect(bestAfter(ten, over(9))).toBe(ten);
  expect(bestAfter(ten, over(11))).toEqual({ score: 11, unit: "points" });
  expect(bestAfter(ten, over(3, "m"))).toEqual({ score: 3, unit: "m" });
  // Only a game that ended counts.
  expect(bestAfter(ten, { ...over(99), state: "playing" })).toBe(ten);
  expect(overText(over(4), ten)).toBe("4 points. Your best: 10 points");
  expect(overText(over(10), ten)).toBe("10 points, your best");
  expect(overText(over(4, "m"), ten)).toBe("4 m");
  expect(overText(over(null), ten)).toBeNull();
  expect(overText({ ...over(4), state: "playing" }, ten)).toBeNull();
});

test("a name is one short plain line, and never half a letter", () => {
  expect(callName("  Sam\n\u202e the\u0000 cat ")).toBe("Sam the cat");
  expect(callName(" \t ")).toBe("");
  const cats = callName(`${"x".repeat(39)}\u{1f431}`);
  expect(cats).toBe("x".repeat(39));
  expect(callName("y".repeat(80))).toHaveLength(40);
});

const like = (more: Partial<Settings>, less = false) =>
  wishes({ ...defaultSettings, ...more }, less);

test("all wishes are in one message, and what was not chosen is not in it", () => {
  expect(like({})).toEqual({ straycode: "prefs", volume: 1, calm: false });
  expect(
    like({
      gameSound: "off",
      gameVolume: 25,
      gameKeys: "wasd",
      gameCalm: "less",
      gameMood: "insane",
      playerName: " Sam ",
    }),
  ).toEqual({
    straycode: "prefs",
    sound: false,
    volume: 0.25,
    keys: "wasd",
    calm: true,
    name: "Sam",
  });
});

test("shaking follows the app until somebody chooses", () => {
  expect(like({}, true).calm).toBe(true);
  expect(like({ gameCalm: "all" }, true).calm).toBe(false);
  expect(like({ gameCalm: "less" }, false).calm).toBe(true);
});

test("the script in the page takes every wish as it is sent", () => {
  const heard: unknown[] = [];
  const above = { postMessage() {} };
  let hear: (e: unknown) => void = () => {};
  new Function(
    "window",
    "parent",
    "addEventListener",
    "dispatchEvent",
    readFileSync("crates/core/src/point.js", "utf8"),
  )(
    { parent: above },
    above,
    (what: string, f: typeof hear) => {
      if (what === "message") hear = f;
    },
    (e: CustomEvent) => heard.push(e.detail),
  );
  const said = like({
    gameSound: "on",
    gameVolume: 50,
    gameKeys: "arrows",
    playerName: "z".repeat(40),
  });
  hear({ isTrusted: true, source: above, origin: "http://tauri.localhost", data: said });
  const { straycode, ...all } = said;
  expect(heard).toEqual([all]);
});

const speed = (value: number): Knob => ({
  id: "speed",
  name: "Speed",
  kind: "range",
  min: 1,
  max: 9,
  step: 1,
  value,
});
const sound = (value: boolean): Knob => ({ id: "sound", name: "Sound", kind: "switch", value });

test("sound for all games comes before the game's own switch", () => {
  const all = [speed(4), sound(false)];
  expect(withSound(all, "game")).toBe(all);
  expect(withSound(all, "on")).toEqual([speed(4), sound(true)]);
  expect(withSound([sound(true)], "off")).toEqual([sound(false)]);
  // Something else that is only called like it stays.
  const text: Knob = { id: "sound", name: "Sound", kind: "text", max: 9, value: "meow" };
  expect(withSound([text], "off")).toEqual([text]);
});

test("the knobs are in a mood only when all of its values are there", () => {
  const moods: Mood[] = [
    { id: "chill", values: { speed: 2 } },
    { id: "insane", values: { speed: 9, sound: true } },
  ];
  const all = [speed(4), sound(false)];
  expect(moodOf(moods, all)).toBeNull();
  expect(moodOf([], all)).toBeNull();
  expect(inMood(all, moods[0]!)).toEqual([speed(2), sound(false)]);
  expect(moodOf(moods, inMood(all, moods[0]!))).toBe("chill");
  expect(moodOf(moods, [speed(9), sound(false)])).toBeNull();
});

test("wishes that are damaged or from elsewhere fall back", () => {
  const bad = {
    gameSound: true,
    gameVolume: 5000,
    gameMood: "constructor",
    gameKeys: "esdf",
    gameCalm: false,
    gameFull: 1,
    playerName: "x".repeat(41),
  };
  expect(parseSettings(JSON.stringify({ ...bad, since: 11 }))).toEqual(defaultSettings);
});

test("which copy had its mood decided is kept, and a broken list is an empty one", () => {
  expect(moodDecided("C:/snake")).toBeNull();
  decideMood("C:/snake", "given");
  decideMood("C:/taco", "own");
  decideMood("C:/snake", "own");
  expect([moodDecided("C:/snake"), moodDecided("C:/taco")]).toEqual(["own", "own"]);
  for (const broken of ["{", "{}", "null", '[1,["C:/snake"],["C:/snake","odd"]]']) {
    localStorage.setItem("straycode.moods", broken);
    expect(moodDecided("C:/snake")).toBeNull();
  }
  for (let i = 0; i < 320; i++) decideMood(`C:/${i}`, "own");
  expect(moodDecided("C:/0")).toBeNull();
  expect(moodDecided("C:/319")).toBe("own");
});

test("the old five minutes for a command become automatic, once", () => {
  const minutes = (raw: object) => parseSettings(JSON.stringify(raw)).commandMinutes;
  expect(minutes({ commandMinutes: 5, since: 11 })).toBe(0);
  expect(minutes({ commandMinutes: 15, since: 11 })).toBe(15);
  expect(minutes({ commandMinutes: 5, since: 12 })).toBe(5);
  expect(minutes({})).toBe(0);
});
