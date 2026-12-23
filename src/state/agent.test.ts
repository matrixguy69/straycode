import { beforeEach, expect, test, vi } from "vitest";
import { blocks } from "../components/Prose";
import { pairs } from "../components/Review";
import { trigger } from "../components/Suggest";
import { addUp, change, lastDays, streaks } from "../components/UsagePage";
import { AppError, api, type Run, type Step, type Task } from "../lib/api";
import { duration, short } from "../lib/time";
import { watchOllama } from "./actions";
import {
  conversationText,
  forkMessage,
  loadHistory,
  onAgentEvent,
  sayToRun,
  startRun,
} from "./agent";
import { defaultSettings, parseSettings } from "./settings";
import { get, set, useApp } from "./store";

const task: Task = {
  id: 7,
  request: "x",
  files: [],
  line: 0,
  model: "m",
  created: 0,
  updated: 0,
  state: null,
  changed: [],
  title: null,
  pinned: false,
  copy: false,
};
const run = (state: Run["state"]): Run => ({
  id: 1,
  task: 7,
  state,
  model: "m",
  mode: "ask",
  context: 8192,
  started: 0,
  ended: null,
  note: null,
  check: { result: "nothing_changed" },
  tokens_read: null,
  tokens_written: null,
  write_ms: null,
  filled: null,
});
const say = (id: number, text: string): Step => ({
  id,
  run: 1,
  turn: 1,
  created: 0,
  body: { kind: "say", text, cut: false },
});
const none = { runs: [], steps: [], undoable: [], undone: [], live: null };

beforeEach(() => {
  vi.restoreAllMocks();
  useApp.setState(useApp.getInitialState(), true);
  set({
    boot: "ready",
    project: { id: 1, name: "p", path: "C:/p", workspace: null, chats: false },
    tasks: [task],
    settings: { ...defaultSettings, coder: true },
  });
  vi.spyOn(api, "saveSettings").mockResolvedValue();
});

test("events build the history and the state in the list", () => {
  onAgentEvent({ task: 7, type: "run", run: run("working") });
  onAgentEvent({ task: 7, type: "step", step: say(1, "a") });
  onAgentEvent({ task: 7, type: "step", step: say(2, "b") });
  onAgentEvent({ task: 7, type: "step", step: say(1, "changed") });
  expect(get().histories[7]?.steps.map((s) => s.body)).toMatchObject([
    { text: "changed" },
    { text: "b" },
  ]);
  expect(get().tasks[0]?.state).toBe("working");
  onAgentEvent({ task: 7, type: "run", run: run("done") });
  expect(get().histories[7]?.live).toBeNull();
  expect(get().tasks[0]?.state).toBe("done");
});

test("loading during a run keeps what came in meanwhile", async () => {
  vi.spyOn(api, "taskHistory").mockImplementation(async () => {
    onAgentEvent({ task: 7, type: "step", step: say(2, "new") });
    return { ...none, runs: [run("working")], steps: [say(1, "old")] };
  });
  await loadHistory(7);
  expect(get().histories[7]?.steps.map((s) => s.id)).toEqual([1, 2]);
  expect(get().running).toEqual([7]);
});

test("a run that started after the history was read is not lost", async () => {
  // A new task: the history was read before its first run existed, and the run
  // came in by event before the answer.
  vi.spyOn(api, "taskHistory").mockImplementation(async () => {
    onAgentEvent({ task: 7, type: "run", run: run("waiting") });
    onAgentEvent({ task: 7, type: "step", step: say(1, "asks") });
    return { ...none, runs: [], steps: [] };
  });
  await loadHistory(7);
  expect(get().histories[7]?.runs.map((r) => r.state)).toEqual(["waiting"]);
  expect(get().histories[7]?.steps.map((s) => s.id)).toEqual([1]);
  expect(get().running).toEqual([7]);
});

test("a message sent right after the answer is not swallowed", async () => {
  const start = vi.spyOn(api, "runTask").mockResolvedValue(run("working"));
  onAgentEvent({ task: 7, type: "run", run: run("working") });
  onAgentEvent({ task: 7, type: "run", run: run("done") });
  // The core says a moment later that it is really over.
  set({ running: [7] });
  setTimeout(() => set({ running: [] }), 120);
  expect(await startRun(7, "and now this")).toBe(true);
  expect(start).toHaveBeenCalledTimes(1);
});

