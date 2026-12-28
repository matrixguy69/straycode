import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type Made, type ProjectRow } from "../lib/api";
import { STARTERS } from "../lib/starters";
import type { Thing } from "../lib/things";
import { defaultSettings, type Settings } from "../state/settings";
import { get, set, useApp } from "../state/store";
import { StreetShelf, WISHES, wishesFor } from "./street/Shelf";
import { TitleBar } from "./TitleBar";
import { Welcome } from "./Welcome";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ isMaximized: async () => false }),
}));

beforeEach(() => {
  // What the stand-in browser lacks: a canvas, the screen's scale, sizes that change.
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
  set({ boot: "ready" });
  vi.spyOn(api, "saveSettings").mockResolvedValue();
  vi.spyOn(api, "saveWorkspace").mockResolvedValue();
  vi.spyOn(api, "library").mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settings = (more: Partial<Settings>) => set({ settings: { ...defaultSettings, ...more } });
const button = (name: string | RegExp) => screen.getByRole("button", { name });

// ---------- The first question ----------

test.each([
  [/^I'm new to this/, false],
  [/^I can code/, true],
])("the first question: %s is kept at once", async (name, coder) => {
  render(<Welcome />);
  expect(screen.getAllByRole("button", { name: /^I/ })).toHaveLength(2);
  await userEvent.click(button(name));
  expect(get().settings).toMatchObject({ coder, chosen: true });
  const saved = vi.mocked(api.saveSettings).mock.lastCall?.[0] ?? "{}";
  expect(JSON.parse(saved)).toMatchObject({ coder, chosen: true });
});

test("the first question works with the keyboard, and nothing looks chosen before", async () => {
  render(<Welcome />);
  expect(document.activeElement).toBe(screen.getByRole("main"));
  await userEvent.tab();
  expect(document.activeElement).toBe(button(/^I'm new to this/));
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  expect(get().settings.coder).toBe(true);
});

// ---------- The bar of the window ----------

test("before the answer the bar has only the window's own buttons", () => {
  render(<TitleBar />);
  expect(screen.getAllByRole("button")).toHaveLength(3);
});

test("both faces have the same switch, and it leads to the other one", async () => {
  settings({ chosen: true });
  render(<TitleBar />);
  const pressed = (name: string) => button(name).getAttribute("aria-pressed");
  expect([pressed("Beginner"), pressed("Coder")]).toEqual(["true", "false"]);
  await userEvent.click(button("Coder"));
  expect(get().settings.coder).toBe(true);
  expect([pressed("Beginner"), pressed("Coder")]).toEqual(["false", "true"]);
  expect(screen.queryByRole("button", { name: "My things" })).toBeNull();
  await userEvent.click(button("Beginner"));
  expect(get().settings.coder).toBe(false);
});

test("pressing the face one is in already leaves the page alone", async () => {
  settings({ chosen: true });
  set({ view: "library" });
  render(<TitleBar />);
  await userEvent.click(button("Beginner"));
  expect(get().view).toBe("library");
});

test("My things says how many there are, as the page behind it counts them", async () => {
  settings({ chosen: true });
  const project = (id: number, available = true): ProjectRow => ({
    id,
    path: `C:/${id}`,
    name: `p${id}`,
    available,
  });
  const page = (at: string) =>
    ({ project: 1, task: 1, page: at, title: at, name: "p1", picture: "", at: 1 }) as Made;
  vi.mocked(api.library).mockResolvedValue([page("a.html"), page("b.html")]);
  set({ projects: [project(1), project(2), project(3, false)] });
  render(<TitleBar />);
  const mine = button("My things");
  // Two pages of one project are one thing, and what is gone does not count.
  await waitFor(() => expect(within(mine).getByText("2")).toBeTruthy());
  await userEvent.click(mine);
  expect(get().view).toBe("library");
  expect(mine.getAttribute("aria-current")).toBe("page");
});

// ---------- The shelf ----------

const thing = (name: string): Thing => ({
  key: "1",
  project: 1,
  name,
  starter: undefined,
  task: null,
  page: null,
  picture: null,
  at: null,
});
const games = () =>
  within(screen.getByRole("navigation", { name: "Open one now" })).queryAllByRole("button");

test("the shelf waits until it is known what there is, so nothing jumps aside", () => {
  const { rerender } = render(<StreetShelf things={null} width={1200} />);
  expect(games()).toHaveLength(0);
  expect(button(WISHES[0] ?? "")).toBeTruthy();
  rerender(<StreetShelf things={[]} width={1200} />);
  expect(games()).toHaveLength(7);
  expect(screen.queryByRole("button", { name: /^Go on/ })).toBeNull();
});

test("the last thing comes first, opens, and is not there twice", async () => {
  const open = vi.spyOn(api, "openProject").mockReturnValue(new Promise(() => {}));
  render(<StreetShelf things={[thing("Snake"), thing("Taco shop")]} width={1900} />);
  expect(games()[0]?.getAttribute("aria-label")).toBe("Go on with Snake");
  expect(screen.queryByRole("button", { name: "Play Snake" })).toBeNull();
  await userEvent.click(button("Go on with Snake"));
  expect(open).toHaveBeenCalledExactlyOnceWith(1);
});

test("the shelf holds what the width has room for, and always a way to the rest", async () => {
  const { rerender } = render(<StreetShelf things={[]} width={680} />);
  expect(games()).toHaveLength(4);
  rerender(<StreetShelf things={[]} width={3000} />);
  // A bot needs a terminal, so it is nothing for here.
  expect(games()).toHaveLength(STARTERS.filter((s) => s.group !== "Code").length + 1);
  expect(button("Open About me")).toBeTruthy();
  await userEvent.click(button("All of them"));
  expect(get().view).toBe("starters");
});

test("a game opens with one press; while something opens, nothing else can", async () => {
  const open = vi.spyOn(api, "openStarter").mockReturnValue(new Promise(() => {}));
  render(<StreetShelf things={[]} width={1200} />);
  await userEvent.click(button("Play Snake"));
  expect(open).toHaveBeenCalledWith("snake", false);
  expect(button("Play Snake").getAttribute("aria-busy")).toBe("true");
  expect(games().every((g) => (g as HTMLButtonElement).disabled)).toBe(true);
});

test("an idea fills the box and sends nothing; own words are never replaced", async () => {
  const save = vi.spyOn(api, "saveTask");
  render(<StreetShelf things={[]} width={1200} />);
  const [first = "", second = ""] = WISHES;
  await userEvent.click(button(first));
  expect(get().drafts.new?.request).toBe(first);
  await userEvent.click(button(second));
  expect(get().drafts.new?.request).toBe(second);
  expect(save).not.toHaveBeenCalled();
  const ideas = screen.getByRole("list", { name: "Ideas to ask for" });
  expect(ideas.classList.contains("invisible")).toBe(false);
  set({ drafts: { new: { ...get().drafts.new!, request: "my own idea" } } });
  await waitFor(() => expect(ideas.classList.contains("invisible")).toBe(true));
});

test("ideas that do not fit are left out, and one always stays", () => {
  expect(wishesFor(1200)).toEqual(WISHES);
  expect(wishesFor(720).length).toBeLessThan(WISHES.length);
  expect(wishesFor(100)).toHaveLength(1);
});
