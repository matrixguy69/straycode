import { expect, test } from "vitest";
import type { Run, Step, StepBody } from "./api";
import { current, type Part, parts } from "./conversation";

const step = (id: number, run: number, body: StepBody): Step => ({
  id,
  run,
  turn: 0,
  created: 0,
  body,
});
const user = (id: number, run: number) => step(id, run, { kind: "user", text: `m${id}` });
const back = (id: number, run: number, from: number) => step(id, run, { kind: "rewound", from });
const run = (id: number) => ({ id }) as Run;
const ids = (all: Part[]) =>
  all.map((p) =>
    p.aside ? p.pieces.map((x) => x.steps.map((s) => s.id)) : p.piece.steps.map((s) => s.id),
  );

test("without a changed message nothing is different", () => {
  const steps = [user(1, 1), user(2, 2)];
  expect(current(steps)).toBe(steps);
  expect(ids(parts([run(1), run(2)], steps))).toEqual([[1], [2]]);
});

test("replaced runs are folded together, also one that failed before its first step", () => {
  const steps = [user(1, 1), user(2, 2), user(3, 4), back(4, 5, 2), user(5, 5)];
  const all = parts([1, 2, 3, 4, 5].map(run), steps);
  expect(ids(all)).toEqual([[1], [[2], [], [3]], [4, 5]]);
  expect(current(steps).map((s) => s.id)).toEqual([1, 4, 5]);
});

test("a message changed twice leaves one fold, not one inside another", () => {
  const steps = [user(1, 1), back(2, 2, 1), user(3, 2), back(4, 3, 2), user(5, 3)];
  expect(ids(parts([1, 2, 3].map(run), steps))).toEqual([
    [[1], [2, 3]],
    [4, 5],
  ]);
});

test("a run that is replaced from the middle keeps its beginning, without its end", () => {
  const steps = [user(1, 1), user(2, 1), back(3, 2, 2), user(4, 2)];
  const all = parts([run(1), run(2)], steps);
  expect(ids(all)).toEqual([[1], [[2]], [3, 4]]);
  expect(all[0]).toMatchObject({ piece: { cut: true } });
});

test("a fork that took a changed message along sets nothing aside", () => {
  const steps = [back(1, 1, 9e18), user(2, 1)];
  expect(current(steps)).toBe(steps);
});
