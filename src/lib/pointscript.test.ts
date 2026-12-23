import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** The script the preview adds to a page, run in a page of our own. */
const code = readFileSync("crates/core/src/point.js", "utf8");
const app = "http://tauri.localhost";

let sent: { message: Record<string, unknown>; to: string }[] = [];
const above = { postMessage: (message: never, to: string) => sent.push({ message, to }) };
let hear: (e: unknown) => void;
const heard: unknown[] = [];

function start(inside = true) {
  const page = {
    parent: inside ? above : undefined,
    MediaRecorder: Recorder,
    KNOBS: knobs(),
    focus: vi.fn(),
  };
  if (!inside) page.parent = page as never;
  let listener: ((e: unknown) => void) | undefined;
  const listen = (what: string, f: (e: unknown) => void) => {
    if (what === "message") listener = f;
  };
  new Function(
    "window",
    "parent",
    "addEventListener",
    "removeEventListener",
    "dispatchEvent",
    "MediaRecorder",
    code,
  )(
    page,
    page.parent,
    listen,
    () => {},
    (e: CustomEvent) => heard.push(e.detail),
    Recorder,
  );
  hear = listener ?? (() => {});
  return page;
}
const knobs = () => ({
  speed: { kind: "range", value: 4 },
  cards: { kind: "list", value: [["a"]] },
  bare: {},
});
const say = (data: unknown, more = {}) =>
  hear({ isTrusted: true, source: above, origin: app, data, ...more });

let types: string[] = [];
let size = 10;
let stopped = 0;
class Recorder {
  static isTypeSupported = (type: string) => types.includes(type);
  state = "recording";
  ondataavailable?: (e: { data: Blob }) => void;
  onstop?: () => void;
  constructor(
    _: unknown,
    readonly options: { mimeType: string },
  ) {}
  start() {}
  stop() {
    this.state = "inactive";
    // Only the size counts here, not 20 MB of memory.
    const data = new Blob(["x".repeat(10)]);
    Object.defineProperty(data, "size", { value: size });
    this.ondataavailable?.({ data });
    this.onstop?.();
  }
}
function canvas(width: number, fails = false) {
  const c = document.createElement("canvas");
  c.getBoundingClientRect = () => ({ width, height: 100 }) as DOMRect;
  const film = vi.fn(() => {
    if (fails) throw new Error("tainted");
    return { getTracks: () => [{ stop: () => stopped++ }] };
  });
  Object.assign(c, { captureStream: film });
  document.body.append(c);
  return film;
}

beforeEach(() => {
  vi.useFakeTimers();
  Blob.prototype.arrayBuffer ??= async () => new ArrayBuffer(10);
  sent = [];
  heard.length = 0;
  types = ["video/mp4", "video/webm"];
  size = 10;
  stopped = 0;
  document.body.innerHTML = "";
});
afterEach(() => vi.useRealTimers());

test("a value from the app reaches the page, and only one it has", () => {
  const page = start();
  say({ straycode: "knob", id: "speed", value: 7 });
  expect(page.KNOBS.speed.value).toBe(7);
  expect(heard).toEqual([{ id: "speed", value: 7 }]);
  for (const [id, value] of [
    ["speed", "7"],
    ["speed", undefined],
    ["cards", {}],
    ["cards", null],
    ["bare", 1],
    ["nobody", 1],
    ["__proto__", {}],
    ["constructor", "x"],
    [5, 5],
  ])
    say({ straycode: "knob", id, value });
  expect(heard).toHaveLength(1);
  expect(sent).toEqual([]);
  expect("value" in Object.prototype).toBe(false);
});

test("nobody but the window around it is listened to", () => {
  const page = start();
  canvas(100);
  const knob = { straycode: "knob", id: "speed", value: 9 };
  say(knob, { source: window });
  say(knob, { source: null });
  say(knob, { isTrusted: false });
  say({ straycode: "clip", seconds: 1 }, { source: window });
  for (const odd of [null, 1, "knob", [], { straycode: 1 }, { straycode: "run" }]) say(odd);
  expect(page.KNOBS.speed.value).toBe(4);
  expect(sent).toEqual([]);
  // Opened by itself, as in a browser, it does nothing at all.
  const alone = start(false);
  say(knob, { source: alone });
  expect(alone.KNOBS.speed.value).toBe(4);
});

