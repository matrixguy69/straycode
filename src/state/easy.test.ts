import { beforeEach, expect, type MockInstance, test, vi } from "vitest";
import {
  api,
  type OllamaStatus,
  type Run,
  type Service,
  type Services,
  type Task,
} from "../lib/api";
import { chooseFace, resetSettings, saveDraft } from "./actions";
import {
  goOnFree,
  leaveWish,
  sendDraft,
  sendWish,
  showLimit,
  startRun,
  tellWhenBack,
  tryAgain,
  willTell,
} from "./agent";
import { commandsNow, handleKey } from "./commands";
import { defaultSettings, parseSettings } from "./settings";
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

test("a wish that has only just become a game is not asked about", async () => {
  // Its run ended with the offer of a place of its own; nothing has answered yet.
  const past = { ...run, id: 3, state: "done", model: "auto" } as Run;
  const offer = { id: 9, run: 3, body: { kind: "offer", name: "Snake cat" } } as never;
  const history = { runs: [past], steps: [offer], undoable: [], undone: [], live: null };
  set({
    services: online(kilo),
    tasks: [task({ model: "auto", state: "done" })],
    histories: { 7: history as never },
  });
  expect(await startRun(7)).toBe(true);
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

test("everybody is asked once whether they can code, and both answers are kept", () => {
  expect(get().settings.chosen).toBe(false);
  // Whoever had the app before is asked as well.
  expect(parseSettings('{"since":11,"coder":false}').chosen).toBe(false);
  set({ view: "library" });
  chooseFace(true);
  expect(get().settings).toMatchObject({ coder: true, chosen: true });
  expect(get().view).toBe("agent");
  chooseFace(false);
  expect(get().settings).toMatchObject({ coder: false, chosen: true });
});

test("the switch leaves the settings open, and lets what was written stand", () => {
  write("a cat game");
  set({ view: "settings" });
  chooseFace(true);
  expect(get().view).toBe("settings");
  expect(get().drafts.new?.request).toBe("a cat game");
});

test("resetting the settings asks nothing again and takes no tools away", () => {
  set({ settings: { ...defaultSettings, coder: true, chosen: true, zoom: 150 } });
  resetSettings();
  expect(get().settings).toMatchObject({ coder: true, chosen: true, zoom: 100 });
});

const press = (key: string, more: KeyboardEventInit = {}) =>
  handleKey(new KeyboardEvent("keydown", { key, ctrlKey: true, ...more }));

test("behind the first question shortcuts open nothing, only the size changes", () => {
  for (const key of [",", "k", "n"]) expect(press(key), key).toBe(true);
  expect(get()).toMatchObject({ view: "agent", palette: null });
  expect(press("=")).toBe(true);
  expect(get().settings.zoom).toBe(110);
});

test("shortcuts for files and Git do nothing without I can code, and never reach the web view", () => {
  set({ settings: { ...defaultSettings, chosen: true } });
  for (const key of ["e", "`", "p", "w", "s", "m"]) expect(press(key), key).toBe(true);
  expect(handleKey(new KeyboardEvent("keydown", { key: "F5" }))).toBe(true);
  expect(get()).toMatchObject({ palette: null, committing: false, terminal: false });
  expect(press("k")).toBe(true);
  expect(get().view).toBe("library");
  expect(commandsNow().map((c) => c.title)).not.toContain("Commit changes with Git");

  set({ view: "agent", settings: { ...defaultSettings, coder: true, chosen: true } });
  press("k");
  expect(get().palette).toBe("all");
});

const failed = () => {
  const now = Date.now();
  const past = { ...run, state: "failed", model: "kilo::a", started: now - 9000 } as Run;
  const day = {
    service: "kilo",
    requests: 1,
    failed: 1,
    tokens_read: 0,
    tokens_written: 0,
    dollars: 0,
    last_good: null,
    last_problem: { at: now - 1000, kind: "used_up", text: "" },
    meter: null,
  };
  vi.spyOn(api, "usageToday").mockResolvedValue([day]);
  set({
    services: online(kilo),
    task: 7,
    tasks: [task({ model: "kilo::a", state: "failed" })],
    histories: { 7: { runs: [past], steps: [], undoable: [], undone: [], live: null } },
  });
};

test("a run that used up the free amount shows the ways on, but never over something else", async () => {
  failed();
  set({ connecting: "openrouter" });
  await showLimit(7);
  expect(get().limit).toBeNull();
  set({ connecting: null, view: "library" });
  await showLimit(7);
  expect(get().limit).toBeNull();
  set({ view: "agent", task: null });
  await showLimit(7);
  expect(get().limit).toBeNull();
  set({ task: 7 });
  await showLimit(7);
  expect(get().limit).toEqual({ task: 7, kind: "used_up", services: ["kilo"] });
});

test("trying again asks the same service once more, and going on takes what is free", async () => {
  failed();
  await showLimit(7);
  expect(await startRun(7)).toBe(false);
  leaveWish();
  expect(await tryAgain(7)).toBe(true);
  expect(get().tasks[0]?.model).toBe("kilo::a");
  set({ running: [], ollama: here });
  expect(await goOnFree(7)).toBe(true);
  expect(get().tasks[0]?.model).toBe("auto");
});

test("who waits is told once, when the time has come", () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const at = Date.now() + 60_000;
  tellWhenBack("kilo", "Kilo Gateway", at);
  tellWhenBack("kilo", "Kilo Gateway", at);
  expect(willTell("kilo")).toBe(true);
  vi.advanceTimersByTime(50_000);
  expect(get().notices).toHaveLength(0);
  vi.advanceTimersByTime(30_000);
  expect(get().notices).toHaveLength(1);
  expect(willTell("kilo")).toBe(false);
  vi.useRealTimers();
});
