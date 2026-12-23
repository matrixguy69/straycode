import { expect, test } from "vitest";
import type { KnownService, Run, Service, ServiceModel, Services } from "../lib/api";
import {
  AUTO,
  autoPlaces,
  choices,
  findModel,
  leavesPc,
  makerOf,
  needsTraining,
  offersAuto,
  placeOf,
  shortName,
  splitModel,
} from "./models";

const m = (name: string, more: Partial<ServiceModel> = {}): ServiceModel => ({
  name,
  title: null,
  context: null,
  tools: true,
  free: true,
  price: [0, 0],
  ...more,
});
const service = (more: Partial<Service>): Service => ({
  id: "openrouter",
  name: "OpenRouter",
  address: "https://openrouter.ai/api/v1",
  local: false,
  router: true,
  mixed: true,
  paid: false,
  training: false,
  fetched: 0,
  models: [
    m("z/free"),
    m("a/paid", { free: false, price: [1, 2] }),
    m("b/unsaid", { free: null, price: null }),
  ],
  ...more,
});
const services = (connected: Service[], local_only = false): Services => ({
  connected,
  known: [],
  local_only,
});
const near = service({ id: "own-1", name: "LM Studio", local: true, router: false, mixed: false });

test("model names are taken apart without harming names in Ollama", () => {
  expect(splitModel("hf.co/x/y:Q4")).toEqual({ service: null, name: "hf.co/x/y:Q4" });
  expect(splitModel("own-1::a/b:free")).toEqual({ service: "own-1", name: "a/b:free" });
});

test("a model that costs money can't be used until the user allows it", () => {
  const usable = (s: Services, name: string) =>
    findModel({ ollama: null, services: s }, `openrouter::${name}`)?.usable;
  const free = services([service({})]);
  expect(usable(free, "z/free")).toBe(true);
  expect(usable(free, "a/paid")).toBe(false);
  expect(usable(free, "b/unsaid")).toBe(false);
  expect(usable(services([service({ paid: true })]), "a/paid")).toBe(true);
  expect(usable(free, "gone")).toBeUndefined();
  // Where no price is named, the note about the free amount is shown.
  const cloud = service({ id: "cloudflare", name: "Cloudflare", router: false, mixed: false });
  const known = { id: "cloudflare", free_note: "Free up to a daily amount" } as KnownService;
  const listed = choices({ ollama: null, services: { ...services([cloud]), known: [known] } });
  expect(listed.find((c) => c.name === "b/unsaid")?.detail).toBe("Free up to a daily amount");
  // Not even offered.
  const offered = choices({ ollama: null, services: free }).map((c) => c.name);
  expect(offered).toEqual(["z/free"]);
});

test("Free Auto looks only where nothing can cost money", () => {
  const names = (connected: Service[], local_only = false) =>
    autoPlaces({ ollama: null, services: services(connected, local_only) }).map((p) => p.name);
  const far = service({ id: "own-2", name: "Somewhere", router: false, mixed: false });
  expect(names([service({}), near, far])).toEqual(["OpenRouter", "LM Studio"]);
  expect(names([service({}), near, far], true)).toEqual(["LM Studio"]);
  const paid = service({ models: [m("x", { free: false })], paid: true });
  expect(names([paid])).toEqual([]);
  expect(findModel({ ollama: null, services: services([paid]) }, AUTO)?.usable).toBe(false);
  expect(leavesPc(AUTO, services([service({})]))).toBe(true);
  expect(leavesPc(AUTO, services([near]))).toBe(false);
  expect(placeOf(AUTO, services([service({}), near]))).toBe("OpenRouter");
  // A free plan counts; a paid service never does, even with models of unknown price.
  const trial = service({ id: "trial", name: "Trial", router: false, mixed: false });
  const openai = service({ id: "openai", name: "OpenAI", router: false, mixed: false, paid: true });
  const known = [
    { id: "trial", access: "free" },
    { id: "openai", access: "paid" },
  ] as KnownService[];
  const withFacts = { ...services([trial, openai]), known };
  expect(autoPlaces({ ollama: null, services: withFacts }).map((p) => p.name)).toEqual(["Trial"]);
  // Free models without an account count, its paid ones don't.
  const kilo = service({ id: "kilo", name: "Kilo Gateway", router: false });
  expect(names([kilo])).toEqual(["Kilo Gateway"]);
  expect(choices({ ollama: null, services: services([kilo]) }).map((c) => c.name)).toEqual([
    "z/free",
  ]);
});

