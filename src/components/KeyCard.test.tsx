import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type OpenedProject, type ToolBody } from "../lib/api";
import { set, useApp } from "../state/store";
import { PlainQuestion } from "./play/PlainQuestion";

const KEY = "MTk4Nj.Gx4-Zz_ab9";
const asks: ToolBody = {
  kind: "tool",
  call: { name: "ask_for_key", args: { name: "DISCORD_TOKEN", reason: "the bot signs in" } },
  state: "waiting",
  title: "Ask for DISCORD_TOKEN",
  result: "",
  question: { why: "the bot signs in", always: false },
};

beforeEach(() => {
  useApp.setState(useApp.getInitialState(), true);
  set({ project: { id: 7, name: "bot", path: "C:/bot", chats: false } as OpenedProject });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("a key goes to the project's file and nowhere else", async () => {
  const save = vi.spyOn(api, "saveProjectKey").mockResolvedValue();
  const answer = vi.spyOn(api, "answerStep").mockResolvedValue();
  render(<PlainQuestion task={3} step={9} body={asks} />);
  const button = screen.getByRole("button", { name: "Save the key" });
  expect(button).toHaveProperty("disabled", true);
  const field = screen.getByRole<HTMLInputElement>("textbox");
  await userEvent.type(field, KEY);
  await userEvent.click(button);
  await waitFor(() => expect(answer).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(7, 3, "", "DISCORD_TOKEN", KEY);
  // The answer that goes to the agent says only yes.
  expect(answer).toHaveBeenCalledWith(3, 9, { answer: "yes" });
  expect(field.value).toBe("");
  expect(JSON.stringify(useApp.getState())).not.toContain(KEY);
  expect(document.body.innerHTML).not.toContain(KEY);
});

test("when it can't be saved, the agent is not told that it is there", async () => {
  vi.spyOn(api, "saveProjectKey").mockRejectedValue({
    code: "forbidden",
    message: ".env is a link or a folder, so no key is written there.",
  });
  const answer = vi.spyOn(api, "answerStep").mockResolvedValue();
  render(<PlainQuestion task={3} step={9} body={asks} />);
  await userEvent.type(screen.getByRole("textbox"), KEY);
  await userEvent.click(screen.getByRole("button", { name: "Save the key" }));
  expect((await screen.findByRole("alert")).textContent).toContain("is a link");
  expect(answer).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(answer).toHaveBeenCalledWith(3, 9, { answer: "no", reason: "" });
});
