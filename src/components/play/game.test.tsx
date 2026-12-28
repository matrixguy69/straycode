import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type Knob, type Mood, type OpenedProject, type Played } from "../../lib/api";
import { moodDecided } from "../../lib/freshMood";
import { INKS } from "../../lib/playKnobs";
import { clearScores } from "../../state/actions";
import { defaultSettings, type Settings } from "../../state/settings";
import { get, set, useApp } from "../../state/store";
import { Playroom } from "../Playroom";

const HOME = "http://127.0.0.1:4100";
const speed = (value: number): Knob => ({
  id: "speed",
  name: "Speed",
  kind: "range",
  min: 1,
  max: 10,
  step: 1,
  value,
});
const colour: Knob = { id: "colour", name: "Colour", kind: "colour", value: INKS[0]![1] };
const sound = (value: boolean): Knob => ({ id: "sound", name: "Sound", kind: "switch", value });
const MOODS: Mood[] = [
  { id: "chill", values: { speed: 2 } },
  { id: "normal", values: { speed: 4 } },
  { id: "insane", values: { speed: 9 } },
];
const snake: Played = {
  project: 1,
  best: 40,
  last: 7,
  unit: "points",
  rounds: 3,
  opened: 1,
  played: 1,
};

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
  // Wide enough for the line under the game.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  useApp.setState(useApp.getInitialState(), true);
  const project = { id: 1, name: "snake", path: "C:/snake", chats: false } as OpenedProject;
  set({
    boot: "ready",
    settings: { ...defaultSettings, chosen: true },
    project,
    starter: "snake",
  });
  vi.spyOn(api, "indexFiles").mockResolvedValue({ files: ["index.html"] } as never);
  vi.spyOn(api, "previewAddress").mockResolvedValue(`${HOME}/index.html`);
  vi.spyOn(api, "knobs").mockResolvedValue([speed(4), colour, sound(false)]);
  vi.spyOn(api, "moods").mockResolvedValue(MOODS);
  vi.spyOn(api, "plays").mockResolvedValue([snake]);
  vi.spyOn(api, "setKnob").mockResolvedValue();
  vi.spyOn(api, "setMood").mockResolvedValue([speed(9), colour, sound(false)]);
  vi.spyOn(api, "saveSettings").mockResolvedValue();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const change = (more: Partial<Settings>) => set((s) => ({ settings: { ...s.settings, ...more } }));

