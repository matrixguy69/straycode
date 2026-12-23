import { expect, test } from "vitest";
import type { Prompt } from "../lib/api";
import { ownCommands, trigger } from "./Suggest";

const prompt = (name: string, scope: Prompt["scope"], text = name): Prompt => ({
  id: scope === "file" ? null : 1,
  name,
  text,
  detail: text,
  scope,
});

test("a slash at the start opens commands, also with digits and dashes", () => {
  expect(trigger("/fix-2", 6)).toEqual({ kind: "command", word: "fix-2", from: 0 });
  expect(trigger("/fix it", 7)).toBeNull();
  expect(trigger("a /fix", 6)).toBeNull();
});

test("one command for each name: the project's own before those for all and files", () => {
  const all = [
    prompt("review", "project", "here"),
    prompt("tests", "project"),
    prompt("review", "everywhere", "all"),
    prompt("review", "file", "file"),
    prompt("explain", "file"),
  ];
  expect(ownCommands(all).map((p) => `${p.name}:${p.text}`)).toEqual([
    "review:here",
    "tests:tests",
    "explain:explain",
  ]);
});
