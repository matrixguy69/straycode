import { expect, test } from "vitest";
import type { Step, StepBody } from "./api";
import { radial, stops, visits } from "./journey";

const step = (id: number, body: StepBody): Step => ({ id, run: 1, turn: 0, created: id, body });
const file = (path: string) => ({
  path,
  does: "edit" as const,
  diff: { added: 1, removed: 0, hunks: [], cut: false },
});
const tool = (id: number, name: string, path: string, changed: boolean, state = "done") =>
  step(id, {
    kind: "tool",
    call: { name, args: { path } },
    state: state as "done",
    title: `${name} ${path}`,
    result: "",
    files: changed ? [file(path)] : undefined,
  });

test("goes through every change that counts, with what was asked", () => {
  const steps = [
    step(1, { kind: "user", text: "old" }),
    tool(2, "edit_file", "a.ts", true),
    step(3, { kind: "rewound", from: 1 }),
    step(4, { kind: "user", text: "new" }),
    tool(5, "read_file", "a.ts", false),
    tool(6, "edit_file", "b.ts", true),
    tool(7, "edit_file", "c.ts", true, "refused"),
  ];
  expect(stops(steps).map((s) => [s.step, s.asked])).toEqual([[6, "new"]]);
  expect(visits(steps).map((v) => [v.path, v.did])).toEqual([
    ["a.ts", "read"],
    ["b.ts", "changed"],
  ]);
});

test("the map gives every file its own place, folder by folder, always the same", () => {
  const files = [
    "README.md",
    ...Array.from({ length: 30 }, (_, i) => `src/lib/${i}.ts`),
    ...Array.from({ length: 12 }, (_, i) => `docs/${i}.md`),
    "docs/deep/er/x.md",
  ];
  const all = radial(files);
  const leaves = all.filter((l) => !l.folder);
  expect(leaves).toHaveLength(44);
  expect(new Set(leaves.map((l) => l.angle)).size).toBe(44);
  // Folders with only one folder inside are one step.
  expect(all.filter((l) => l.folder).map((l) => l.name)).toEqual([
    "",
    "src/lib",
    "docs",
    "deep/er",
  ]);
  for (const l of all) {
    expect(l.far).toBeGreaterThanOrEqual(0);
    expect(l.far).toBeLessThanOrEqual(1);
    if (l.parent) expect(l.far).toBeGreaterThan(l.parent.far);
  }
  // What belongs together has the same colour and stands together.
  const docs = leaves.filter((l) => l.path.startsWith("docs/"));
  expect(new Set(docs.map((l) => l.branch)).size).toBe(1);
  expect(radial(files)).toEqual(all);
  expect(radial([])).toHaveLength(1);
});
