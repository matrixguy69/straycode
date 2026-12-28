import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type Made, type OpenedProject, type Played, type ProjectRow } from "../lib/api";
import { decideMood, moodDecided } from "../lib/freshMood";
import { GROUPS, STARTERS, starterOf, TAB_FROM } from "../lib/starters";
import { openStarter } from "../state/actions";
import { defaultSettings } from "../state/settings";
import { get, set, useApp } from "../state/store";
import { Library, Starters } from "./Places";
import { StreetPanel } from "./street/Panel";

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
  useApp.setState(useApp.getInitialState(), true);
  set({ boot: "ready", settings: { ...defaultSettings, chosen: true } });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const project = (id: number, name: string, available = true): ProjectRow => ({
  id,
  name,
  path: `C:/${name}`,
  available,
});
const forBeginners = STARTERS.filter((s) => s.group !== "Code");
const listed = () => screen.queryAllByRole("listitem");

test("no group is called School, and a tab holds at least three starters", () => {
  expect(GROUPS).not.toContain("School");
  render(<Starters />);
  const tabs = within(screen.getByRole("group", { name: "Kind" })).getAllByRole("button");
  expect(tabs.map((t) => t.textContent)).toEqual(["All", "Games", "Tools"]);
  for (const g of ["Games", "Tools"] as const)
    expect(forBeginners.filter((s) => s.group === g).length).toBeGreaterThanOrEqual(TAB_FROM);
});

test("every starter stays under All and is found by name, with a tab or without", async () => {
  render(<Starters />);
  expect(listed()).toHaveLength(forBeginners.length);
  await userEvent.type(screen.getByRole("searchbox"), "stream");
  expect(listed()).toHaveLength(1);
  expect(screen.getByText("Stream overlay")).toBeTruthy();
});

test.each([
  ["games", ["Flag quiz", "Snake"], ["Quiz maker", "Habit tracker"]],
  ["pages", ["Quiz maker", "Habit tracker", "Stream overlay", "About me"], ["Flag quiz"]],
] as const)("the house %s holds its own", (house, has, lacks) => {
  render(<StreetPanel house={house} things={[]} close={() => {}} />);
  expect(screen.getByRole("dialog", { name: house === "games" ? "Games" : "Tools" })).toBeTruthy();
  const row = (name: string) => screen.queryByRole("option", { name: new RegExp(`^${name}`) });
  for (const title of has) expect(row(title), title).toBeTruthy();
  for (const title of lacks) expect(row(title), title).toBeNull();
});

test("a folder is known as a copy of its starter by its name", () => {
  expect(starterOf("snake")?.title).toBe("Snake");
  expect(starterOf("school-quiz-12")?.title).toBe("Quiz maker");
  for (const name of ["snake-game", "my snake", "snake-"]) expect(starterOf(name)).toBeUndefined();
});

test("a fresh one is its own button, only where there is a copy", async () => {
  const open = vi.spyOn(api, "openStarter").mockReturnValue(new Promise(() => {}));
  set({ projects: [project(1, "snake-2"), project(2, "taco-shop", false)] });
  render(<Starters />);
  expect(screen.getAllByRole("button", { name: /^Start a fresh/ })).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Start a fresh Snake" }));
  expect(open).toHaveBeenCalledWith("snake", true);
});

const answers = (changed: boolean) => {
  const opened = {
    id: 1,
    name: "snake",
    path: "C:/snake",
    chats: false,
    workspace: JSON.stringify({ task: 7 }),
    changed,
  } as OpenedProject & { changed: boolean };
  vi.spyOn(api, "openStarter").mockResolvedValue(opened);
  vi.spyOn(api, "listTasks").mockResolvedValue([{ id: 7 } as never]);
  vi.spyOn(api, "listProjects").mockResolvedValue([]);
  for (const call of ["saveWorkspace", "saveSettings", "stopPrograms"] as const)
    vi.spyOn(api, call).mockResolvedValue();
};

test.each([
  [false, null, 0],
  [true, 7, 1],
])("opened again, changed: %s, shows conversation %s", async (changed, task, notices) => {
  answers(changed);
  await openStarter("snake");
  expect(get()).toMatchObject({ starter: "snake", task });
  expect(get().notices.filter((n) => n.text.includes("Start fresh"))).toHaveLength(notices);
});

const wish = (gameMood: "chill" | "normal" | "insane", more = {}) =>
  set((s) => ({ settings: { ...s.settings, gameMood, ...more } }));

test("an untouched copy gets the mood from the settings before it is shown", async () => {
  answers(false);
  wish("insane");
  const put = vi.spyOn(api, "setMood").mockImplementation(async () => {
    expect(get().project).toBeNull();
    return [];
  });
  await openStarter("snake");
  expect(put).toHaveBeenCalledExactlyOnceWith(1, null, "insane");
  expect(moodDecided("C:/snake")).toBe("given");
});

