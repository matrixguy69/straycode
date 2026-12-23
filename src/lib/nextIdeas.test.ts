import { expect, test } from "vitest";
import type { Run, Step } from "./api";
import { nextIdeas } from "./nextIdeas";

const run = (state: Run["state"], id = 1) => ({ id, state }) as Run;
const say = (text: string, run = 1) => ({ run, body: { kind: "say", text } }) as Step;

test("the ideas come from the last answer of this run, once it is done", () => {
  const steps = [say("Hm.\n\nNext: Old"), say("Done.\n\nNext: Add a hat\nNext: Add sound")];
  expect(nextIdeas(run("done"), steps)).toEqual(["Add a hat", "Add sound"]);
  expect(nextIdeas(run("working"), steps)).toEqual([]);
  expect(nextIdeas(run("stopped"), steps)).toEqual([]);
  expect(nextIdeas(run("done", 2), steps)).toEqual([]);
  expect(nextIdeas(undefined, steps)).toEqual([]);
});
