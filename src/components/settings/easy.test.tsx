import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type Service, type Today } from "../../lib/api";
import { readBadge } from "../../lib/friend";
import { dyed, frames, PET_COATS } from "../../lib/pets";
import { falling } from "../../lib/streetWeather";
import { defaultSettings, parseSettings, type Settings } from "../../state/settings";
import { get, set, useApp } from "../../state/store";
import { SettingsPage } from "../SettingsPage";
import { isDay } from "../street/useStreetLight";
import { pictureOf } from "./EasyPictures";
import { mayStepAside } from "./usePanelAway";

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
  set({
    boot: "ready",
    view: "settings",
    settings: { ...defaultSettings, chosen: true },
    services: { connected: [], known: [], local_only: false },
  });
  vi.spyOn(api, "saveSettings").mockResolvedValue();
  vi.spyOn(api, "usageToday").mockResolvedValue([]);
  vi.spyOn(api, "canUpdate").mockResolvedValue(false);
  vi.spyOn(api, "things").mockResolvedValue({ path: "", bytes: 0, files: 0, whole: true });
  vi.spyOn(api, "space").mockResolvedValue({ total: 4096, copies: 1024, count: 3, tasks: 2 });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const change = (more: Partial<Settings>) => set((s) => ({ settings: { ...s.settings, ...more } }));
const nav = () => within(screen.getByRole("navigation", { name: "Settings" }));
const open = (page: string) => userEvent.click(nav().getByRole("button", { name: page }));
const saved = () => JSON.parse(vi.mocked(api.saveSettings).mock.lastCall?.[0] ?? "{}");

test("the pages are those for beginners, and nothing of the coder's list is among them", async () => {
  render(<SettingsPage />);
  const names = nav()
    .getAllByRole("button")
    .map((b) => b.textContent);
  const pages = ["You", "Look", "Games", "AI", "My stuff", "Keys", "Notices", "About"];
  expect(names).toEqual(["Back to app", ...pages]);
  for (const name of pages) {
    await open(name);
    const page = screen.getByRole("region", { name });
    if (name !== "About")
      expect(page.textContent).not.toMatch(
        /\bagent\b|terminal\b(?!, Git)|token|VS Code|sidebar|\bdiff|Living background|\brun\b/i,
      );
  }
});

const switches: [page: string, label: string, name: keyof Settings][] = [
  ["Look", "Let it talk", "petTalks"],
  ["Games", "Only the game", "panelAway"],
  ["Games", "Start in full screen", "gameFull"],
  ["Notices", "When it needs me", "alertWaiting"],
  ["Notices", "When it is done", "alertDone"],
  ["Notices", "With a short sound", "sound"],
  ["Notices", "Keep the PC awake", "keepAwake"],
];
test.each(switches)("%s: the switch '%s' changes %s", async (page, label, name) => {
  render(<SettingsPage />);
  await open(page);
  await userEvent.click(screen.getByRole("switch", { name: label }));
  expect(get().settings[name]).toBe(!defaultSettings[name]);
  expect(saved()[name]).toBe(!defaultSettings[name]);
});

const choices: [page: string, label: string, option: string, name: keyof Settings, to: unknown][] =
  [
    ["You", "When the app opens", "Open what I had open last", "startup", "last"],
    ["Look", "Theme", "Forest", "theme", "forest"],
    ["Look", "Colour", "Pink", "accent", "pink"],
    ["Look", "Time of day", "By the clock", "streetTime", "clock"],
    ["Look", "Weather", "Snow", "streetWeather", "snow"],
    ["Look", "Who sits on the message box", "Robot", "pet", "robot"],
    ["Look", "Its coat", "Smoke", "petCoat", "smoke"],
    ["Keys", "Send with", "Ctrl + Enter", "sendKey", "mod"],
    ["Games", "Sound in games", "On", "gameSound", "on"],
    ["Games", "How loud", "25 %", "gameVolume", 25],
    ["Games", "Move with", "W A S D", "gameKeys", "wasd"],
    ["Games", "Shaking and flashing", "Less", "gameCalm", "less"],
    ["Games", "Mood", "Insane", "gameMood", "insane"],
  ];
test.each(choices)("%s: '%s' can be '%s'", async (page, label, option, name, to) => {
  render(<SettingsPage />);
  await open(page);
  const group = within(screen.getByRole("radiogroup", { name: label }));
  await userEvent.click(group.getByRole("radio", { name: option }));
  expect(get().settings[name]).toBe(to);
  expect(saved()[name]).toBe(to);
});

const lists: [label: string, option: string, name: keyof Settings, to: unknown][] = [
  ["Size of everything", "125 %", "zoom", 125],
  ["Text size in talks", "Large", "chatSize", 16],
  ["Width of talks", "Wide", "chatWidth", "wide"],
  ["Movement", "As little as possible", "motion", "less"],
];
test.each(lists)("Look: '%s' can be '%s'", async (label, option, name, to) => {
  render(<SettingsPage />);
  await open("Look");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: label }), option);
  expect(get().settings[name]).toBe(to);
});