/** The playroom with its game loaded, and everything the game was told. */
async function play(more: Partial<Settings> = {}) {
  change(more);
  render(<Playroom />);
  const frame = await screen.findByTitle<HTMLIFrameElement>("Snake");
  await screen.findByRole("group", { name: "Mood" });
  const page = frame.contentWindow as Window;
  const told = vi.spyOn(page, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const said = (kind: string) =>
    told.mock.calls.map(([m]) => m as Record<string, unknown>).filter((m) => m.straycode === kind);
  return { frame, page, told, said };
}
const hears = (data: unknown, source: unknown, origin = HOME) =>
  act(() => {
    dispatchEvent(
      new MessageEvent("message", { data, origin, source: source as MessageEventSource }),
    );
  });
const over = (score: unknown, unit = "points") => ({
  straycode: "game",
  state: "over",
  score,
  unit,
});
/** Long enough for the next thing a game says to be shown. */
const later = () => act(() => new Promise((done) => setTimeout(done, 130)));
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

test("a loaded game hears every wish, at its own address only, before it begins", async () => {
  const { told } = await play({ gameKeys: "wasd", gameVolume: 50, playerName: "Sam" });
  expect(told.mock.calls[0]).toEqual([
    { straycode: "prefs", volume: 0.5, calm: false, keys: "wasd", name: "Sam" },
    HOME,
  ]);
  expect(told.mock.calls.every(([, to]) => to === (HOME as never))).toBe(true);
});

test("a change of the settings reaches the running game, with all other wishes", async () => {
  const { said } = await play({ playerName: "Sam" });
  const before = said("prefs").length;
  act(() => change({ gameVolume: 25 }));
  expect(said("prefs").slice(before)).toEqual([
    { straycode: "prefs", volume: 0.25, calm: false, name: "Sam" },
  ]);
  // Nothing about games was changed, so nothing is said.
  act(() => change({ zoom: 110 }));
  expect(said("prefs")).toHaveLength(before + 1);
});

test("a page of the person's own server is told nothing", async () => {
  set({
    programs: [{ id: 5, running: true, address: "http://localhost:5173/" } as never],
  });
  change({ playerName: "Sam" });
  render(<Playroom />);
  const frame = await screen.findByTitle<HTMLIFrameElement>("Snake");
  const told = vi.spyOn(frame.contentWindow as Window, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  expect(told.mock.calls.filter(([m]) => m.straycode === "prefs")).toEqual([]);
});

/** The keyboard goes into the game, as with a click into it. */
const goIn = async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  // From a field the click goes through the pane over the game.
  const pane = document.querySelector("[data-pane]");
  if (pane) fireEvent.pointerDown(pane);
  act(() => screen.getByTitle("Snake").focus());
  await act(async () => {
    dispatchEvent(new Event("blur"));
    await new Promise((done) => setTimeout(done, 5));
  });
};
const alone = () => screen.getByRole("main").dataset.alone;

test("a game that ended shows its score and the best one", async () => {
  const { page } = await play();
  const says = () => screen.getByRole("status").textContent;
  await hears(over(12), page);
  expect(says()).toBe("12 points. Your best: 40 points");
  await hears(over(55), page);
  await later();
  expect(says()).toBe("55 points, your best");
  await goIn();
  await hears({ straycode: "game", state: "playing", score: 0, unit: "points" }, page);
  await later();
  expect(says()).toBe("");
  await hears(over(3), page);
  await later();
  expect(says()).toBe("3 points. Your best: 55 points");

  // Another window, another address, or a broken message changes nothing.
  await hears(over(999), window);
  await hears(over(999), null);
  await hears(over(999), page, "http://127.0.0.1:4101");
  await hears(over(999), page, "null");
  await hears({ ...over(999), state: "won" }, page);
  await hears("over", page);
  await hears(null, page);
  await later();
  expect(says()).toBe("3 points. Your best: 55 points");
  await hears(over("<b>1</b>", "<i>"), page);
  await later();
  expect(says()).toBe("");
});

test("while somebody plays only the game is there, and a click beside it brings the rest back", async () => {
  const { page } = await play();
  await goIn();
  // It was only opened: nobody plays yet.
  expect(alone()).toBe("false");
  const playing = { straycode: "game", state: "playing", score: 0, unit: "points" };
  await hears(playing, page);
  expect(alone()).toBe("true");
  expect(document.querySelector("aside")?.hasAttribute("inert")).toBe(true);
  expect(document.documentElement.dataset.playing).toBe("true");
  await hears(over(3), page);
  await later();
  expect(alone()).toBe("false");
  await hears(playing, page);
  await later();
  expect(alone()).toBe("true");
  fireEvent.pointerDown(screen.getByRole("main"));
  expect(alone()).toBe("false");
  // The button that says so does the same, also by keyboard.
  // jsdom leaves the focus in a frame that was blurred, a browser does not.
  act(() => document.querySelector("textarea")?.focus());
  await later();
  await goIn();
  await hears(playing, page);
  await later();
  expect(alone()).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Change the game" }));
  expect(alone()).toBe("false");
});

test("whoever wants the panel to stay keeps it, and so does whoever pointed at something", async () => {
  const { page } = await play({ panelAway: false });
  await goIn();
  await hears({ straycode: "game", state: "playing", score: 0, unit: "points" }, page);
  expect(alone()).toBe("false");
  act(() => change({ panelAway: true }));
  expect(alone()).toBe("true");
  act(() =>
    set({
      drafts: { new: { request: "", files: [], points: [{ kind: "button", way: "a" } as never] } },
    }),
  );
  expect(alone()).toBe("false");
});

test("a page that never stops talking is shown ten times a second at most", async () => {
  const { page } = await play();
  const spy = vi.spyOn(performance, "now").mockReturnValue(5000);
  const timers = vi.spyOn(window, "setTimeout");
  const from = Date.now();
  for (let i = 0; i < 500; i++) await hears(over(i), page);
  // One each tenth of a second, however long a busy PC takes for the 500.
  const most = 1 + Math.ceil((Date.now() - from) / 100);
  const shown = timers.mock.calls.filter(([, ms]) => ms === 100).length;
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThanOrEqual(most);
  spy.mockRestore();
});

test("a mood turns the running game at once, and is written once", async () => {
  const { said } = await play();
  const moods = within(screen.getByRole("group", { name: "Mood" }));
  expect(moods.getAllByRole("button").map((b) => b.textContent)).toEqual([
    "Chill",
    "Normal",
    "Insane",
  ]);
  expect(moods.getByRole("button", { pressed: true }).textContent).toBe("Normal");
  await press("Insane");
  expect(moods.getByRole("button", { pressed: true }).textContent).toBe("Insane");
  // Only what changed: every one of these messages makes the game do something.
  expect(said("knob")).toEqual([{ straycode: "knob", id: "speed", value: 9 }]);
  await waitFor(() => expect(api.setMood).toHaveBeenCalledWith(1, null, "insane"));
  expect(screen.getByRole<HTMLInputElement>("slider", { name: "Speed" }).value).toBe("9");
  expect(moodDecided("C:/snake")).toBe("own");
  // A step of one's own is no mood any more.
  fireEvent.change(screen.getByRole("slider", { name: "Speed" }), { target: { value: "8" } });
  expect(moods.queryByRole("button", { pressed: true })).toBeNull();
});

test("what was turned just before a mood is written before it", async () => {
  await play();
  const order: string[] = [];
  vi.mocked(api.setKnob).mockImplementation(async (_, __, id) => {
    await new Promise((done) => setTimeout(done, 20));
    order.push(id);
  });
  vi.mocked(api.setMood).mockImplementation(async (_, __, id) => {
    order.push(id);
    return [speed(2), colour, sound(false)];
  });
  fireEvent.change(screen.getByRole("slider", { name: "Speed" }), { target: { value: "7" } });
  await press("Chill");
  await waitFor(() => expect(order).toEqual(["speed", "chill"]));
  expect(screen.getByRole<HTMLInputElement>("slider", { name: "Speed" }).value).toBe("2");
});

test("a mood that can't be kept goes back to what is there", async () => {
  await play();
  vi.mocked(api.setMood).mockRejectedValue({ code: "invalid", message: "busy" });
  await press("Insane");
  await waitFor(() => expect(get().notices.at(-1)?.kind).toBe("error"));
  await waitFor(() =>
    expect(screen.getByRole<HTMLInputElement>("slider", { name: "Speed" }).value).toBe("4"),
  );
});

test("a page without moods has no buttons for them", async () => {
  vi.mocked(api.moods).mockResolvedValue([]);
  render(<Playroom />);
  await screen.findByRole("slider", { name: "Speed" });
  expect(screen.queryByRole("group", { name: "Mood" })).toBeNull();
});

test("sound for all games turns the game's own switch, and the switch turns it for all", async () => {
  const { said } = await play({ gameSound: "on" });
  expect(said("prefs")[0]).toMatchObject({ sound: true });
  expect(said("knob")).toEqual([{ straycode: "knob", id: "sound", value: true }]);
  await press("Turn the sound off");
  expect(get().settings.gameSound).toBe("off");
  expect(screen.getByRole("button", { name: "Turn the sound on" })).toBeTruthy();
  expect(said("knob").at(-1)).toMatchObject({ id: "sound", value: false });
});

test("without a wish for all games each keeps its own sound", async () => {
  const { said } = await play();
  expect(said("prefs")[0]).not.toHaveProperty("sound");
  await press("Turn the sound on");
  expect(get().settings.gameSound).toBe("game");
  await waitFor(() => expect(api.setKnob).toHaveBeenCalledWith(1, null, "sound", true));
});

test("cleared scores: the address is asked for again, also when it failed", async () => {
  await play();
  expect(api.previewAddress).toHaveBeenCalledTimes(1);
  vi.mocked(api.previewAddress).mockResolvedValue("http://127.0.0.1:4200/index.html");
  const clear = vi.spyOn(api, "clearScores").mockResolvedValue(2);
  await act(async () => expect(await clearScores()).toBe(2));
  await waitFor(() =>
    expect(screen.getByTitle<HTMLIFrameElement>("Snake").src).toBe(
      "http://127.0.0.1:4200/index.html",
    ),
  );
  expect(api.plays).toHaveBeenCalledTimes(2);
  clear.mockRejectedValue({ code: "io", message: "no" });
  await act(async () => expect(await clearScores()).toBeNull());
  expect(api.previewAddress).toHaveBeenCalledTimes(3);
});

test("a game that is opened fills the screen when that is wished, and only then", async () => {
  await play({ gameFull: true });
  const leave = await screen.findByRole("button", { name: "Leave full screen" });
  await userEvent.click(leave);
  expect(screen.queryByRole("button", { name: "Leave full screen" })).toBeNull();
  // Back from the settings: the same project, not opened anew.
  cleanup();
  await play();
  await later();
  expect(screen.queryByRole("button", { name: "Leave full screen" })).toBeNull();
  cleanup();
  set((s) => ({ project: s.project && { ...s.project } }));
  await play({ gameFull: false });
  expect(screen.queryByRole("button", { name: "Leave full screen" })).toBeNull();
});
