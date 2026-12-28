import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Anywhere, api, type Made, type Played, type ProjectRow } from "../../lib/api";
import { PLAIN } from "../../lib/starters";
import { defaultSettings } from "../../state/settings";
import { get, set, useApp } from "../../state/store";
import { StreetPanel } from "../street/Panel";
import { MyThings } from "./MyThings";
import { thingsOf } from "./useThings";

/** What the stand-in browser says about the room of an element. Null: nothing. */
let room: { w: number; h: number } | null = null;

beforeEach(() => {
  room = null;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => room?.w ?? 0);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => room?.h ?? 0);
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
  vi.spyOn(api, "library").mockResolvedValue([]);
  vi.spyOn(api, "plays").mockResolvedValue([]);
  vi.spyOn(api, "picture").mockRejectedValue({ code: "io", message: "no" });
  // They never come back, so what was asked for can be seen.
  vi.spyOn(api, "openStarter").mockReturnValue(new Promise(() => {}));
  vi.spyOn(api, "openProject").mockReturnValue(new Promise(() => {}));
  vi.spyOn(api, "saveWorkspace").mockResolvedValue();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const project = (id: number, name: string, available = true): ProjectRow => ({
  id,
  name,
  path: `C:/${name}`,
  available,
});
const made = (project: number, page: string, title: string, at = 1000): Made => ({
  project,
  page,
  title,
  name: "folder",
  task: 7,
  picture: "",
  at,
});
const played = (project: number, more: Partial<Played>): Played => ({
  project,
  best: null,
  last: null,
  unit: "points",
  rounds: 1,
  opened: 1,
  played: Date.now() - 5 * 60_000,
  ...more,
});
const chat = (id: number, request: string): Anywhere =>
  ({ project: 99, chat: true, task: { id, request, title: null, updated: id } }) as Anywhere;

const row = (name: RegExp) => screen.getByRole("option", { name });
const chosen = () => screen.getByRole("option", { selected: true }).textContent;
const main = (name: RegExp) => screen.getByRole("button", { name });

// ---------- The list of things ----------

test("one project is one thing, with the page people mean", () => {
  const all = thingsOf(
    [made(1, "about.html", "About it", 3000), made(1, "index.html", "Space race")],
    [project(1, "race"), project(2, "gone", false)],
  );
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ key: "1/index.html", name: "Space race", page: "index.html" });
});

test("two with the same name are told apart, and what was made is never lost", () => {
  const all = thingsOf(
    [made(9, "index.html", "Old one")],
    [project(1, "snake-2"), project(2, "snake"), project(3, "taco-shop-4")],
  );
  // Number nine is no longer in the list of projects, which has an end.
  expect(all.map((t) => t.name)).toEqual(["Snake 2", "Snake", "Taco shop", "Old one"]);
  expect(all[0]?.starter?.id).toBe("snake");
  // A page nobody knows can't be sent.
  expect(thingsOf([], [project(4, "race")])[0]?.page).toBeNull();
});

// ---------- The page ----------

test("with nothing yet it offers every starter and something to ask", async () => {
  render(<MyThings />);
  expect(await screen.findAllByRole("option")).toHaveLength(PLAIN.length);
  expect(screen.getByRole("group", { name: "Start with one of these" })).toBeTruthy();
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.queryByRole("button", { name: /^More for/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Send to a friend" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Play" }));
  expect(api.openStarter).toHaveBeenCalledWith(PLAIN[0]?.id, false);
});

test("the first press chooses, the second one goes on", async () => {
  set({ projects: [project(1, "snake"), project(2, "night-drive")] });
  vi.mocked(api.plays).mockResolvedValue([played(2, { best: 340, last: 120, unit: "m" })]);
  render(<MyThings />);
  await screen.findByRole("option", { name: /340 m/ });
  expect(chosen()).toContain("Snake");
  // Nothing is known of how it went, so nothing is said.
  expect(screen.queryAllByRole("term")).toHaveLength(0);
  await userEvent.click(row(/Night drive/));
  expect(chosen()).toContain("Night drive");
  expect(screen.getByText("Last time").nextSibling?.textContent).toBe("120 m");
  expect(screen.getByText("Played").nextSibling?.textContent).toBe("Once");
  expect(api.openProject).not.toHaveBeenCalled();
  await userEvent.click(row(/Night drive/));
  expect(api.openProject).toHaveBeenCalledWith(2);
});

