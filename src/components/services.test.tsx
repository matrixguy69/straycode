import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import catalogue from "../../config/providers.json";
import {
  AppError,
  api,
  type KnownService,
  type Run,
  type Service,
  type Services,
  type Today,
} from "../lib/api";
import * as agent from "../state/agent";
import { defaultSettings } from "../state/settings";
import { get, set, useApp } from "../state/store";
import { Connect } from "./Connect";
import { LimitWindow } from "./LimitWindow";
import { Trouble } from "./play/Trouble";
import { ServicesPage } from "./ServicesPage";
import { WayIn } from "./WayIn";

/** The real words of the catalogue, in the form the core gives them. */
const known = (id: string): KnownService => {
  const all = catalogue.providers as unknown as Record<string, unknown>[];
  const p = all.find((k) => k.id === id);
  if (!p) throw new Error(`${id} is not in the catalogue`);
  const snake = Object.entries(p).map(([k, v]) => [
    k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
    v,
  ]);
  return {
    preview: false,
    key_optional: false,
    free_trains: false,
    terms_unread: false,
    country: null,
    group: null,
    ...Object.fromEntries(snake),
  } as KnownService;
};
const KNOWN = ["chatgpt", "anthropic", "opencode", "kilo", "openrouter"].map(known);
const service = (id: string, more: Partial<Service> = {}): Service => ({
  id,
  name: known(id).name,
  address: known(id).base_url,
  local: false,
  router: id === "openrouter",
  mixed: known(id).access === "mixed",
  paid: known(id).access === "paid",
  training: false,
  fetched: Date.now(),
  models: [
    {
      name: "m",
      title: null,
      context: null,
      tools: true,
      free: known(id).access === "mixed",
      price: null,
    },
  ],
  ...more,
});
const services = (connected: Service[] = [], local_only = false): Services => ({
  connected,
  known: KNOWN,
  local_only,
});
const today = (service: string, kind: string, renews: number | null = null): Today => ({
  service,
  requests: 3,
  failed: 1,
  tokens_read: 0,
  tokens_written: 0,
  dollars: 0,
  last_good: null,
  last_problem: { at: Date.now() - 1000, kind, text: "" },
  meter:
    renews === null
      ? null
      : { share: 1, used: null, most: null, renews, source: "reported", seen: Date.now() },
});

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const agree = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /18 or older/ });
const face = (coder: boolean) => set({ settings: { ...defaultSettings, chosen: true, coder } });
const last = () => get().notices.at(-1)?.text;

/** What the core says is connected. */
let now: Services;
const put = (s: Services, day: Today[] = []) => {
  now = s;
  vi.mocked(api.usageToday).mockResolvedValue(day);
  set({ services: s, today: day });
};

