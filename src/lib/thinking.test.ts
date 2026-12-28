import { expect, test } from "vitest";
import type { LocalModel, Service, Services, Today } from "./api";
import {
  backText,
  easyModel,
  guessPc,
  limitOf,
  resting,
  strength,
  usedUp,
  whenBack,
} from "./thinking";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const today = (service: string, more: Partial<Today> = {}): Today => ({
  service,
  requests: 3,
  failed: 1,
  tokens_read: 0,
  tokens_written: 0,
  dollars: 0,
  last_good: NOW - 2 * HOUR,
  last_problem: { at: NOW - 60_000, kind: "used_up", text: "" },
  meter: null,
  ...more,
});
const kilo: Service = {
  id: "kilo",
  name: "Kilo Gateway",
  address: "https://api.kilo.ai",
  local: false,
  router: false,
  mixed: true,
  paid: false,
  training: true,
  fetched: 0,
  models: [{ name: "a", title: null, context: null, tools: true, free: true, price: [0, 0] }],
};
const paid: Service = {
  ...kilo,
  id: "dear",
  name: "Dear",
  mixed: false,
  models: [{ name: "big", title: null, context: null, tools: true, free: false, price: [1, 2] }],
};
const online = (connected: Service[], local_only = false): Services => ({
  connected,
  known: [],
  local_only,
});
const none = { defaultModel: null, model: null };
const local: LocalModel = { name: "q", size: 1, remote: false, tools: true, context: null };

test("a service rests after it said its free amount is used up, but not for ever", () => {
  expect(usedUp("kilo", [today("kilo")], NOW)).toBe(true);
  expect(usedUp("kilo", [today("kilo")], NOW + HOUR)).toBe(false);
  expect(usedUp("kilo", [today("kilo", { last_good: NOW })], NOW)).toBe(false);
  const busy = { at: NOW, kind: "busy", text: "" };
  expect(usedUp("kilo", [today("kilo", { last_problem: busy })], NOW)).toBe(false);
  expect(usedUp("other", [today("kilo")], NOW)).toBe(false);
});

test("a full meter counts only when the service itself reported it", () => {
  const meter = { share: 1, used: 50, most: 50, renews: NOW + HOUR, seen: NOW };
  const full = (source: "reported" | "estimated", renews = NOW + HOUR) => [
    today("kilo", { last_problem: null, meter: { ...meter, source, renews } }),
  ];
  expect(usedUp("kilo", full("reported"), NOW)).toBe(true);
  expect(usedUp("kilo", full("reported", NOW - 1), NOW)).toBe(false);
  expect(usedUp("kilo", full("estimated"), NOW)).toBe(false);
});

test("Free Auto is taken without asking, and what was chosen for good comes first", () => {
  const models = { ollama: null, services: online([kilo, paid]) };
  expect(easyModel(models, [], none, NOW)).toBe("auto");
  expect(easyModel(models, [], { defaultModel: null, model: "dear::big" }, NOW)).toBe("auto");
  expect(easyModel(models, [], { defaultModel: "dear::big", model: null }, NOW)).toBe("dear::big");
});

test("nothing to think with: none connected, used up, switched off, or only for money", () => {
  const at = (connected: Service[], day: Today[] = [], off = false) =>
    easyModel({ ollama: null, services: online(connected, off) }, day, none, NOW);
  expect(at([])).toBeNull();
  expect(at([kilo], [today("kilo")])).toBeNull();
  expect(at([kilo], [], true)).toBeNull();
  // Money is never spent without somebody having chosen it.
  expect(at([paid])).toBeNull();
});

test("a model on this PC goes on when the online one is used up", () => {
  const models = {
    ollama: { state: "running" as const, models: [local] },
    services: online([kilo]),
  };
  expect(easyModel(models, [today("kilo")], none, NOW)).toBe("auto");
  expect(resting(models, [today("kilo")], NOW)).toEqual([kilo]);
});

test("this PC is judged by its memory and its graphics card", () => {
  const gb = (total: number, gpu = 0) => ({ total: total * 1024 ** 3, gpu: gpu * 1024 ** 3 });
  expect(strength(gb(7.9))).toBe("small");
  expect(strength(gb(7.9, 8))).toBe("small");
  expect(strength(gb(15.8))).toBe("slow");
  expect(strength(gb(31.8, 6))).toBe("slow");
  expect(strength(gb(15.8, 8))).toBe("works");
  expect(strength(null)).toBe("unknown");
  // A web view says 8 for everything from 8 up, so that proves nothing.
  expect(strength(guessPc(8))).toBe("unknown");
  expect(strength(guessPc(4))).toBe("small");
});

test("when it comes back is said only if the service said so", () => {
  const meter = { share: 1, used: null, most: null, renews: NOW + HOUR, seen: NOW };
  const day = (source: "reported" | "estimated", renews: number | null) => [
    today("kilo", { meter: { ...meter, source, renews } }),
  ];
  expect(whenBack("kilo", day("reported", NOW + HOUR), NOW)).toBe(NOW + HOUR);
  expect(whenBack("kilo", day("estimated", NOW + HOUR), NOW)).toBeNull();
  expect(whenBack("kilo", day("reported", null), NOW)).toBeNull();
  expect(whenBack("kilo", day("reported", NOW - 1), NOW)).toBeNull();
  expect(backText("Kilo", null, NOW)).toBe("Kilo didn't say when it comes back.");
  expect(backText("Kilo", NOW + 5 * 60_000 - 900, NOW)).toMatch(/ in 5 min\.$/);
  expect(backText("Kilo", NOW + 30 * HOUR, NOW)).toMatch(/comes back on /);
});

test("a run that failed because an amount was used up is known by the core's records", () => {
  const run = (model: string, more = {}) =>
    ({ state: "failed", model, started: NOW - 2 * 60_000, ...more }) as const;
  const day = [today("kilo")];
  expect(limitOf(run("kilo::a"), day, NOW)).toEqual({ kind: "used_up", services: ["kilo"] });
  expect(limitOf(run("auto"), day, NOW)).toEqual({ kind: "used_up", services: ["kilo"] });
  const plan = [today("chatgpt", { last_problem: { at: NOW, kind: "plan_limit", text: "" } })];
  expect(limitOf(run("chatgpt::m"), plan, NOW)?.kind).toBe("plan_limit");
  expect(limitOf(run("chatgpt::m"), plan, NOW + 2 * HOUR)).toBeNull();
  // Another service, one on this PC, one that ended well, or trouble from before it began.
  expect(limitOf(run("dear::big"), day, NOW)).toBeNull();
  expect(limitOf(run("qwen3:4b"), day, NOW)).toBeNull();
  expect(limitOf({ ...run("kilo::a"), state: "done" }, day, NOW)).toBeNull();
  expect(limitOf(run("kilo::a", { started: NOW }), day, NOW)).toBeNull();
  expect(limitOf(undefined, day, NOW)).toBeNull();
});
