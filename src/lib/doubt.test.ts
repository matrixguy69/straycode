import { expect, test } from "vitest";
import { doubt, isLarge, sizeOf } from "./doubt";

const record = (model: string, runs: number, done: number) => ({
  model,
  runs,
  done,
  tested: 0,
  passed: 0,
  seconds: 1,
  tokens: 1,
});

test("reads a model's size from its name", () => {
  expect(sizeOf("qwen3:4b")).toBe(4);
  expect(sizeOf("openrouter::google/gemma-4-26b-a4b-it:free")).toBe(26);
  expect(sizeOf("llama3.2:1b-instruct")).toBe(1);
  expect(sizeOf("claude")).toBeNull();
});

test("knows a large request from a small one", () => {
  expect(isLarge("Rewrite the whole app in TypeScript please")).toBe(true);
  expect(isLarge("Do these:\n- a\n- b\n- c\n- d\n- e\n- f")).toBe(true);
  expect(isLarge("Fix the typo in all files")).toBe(true);
  expect(isLarge("Fix the button colour")).toBe(false);
});

test("warns from experience first, then from size, and otherwise stays quiet", () => {
  const big = "Refactor the entire project into smaller modules";
  expect(doubt("m", "hi", [record("m", 5, 1)])).toContain("finished 1 of its last 5");
  expect(doubt("m", "hi", [record("m", 3, 0)])).toBeNull();
  expect(doubt("qwen3:4b", big, [])).toContain("big job for a small model");
  expect(doubt("qwen3:4b", big, [record("qwen3:4b", 8, 8)])).toBeNull();
  expect(doubt("qwen3:4b", "Fix a typo", [])).toBeNull();
  expect(doubt("big-70b", big, [])).toBeNull();
});
