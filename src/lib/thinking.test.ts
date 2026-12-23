import { expect, test } from "vitest";
import type { LocalModel, Service, Services, Today } from "./api";
import { easyModel, guessPc, resting, strength, usedUp } from "./thinking";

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
