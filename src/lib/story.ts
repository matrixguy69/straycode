import type { Run, Step } from "./api";
import type { Version } from "./finish";
import { isSound } from "./gameTalk";
import { type Choice, INKS, type Knob, type KnobValue, shortNumber } from "./playKnobs";
import type { Thing } from "./playSteps";

/** One wish and everything that came of it. */
export interface Chapter {
  /** The run it came to. A run without a new wish goes on with the one before. */
  run: Run | undefined;
  /** What was said, in its order. More than one when something was added meanwhile. */
  wishes: string[];
  steps: Step[];
  /** How the thing looked after it. Null when it changed nothing. */
  version: Version | null;
  /** The version before it, or null when there was nothing yet. */
  before: number | null;
}

/** What somebody said, without what the app added about the place pointed at. */
const plainWish = (text: string) => (text.split("\n\nPointed at in ")[0] ?? "").trim();

/** The conversation as chapters. `versions` are those worth showing. */
export function chaptersOf(
  runs: Run[],
  steps: Step[],
  versions: Version[],
  request: string,
): Chapter[] {
  const out: Chapter[] = [];
  for (const run of runs) {
    const own = steps.filter((s) => s.run === run.id);
    // All of it was replaced by a changed message.
    if (!own.length && runs.at(-1) !== run) continue;
    const said = own.flatMap(({ body: b }) => (b.kind === "user" ? [plainWish(b.text)] : []));
    const at = versions.findIndex((v) => v.run === run.id);
    const version = versions[at] ?? null;
    const before = version ? (versions[at - 1]?.run ?? null) : null;
    const last = out.at(-1);
    if (last && !said.length) {
      last.run = run;
      last.steps = [...last.steps, ...own];
      if (version && !last.version) last.before = before;
      last.version = version ?? last.version;
    } else
      out.push({
        run,
        wishes: said.length ? said : [plainWish(request)],
        steps: own,
        version,
        before,
      });
  }
  if (!out.length && request)
    out.push({
      run: undefined,
      wishes: [plainWish(request)],
      steps: [],
      version: null,
      before: null,
    });
  return out;
}

export interface Past {
  run: number;
  name: string;
  picture: string | null;
  /** Where it lies to how the thing is now. */
  is: "now" | "earlier" | "later";
}

/** The versions before the newest wish: `came` is what the first is called, then one for each wish. */
export function pastOf(
  chapters: Chapter[],
  versions: Version[],
  now: number,
  came: string,
): Past[] {
  const at = versions.findIndex((v) => v.run === now);
  const kept = [
    ...versions.filter((v) => v.run === 0),
    ...chapters.slice(0, -1).flatMap((c) => (c.version ? [c.version] : [])),
  ];
  return kept.map((v) => {
    const i = versions.findIndex((o) => o.run === v.run);
    return {
      run: v.run,
      name: v.run === 0 ? came : v.name,
      picture: v.picture,
      is: i === at ? "now" : i < at ? "earlier" : "later",
    };
  });
}

/** The newest wish was taken back: the thing is as it was before it. */
export function takenBack({ version }: Chapter, versions: Version[], now: number): boolean {
  if (!version || version.run === now) return false;
  return (
    versions.findIndex((v) => v.run === now) < versions.findIndex((v) => v.run === version.run)
  );
}

const changes = ({ body: b }: Step) => b.kind === "tool" && b.state === "done" && !!b.files?.length;

/** Something was really written on the way. */
export const changedIn = (steps: Step[]) => steps.some(changes);

/** What the app saw of a chapter, unless something was changed after it looked. */
export function seenIn(steps: Step[]) {
  const at = steps.findLastIndex(({ body: b }) => b.kind === "tool" && !!b.looked);
  if (at < 0 || at < steps.findLastIndex(changes)) return null;
  const body = steps[at]?.body;
  return body?.kind === "tool" ? (body.looked ?? null) : null;
}

/**
 * The controls that were not there before these steps. Read from the lines that
 * were really written, so it is still known after a restart.
 */
