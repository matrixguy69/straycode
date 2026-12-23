import { expect, test } from "vitest";
import type { Step, StepBody } from "../lib/api";
import { bundles, summary } from "./RunSteps";

let id = 0;
const step = (body: StepBody): Step => ({ id: ++id, run: 1, turn: 1, created: 0, body });
const tool = (name: string, path = "a", state: "done" | "failed" = "done") =>
  step({ kind: "tool", call: { name, args: { path } }, state, title: "", result: "" });

test("several quiet steps become one line that says what they were", () => {
  const steps = [
    step({ kind: "thought", text: "hm", ms: 4000 }),
    tool("list_files"),
    tool("read_file", "a.js"),
    tool("read_file", "b.js"),
    tool("read_file", "b.js"),
    tool("search_text"),
    tool("find_files"),
    step({ kind: "say", text: "I see.", cut: false }),
    tool("read_file", "c.js"),
  ];
  const all = bundles(steps, false);
  expect(all.map((b) => b.length)).toEqual([7, 1, 1]);
  expect(summary(all[0] ?? [])).toBe(
    "Read 2 files, searched twice, looked at the folders, thought for 4 s",
  );
});

test("what failed or is going on is never folded away", () => {
  const steps = [tool("read_file"), tool("read_file", "x", "failed"), tool("read_file")];
  expect(bundles(steps, false)).toHaveLength(3);
  const now = [tool("read_file"), tool("read_file"), tool("read_file")];
  expect(bundles(now, true)).toHaveLength(3);
  expect(bundles(now, false)).toHaveLength(1);
});

test("looking for a model that answers is one line", () => {
  const chose = () => step({ kind: "chosen", model: "r::a/b", why: "It is free." });
  const steps = [chose(), chose(), chose(), tool("read_file"), chose()];
  expect(bundles(steps, true).map((b) => b.length)).toEqual([3, 1, 1]);
});

test("a note the agent kept is never folded away", () => {
  const read = () => tool("read_file");
  const steps = [read(), read(), tool("remember"), read(), read(), read()];
  expect(bundles(steps, false).map((b) => b.length)).toEqual([1, 1, 1, 3]);
});