test("a start that fails leaves nothing running", async () => {
  const start = vi.spyOn(api, "runTask").mockRejectedValue(new AppError("model", "No Ollama"));
  expect(await startRun(7)).toBe(false);
  expect(get().running).toEqual([]);
  expect(get().notices[0]?.text).toBe("No Ollama");
  start.mockResolvedValue(run("working"));
  expect(await startRun(7, "more")).toBe(true);
  expect(start).toHaveBeenLastCalledWith(
    1,
    7,
    expect.objectContaining({ mode: "edits", context: 16_384, think: null }),
    "more",
    [],
    null,
  );
  // Not twice, but others beside it, up to three.
  expect(await startRun(7)).toBe(false);
  expect(await startRun(8)).toBe(true);
  expect(await startRun(9)).toBe(true);
  expect(await startRun(10)).toBe(false);
  expect(get().running).toEqual([7, 8, 9]);
});

test("what a model writes is split into simple blocks", () => {
  const text =
    "Two things:\n\n- **one**\n- two\n  goes on\n\n## Next\n1. a\n2. b\n```js\nlet x;\n\n- y\n```\nend\nof it";
  expect(blocks(text)).toEqual([
    { kind: "text", text: "Two things:" },
    { kind: "list", ordered: false, items: ["**one**", "two goes on"] },
    { kind: "head", text: "Next" },
    { kind: "list", ordered: true, items: ["a", "b"] },
    { kind: "code", text: "let x;\n\n- y", name: "js" },
    { kind: "text", text: "end\nof it" },
  ]);
  expect(blocks("```\nstill writing")).toEqual([{ kind: "code", text: "still writing" }]);
});

test("durations read like a person would say them", () => {
  expect([400, 12_300, 108_000, 4_000_000].map(duration)).toEqual([
    "0.4 s",
    "12 s",
    "1 min 48 s",
    "1 h 6 min",
  ]);
});

test("what was said meanwhile waits until the agent has read it", async () => {
  vi.spyOn(api, "sayToRun").mockResolvedValue();
  await sayToRun(7, "also this");
  expect(get().queued[7]).toEqual(["also this"]);
  const body = { kind: "user", text: "also this" } as const;
  onAgentEvent({ task: 7, type: "step", step: { ...say(5, ""), body } });
  expect(get().queued[7]).toEqual([]);
});

test("a conversation is copied as Markdown", () => {
  const steps: Step[] = [
    { ...say(1, ""), body: { kind: "user", text: "Fix it" } },
    say(2, "Done."),
    { ...say(3, ""), body: { kind: "plan", steps: ["a", "b"], done: 1 } },
  ];
  expect(conversationText("Name", steps)).toBe(
    "# Name\n\n## You\n\nFix it\n\nDone.\n\n- [x] a\n- [ ] b\n",
  );
});

test("@ and / are noticed only where they make sense", () => {
  expect(trigger("look at @sr", 11)).toEqual({ kind: "file", word: "sr", from: 8 });
  expect(trigger("mail me@home", 12)).toBeNull();
  expect(trigger("/und", 4)).toEqual({ kind: "command", word: "und", from: 0 });
  expect(trigger("a/b", 3)).toBeNull();
  expect(trigger("/undo now", 9)).toBeNull();
});

test("usage is added up, also for days without any", () => {
  const row = { day: "2026-12-20", model: "a", project: "p", runs: 1, requests: 2, tokens_read: 5 };
  const rest = {
    tokens_written: 1,
    write_ms: 0,
    work_ms: 9,
    edits: 0,
    added: 2,
    removed: 0,
    commands: 0,
  };
  const sum = addUp([
    { ...row, ...rest },
    { ...row, ...rest },
  ]);
  expect([sum.runs, sum.tokens_read, sum.added]).toEqual([2, 10, 4]);
  expect(lastDays(3, new Date(2026, 2, 1))).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
});

test("each setting falls back on its own", () => {
  const s = parseSettings(
    JSON.stringify({ zoom: 7, chatWidth: "wide", closed: [1], rounds: 100, think: "maybe" }),
  );
  expect(s).toEqual({ ...defaultSettings, chatWidth: "wide", rounds: 100 });
  expect(parseSettings("{broken")).toEqual(defaultSettings);
});