export function freshKnobs(steps: Step[], knobs: Knob[]): string[] {
  const ids = new Set(knobs.map((k) => k.id));
  /** Whether each of them was there at first, and is now. */
  const known = new Map<string, { was: boolean; is: boolean }>();
  for (const step of steps) {
    if (!changes(step) || step.body.kind !== "tool") continue;
    for (const f of step.body.files ?? []) {
      if (!/(^|\/)knobs\.js$/i.test(f.path)) continue;
      // Half of the lines could make an old control look new.
      if (f.diff.cut) return [];
      const named = (sign: "+" | "-") =>
        new Set(
          f.diff.hunks
            .flat()
            .filter(([s]) => s === sign)
            .flatMap(([, , text]) => [...text.matchAll(/"(\w+)"\s*:\s*\{/g)].map((m) => m[1] ?? ""))
            .filter((id) => ids.has(id)),
        );
      const [came, went] = [named("+"), named("-")];
      for (const id of new Set([...came, ...went]))
        known.set(id, { was: known.get(id)?.was ?? went.has(id), is: came.has(id) });
    }
  }
  return knobs.filter((k) => known.get(k.id)?.is && !known.get(k.id)?.was).map((k) => k.id);
}

const NUMBERS = "no one two three four five six seven eight nine ten eleven twelve".split(" ");
/** A small number as a word. */
export const inWords = (n: number) => NUMBERS[n] ?? String(n);
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Five more controls" */
export const moreText = (n: number) =>
  `${upper(inWords(n))} more ${n === 1 ? "control" : "controls"}`;

/** Sound has its own button above the game. */
export const inCard = (knobs: Knob[]) => knobs.filter((k) => !isSound(k));

/** How the controls stand, in one line: "Speed 4, Snake, Garden and six more". */
export function standsAt(knobs: Knob[]): string {
  const range = knobs.find((k) => k.kind === "range");
  const looks = knobs.filter((k) => k.kind === "choice");
  const told = [...(range ? [range] : []), ...looks].slice(0, 3);
  const all = told.length ? told : knobs.slice(0, 2);
  const words = all.map((k) =>
    k.kind === "range"
      ? `${k.name} ${shortNumber(k.value)}`
      : k.kind === "choice"
        ? (k.options.find(([id]) => id === k.value)?.[1] ?? k.name)
        : k.name,
  );
  const rest = knobs.length - all.length;
  if (rest) return `${words.join(", ")} and ${inWords(rest)} more`;
  return words.length > 1
    ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`
    : (words[0] ?? "");
}

/** The controls in rows. Sliders stand two by two where that saves room. */
export function inRows(knobs: Knob[], pairs: boolean): Knob[][] {
  const out: Knob[][] = [];
  const done = new Set<Knob>();
  for (const k of knobs) {
    if (done.has(k)) continue;
    done.add(k);
    const other =
      pairs && k.kind === "range" && knobs.find((o) => o.kind === "range" && !done.has(o));
    if (other) done.add(other);
    out.push(other ? [k, other] : [k]);
  }
  return out;
}

/** How a choice is laid out: how many stand beside each other, and whether one bar holds them. */
export function columnsOf({ options }: Choice, pictures: boolean) {
  const letters = options.reduce((n, [, name]) => Math.max(n, name.length), 0);
  const all = options.length;
  if (pictures)
    return { columns: all === 4 ? (letters > 7 ? 2 : 4) : Math.min(3, all), bar: false };
  const bar = all <= 4 && letters * all <= 30;
  return { columns: bar ? all : letters > 11 ? 2 : 3, bar };
}

/** About how high a row of controls is, with its name. */
export function heightOf(row: Knob[], pictures: boolean, roomy: boolean): number {
  const k = row[0];
  if (!k) return 0;
  if (k.kind === "switch") return 24;
  if (k.kind === "text" || k.kind === "list") return 54;
  if (k.kind !== "choice") return 46;
  const { columns, bar } = columnsOf(k, pictures);
  if (bar) return 62;
  const lines = Math.ceil(k.options.length / columns);
  const each = pictures ? (roomy ? 96 : 68) : 32;
  return 22 + lines * each + (lines - 1) * 8;
}

/** How many of these heights fit. The first two always do, and one last small one too. */
export function fitting(heights: number[], gap: number, room: number): number {
  let used = 0;
  let n = 0;
  for (const h of heights) {
    used += h + (n ? gap : 0);
    if (n >= 2 && used > room) break;
    n++;
  }
  return n;
}

/** Other looks by chance: what one is, where, and in which colour. Nothing that makes it harder. */
export function surprise(
  knobs: Knob[],
  chance: () => number = Math.random,
): { id: string; value: KnobValue }[] {
  const any = <T>(all: T[]) => all[Math.min(all.length - 1, Math.floor(chance() * all.length))];
  return knobs.flatMap((k) => {
    const all =
      k.kind === "choice"
        ? k.options.map(([id]) => id)
        : k.kind === "colour"
          ? INKS.map(([, ink]) => ink)
          : [];
    const value = any(all.filter((v) => v !== k.value));
    return value === undefined ? [] : [{ id: k.id, value }];
  });
}
/** Whether there are looks to be surprised with. */
export const canSurprise = (knobs: Knob[], thing: Thing) =>
  thing === "game" && knobs.filter((k) => k.kind === "choice" || k.kind === "colour").length > 1;

/** Whether the game stands alone now, and everything else steps back. */
export function alone(s: {
  thing: Thing;
  /** What the game says about itself. Null for one that says nothing. */
  told: "playing" | "over" | null;
  /** The keyboard is in the game. */
  inside: boolean;
  /** Somebody went into it by hand, and not the app when it was opened. */
  byHand: boolean;
}): boolean {
  if (s.thing !== "game" || !s.inside) return false;
  return s.told === null ? s.byHand : s.told === "playing";
}

export interface Room {
  /** Where the column is: beside the game, under it, or beside it until it is closed. */
  column: "beside" | "below" | "drawer";
  /** Its width, or its height where it is below. Even, so that half of it is whole. */
  rail: number;
  roomy: boolean;
  /** How many ideas there is room for. */
  ideas: number;
}
/** How the playroom is laid out in a place of this size. */
export function roomFor(w: number, h: number): Room {
  if (w >= 860) {
    const roomy = w > 1240 && h > 816;
    return { column: "beside", rail: roomy ? 440 : 344, roomy, ideas: roomy ? 3 : h > 600 ? 2 : 1 };
  }
  if (h >= 700) return { column: "below", rail: 2 * Math.round(h * 0.24), roomy: false, ideas: 1 };
  return { column: "drawer", rail: 320, roomy: false, ideas: h > 600 ? 2 : 1 };
}