test.each([
  ["normal is how it comes", false, "normal", null, false],
  ["somebody changed the copy", true, "insane", null, false],
  ["somebody chose by hand, and it happens to be as at first", false, "insane", "own", false],
  ["they ask for a fresh one", false, "insane", "own", true],
] as const)("the mood: %s", async (why, changed, mood, how, fresh) => {
  answers(changed);
  wish(mood);
  if (how) decideMood("C:/snake", how);
  const put = vi.spyOn(api, "setMood").mockResolvedValue([]);
  await openStarter("snake", fresh);
  expect(put, why).toHaveBeenCalledTimes(fresh ? 1 : 0);
});

test("people who code get their starters as they are, and one without moods opens too", async () => {
  answers(false);
  const put = vi.spyOn(api, "setMood").mockRejectedValue({ code: "not_found", message: "none" });
  wish("chill", { coder: true });
  await openStarter("snake");
  expect(put).not.toHaveBeenCalled();
  wish("chill", { coder: false });
  await openStarter("snake");
  expect(put).toHaveBeenCalledOnce();
  expect(get().starter).toBe("snake");
  expect(moodDecided("C:/snake")).toBeNull();
});

test("a copy that only got its mood is not called changed by the person", async () => {
  answers(true);
  vi.mocked(api.listTasks).mockResolvedValue([]);
  decideMood("C:/snake", "given");
  const said = () => get().notices.filter((n) => n.text.includes("Start fresh")).length;
  await openStarter("snake");
  expect(said()).toBe(0);
  // The cat changed something there.
  vi.mocked(api.listTasks).mockResolvedValue([{ id: 7 } as never]);
  await openStarter("snake");
  expect(said()).toBe(1);
});

const played = (project: number, best: number | null, unit = "points"): Played => ({
  project,
  best,
  last: null,
  unit,
  rounds: 1,
  opened: 1,
  played: 1,
});

test("a starter's card shows the best score of the copy it opens", async () => {
  vi.spyOn(api, "plays").mockResolvedValue([
    played(1, 12),
    played(2, 99),
    played(3, null),
    played(4, 50, "$"),
  ]);
  set({
    projects: [
      project(1, "snake-2"),
      project(2, "snake"),
      project(3, "night-drive"),
      project(4, "taco-shop", false),
    ],
  });
  render(<Starters />);
  expect(await screen.findByText("Best: 12 points")).toBeTruthy();
  expect(screen.getAllByText(/^Best: /)).toHaveLength(1);
});

test("the library of coders shows the best score once for each project", async () => {
  const made = (project: number, page: string, title: string): Made => ({
    project,
    page,
    title,
    name: title,
    task: 1,
    picture: "",
    at: Date.now(),
  });
  vi.spyOn(api, "library").mockResolvedValue([
    made(1, "about.html", "About it"),
    made(1, "index.html", "Space race"),
    made(2, "index.html", "Other"),
  ]);
  vi.spyOn(api, "plays").mockResolvedValue([
    played(1, 340, "m"),
    // A page can call its unit anything. That is not shown.
    played(2, 7, "<b>free</b>"),
  ]);
  set({ settings: { ...defaultSettings, chosen: true, coder: true } });
  render(<Library />);
  const card = async (name: RegExp) => (await screen.findByRole("button", { name })).textContent;
  expect(await card(/Space race/)).toContain("Best: 340 m, just now");
  expect(await card(/About it/)).not.toContain("Best");
  expect(await card(/^Other/)).toContain("Best: 7, just now");
});

test("beginners get My things on one large screen instead", async () => {
  vi.spyOn(api, "library").mockResolvedValue([]);
  vi.spyOn(api, "plays").mockResolvedValue([played(2, 7, "<b>free</b>")]);
  set({ projects: [project(2, "snake"), project(3, "taco-shop")] });
  render(<Library />);
  expect(screen.getByRole("heading", { name: "My things" })).toBeTruthy();
  expect((await screen.findByRole("option", { name: /^Snake/ })).textContent).toMatch(/Best 7$/);
  expect(screen.getByRole("option", { name: /^Taco shop/ }).textContent).not.toContain("Best");
});

test("without an answer about scores the cards are as before", async () => {
  vi.spyOn(api, "plays").mockRejectedValue({ code: "io", message: "no" });
  set({ projects: [project(1, "snake")] });
  render(<Starters />);
  await screen.findByText("Snake");
  expect(screen.queryByText(/^Best: /)).toBeNull();
});