test("large numbers stay short", () => {
  expect([940, 1000, 12_440, 250_000, 999_990, 3_100_000].map(short)).toEqual([
    "940",
    "1K",
    "12.4K",
    "250K",
    "1M",
    "3.1M",
  ]);
});

test("Ollama starting and closing is noticed without a click", async () => {
  vi.useFakeTimers();
  try {
    const alive = vi.spyOn(api, "ollamaAlive").mockResolvedValue(true);
    const status = vi
      .spyOn(api, "ollamaStatus")
      .mockResolvedValue({ state: "running", models: [] });
    set({ ollama: { state: "not_found" } });
    const stop = watchOllama(1000);
    await vi.advanceTimersByTimeAsync(1100);
    expect(get().ollama?.state).toBe("running");
    await vi.advanceTimersByTimeAsync(3000);
    expect(status).toHaveBeenCalledTimes(1);
    alive.mockResolvedValue(false);
    status.mockResolvedValue({ state: "not_found" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(get().ollama?.state).toBe("not_found");
    alive.mockClear();
    set({ running: [7] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(alive).not.toHaveBeenCalled();
    stop();
  } finally {
    vi.useRealTimers();
  }
});

test("old and new lines stand next to each other with the right numbers", () => {
  // Two lines were added further up, so old numbers are two lower.
  const rows = pairs(
    [
      [" ", 12, "a"],
      ["-", 11, "b"],
      ["-", 12, "c"],
      ["+", 13, "B"],
      [" ", 14, "d"],
    ],
    -2,
  );
  expect(rows.map(([l, r]) => [l?.[1] ?? null, r?.[1] ?? null])).toEqual([
    [10, 12],
    [11, 13],
    [12, null],
    [13, 14],
  ]);
});

const user = (id: number, text: string): Step => ({
  ...say(id, ""),
  turn: 0,
  body: { kind: "user", text },
});

test("a copied conversation leaves out what a changed message replaced", () => {
  const steps: Step[] = [
    user(1, "first try"),
    say(2, "old answer"),
    { ...say(3, ""), body: { kind: "rewound", from: 1 } },
    user(4, "second try"),
  ];
  const text = conversationText("Task", steps);
  expect(text).toContain("second try");
  expect(text).not.toMatch(/first try|old answer/);
});

test("a fork takes along what came before, and the message lands in its box", async () => {
  const steps = [user(1, "one"), say(2, "ok"), user(3, "two")];
  set({ histories: { 7: { ...none, steps } } });
  const fork = vi.spyOn(api, "forkTask").mockResolvedValue({ ...task, id: 8 });
  vi.spyOn(api, "listTasks").mockResolvedValue([{ ...task, id: 8 }, task]);
  await forkMessage(7, steps[2] as Step);
  expect(fork).toHaveBeenCalledWith(1, 7, 3);
  expect(get().task).toBe(8);
  expect(get().drafts["reply-8"]?.request).toBe("two");
});

test("a fork of the first message is a new task, and keeps what was being written", async () => {
  const steps = [user(1, "one"), say(2, "ok")];
  set({
    task: 7,
    histories: { 7: { ...none, steps } },
    drafts: { new: { request: "half an idea", files: [] } },
  });
  const fork = vi.spyOn(api, "forkTask");
  await forkMessage(7, steps[0] as Step);
  expect(fork).not.toHaveBeenCalled();
  expect(get().task).toBeNull();
  expect(get().drafts.new?.request).toBe("half an idea\n\none");
});

test("usage is compared with the time before only when there is something to compare", () => {
  expect(change(150, 100)).toBe("+50 %");
  expect(change(50, 100)).toBe("-50 %");
  expect(change(100, 100)).toBe("as before");
  expect(change(5, 0)).toBeNull();
  expect(change(0, 5)).toBeNull();
});

test("days in a row are counted, and a day that just began does not end them", () => {
  const today = new Date(2026, 11, 22);
  const days = (...all: string[]) => new Set(all.map((d) => `2026-12-${d}`));
  expect(streaks(days("20", "21", "22"), today)).toEqual({ longest: 3, now: 3 });
  expect(streaks(days("20", "21"), today)).toEqual({ longest: 2, now: 2 });
  expect(streaks(days("10", "11", "12", "20"), today)).toEqual({ longest: 3, now: 0 });
  expect(streaks(new Set(), today)).toEqual({ longest: 0, now: 0 });
});