test("Coder is one click away, and leaves the settings open", async () => {
  render(<SettingsPage />);
  await userEvent.click(screen.getByRole("button", { name: /^Coder/ }));
  expect(get().settings.coder).toBe(true);
  expect(get().view).toBe("settings");
  expect(nav().getByRole("button", { name: "Connectors" })).toBeTruthy();
  // What is only for beginners is not in the coder's list either.
  expect(nav().queryByRole("button", { name: "Games" })).toBeNull();
});

test("where there is no street, nothing is offered that would change it", async () => {
  change({ scene: "rain" });
  render(<SettingsPage />);
  await open("Look");
  expect(screen.queryByRole("radiogroup", { name: "Weather" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Bring it back" }));
  expect(get().settings.scene).toBe("street");
  expect(screen.getByRole("radiogroup", { name: "Weather" })).toBeTruthy();
});

test("only the cat has a coat, and nobody can't talk", async () => {
  change({ pet: "none" });
  render(<SettingsPage />);
  await open("Look");
  expect(screen.queryByRole("radiogroup", { name: "Its coat" })).toBeNull();
  expect(screen.queryByRole("switch", { name: "Let it talk" })).toBeNull();
});

test("AI says what is left and where the words go", async () => {
  const kilo = { id: "kilo", name: "Kilo", local: false, models: [] } as unknown as Service;
  const meter = { share: 0.24, used: 12, most: 50, renews: null, source: "reported", seen: 1 };
  const today = { service: "kilo", requests: 12, last_good: 1, last_problem: null, meter } as Today;
  vi.mocked(api.usageToday).mockResolvedValue([today]);
  set({ services: { connected: [kilo], known: [], local_only: false } });
  render(<SettingsPage />);
  await open("AI");
  expect(await screen.findByText("38 of 50 left")).toBeTruthy();
  expect(screen.getByText("What the cat needs goes to Kilo")).toBeTruthy();
  set({ services: { connected: [kilo], known: [], local_only: true } });
  expect(await screen.findByText("Nothing you write or make")).toBeTruthy();
  expect(screen.queryByText("38 of 50 left")).toBeNull();
});

test("My stuff: every button does what it says", async () => {
  const folder = vi.spyOn(api, "openDataFolder").mockResolvedValue();
  const clear = vi.spyOn(api, "clearCopies").mockResolvedValue(3 as never);
  render(<SettingsPage />);
  await open("My stuff");
  await userEvent.click(screen.getByRole("switch", { name: "Say it was made with Straycode" }));
  expect(readBadge()).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Open the folder" }));
  expect(folder).toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Delete all" }));
  // Nothing is deleted before a yes.
  expect(get().dialog).not.toBeNull();
  expect(clear).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "See them" }));
  expect(get().view).toBe("library");
});

