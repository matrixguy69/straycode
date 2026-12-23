import { expect, test } from "vitest";
import {
  filled,
  type Knob,
  moved,
  places,
  rebase,
  shareOf,
  shortNumber,
  turned,
} from "./playKnobs";

const speed = (value: number): Knob => ({
  id: "speed",
  name: "Speed",
  kind: "range",
  min: 1,
  max: 9,
  step: 1,
  value,
});
const walls = (value: boolean): Knob => ({ id: "walls", name: "Walls", kind: "switch", value });
const cards = (value: string[][]): Knob => ({
  id: "cards",
  name: "Questions",
  kind: "list",
  columns: ["Question", "Answer"],
  max: 60,
  value,
});

test("what was turned can be put back", () => {
  const opened = [speed(4), walls(true), cards([["2 + 2", "4"]])];
  expect(moved(opened, opened)).toEqual([]);
  // A list that is equal but not the same one was not moved.
  expect(moved([...opened.slice(0, 2), cards([["2 + 2", "4"]])], opened)).toEqual([]);
  expect(moved(turned(opened, "speed", 7), opened)).toEqual([{ id: "speed", value: 4 }]);
});

test("after the cat was at work, only what the user set still has an old value", () => {
  const opened = [speed(4), walls(true)];
  const before = turned(opened, "speed", 7);
  // The cat turned the walls off and left the speed alone.
  const read = [speed(7), walls(false)];
  const next = rebase(opened, before, read);
  expect(moved(read, next)).toEqual([{ id: "speed", value: 4 }]);
});

test("empty rows are not sent, half-written ones are", () => {
  expect(
    filled([
      ["a", ""],
      ["", " "],
      ["b", "c"],
    ]),
  ).toEqual([
    ["a", ""],
    ["b", "c"],
  ]);
});

test("the slider", () => {
  expect(shareOf({ min: 1, max: 9, value: 5 })).toBe(0.5);
  expect(shareOf({ min: 3, max: 3, value: 3 })).toBe(0);
  expect(places({ min: 1, max: 9, step: 1 })).toBe(9);
  expect(places({ min: 0, max: 100, step: 1 })).toBe(0);
  expect(shortNumber(0.1 + 0.2)).toBe("0.3");
});
