import type { Settings } from "../state/settings";
import type { Knob } from "./playKnobs";

/**
 * What the app and a running game say to each other. The page may be anybody's,
 * so nothing it says is more than a number to show.
 */

const UNITS = ["points", "m", "$", "%", ""] as const;
export type Unit = (typeof UNITS)[number];

/** How a game stands right now. */
export interface GameNow {
  state: "playing" | "over";
  /** Null when the game has none. */
  score: number | null;
  unit: Unit;
}
export interface Best {
  score: number;
  /** As it was kept, so it may be anything. */
  unit: string;
}

/** The same limit as in kept.rs. */
const MOST = 1e12;

const isUnit = (v: unknown): v is Unit => UNITS.includes(v as Unit);

/** What a page says about its game. Null for everything that is not of the agreed form. */
export function readGame(data: unknown): GameNow | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.straycode !== "game") return null;
  if (d.state !== "playing" && d.state !== "over") return null;
  const good = typeof d.score === "number" && Number.isFinite(d.score) && Math.abs(d.score) <= MOST;
  return {
    state: d.state,
    score: good ? (d.score as number) : null,
    unit: isUnit(d.unit) ? d.unit : "",
  };
}

const digits = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

/** "12 points", "340 m", "$25", "80 %". A unit nobody agreed on is left out. */
export function scoreText({ score, unit }: Best): string {
  const n = digits.format(Math.abs(score));
  const minus = score < 0 && n !== "0" ? "-" : "";
  if (unit === "$") return `${minus}$${n}`;
  if (unit === "points") return `${minus}${n} ${n === "1" ? "point" : "points"}`;
  return `${minus}${n}${unit && isUnit(unit) ? ` ${unit}` : ""}`;
}

/** Which one counts when the second is newer, by the rules of kept.rs. */
export const better = (best: Best | null, other: Best): Best | null =>
  // Nothing reached is no best score, and metres can't be better than points.
  other.score <= 0 || (best && best.unit === other.unit && best.score >= other.score)
    ? best
    : other;

/** The best score once a game has said something. Only one that ended counts. */
export const bestAfter = (best: Best | null, { state, score, unit }: GameNow): Best | null =>
  state === "over" && score !== null ? better(best, { score, unit }) : best;

/** One line about a game that has ended. Null while it goes on, or without a score. */
export function overText(now: GameNow | null, best: Best | null): string | null {
  if (now?.state !== "over" || now.score === null) return null;
  const text = scoreText({ score: now.score, unit: now.unit });
  if (!best || best.unit !== now.unit) return text;
  return best.score > now.score ? `${text}. Your best: ${scoreText(best)}` : `${text}, your best`;
}

/** What somebody is called, as it may be told to a game: one short plain line. */
export function callName(typed: string): string {
  let name = "";
  for (const letter of typed.replace(/[\p{Cc}\p{Cf}\p{Cs}\s]+/gu, " ").trim()) {
    // The page takes 40, and half a letter is none.
    if (name.length + letter.length > 40) break;
    name += letter;
  }
  return name.trim();
}

/**
 * Everything the person likes in games, in one message: what is not in it, the
 * page takes as not said. `less`: the app itself moves little.
 *
 * The mood is not in it on purpose. A page would put on its values at every
 * start, over what was changed since. It is written into the game instead: see
 * `startMood` in actions.ts and `setMood` in useKnobs.ts.
 */
export function wishes(s: Settings, less: boolean) {
  const name = callName(s.playerName);
  return {
    straycode: "prefs",
    volume: s.gameVolume / 100,
    calm: s.gameCalm === "app" ? less : s.gameCalm === "less",
    ...(s.gameSound === "game" ? {} : { sound: s.gameSound === "on" }),
    ...(s.gameKeys === "both" ? {} : { keys: s.gameKeys }),
    ...(name ? { name } : {}),
  };
}

export const isSound = (k: Knob) => k.id === "sound" && k.kind === "switch";

/** The knobs as they count: sound on or off for all games comes before the game's own switch. */
export const withSound = (all: Knob[], wish: Settings["gameSound"]): Knob[] =>
  wish === "game"
    ? all
    : all.map((k) => (isSound(k) ? ({ ...k, value: wish === "on" } as Knob) : k));
