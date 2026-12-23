import { expect, test } from "vitest";
import { nextLength } from "./smooth";

test("hidden text catches up quickly when large, and evenly when small", () => {
  let n = 0;
  const steps: number[] = [];
  while (n < 1000) {
    n = nextLength(n, 1000);
    steps.push(n);
  }
  expect(steps.length).toBeLessThan(40);
  expect(steps[0]).toBe(200);
  expect(nextLength(10, 12)).toBe(11);
  expect(nextLength(10, 10)).toBe(10);
  expect(nextLength(50, 20)).toBe(20);
});
