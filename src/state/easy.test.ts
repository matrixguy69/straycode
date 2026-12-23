import { beforeEach, expect, type MockInstance, test, vi } from "vitest";
import {
  api,
  type OllamaStatus,
  type Run,
  type Service,
  type Services,
  type Task,
} from "../lib/api";
import { before03, resetSettings, saveDraft } from "./actions";
import { leaveWish, sendDraft, sendWish, startRun } from "./agent";
import { commandsNow, handleKey } from "./commands";
import { defaultSettings } from "./settings";
import { get, set, useApp } from "./store";

// Everything here is without "I can code".

const kilo: Service = {
  id: "kilo",
  name: "Kilo Gateway",
  address: "https://api.kilo.ai",
  local: false,
  router: false,
  mixed: true,
  paid: false,
  training: true,
  fetched: 0,
  models: [{ name: "a", title: null, context: null, tools: true, free: true, price: [0, 0] }],
};
const online = (...connected: Service[]): Services => ({
  connected,
  known: [],
  local_only: false,
});
const here: OllamaStatus = {
  state: "running",
  models: [{ name: "q", size: 1, remote: false, tools: true, context: null }],
};
const task = (more: Partial<Task> = {}): Task => ({
  id: 7,
  request: "a cat game",
  files: [],
  line: 0,
  model: null,
  created: 0,
  updated: 0,
  state: null,
  changed: [],
  title: null,
  pinned: false,
  copy: false,
  ...more,
});
const run = { id: 1, task: 7, state: "working", check: { result: "nothing_changed" } } as Run;

let start: MockInstance<typeof api.runTask>;
let save: MockInstance<typeof api.saveTask>;

beforeEach(() => {
  vi.restoreAllMocks();
  leaveWish();
  useApp.setState(useApp.getInitialState(), true);
  set({
    boot: "ready",
    project: { id: 1, name: "p", path: "C:/p", workspace: null, chats: true },
    ollama: { state: "not_found" },
    services: online(),
  });
  vi.spyOn(api, "saveSettings").mockResolvedValue();
  vi.spyOn(api, "saveWorkspace").mockResolvedValue();
  save = vi
    .spyOn(api, "saveTask")
    .mockImplementation(async (_, id, input) => task({ ...input, id: id ?? 7 }));
  start = vi.spyOn(api, "runTask").mockResolvedValue(run);
});

const write = (request: string, key = "new") =>
  set({ drafts: { [key]: { request, files: [], pictures: ["p.png"] } } });

test("a wish without anything to think with waits in its box, and is sent once", async () => {
  write("a cat game");
  expect(await sendDraft("new")).toBe(false);
  expect(get().wayIn).toBe(true);
  expect(get().drafts.new?.request).toBe("a cat game");
  expect(save).not.toHaveBeenCalled();

  set({ services: online(kilo) });
  await Promise.all([sendWish(), sendWish()]);
  expect(get().wayIn).toBe(false);
  expect(start).toHaveBeenCalledTimes(1);
  // Pictures go along, and nobody was asked which model.
  expect(start.mock.calls[0]?.[4]).toEqual(["p.png"]);
  expect(save.mock.calls[0]?.[2]).toMatchObject({ model: "auto", request: "a cat game" });
  expect(get().drafts.new).toBeUndefined();
});

test("Not now keeps the text and forgets the wish", async () => {
  write("a cat game");
  await sendDraft("new");
  leaveWish();
  expect(get().wayIn).toBe(false);
  expect(get().drafts.new?.request).toBe("a cat game");
  // Something connected later, from the settings, sends nothing by itself.
  set({ services: online(kilo), view: "settings" });
  await sendWish();
  expect(start).not.toHaveBeenCalled();
});

test("used up counts as nothing, unless the user wants to try once more", async () => {
  const now = Date.now();
  set({
    services: online(kilo),
    today: [
      {
        service: "kilo",
        requests: 9,
        failed: 1,
        tokens_read: 0,
        tokens_written: 0,
        dollars: 0,
        last_good: now - 9000,
        last_problem: { at: now - 5000, kind: "used_up", text: "" },
        meter: null,
      },
    ],
  });
  write("more fish");
  expect(await sendDraft("new")).toBe(false);
  expect(get().wayIn).toBe(true);
  await sendWish(true);
  expect(start).toHaveBeenCalledTimes(1);
});

test("the next message of a task waits as well, and its task gets something to think with", async () => {
  set({ tasks: [task()], task: 7 });
  write("faster", "reply-7");
  expect(await sendDraft("reply-7")).toBe(false);
  expect(get().drafts["reply-7"]?.request).toBe("faster");
  set({ services: online(kilo) });
  await sendWish();
  expect(start.mock.calls[0]?.slice(1, 4)).toEqual([7, expect.anything(), "faster"]);
  expect(get().tasks[0]?.model).toBe("auto");
  expect(get().drafts["reply-7"]).toBeUndefined();
});