test("the mark in a row opens it with one press", async () => {
  set({ projects: [project(1, "snake"), project(2, "night-drive")] });
  render(<MyThings />);
  await screen.findByRole("option", { name: /Night drive/ });
  const mark = row(/Night drive/).querySelector("[data-go]");
  await userEvent.click(mark as Element);
  expect(api.openProject).toHaveBeenCalledWith(2);
});

test("the arrows go through everything, and Enter goes on", async () => {
  set({ projects: [project(1, "snake"), project(2, "night-drive")] });
  render(<MyThings />);
  await screen.findByRole("option", { name: /Night drive/ });
  // It has the keyboard from the start.
  expect(document.activeElement).toBe(row(/Snake/));
  await userEvent.keyboard("{ArrowDown}");
  expect(chosen()).toContain("Night drive");
  await userEvent.keyboard("{ArrowUp}{ArrowUp}");
  expect(chosen()).toContain("Snake");
  // The last rows are things to ask, and what was chosen stays on the screen.
  await userEvent.keyboard("{End}");
  expect(document.activeElement?.textContent).toBe("Give me ten names for a band");
  expect(chosen()).toContain("Snake");
  await userEvent.keyboard("{Home}{ArrowDown}{Enter}");
  expect(api.openProject).toHaveBeenCalledExactlyOnceWith(2);
});

test("where there is only the list, one press opens, and the arrows only move", async () => {
  room = { w: 480, h: 320 };
  set({ projects: [project(1, "snake"), project(2, "night-drive")] });
  render(<MyThings />);
  await screen.findByRole("option", { name: /Night drive/ });
  expect(screen.queryByRole("button", { name: "Go on" })).toBeNull();
  await userEvent.keyboard("{ArrowDown}");
  expect(api.openProject).not.toHaveBeenCalled();
  await userEvent.click(row(/Snake/));
  expect(api.openProject).toHaveBeenCalledWith(1);
});

test("the menu has only what works: a fresh one, and sending", async () => {
  set({ projects: [project(1, "snake"), project(2, "race")] });
  render(<MyThings />);
  await screen.findByRole("option", { name: /race/ });
  await userEvent.click(main(/^More for Snake/));
  const menu = screen.getByRole("menu");
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((i) => i.textContent),
  ).toEqual([
    "Start a fresh one",
    "Send to a friend",
    "Rename",
    "Make a copy",
    "Remove from the list",
  ]);
  await userEvent.click(within(menu).getByRole("menuitem", { name: "Send to a friend" }));
  expect(get().sending).toEqual({ project: 1, task: null, page: "index.html", name: "Snake" });
  // Of the other one nobody knows a page, so there is nothing to send.
  fireEvent.contextMenu(row(/race/));
  await screen.findByRole("menuitem", { name: "Remove from the list" });
  expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
    "Rename",
    "Make a copy",
    "Remove from the list",
  ]);
  expect(chosen()).toContain("race");
  expect(screen.queryByRole("button", { name: "Send to a friend" })).toBeNull();
});

test("many things are found by name, also what was not tried yet", async () => {
  set({ projects: PLAIN.slice(0, 7).map((s, i) => project(i + 1, s.id)) });
  render(<MyThings />);
  await userEvent.type(await screen.findByRole("searchbox"), "about");
  expect(screen.getAllByRole("option")).toHaveLength(1);
  expect(chosen()).toContain("About me");
  await userEvent.type(screen.getByRole("searchbox"), " nowhere");
  expect(screen.queryAllByRole("option")).toHaveLength(0);
  expect(screen.getByText("Nothing here is called that.")).toBeTruthy();
  // The screen shows what it showed, and Enter opens nothing by accident.
  await userEvent.keyboard("{Enter}");
  expect(api.openStarter).not.toHaveBeenCalled();
  expect(api.openProject).not.toHaveBeenCalled();
});