test("only models on this PC, when that is wished", () => {
  const all = { ollama: null, services: services([service({}), near], true) };
  expect(findModel(all, "openrouter::z/free")?.usable).toBe(false);
  expect(findModel(all, "own-1::z/free")?.usable).toBe(true);
});

test("a service nobody knows any more counts as leaving the PC", () => {
  const s = services([service({}), near]);
  expect(leavesPc("qwen3:4b", s)).toBe(false);
  expect(leavesPc("own-1::x", s)).toBe(false);
  expect(leavesPc("openrouter::x", s)).toBe(true);
  expect(leavesPc("own-9::x", s)).toBe(true);
  expect(placeOf("own-9::x", s)).toBe("a removed service");
  expect(placeOf("qwen3:4b", null)).toBe("Ollama");
});

test("the model button shows a short name people can read", () => {
  const all = {
    known: [],
    local_only: false,
    connected: [
      service({
        models: [
          m("meta-llama/llama-3.3-70b-instruct:free", {
            title: "Meta: Llama 3.3 70B Instruct (free)",
          }),
          m("maker/other:free", { title: "maker/other:free" }),
          m("@cf/qwen/qwen3-30b-a3b-fp8"),
        ],
      }),
    ],
  } as unknown as Services;
  const of = (name: string) => shortName(`openrouter::${name}`, all);
  expect(of("meta-llama/llama-3.3-70b-instruct:free")).toBe("Llama 3.3 70B Instruct");
  expect(of("maker/other:free")).toBe("other");
  expect(of("@cf/qwen/qwen3-30b-a3b-fp8")).toBe("qwen3-30b-a3b-fp8");
  expect(shortName("qwen3:4b", all)).toBe("qwen3:4b");
  expect(shortName(AUTO, all)).toBe("Free Auto");
});

test("Use Free Auto appears when a picked model is busy", () => {
  const note =
    "OpenRouter says gemma gets too many requests right now. Wait a little and continue, or use Free Auto, which moves on to another free model. Nothing was lost.";
  const run = { state: "failed", model: "openrouter::gemma:free", note } as Run;
  expect(offersAuto(run)).toBe(true);
  expect(offersAuto({ ...run, model: AUTO })).toBe(false);
  expect(offersAuto({ ...run, note: "Something else" })).toBe(false);
});

test("Allow and continue appears only when the training rule is what stopped it", () => {
  const note =
    "No company at OpenRouter runs x under your rules (OpenRouter said: No endpoints). Most free models are run by companies that may learn from your text. To use them, allow that.";
  const run = { state: "failed", model: "openrouter::x:free", note } as Run;
  expect(needsTraining(run, service({}))).toBe(true);
  expect(needsTraining(run, service({ training: true }))).toBe(false);
  expect(needsTraining({ ...run, note: "Something else" }, service({}))).toBe(false);
  expect(needsTraining({ ...run, state: "done" }, service({}))).toBe(false);
  expect(needsTraining({ ...run, model: "qwen3:4b" }, service({}))).toBe(false);
  expect(needsTraining(run, undefined)).toBe(false);
});

test("models get a name for people and their maker", () => {
  const titled = service({
    models: [
      m("google/gemma-4-26b:free", { title: "Google: Gemma 4 26B (free)", context: 262_000 }),
    ],
  });
  const [c] = choices({ ollama: null, services: services([titled]) });
  expect(c?.label).toBe("Gemma 4 26B");
  expect(c?.maker).toBe("Google");
  expect(c?.free).toBe(true);
  expect(makerOf("nvidia/nemotron:free", null)).toBe("Nvidia");
  expect(makerOf("plain-model", null)).toBeNull();
  expect(makerOf("@cf/meta/llama-4", null)).toBe("Meta");
});
