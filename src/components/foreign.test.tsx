import { readdirSync, readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { holdPages, joinWindows, typingSecret } from "../state/secret";
import { ForeignPage } from "./ForeignPage";
import { SecretField } from "./SecretField";

const dir = "src/components";
const sources = readdirSync(dir, { recursive: true })
  .map((f) => String(f).replaceAll("\\", "/"))
  .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
  .map((f) => [f, readFileSync(`${dir}/${f}`, "utf8")] as const);

/** The opening tags of a kind, whole. */
const tags = (text: string, name: string) =>
  [...text.matchAll(new RegExp(`<${name}\\b[\\s\\S]*?\\/?>(?=\\s)`, "g"))].map(([t]) => t);

test("a key is typed only into the field that closes every foreign page", () => {
  for (const [file, text] of sources) {
    if (file === "SecretField.tsx") continue;
    expect(text, file).not.toMatch(/text-security|type=\{?["'`]password/);
    for (const tag of [...tags(text, "input"), ...tags(text, "textarea")])
      expect(tag, file).not.toMatch(
        /(aria-label|placeholder|name|id)=[^\n]*\b(api key|access key|key for|token\b(?!s)|passwor[dt]|passphrase|secret)|value=\{(key|token|secret|password)\}/i,
      );
  }
  // The test itself would notice one.
  expect('<input aria-label="Token" />').toMatch(/aria-label=[^\n]*\btoken\b(?!s)/i);
  expect(
    sources
      .filter(([, text]) => text.includes("<SecretField"))
      .map(([f]) => f)
      .sort(),
  ).toEqual(["Connect.tsx", "ConnectorsPage.tsx", "KeyCard.tsx", "ProgramCard.tsx"]);
});

test("a foreign page stands in one place only", () => {
  const all = sources.filter(([, text]) => /<(iframe|webview|embed|object)\b/.test(text));
  expect(all.map(([f]) => f)).toEqual(["ForeignPage.tsx"]);
});

const reload = vi.fn();
const page = (more: Partial<Parameters<typeof ForeignPage>[0]> = {}) => (
  <ForeignPage
    address="http://a.localhost:1/"
    again={0}
    reload={reload}
    frame={frame}
    title="Game"
    thing="game"
    className=""
    {...more}
  />
);
let frame = createRef<HTMLIFrameElement>();
beforeEach(() => {
  frame = createRef();
  reload.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const shown = () => screen.queryByTitle("Game");
/** The page takes the keyboard: nothing in our window was pressed before. */
const steal = () =>
  act(() => {
    frame.current?.focus();
    dispatchEvent(new Event("blur"));
  });

test("while a key can be typed no foreign page is there, and it begins anew afterwards", () => {
  const { rerender } = render(page());
  expect(shown()).toBeTruthy();
  rerender(
    <>
      {page()}
      <SecretField aria-label="Key" />
      <SecretField aria-label="Another" />
    </>,
  );
  expect(shown()).toBeNull();
  expect(screen.getByText("Closed while you type your key")).toBeTruthy();
  expect(reload).toHaveBeenCalledTimes(1);
  rerender(
    <>
      {page()}
      <SecretField aria-label="Key" />
    </>,
  );
  expect(shown()).toBeNull();
  rerender(page());
  expect(shown()).toBeTruthy();
});

test("a field in another window closes the pages here, and a new window asks first", async () => {
  const other = new BroadcastChannel("straycode-secret");
  const heard: unknown[] = [];
  other.onmessage = (e) => heard.push(e.data);
  const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));
  const leave = joinWindows(true);
  try {
    // Until somebody answered, it is as if there were one.
    expect(typingSecret()).toBe(true);
    other.postMessage({ from: "main", open: true });
    render(page());
    await wait(400);
    expect(shown()).toBeNull();
    other.postMessage({ from: "main", open: false });
    await wait(50);
    expect(shown()).toBeTruthy();
    const close = holdPages();
    await wait(50);
    expect(heard.at(-1)).toMatchObject({ open: true });
    close();
    await wait(50);
    expect(heard.at(-1)).toMatchObject({ open: false });
  } finally {
    leave();
    other.close();
  }
  expect(typingSecret()).toBe(false);
});

test("a page that takes the keyboard from somebody who writes is stopped at once", () => {
  const { rerender } = render(
    <>
      <textarea aria-label="Box" />
      {page()}
    </>,
  );
  const box = screen.getByRole("textbox", { name: "Box" });
  act(() => box.focus());
  steal();
  expect(shown()).toBeNull();
  expect(document.activeElement).toBe(box);
  expect(screen.getByText("This game tried to take over the keyboard")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start it again" }));
  expect(reload).toHaveBeenCalledTimes(1);
  rerender(
    <>
      <textarea aria-label="Box" />
      {page({ again: 1 })}
    </>,
  );
  expect(shown()).toBeTruthy();
});

test("the click of somebody who writes leads into the page, and nothing is stopped", () => {
  const enter = vi.fn(() => frame.current?.focus());
  render(
    <>
      <textarea aria-label="Box" />
      {page({ enter })}
    </>,
  );
  expect(document.querySelector("[data-pane]")).toBeNull();
  act(() => screen.getByRole("textbox").focus());
  const pane = document.querySelector("[data-pane]");
  expect(pane).toBeTruthy();
  fireEvent.pointerDown(pane as Element);
  expect(enter).toHaveBeenCalledTimes(1);
  steal();
  expect(shown()).toBeTruthy();
  expect(document.querySelector("[data-pane]")).toBeNull();
});

test("whoever does not write can be in the page, and a slider is no writing", () => {
  render(
    <>
      <button type="button">Press</button>
      <input type="range" aria-label="Speed" />
      {page()}
    </>,
  );
  for (const el of [screen.getByRole("button"), screen.getByRole("slider")]) {
    act(() => el.focus());
    steal();
    expect(shown()).toBeTruthy();
  }
});