test("a chat that began with hi is called after its question", async () => {
  set({ everywhere: [chat(5, "hi"), chat(4, "hey")] });
  const say = (kind: "user" | "say", text: string) => ({ body: { kind, text } });
  vi.spyOn(api, "taskHistory").mockImplementation(
    async (_, id) =>
      ({
        steps:
          id === 5
            ? [
                say("user", "hi"),
                say("say", "Hey, what's up?"),
                say("user", "why do cats purr"),
                say("say", "Mostly because they are **content**."),
              ]
            : [say("user", "hey"), say("say", "Hello!")],
      }) as never,
  );
  render(<MyThings />);
  const chats = await screen.findByRole("region", { name: "Chats" });
  await waitFor(() =>
    expect(
      within(chats)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Why do cats purrMostly because they are content.", "Short chatHello!"]),
  );
});

// ---------- The panels of the houses ----------

test("a house shows what was used last first, and opens the starter", async () => {
  const things = thingsOf(
    [made(1, "index.html", "Long cat")],
    [project(1, "taco-shop"), project(2, "snake-3")],
  );
  vi.mocked(api.plays).mockResolvedValue([played(1, { best: 143, unit: "$" })]);
  render(<StreetPanel house="games" things={things} close={() => {}} />);
  const first = await screen.findByRole("option", { name: /\$143/ });
  // It says what somebody made out of it.
  expect(first.textContent).toContain("Taco shopLong cat, 5 minutes ago");
  expect(document.activeElement).toBe(first);
  expect(screen.getAllByRole("option")[1]?.textContent).toContain("Snake");
  await userEvent.keyboard("{Enter}");
  expect(api.openStarter).toHaveBeenCalledWith("taco-shop", false);
});

test("Escape and a press outside close a panel, a press on a house does not", async () => {
  const close = vi.fn();
  render(
    <>
      <button type="button" data-house="games">
        Games
      </button>
      <p>Street</p>
      <StreetPanel house="yours" things={[]} close={close} />
    </>,
  );
  expect(document.activeElement?.textContent).toBe("Make the first one");
  await userEvent.click(screen.getByText("Games"));
  expect(close).not.toHaveBeenCalled();
  await userEvent.click(screen.getByText("Street"));
  expect(close).toHaveBeenLastCalledWith(false);
  await userEvent.keyboard("{Escape}");
  expect(close).toHaveBeenLastCalledWith(true);
});

test("a folder of the app's own is deleted only after a yes, and the choice moves on", async () => {
  set({ projects: [project(1, "snake"), project(2, "pet-cat")] });
  vi.spyOn(api, "canDeleteThing").mockResolvedValue(true);
  const gone = vi.spyOn(api, "deleteThing").mockResolvedValue();
  vi.spyOn(api, "listProjects").mockResolvedValue([project(2, "pet-cat")]);
  vi.spyOn(api, "allTasks").mockResolvedValue([]);
  render(<MyThings />);
  await waitFor(() => row(/^Snake/));
  const open = async () => {
    fireEvent.contextMenu(row(/^Snake/));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  };
  await open();
  expect(get().dialog?.title).toBe("Delete Snake?");
  get().dialog?.resolve(null);
  expect(gone).not.toHaveBeenCalled();
  await open();
  get().dialog?.resolve({ action: "delete", value: "" });
  await waitFor(() => expect(gone).toHaveBeenCalledWith(1));
  await waitFor(() => expect(row(/^Snake/).dataset.new).toBe("true"));
  expect(chosen()).toContain("Pet cat");
});

test("a new name is shown in place of the folder's", () => {
  const [thing] = thingsOf([], [{ ...project(1, "snake-2"), given: "My cat game" }]);
  expect(thing?.name).toBe("My cat game");
  expect(thing?.starter?.id).toBe("snake");
});
