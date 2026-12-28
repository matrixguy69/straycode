import type { Played } from "./api";
import { type Best, scoreText } from "./gameTalk";
import { PLAIN, type Starter } from "./starters";
import { count } from "./time";

/** Something the user has: a game, a page, whatever has a place of its own. */
export interface Thing {
  /** The same as long as it exists, see `freshOf`. */
  key: string;
  project: number;
  name: string;
  /** What it was made from. */
  starter: Starter | undefined;
  /** The conversation it was made in, where there is one with a picture. */
  task: number | null;
  /** The page that was looked at last. */
  page: string | null;
  picture: string | null;
  /** When something was last made there, in milliseconds. */
  at: number | null;
}

/** The starters of which there is nothing yet. */
export function untried(things: Thing[]): Starter[] {
  const had = new Set(things.map((t) => t.starter?.id));
  return PLAIN.filter((s) => !had.has(s.id));
}

/** What a project is called: the name the user gave it, or else its folder's. */
export const shownName = (
  projects: { id: number; given?: string | null }[],
  project: { id: number; name: string } | null | undefined,
) => (project && projects.find((p) => p.id === project.id)?.given) || project?.name;

export const isGame = (s: Starter | undefined) => s?.group === "Games";

const DAY = 24 * 60 * 60 * 1000;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** When it was, as one says it: "20 minutes ago", "yesterday", "last week", "3 Nov". */
export function when(then: number, now = Date.now()): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${count(minutes, "minute")} ago`;
  // Rounded, because a day in spring is an hour short.
  const days = Math.round((midnight(now) - midnight(then)) / DAY);
  if (days < 1) return `${count(Math.floor(minutes / 60), "hour")} ago`;
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "last week";
  const sameYear = new Date(then).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
  }).format(then);
}

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A score where its heading says already what it is: "47", but "340 m". */
export const bareScore = (best: Best) => scoreText(best).replace(/ points?$/, "");

const often = (n: number) => (n === 1 ? "Once" : n === 2 ? "Twice" : `${n} times`);

/** What is known about how it went. What is not known is not there: no zeros, no guesses. */
export function factsOf(played: Played | undefined): [label: string, value: string][] {
  if (!played) return [];
  const { best, last, unit, rounds, opened } = played;
  const out: [string, string][] = [];
  if (best !== null) out.push(["Best", bareScore({ score: best, unit })]);
  if (last !== null) out.push(["Last time", bareScore({ score: last, unit })]);
  if (rounds) out.push(["Played", often(rounds)]);
  else if (opened) out.push(["Used", often(opened)]);
  return out;
}

/** The last time somebody made or did something there. */
export const lastAt = (thing: Thing, played: Played | undefined) =>
  Math.max(thing.at ?? 0, played?.played ?? 0) || null;

/** The words of a search, each somewhere in one of the texts. */
export const has = (query: string, ...texts: string[]) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .every((w) => texts.some((t) => t.toLowerCase().includes(w)));