beforeEach(() => {
  // The stand-in browser has no modal windows.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  useApp.setState(useApp.getInitialState(), true);
  vi.spyOn(api, "usageToday").mockResolvedValue([]);
  vi.spyOn(api, "services").mockImplementation(async () => now);
  vi.spyOn(api, "saveSettings").mockResolvedValue();
  vi.spyOn(api, "pcMemory").mockResolvedValue({ total: 8e9, gpu: 0 });
  vi.spyOn(api, "ollamaStatus").mockResolvedValue({ state: "not_found" });
  vi.spyOn(api, "cancelSignIn").mockResolvedValue();
  vi.spyOn(api, "openServicePage").mockResolvedValue();
  vi.spyOn(api, "chatGptAccount").mockResolvedValue({ email: "a@example.com" });
  set({ boot: "ready", ollama: { state: "not_found" } });
  put(services());
  face(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ---------- Signing in with ChatGPT ----------

test.each([true, false])("ChatGPT has no key field, and needs a yes first (coder: %s)", (coder) => {
  face(coder);
  render(<Connect id="chatgpt" />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByText(/key of my own/)).toBeNull();
  expect(agree().checked).toBe(false);
  expect(button("Continue with ChatGPT").disabled).toBe(true);
  expect(screen.getByText("Preview")).toBeTruthy();
  expect(screen.getByText(/uses up your own ChatGPT plan/)).toBeTruthy();
  expect(
    screen.getByText(/do not say whether text sent this way is used for training/),
  ).toBeTruthy();
  // The age is our rule, so it is not put on OpenAI.
  expect(screen.queryByText(/ChatGPT's own rule/)).toBeNull();
});

test("signing in waits, can be cancelled, and then works", async () => {
  let refuse: (e: unknown) => void = () => {};
  const signIn = vi
    .spyOn(api, "signInChatGpt")
    .mockImplementationOnce(() => new Promise((_, no) => (refuse = no)));
  set({ connecting: "chatgpt" });
  render(<Connect id="chatgpt" />);
  await userEvent.click(agree());
  await userEvent.click(button("Continue with ChatGPT"));
  expect(screen.getByRole("status").textContent).toMatch(/is open in your browser/);
  expect(button("Continue with ChatGPT").disabled).toBe(true);
  await userEvent.click(button("Cancel"));
  expect(api.cancelSignIn).toHaveBeenCalledTimes(1);
  refuse(new AppError("stopped", "Stopped."));
  await waitFor(() => expect(button("Continue with ChatGPT").disabled).toBe(false));
  // Their own cancelling is no error.
  expect(screen.queryByRole("alert")).toBeNull();

  signIn.mockResolvedValueOnce(service("chatgpt"));
  await userEvent.click(button("Continue with ChatGPT"));
  await waitFor(() => expect(get().connecting).toBeNull());
  expect(signIn).toHaveBeenLastCalledWith(true, false);
  expect(last()).toBe("ChatGPT is connected, with 1 model");
});

test("closing the window ends a sign-in that waits", async () => {
  vi.spyOn(api, "signInChatGpt").mockReturnValue(new Promise(() => {}));
  render(<Connect id="chatgpt" />);
  await userEvent.click(button("Close"));
  expect(api.cancelSignIn).not.toHaveBeenCalled();
  await userEvent.click(agree());
  await userEvent.click(button("Continue with ChatGPT"));
  await userEvent.click(button("Close"));
  expect(api.cancelSignIn).toHaveBeenCalledTimes(1);
});

test("an error stays to be read, and another account can be chosen when that was it", async () => {
  const signIn = vi
    .spyOn(api, "signInChatGpt")
    .mockRejectedValueOnce(
      new AppError(
        "model",
        "That is another ChatGPT account than before. To change accounts, choose to sign in with another account.",
      ),
    )
    .mockResolvedValueOnce(service("chatgpt"));
  render(<Connect id="chatgpt" />);
  expect(screen.queryByRole("button", { name: "Use another account" })).toBeNull();
  await userEvent.click(agree());
  await userEvent.click(button("Continue with ChatGPT"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/another ChatGPT account/);
  await userEvent.click(button("Use another account"));
  expect(signIn).toHaveBeenLastCalledWith(true, true);
});

test("a beginner is told that a paid one has to be chosen first", async () => {
  face(false);
  vi.spyOn(api, "signInChatGpt").mockResolvedValue(service("chatgpt"));
  render(<Connect id="chatgpt" />);
  await userEvent.click(agree());
  await userEvent.click(button("Continue with ChatGPT"));
  await waitFor(() => expect(last()).toMatch(/uses it once you choose it/));
});

test.each([true, false])("signed in: whose plan, and Manage usage (coder: %s)", async (coder) => {
  face(coder);
  put(services([service("chatgpt")]));
  render(<ServicesPage />);
  await screen.findByText("Using ChatGPT plan of a@example.com");
  await userEvent.click(button("Manage usage"));
  expect(api.openServicePage).toHaveBeenCalledWith("chatgpt", false);
  expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
});

test.each([true, false])("signed out: said, with the way back (coder: %s)", async (coder) => {
  face(coder);
  vi.mocked(api.chatGptAccount).mockResolvedValue(null);
  put(services([service("chatgpt")]));
  render(<ServicesPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Sign in again" }));
  expect(get().connecting).toBe("chatgpt");
  expect(screen.getByText(/You are signed out/)).toBeTruthy();
});

test("an account that can't be read is not called signed out", async () => {
  vi.mocked(api.chatGptAccount).mockRejectedValue(new AppError("io", "no"));
  put(services([service("chatgpt")]));
  render(<ServicesPage />);
  await screen.findByText(/could not be read/);
  expect(screen.queryByText("Signed out")).toBeNull();
});

test.each([
  [false, true],
  [true, false],
  [null, false],
])("disconnecting: signed_out %s asks to look at OpenAI: %s", async (signed_out, asks) => {
  put(services([service("chatgpt")]));
  const gone = vi.spyOn(api, "removeService").mockImplementation(async () => {
    now = services();
    return { signed_out };
  });
  render(<ServicesPage />);
  await userEvent.click(button("Disconnect"));
  get().dialog?.resolve({ action: "remove", value: "" });
  await waitFor(() => expect(get().services?.connected).toHaveLength(0));
  expect(gone).toHaveBeenCalledWith("chatgpt");
  if (!asks) return expect(get().dialog).toBeNull();
  await waitFor(() => expect(get().dialog?.title).toMatch(/did not confirm/));
  get().dialog?.resolve({ action: "open", value: "" });
  await waitFor(() => expect(api.openServicePage).toHaveBeenCalledWith("chatgpt", false));
});

// ---------- Anthropic and OpenCode ----------

test.each(["anthropic", "opencode"])("%s takes a key, after the yes", async (id) => {
  const connect = vi.spyOn(api, "connectService").mockResolvedValue(service(id));
  render(<Connect id={id} />);
  await userEvent.type(screen.getByRole("textbox", { name: "Key" }), "test-key");
  expect(agree().checked).toBe(false);
  expect(button("Connect").disabled).toBe(true);
  await userEvent.click(agree());
  await userEvent.click(button("Connect"));
  expect(connect.mock.calls[0]?.[0]).toMatchObject({
    id,
    key: "test-key",
    headers: "",
    models: "",
    agreed: true,
  });
});

test("Anthropic says before and after that costs can't be shown", () => {
  face(false);
  const { unmount } = render(<Connect id="anthropic" />);
  expect(screen.getByText(/can't show what it costs/)).toBeTruthy();
  expect(screen.queryByText("Preview")).toBeNull();
  unmount();
  face(true);
  put(services([service("anthropic")]));
  render(<ServicesPage />);
  expect(screen.getByText(/can't show what it costs/)).toBeTruthy();
});

test("the shop has all three, and only ChatGPT is a preview", () => {
  render(<ServicesPage />);
  expect(within(button("Connect ChatGPT")).getByText("Preview")).toBeTruthy();
  for (const name of ["Connect Anthropic", "Connect OpenCode Zen"])
    expect(within(button(name)).queryByText("Preview")).toBeNull();
});

// ---------- "Want to try the AI now?" ----------

test("a first wish asks one question, with nothing ticked, and starts by itself", async () => {
  face(false);
  set({ wayIn: true });
  const sent = vi.spyOn(agent, "sendWish").mockResolvedValue();
  const connect = vi.spyOn(api, "connectService").mockImplementation(async () => {
    now = services([service("kilo")]);
    return service("kilo");
  });
  render(<WayIn />);
  expect(screen.getByRole("heading").textContent).toBe("Want to try the AI now?");
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(agree().checked).toBe(false);
  expect(button("Try it now").disabled).toBe(true);
  await userEvent.click(agree());
  await userEvent.click(button("Try it now"));
  expect(connect.mock.calls[0]?.[0]).toMatchObject({ id: "kilo", key: "", agreed: true });
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
});

test("Not now is one press, connects nothing and keeps the text", async () => {
  face(false);
  set({ wayIn: true, drafts: { new: { request: "a cat game", files: [] } } });
  const connect = vi.spyOn(api, "connectService");
  render(<WayIn />);
  await userEvent.click(button("Not now"));
  expect(get().wayIn).toBe(false);
  expect(get().drafts.new?.request).toBe("a cat game");
  expect(connect).not.toHaveBeenCalled();
});

test("other ways are one press away, and back again", async () => {
  face(false);
  set({ wayIn: true });
  render(<WayIn />);
  await userEvent.click(button("Other ways"));
  await userEvent.click(button(/^On this PC/));
  await userEvent.click(button("Back"));
  expect(screen.getByRole("heading").textContent).toBe("Pick a brain for the cat");
  await userEvent.click(button(/^Online, free/));
  expect(screen.getByRole("heading").textContent).toBe("Want to try the AI now?");
});

test("an error keeps the question open", async () => {
  face(false);
  set({ wayIn: true });
  vi.spyOn(api, "connectService").mockRejectedValue(new AppError("model", "Can't be reached."));
  render(<WayIn />);
  await userEvent.click(agree());
  await userEvent.click(button("Try it now"));
  expect((await screen.findByRole("alert")).textContent).toBe("Can't be reached.");
  expect(button("Try it now").disabled).toBe(false);
});

test("where only this PC is allowed, or it is used up, the ways are shown instead", () => {
  face(false);
  put(services([], true));
  const { unmount } = render(<WayIn />);
  expect(screen.getByRole("heading").textContent).toBe("Pick a brain for the cat");
  unmount();
  put(services([service("kilo")]), [today("kilo", "used_up", Date.now() + 7_200_000)]);
  render(<WayIn />);
  expect(screen.getAllByText(/Kilo Gateway says it comes back .* in 2 h\./).length).toBeGreaterThan(
    0,
  );
});

// ---------- Used up ----------

const limit = (kind: "used_up" | "plan_limit", ...all: string[]) => {
  const value = { task: 7, kind, services: all };
  set({ limit: value });
  return render(<LimitWindow limit={value} />);
};

test.each([true, false])(
  "used up without a time: nothing is promised (coder: %s)",
  async (coder) => {
    face(coder);
    put(services([service("kilo")]), [today("kilo", "used_up")]);
    const again = vi.spyOn(agent, "tryAgain").mockResolvedValue(true);
    limit("used_up", "kilo");
    expect(screen.getByText("Kilo Gateway didn't say when it comes back.")).toBeTruthy();
    expect(screen.getByText(/^Nothing is lost/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Wait and be told/ })).toBeNull();
    // A key somebody was just pressing must not choose anything.
    expect(document.activeElement).toBe(screen.getByRole("heading"));
    await userEvent.click(button(/^Try again/));
    expect(get().limit).toBeNull();
    expect(again).toHaveBeenCalledWith(7);
  },
);

test("used up with a time: it can be waited for", async () => {
  const at = Date.now() + 7_200_000;
  put(services([service("kilo")]), [today("kilo", "used_up", at)]);
  const tell = vi.spyOn(agent, "tellWhenBack").mockReturnValue();
  limit("used_up", "kilo");
  await userEvent.click(button(/^Wait and be told/));
  expect(tell).toHaveBeenCalledWith("kilo", "Kilo Gateway", at);
  expect(button(/^You will be told/).disabled).toBe(true);
});

test("the ways on lead where they say", async () => {
  put(services([service("kilo")]), [today("kilo", "used_up")]);
  limit("used_up", "kilo");
  await userEvent.click(button(/^Another free service.*OpenRouter/));
  expect(get().connecting).toBe("openrouter");
  await userEvent.click(button(/^On this PC/));
  expect(button("Get Ollama")).toBeTruthy();
  await userEvent.click(button("Back"));
  await userEvent.click(button(/^An account of your own/));
  expect(get()).toMatchObject({ limit: null, view: "settings", settingsPage: "services" });
});

test("a download on this PC that is done leads back to the button", async () => {
  put(services([service("kilo")]), [today("kilo", "used_up")]);
  limit("used_up", "kilo");
  await userEvent.click(button(/^On this PC/));
  const model = { name: "q", size: 1, remote: false, tools: true, context: null };
  act(() => set({ ollama: { state: "running", models: [model] } }));
  expect(button("Go on with Free Auto")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^On this PC/ })).toBeNull();
});

test("what is free and ready comes first, and says where the text goes", async () => {
  put(services([service("kilo"), service("openrouter")]), [today("kilo", "used_up")]);
  const go = vi.spyOn(agent, "goOnFree").mockResolvedValue(true);
  limit("used_up", "kilo");
  expect(screen.getByText(/^OpenRouter is connected and free.*sent there/)).toBeTruthy();
  await userEvent.click(button("Go on with Free Auto"));
  expect(go).toHaveBeenCalledWith(7);
});

test("a plan's limit: no time, no guess which one, and Manage usage", async () => {
  put(services([service("chatgpt")]), [today("chatgpt", "plan_limit")]);
  limit("plan_limit", "chatgpt");
  expect(screen.getByRole("heading").textContent).toBe("Your limit at ChatGPT is reached");
  expect(screen.getByText(/doesn't say which, or when it ends/)).toBeTruthy();
  await userEvent.click(button(/^Manage usage/));
  expect(api.openServicePage).toHaveBeenCalledWith("chatgpt", false);
  await userEvent.click(button("Not now"));
  expect(get().limit).toBeNull();
});

test("with only this PC allowed, nothing online is offered", () => {
  put(services([service("kilo")], true), [today("kilo", "used_up")]);
  limit("used_up", "kilo");
  expect(screen.queryByRole("button", { name: /free service|account of your own/ })).toBeNull();
});

test("the card of the run brings the window back, or the sign-in", async () => {
  face(false);
  const run = {
    id: 1,
    task: 7,
    state: "failed",
    model: "chatgpt::m",
    started: Date.now() - 5000,
    note: "ChatGPT says a usage limit is reached: the one of your plan.",
  } as Run;
  put(services([service("chatgpt")]), [today("chatgpt", "plan_limit")]);
  const { rerender } = render(<Trouble task={7} run={run} />);
  expect(screen.getByText(/has reached its limit/)).toBeTruthy();
  await userEvent.click(button("See the ways on"));
  expect(get().limit).toEqual({ task: 7, kind: "plan_limit", services: ["chatgpt"] });
  set({ today: [today("chatgpt", "signed_out")] });
  const out = { ...run, note: "You are not signed in to ChatGPT any more. Sign in again." };
  rerender(<Trouble task={7} run={out} />);
  await userEvent.click(button("Connect again"));
  expect(get().connecting).toBe("chatgpt");
});
