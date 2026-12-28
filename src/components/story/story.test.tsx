import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  api,
  type Knob,
  type OpenedProject,
  type Run,
  type Step,
  type StepBody,
  type Task,
  type TaskHistory,
} from "../../lib/api";
import { defaultSettings } from "../../state/settings";
import { get, set, useApp } from "../../state/store";
import { Playroom } from "../Playroom";

const speed: Knob = {
  id: "speed",
  name: "Speed",
  kind: "range",
  min: 1,
  max: 10,
  step: 1,
  value: 4,
};
const friend: Knob = { id: "friend", name: "Second snake", kind: "switch", value: true };
const task = { id: 1, request: "x", files: [], model: null, state: "done" } as unknown as Task;
let id = 0;
const step = (run: number, body: StepBody): Step => ({ id: ++id, run, turn: 0, created: 0, body });
const run = (n: number, more: Partial<Run> = {}) =>
  ({ id: n, task: 1, state: "done", model: "a", started: 0, ended: 1, note: null, ...more }) as Run;
const wrote = (path: string, line: string): StepBody => ({
  kind: "tool",
  call: { name: "edit_file", args: {} },
  state: "done",
  title: "",
  result: "",
  files: [
    {
      path,
      does: "edit",
      diff: { added: 1, removed: 0, cut: false, hunks: [[["+", 1, line]]] },
    },
  ],
});
const saw = (dead: string[] = []): StepBody => ({
  kind: "tool",
  call: { name: "look", args: {} },
  state: "done",
  title: "",
  result: "",
  looked: {
    page: "index.html",
    title: "Snake",
    errors: [],
    buttons: 1,
    dead,
    phone: true,
    blank: false,
    picture: "now.jpg",
  },
});
const wished = (dead?: string[]): Step[] => [
  step(5, { kind: "user", text: "Add a second snake" }),
  step(5, wrote("knobs.js", '  "friend": { "name": "Second snake" },')),
  step(5, saw(dead)),
  step(5, { kind: "say", text: "There are two of you now.\n\nNext: Let us bite", cut: false }),
];
const history = (more: Partial<TaskHistory>) =>
  ({ runs: [run(5)], steps: wished(), undoable: [5], undone: [], live: null, ...more }) as never;

/** The playroom with one conversation about the snake. */
function open(more: Partial<TaskHistory> = {}, models = 1) {
  const all = history(more);
  vi.spyOn(api, "taskHistory").mockResolvedValue(all);
  set({
    tasks: [task],
    task: 1,
    histories: { 1: all },
    ollama: {
      state: "running",
      models: models ? [{ name: "q", size: 1, remote: false, tools: true, context: null }] : [],
    } as never,
    services: { connected: [], known: [], local_only: false },
  });
  render(<Playroom />);
  return screen.findByRole("region", { name: "What you said, and what came of it" });
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(656);
  useApp.setState(useApp.getInitialState(), true);
  set({
    boot: "ready",
    settings: { ...defaultSettings, chosen: true },
    project: { id: 1, name: "snake", path: "C:/snake", chats: false } as OpenedProject,
  });
  vi.spyOn(api, "indexFiles").mockResolvedValue({ files: ["index.html"] } as never);
  vi.spyOn(api, "previewAddress").mockResolvedValue("http://127.0.0.1:4100/index.html");
  vi.spyOn(api, "knobs").mockResolvedValue([speed, friend]);
  vi.spyOn(api, "moods").mockResolvedValue([]);
  vi.spyOn(api, "plays").mockResolvedValue([]);
  vi.spyOn(api, "picture").mockResolvedValue("data:image/png;base64,");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("a wish is followed by what came of it, with its picture, its checks and its new control", async () => {
  const story = await open();
  const at = within(story);
  expect(at.getByText("Add a second snake")).toBeTruthy();
  expect(at.getByText("There are two of you now.", { exact: false })).toBeTruthy();
  expect(await at.findByRole("img", { name: "Your game after this change" })).toBeTruthy();
  expect(
    within(at.getByRole("list", { name: "What the app checked" }))
      .getAllByRole("listitem")
      .map((l) => l.textContent),
  ).toEqual(["It opens", "The button works", "It fits on a phone"]);
  const fresh = within(await at.findByRole("list", { name: "New controls" }));
  expect(fresh.getByRole("switch", { name: "Second snake" })).toBeTruthy();
  expect(fresh.getByText("New")).toBeTruthy();
  // The others wait in their card, and the new one is not there a second time.
  const card = screen.getByRole("button", { name: /^The controls/ });
  expect(card.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(card);
  expect(screen.getByRole("slider", { name: "Speed" })).toBeTruthy();
  expect(screen.getAllByRole("switch", { name: "Second snake" })).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Let us bite" })).toBeTruthy();
});

test("it can be taken back and brought back", async () => {
  const go = vi.spyOn(api, "goToVersion").mockResolvedValue({ skipped: [] } as never);
  await open();
  vi.mocked(api.taskHistory).mockResolvedValue(history({ undoable: [], undone: [5] }));
  await userEvent.click(screen.getByRole("button", { name: "Take it back" }));
  expect(go).toHaveBeenCalledWith(1, 1, 0);
  expect(await screen.findByText(/^Taken back/)).toBeTruthy();
  expect(screen.queryByRole("list", { name: "New controls" })).toBeNull();
  expect(screen.getByRole("button", { name: /^How it came/ }).textContent).toContain(
    "How it is now",
  );
  await userEvent.click(screen.getByRole("button", { name: "Bring it back" }));
  expect(go).toHaveBeenLastCalledWith(1, 1, 5);
});

test("what does not work is said, and one press asks for the repair", async () => {
  const at = within(await open({ steps: wished(["Buy"]) }));
  expect(at.getByText(/Changed, but something does not work yet/)).toBeTruthy();
  expect(at.getByText('"Buy" does nothing yet')).toBeTruthy();
  expect(at.getByRole("button", { name: "Repair it" })).toBeTruthy();
});

test("without an AI the controls are open, and the way to one is there", async () => {
  await open({}, 0);
  expect(await screen.findByRole("slider", { name: "Speed" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Connect an AI" }));
  expect(get().wayIn).toBe(true);
});

test("while the cat works the controls rest", async () => {
  set({ running: [1] });
  await open({ runs: [run(5, { state: "working", ended: null })], steps: wished().slice(0, 2) });
  const card = await screen.findByRole("button", { name: /^The controls/ });
  expect(card.textContent).toContain("They rest while the cat is at work");
  await userEvent.click(card);
  expect(screen.getByRole("slider", { name: "Speed" }).closest("[inert]")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Take it back" })).toBeNull();
});

test("something without controls says so little, and offers to get some", async () => {
  vi.mocked(api.knobs).mockResolvedValue([]);
  set({ project: { id: 1, name: "lander", path: "C:/lander", chats: false } as OpenedProject });
  render(<Playroom />);
  const idea = await screen.findByRole("button", {
    name: "Add controls so I can change it myself",
  });
  expect(screen.queryByRole("button", { name: /^The controls/ })).toBeNull();
  await userEvent.click(idea);
  expect(get().drafts.new?.request).toBe("Add controls so I can change it myself");
});

test("in a small window the column can be closed, and a question opens it", async () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(720);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(436);
  await open();
  await userEvent.click(screen.getByRole("button", { name: "Close the controls" }));
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(screen.getByRole("button", { name: "Change it" })).toBeTruthy();
  act(() =>
    set({ histories: { 1: history({ runs: [run(5, { state: "waiting", ended: null })] }) } }),
  );
  await waitFor(() => expect(screen.getByRole("complementary")).toBeTruthy());
});
