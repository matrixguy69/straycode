import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type Connector } from "../lib/api";
import { CATALOG } from "../lib/connectorCatalog";
import { ConnectorsPage } from "./ConnectorsPage";

const made: Connector = {
  id: 1,
  name: "GDevelop",
  command: "http://127.0.0.1:52520/mcp",
  enabled: true,
  online: false,
  address: true,
  signed_in: true,
  key_name: null,
};

beforeEach(() => {
  vi.spyOn(api, "connectors").mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Opens an entry of the list and gives back what is in it. */
async function open(name: string) {
  const list = await screen.findByRole("list", { name: "Connectors ready to add" });
  const button = within(list).getByRole("button", { name: new RegExp(`^.?${name}`) });
  await userEvent.click(button);
  return within(button.closest("li") as HTMLElement);
}

test("an engine shows what to do, what can go wrong and the exact line before it is added", async () => {
  const save = vi.spyOn(api, "saveConnector").mockResolvedValue(made);
  render(<ConnectorsPage />);
  const roblox = await open("Roblox Studio");
  const p = CATALOG.find((c) => c.id === "roblox");
  const steps = roblox.getByRole("list", { name: "What to do before adding Roblox Studio" });
  expect(within(steps).getAllByRole("listitem")).toHaveLength(3);
  expect(roblox.getByText(p?.careful ?? "?")).toBeTruthy();
  expect(roblox.getByText("%LOCALAPPDATA%\\Roblox\\mcp.bat")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  await userEvent.click(roblox.getByRole("button", { name: "Add" }));
  expect(save).toHaveBeenCalledWith(null, "Roblox Studio", p?.command, null, null);
});

test("the key of GDevelop goes into its field and only to this PC", async () => {
  const connect = vi.spyOn(api, "connectOnline").mockResolvedValue(made);
  render(<ConnectorsPage />);
  const it = await open("GDevelop");
  expect(it.getByText("The agent talks to GDevelop on this PC, here:")).toBeTruthy();
  const add = it.getByRole("button", { name: "Add" }) as HTMLButtonElement;
  expect(add.disabled).toBe(true);
  await userEvent.type(it.getByLabelText("Key for GDevelop"), "abc123");
  await userEvent.click(add);
  expect(connect).toHaveBeenCalledWith("GDevelop", "http://127.0.0.1:52520/mcp", "abc123");
});

test("one on this PC says that it has its key, not that somebody signed in", async () => {
  vi.mocked(api.connectors).mockResolvedValue([made]);
  render(<ConnectorsPage />);
  const mine = within(await screen.findByRole("list", { name: "Your connectors" }));
  expect(mine.getByText("Has its key")).toBeTruthy();
  expect(mine.queryByText("Signed in")).toBeNull();
});