/** A button of the page, and how often it was pressed. */
function button(text: string, { id = "", width = 80, inside = "", off = false } = {}) {
  const b = document.createElement("button");
  b.id = id;
  b.innerHTML = text + inside;
  // Not there in the page of the tests.
  Object.assign(b, { innerText: text });
  b.disabled = off;
  b.getBoundingClientRect = () => ({ width, height: width && 30 }) as DOMRect;
  const pressed = vi.fn();
  b.addEventListener("click", pressed);
  document.body.append(b);
  return pressed;
}

test("play presses the page's own start button, once", () => {
  const page = start();
  const [other, hidden, first, second] = [
    button("Play again later"),
    button("Start", { width: 0 }),
    button(" start GAME "),
    button("Go"),
  ];
  say({ straycode: "play" });
  say({ straycode: "play" });
  expect([other, hidden, first, second].map((f) => f.mock.calls.length)).toEqual([0, 0, 1, 0]);
  expect(page.focus).toHaveBeenCalledTimes(2);
  expect(sent).toEqual([]);
});

test("the button called play comes first, and nothing else is pressed", () => {
  start();
  const [go, mine] = [button("Go"), button("Drive", { id: "play" })];
  say({ straycode: "play" });
  expect([go.mock.calls.length, mine.mock.calls.length]).toEqual([0, 1]);
  document.body.innerHTML = "";
  start();
  const rest = [
    button("Play", { off: true }),
    button("Play", { inside: '<i id="fun"></i>' }),
    button("Delete everything"),
  ];
  const link = document.createElement("a");
  link.id = "play";
  link.textContent = "Play";
  link.getBoundingClientRect = () => ({ width: 80, height: 30 }) as DOMRect;
  const followed = vi.fn();
  link.addEventListener("click", followed);
  document.body.append(link);
  say({ straycode: "play", id: "delete", selector: "button", text: "Delete everything" });
  for (const f of [...rest, followed]) expect(f).not.toHaveBeenCalled();
});

test("a page can't have play pressed by forging the message", () => {
  const page = start();
  const pressed = button("Play");
  say({ straycode: "play" }, { source: window });
  say({ straycode: "play" }, { source: page });
  say({ straycode: "play" }, { source: null });
  say({ straycode: "play" }, { isTrusted: false });
  say({ straycode: ["play"] });
  expect(pressed).not.toHaveBeenCalled();
  expect(page.focus).not.toHaveBeenCalled();
  const alone = start(false);
  say({ straycode: "play" }, { source: alone });
  expect(pressed).not.toHaveBeenCalled();
});

test("films the largest drawing, one at a time, and cleans up", async () => {
  start();
  const [small, large] = [canvas(50), canvas(500)];
  say({ straycode: "clip", seconds: 99 });
  say({ straycode: "clip", seconds: 1 });
  expect(sent.map((s) => s.message.error)).toEqual(["busy"]);
  await vi.advanceTimersByTimeAsync(9_900);
  expect(sent).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(200);
  expect(sent[1]).toMatchObject({ to: app, message: { straycode: "clip", type: "video/mp4" } });
  expect(sent[1]?.message.data).toBeInstanceOf(ArrayBuffer);
  expect([small.mock.calls.length, large.mock.calls.length, stopped]).toEqual([0, 1, 1]);
  types = ["video/webm"];
  say({ straycode: "clip", seconds: "x" });
  await vi.advanceTimersByTimeAsync(6_100);
  expect(sent[2]?.message.type).toBe("video/webm");
});

test("says so when there is nothing to film or it did not work", async () => {
  start();
  say({ straycode: "clip", seconds: 1 });
  canvas(0);
  say({ straycode: "clip", seconds: 1 });
  expect(sent.map((s) => s.message.error)).toEqual(["none", "none"]);
  canvas(500, true);
  say({ straycode: "clip", seconds: 1 });
  await vi.advanceTimersByTimeAsync(0);
  expect(sent[2]?.message.error).toBe("failed");
  document.body.innerHTML = "";
  canvas(500);
  size = 21 * 1024 * 1024;
  say({ straycode: "clip", seconds: 1 });
  await vi.advanceTimersByTimeAsync(3_000);
  expect(sent[3]?.message.error).toBe("failed");
  expect(stopped).toBe(2);
});
