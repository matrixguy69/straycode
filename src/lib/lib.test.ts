import { expect, test } from "vitest";
import { flatten } from "../components/Explorer";
import { standingOf } from "../components/standing";
import { sortModels } from "../state/models";
import { defaultSettings, parseSettings } from "../state/settings";
import type { OllamaStatus, Task } from "./api";
import { search } from "./fuzzy";
import { matches } from "./keys";
import { isWithin, movePath, parentOf, shortPath } from "./paths";
import { ago, fileSize } from "./time";

test("file search prefers the file name over the folder", () => {
  const files = ["app/readme/x.ts", "src/App.tsx", "src/other/zap.ts"];
  expect(search("app", files, (f) => f, 10)[0]).toBe("src/App.tsx");
  expect(search("sat", files, (f) => f, 10)).toContain("src/App.tsx");
  expect(search("qqq", files, (f) => f, 10)).toEqual([]);
  expect(search("src\\app", files, (f) => f, 1)).toEqual(["src/App.tsx"]);
});

test("paths only match whole folder names", () => {
  expect(isWithin("src2/a", "src")).toBe(false);
  expect(movePath("src/a", "src", "lib")).toBe("lib/a");
  expect(movePath("src2/a", "src", "lib")).toBe("src2/a");
  expect(parentOf("a")).toBe("");
});

test("damaged settings fall back field by field", () => {
  expect(parseSettings("not json")).toEqual(defaultSettings);
  expect(parseSettings("null")).toEqual(defaultSettings);
  const s = parseSettings('{"theme":"light","fontSize":9999,"split":4,"mode":"x"}');
  expect(s).toEqual({ ...defaultSettings, theme: "light" });
});

test("the tree shows children only under open folders", () => {
  const folder = (entries: [string, "file" | "folder"][]) => ({
    truncated: false,
    entries: entries.map(([path, kind]) => ({ path, kind, name: path })),
  });
  const folders = {
    "": folder([
      ["src", "folder"],
      ["a", "file"],
    ]),
    src: folder([["src/b", "file"]]),
  };
  expect(flatten(folders, {}).map((r) => r.path)).toEqual(["src", "a"]);
  expect(flatten(folders, { src: true }).map((r) => [r.path, r.depth])).toEqual([
    ["src", 0],
    ["src/b", 1],
    ["a", 0],
  ]);
});

test("shortcuts need exactly their own modifiers", () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
  expect(matches("Mod+S", key({ key: "s", ctrlKey: true }))).toBe(true);
  expect(matches("Mod+S", key({ key: "S", ctrlKey: true, shiftKey: true }))).toBe(false);
  expect(matches("Mod+S", key({ key: "s" }))).toBe(false);
});

test("ages and sizes are short and plain", () => {
  const now = new Date(2026, 5, 15, 12).getTime();
  expect(ago(now - 10_000, now)).toBe("now");
  expect(ago(now - 5 * 60_000, now)).toBe("5 min");
  expect(ago(now - 3 * 3_600_000, now)).toBe("3 h");
  expect(ago(new Date(2025, 0, 2).getTime(), now)).toContain("2025");
  expect(fileSize(2_500_000_000)).toBe("2.5 GB");
  expect(fileSize(300)).toBe("1 KB");
});

test("models that can work as an agent come first", () => {
  const m = (name: string, size: number, tools: boolean | null, remote = false) => ({
    name,
    size,
    tools,
    remote,
    context: null,
  });
  const order = sortModels([
    m("cloud", 1, null, true),
    m("none", 2, false),
    m("big", 9, true),
    m("odd", 3, null),
    m("small", 5, true),
  ]);
  expect(order.map((x) => x.name)).toEqual(["small", "big", "odd", "none", "cloud"]);
});

test("long folder paths keep their end", () => {
  expect(shortPath("C:\\work\\site")).toBe("C:\\work\\site");
  const short = shortPath(
    "C:\\Users\\someone\\Documents\\university\\semester 3\\projects\\tip-calculator",
    40,
  );
  expect(short.startsWith("C:\\…\\")).toBe(true);
  expect(short.endsWith("\\tip-calculator")).toBe(true);
  expect(short.length).toBeLessThanOrEqual(40);
});

test("a task's state is worked out, never claimed", () => {
  const task: Task = {
    id: 1,
    request: "x",
    files: [],
    line: 0,
    model: "a:1b",
    created: 0,
    updated: 0,
    state: null,
    changed: [],
    title: null,
    pinned: false,
    copy: false,
  };
  const model = { name: "a:1b", size: 1, remote: false, tools: true, context: null };
  const running = { state: "running", models: [model] } as const;
  const text = (t: Task, ollama: OllamaStatus | null) =>
    standingOf(t, { ollama, services: null }).text;
  expect(text(task, { state: "running", models: [model] })).toBe("Not started");
  expect(text({ ...task, model: null }, { ...running, models: [model] })).toBe("Needs a model");
  expect(text(task, { state: "running", models: [] })).toBe("Model is gone");
  expect(text(task, { state: "not_found" })).toBe("Ollama is off");
  expect(text(task, null)).toBe("Checking model");
  expect(text({ ...task, state: "waiting" }, null)).toBe("Needs your OK");
});
