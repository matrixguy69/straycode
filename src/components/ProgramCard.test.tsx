import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type Card, type ToolBody } from "../lib/api";
import { useApp } from "../state/store";
import { FOR_THE_BROWSER, showsCard } from "./ProgramCard";
import { PlainQuestion } from "./play/PlainQuestion";

const step = (card: Card, state: ToolBody["state"] = "waiting"): ToolBody => ({
  kind: "tool",
  call: { name: "connect_program", args: { program: "program" in card ? card.program : "" } },
  state,
  title: `Connect ${card.name}`,
  result: "",
  question: { why: "", always: false },
  card,
});
const gdevelop: Card = {
  card: "connect",
  program: "gdevelop",
  name: "GDevelop",
  may: "It can change the open project.",
  steps: ["Open GDevelop.", "Switch it on."],
  command: "http://127.0.0.1:52520/mcp",
  key: "GDevelop shows it in Preferences.",
};
const node: Card = {
  card: "install",
  program: "node",
  name: "Node.js",
  source: "Microsoft's list of programs (winget)",
  commands: ["winget install --id OpenJS.NodeJS.LTS --exact"],
  page: "https://nodejs.org/en/download",
  engine: false,
  loose: false,
};

beforeEach(() => useApp.setState(useApp.getInitialState(), true));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("the key goes to the key store and never into the answer", async () => {
  const save = vi.spyOn(api, "saveProgramKey").mockResolvedValue();
  const answer = vi.spyOn(api, "answerStep").mockResolvedValue();
  render(<PlainQuestion task={3} step={9} body={step(gdevelop)} />);
  const yes = screen.getByRole<HTMLButtonElement>("button", { name: "Yes, use it" });
  expect(yes.disabled).toBe(true);
  expect(screen.getByText("http://127.0.0.1:52520/mcp")).toBeTruthy();
  const box = screen.getByRole<HTMLInputElement>("textbox");
  await userEvent.type(box, "secret-key-1");
  await userEvent.click(yes);
  await waitFor(() => expect(answer).toHaveBeenCalledWith(3, 9, { answer: "yes" }));
  expect(save).toHaveBeenCalledWith("gdevelop", "secret-key-1");
  expect(box.value).toBe("");
  expect(JSON.stringify(useApp.getState())).not.toContain("secret-key-1");
});

test("a key that can't be saved is no yes", async () => {
  vi.spyOn(api, "saveProgramKey").mockRejectedValue({ code: "invalid", message: "Copy it again." });
  const answer = vi.spyOn(api, "answerStep").mockResolvedValue();
  render(<PlainQuestion task={3} step={9} body={step(gdevelop)} />);
  await userEvent.type(screen.getByRole("textbox"), "x");
  await userEvent.click(screen.getByRole("button", { name: "Yes, use it" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Copy it again.");
  expect(answer).not.toHaveBeenCalled();
});

test("installing shows the exact command, and an engine can be left for the browser", async () => {
  const answer = vi.spyOn(api, "answerStep").mockResolvedValue();
  const { unmount } = render(<PlainQuestion task={3} step={9} body={step(node)} />);
  expect(screen.getByText("winget install --id OpenJS.NodeJS.LTS --exact")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Make it for the browser" })).toBeNull();
  unmount();
  const missing: Card = {
    ...node,
    program: "roblox",
    name: "Roblox Studio",
    commands: [],
    engine: true,
  };
  render(<PlainQuestion task={3} step={9} body={step(missing)} />);
  expect(screen.getByRole("heading", { name: "Roblox Studio is missing" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Make it for the browser" }));
  expect(answer).toHaveBeenCalledWith(3, 9, { answer: "no", reason: FOR_THE_BROWSER });
});

test("while it waits, the steps stay in sight and it can go on without", () => {
  const { key: _, ...rest } = gdevelop as Extract<Card, { card: "connect" }>;
  const body = step(rest, "running");
  expect(showsCard(body)).toBe(true);
  expect(showsCard(step(node, "running"))).toBe(false);
  render(<PlainQuestion task={3} step={9} body={body} />);
  expect(screen.getByRole("heading", { name: "Waiting for GDevelop" })).toBeTruthy();
  expect(screen.getByText("Switch it on.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Go on without it" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Yes, use it" })).toBeNull();
});

const search: Card = {
  card: "search",
  name: "Exa search",
  may: "What is searched for goes to Exa.",
  query: "newest version of godot",
  command: "https://mcp.exa.ai/mcp",
};

test("searching needs the tick, and the confirmation is saved before the yes", async () => {
  const order: string[] = [];
  vi.spyOn(api, "agreeToSearch").mockImplementation(async (c) => {
    order.push(`agreed ${c}`);
  });
  vi.spyOn(api, "answerStep").mockImplementation(async (_, __, a) => {
    order.push(a.answer);
  });
  render(<PlainQuestion task={3} step={9} body={step(search)} />);
  const yes = screen.getByRole<HTMLButtonElement>("button", { name: "Yes, search" });
  expect(yes.disabled).toBe(true);
  expect(screen.getByText("newest version of godot")).toBeTruthy();
  await userEvent.click(screen.getByRole("checkbox"));
  await userEvent.click(yes);
  await waitFor(() => expect(order).toEqual(["agreed true", "yes"]));
});

test("a confirmation that can't be saved is no yes to searching", async () => {
  vi.spyOn(api, "agreeToSearch").mockRejectedValue({ code: "storage", message: "Disk full" });
  const answer = vi.spyOn(api, "answerStep").mockResolvedValue();
  render(<PlainQuestion task={3} step={9} body={step(search)} />);
  await userEvent.click(screen.getByRole("checkbox"));
  await userEvent.click(screen.getByRole("button", { name: "Yes, search" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Disk full");
  expect(answer).not.toHaveBeenCalled();
});

test("one yes for several commands shows exactly which", async () => {
  const answer = vi.spyOn(api, "answerStep").mockResolvedValue();
  const body: ToolBody = {
    kind: "tool",
    call: { name: "run_command", args: {} },
    state: "waiting",
    title: "Run npm start",
    result: "",
    command: "npm start",
    question: {
      why: "",
      always: true,
      alike: "ffmpeg -i <clips/*.mp4> <new out/*.mp4>",
      together: ["npm install discord.js", "npm start"],
    },
  };
  render(<PlainQuestion task={3} step={9} body={body} />);
  expect(screen.getByText("npm install discord.js")).toBeTruthy();
  expect(screen.getByText("ffmpeg -i <clips/*.mp4> <new out/*.mp4>")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Yes to all 2 steps" }));
  expect(answer).toHaveBeenCalledWith(3, 9, { answer: "together" });
});