test("My stuff: the folder with the things, how much is in it, and the way there", async () => {
  const path = "C:/Users/sam/Documents/Straycode";
  const things = vi.mocked(api.things);
  things.mockResolvedValue({ path, bytes: 3_400_000, files: 12, whole: true });
  const go = vi.spyOn(api, "openThings").mockResolvedValue();
  render(<SettingsPage />);
  await open("My stuff");
  expect(await screen.findByText(path)).toBeTruthy();
  expect(screen.getByText(/^3\.4 MB in 12 files$/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Open their folder" }));
  expect(go).toHaveBeenCalledOnce();
  for (const [more, text] of [
    [{ whole: false }, "More than 3.4 MB in 12 files"],
    [{ files: 0, bytes: 0 }, "Nothing in it yet"],
  ] as const) {
    things.mockResolvedValue({ path, bytes: 3_400_000, files: 12, whole: true, ...more });
    await open("Look");
    await open("My stuff");
    expect(await screen.findByText(text)).toBeTruthy();
  }
  things.mockRejectedValue({ code: "io", message: "no" });
  await open("Look");
  await open("My stuff");
  expect(await screen.findByText("How much is in it could not be found out.")).toBeTruthy();
});

test("You: games may use a name, and it is forgotten when the field is emptied", async () => {
  render(<SettingsPage />);
  const box = screen.getByRole("textbox", { name: "What games call you" });
  await userEvent.type(box, "Sam the cat");
  expect(saved().playerName).toBe("Sam the cat");
  await userEvent.type(box, "x".repeat(60));
  expect(get().settings.playerName).toHaveLength(40);
  await userEvent.clear(box);
  expect(saved().playerName).toBe("");
});

test("Games: scores are cleared only after a yes, and it says what happened", async () => {
  const clear = vi.spyOn(api, "clearScores").mockResolvedValue(2);
  render(<SettingsPage />);
  await open("Games");
  const press = () => userEvent.click(screen.getByRole("button", { name: "Clear all" }));
  const answer = async (yes: boolean) => {
    await press();
    get().dialog?.resolve(yes ? { action: "clear", value: "" } : null);
  };
  await answer(false);
  expect(clear).not.toHaveBeenCalled();
  expect(get().cleared).toBe(0);
  await answer(true);
  await waitFor(() => expect(get().notices.at(-1)?.text).toBe("Cleared in 2 games"));
  // Open previews ended, so everybody asks for their address again.
  expect(get().cleared).toBe(1);
  clear.mockResolvedValue(0);
  await answer(true);
  await waitFor(() => expect(get().notices.at(-1)?.text).toBe("There were no scores to clear"));
});

test("Games: without sound there is nothing to make louder", async () => {
  change({ gameSound: "off" });
  render(<SettingsPage />);
  await open("Games");
  expect(screen.queryByRole("radiogroup", { name: "How loud" })).toBeNull();
});

test("the search finds the new rows, and no picture", async () => {
  render(<SettingsPage />);
  const box = screen.getByRole("searchbox", { name: "Search settings" });
  for (const [word, label] of [
    ["snow", "Weather"],
    ["coat", "Its coat"],
    ["hide panel", "Only the game"],
    ["badge", "Say it was made with Straycode"],
    ["nickname", "What games call you"],
    ["wasd", "Move with"],
    ["highscore", "Best scores"],
    ["documents", "Their folder"],
    ["coder", "How you use it"],
  ] as const) {
    await userEvent.clear(box);
    await userEvent.type(box, word);
    await waitFor(() => expect(screen.getByText(label)).toBeTruthy());
    expect(screen.queryByRole("img")).toBeNull();
  }
});

test("settings of 0.3.0 load unchanged, and the new ones get what they begin with", () => {
  const { panelAway, petCoat, streetTime, streetWeather, ...old } = defaultSettings;
  const mine = { ...old, chosen: true, theme: "mint", pet: "slime", zoom: 110, sound: true };
  expect(parseSettings(JSON.stringify(mine))).toEqual({
    ...mine,
    // The game alone while somebody plays: the playroom the owner chose.
    panelAway: true,
    petCoat: "ginger",
    streetTime: "theme",
    streetWeather: "clear",
  });
  expect(
    parseSettings('{"petCoat":"toString","streetTime":"noon","streetWeather":1,"since":11}'),
  ).toEqual(defaultSettings);
});

test("the street is as light as it should be", () => {
  expect([isDay("theme", true, 0), isDay("theme", false, 12)]).toEqual([true, false]);
  expect([isDay("day", false, 0), isDay("night", true, 12)]).toEqual([true, false]);
  expect([6, 7, 18, 19].map((h) => isDay("clock", false, h))).toEqual([false, true, true, false]);
});

test("rain and snow stay in the picture and move", () => {
  expect(falling("clear", 300, 100, 1)).toEqual([]);
  for (const kind of ["rain", "snow"] as const) {
    for (const t of [0, 0.5, 12.3, 90_000])
      for (const d of falling(kind, 300, 100, t)) {
        expect(d.x).toBeGreaterThanOrEqual(0);
        expect(d.x).toBeLessThan(300);
        expect(d.y + d.h).toBeGreaterThanOrEqual(0);
        expect(d.y).toBeLessThan(100);
      }
    expect(falling(kind, 300, 100, 1)).not.toEqual(falling(kind, 300, 100, 1.5));
  }
});

test("another coat changes the fur and nothing else", () => {
  const cat = frames("cat", "wave");
  expect(dyed(cat, "ginger")).toBe(cat);
  const grey = dyed(cat, "grey");
  expect(grey.flat().some((p) => p.colour === PET_COATS.grey.b)).toBe(true);
  expect(grey.map((f) => f.map((p) => [p.x, p.y]))).toEqual(
    cat.map((f) => f.map((p) => [p.x, p.y])),
  );
});

test("the small street fits every column, in whole pixels of the screen", () => {
  for (const ratio of [1, 1.25, 1.5, 1.75, 2, 2.5])
    for (const width of [280, 400, 480, 560, 700]) {
      const p = pictureOf(width, ratio);
      expect(p, `${width} at ${ratio}`).not.toBeNull();
      if (!p) continue;
      expect(p.shown * ratio).toBeCloseTo(Math.round(p.shown * ratio), 6);
      expect(p.plan.w * p.shown).toBeGreaterThanOrEqual(width - 0.01);
      expect(p.plan.houses.yours.y, `${width} at ${ratio}`).toBeGreaterThanOrEqual(0);
    }
});

test("the panel steps aside only while nothing is asked for", () => {
  change({ panelAway: true });
  set({ task: 4 });
  expect(mayStepAside(get())).toBe(true);
  set({ running: [4] });
  expect(mayStepAside(get())).toBe(false);
  set({ running: [] });
  change({ coder: true });
  expect(mayStepAside(get())).toBe(false);
});
