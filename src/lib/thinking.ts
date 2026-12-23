import { AUTO, autoPlaces, findModel, type Models, serviceOf } from "../state/models";
import type { Service, Today } from "./api";

/** Nobody says when a free amount comes back, so after this long it is simply tried again. */
const TRY_AGAIN = 60 * 60_000;

/** The service said its free amount is used up, and has not answered since. */
export function usedUp(service: string, today: Today[], now = Date.now()): boolean {
  const t = today.find((t) => t.service === service);
  if (!t) return false;
  const { meter, last_problem: problem } = t;
  if (meter?.source === "reported" && meter.share >= 1 && meter.renews !== null)
    return meter.renews > now;
  return (
    problem?.kind === "used_up" && problem.at > (t.last_good ?? 0) && now - problem.at < TRY_AGAIN
  );
}

/** Where Free Auto may look and is not refused at the moment. */
const open = (models: Models, today: Today[], now: number) =>
  autoPlaces(models).filter((p) => {
    const s = models.services?.connected.find((c) => c.name === p.name && c.local === p.local);
    return !s || s.local || !usedUp(s.id, today, now);
  });

/**
 * What the cat thinks with when nobody was asked: the one chosen for good, else
 * the best free one, else the one used last. Null: there is nothing to think
 * with now, and the way in is shown.
 */
export function easyModel(
  models: Models,
  today: Today[],
  { defaultModel, model }: { defaultModel: string | null; model: string | null },
  now = Date.now(),
): string | null {
  const can = (m: string | null): m is string => {
    if (m === null || !findModel(models, m)?.usable) return false;
    if (m === AUTO) return open(models, today, now).length > 0;
    const s = serviceOf(m, models.services);
    return !s || s.local || !usedUp(s.id, today, now);
  };
  return [defaultModel, AUTO, model].find(can) ?? null;
}

/** Connected services that are only resting because their free amount is used up. */
export const resting = (models: Models, today: Today[], now = Date.now()): Service[] =>
  models.services?.local_only
    ? []
    : (models.services?.connected ?? []).filter((s) => !s.local && usedUp(s.id, today, now));

/** What the app knows about this PC, in bytes. `gpu` is 0 without a graphics card that helps. */
export interface Pc {
  total: number;
  gpu: number;
}
export type Strength = "works" | "slow" | "small" | "unknown";

const GB = 1024 ** 3;

/**
 * Whether this PC can make a game by itself. Measured by others, see
 * our notes: 8 GB without a graphics card failed at
 * Snake, 16 GB took minutes, a card with 8 GB and enough memory is quick.
 */
export function strength(pc: Pc | null): Strength {
  if (!pc?.total) return "unknown";
  // Windows reports a little less than what is built in.
  const total = pc.total / GB;
  const gpu = pc.gpu / GB;
  if (gpu >= 7.5 && total >= 15) return "works";
  return total >= 15 ? "slow" : "small";
}

/** What a web view tells without the core: only that there is little memory, for sure. */
export function guessPc(deviceMemory: number | undefined): Pc | null {
  return deviceMemory !== undefined && deviceMemory < 8
    ? { total: deviceMemory * GB, gpu: 0 }
    : null;
}

export const STRENGTH: Record<Strength, { tag: string; text: string }> = {
  works: { tag: "Works here", text: "This PC is strong enough to make games by itself." },
  slow: { tag: "Slow here", text: "On this PC a small game may take 15 minutes." },
  small: {
    tag: "Too small for games",
    text: "This PC is too small to make games by itself. Talking works, slowly.",
  },
  unknown: {
    tag: "Needs a strong PC",
    text: "It needs at least 16 GB of memory, better with a good graphics card.",
  },
};