test("what stayed on this PC does not leave it without a yes", async () => {
  set({ tasks: [task({ model: "q", state: "done" })], services: online(kilo) });
  const going = startRun(7, "more");
  await vi.waitFor(() => expect(get().dialog?.title).toBe("Go on with Kilo Gateway?"));
  get().dialog?.resolve(null);
  expect(await going).toBe(false);
  expect(start).not.toHaveBeenCalled();
  // While it still works, it is simply used.
  set({ ollama: here });
  expect(await startRun(7, "more")).toBe(true);
  expect(get().tasks[0]?.model).toBe("q");
});

test("a talk that Free Auto kept on this PC does not go online without a yes either", async () => {
  const past = { ...run, id: 3, state: "done", model: "auto" } as Run;
  const chosen = { id: 9, run: 3, body: { kind: "chosen", model: "q", why: "" } } as never;
  const history = { runs: [past], steps: [chosen], undoable: [], undone: [], live: null };
  set({
    ollama: here,
    services: online(kilo),
    tasks: [task({ model: "auto", state: "done" })],
    histories: { 7: history as never },
  });
  const going = startRun(7, "more");
  await vi.waitFor(() => expect(get().dialog?.title).toBe("Go on with Kilo Gateway?"));
  get().dialog?.resolve({ action: "stay", value: "" });
  expect(await going).toBe(true);
  expect(get().tasks[0]?.model).toBe("q");
  // Where it was online before, nothing is asked.
  const away = { id: 9, run: 3, body: { kind: "chosen", model: "kilo::a", why: "" } } as never;
  set({
    running: [],
    tasks: [task({ model: "auto", state: "done" })],
    histories: { 7: { ...history, steps: [away] } as never },
  });
  expect(await startRun(7, "more")).toBe(true);
  expect(get().dialog).toBeNull();
});

test("who chose to stay on this PC is asked before the first wish goes online", async () => {
  set({
    services: online(kilo),
    tasks: [task({ model: "auto" })],
    settings: { ...defaultSettings, defaultModel: "q" },
  });
  const going = startRun(7);
  await vi.waitFor(() => expect(get().dialog?.title).toBe("Go on with Kilo Gateway?"));
  get().dialog?.resolve(null);
  expect(await going).toBe(false);
  expect(start).not.toHaveBeenCalled();
});

test("changes are made without a question, whatever was chosen for people who code", async () => {
  set({
    services: online(kilo),
    tasks: [task({ model: "auto" })],
    settings: { ...defaultSettings, agentMode: "auto" },
  });
  await startRun(7);
  expect(start.mock.calls[0]?.[2]).toMatchObject({ mode: "edits", commands: "ask" });
  expect(get().settings.agentMode).toBe("auto");
});

test("with I can code, a new task keeps the model used last", async () => {
  const last = "kilo::a";
  set({ services: online(kilo), settings: { ...defaultSettings, coder: true, model: last } });
  write("x");
  await saveDraft("new");
  expect(save.mock.calls[0]?.[2]).toMatchObject({ model: last });
});

test("the news of 0.3 is only for settings from before it", () => {
  expect(before03(null)).toBe(false);
  expect(before03("damaged")).toBe(false);
  expect(before03("{}")).toBe(true);
  expect(before03('{"since":10}')).toBe(true);
  expect(before03('{"since":11}')).toBe(false);
});

test("resetting the settings does not take the tools away from somebody who codes", () => {
  set({ settings: { ...defaultSettings, coder: true, zoom: 150 } });
  resetSettings();
  expect(get().settings).toMatchObject({ coder: true, zoom: 100 });
});

const press = (key: string, more: KeyboardEventInit = {}) =>
  handleKey(new KeyboardEvent("keydown", { key, ctrlKey: true, ...more }));

test("shortcuts for files and Git do nothing without I can code, and never reach the web view", () => {
  for (const key of ["e", "`", "p", "w", "s", "m"]) expect(press(key), key).toBe(true);
  expect(handleKey(new KeyboardEvent("keydown", { key: "F5" }))).toBe(true);
  expect(get()).toMatchObject({ palette: null, committing: false, terminal: false });
  expect(press("k")).toBe(true);
  expect(get().view).toBe("library");
  expect(commandsNow().map((c) => c.title)).not.toContain("Commit changes with Git");

  set({ view: "agent", settings: { ...defaultSettings, coder: true } });
  press("k");
  expect(get().palette).toBe("all");
});
