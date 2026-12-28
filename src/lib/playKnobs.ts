import type { Knob, Mood, MoodId } from "./api";

export type { Knob };
export type KnobValue = Knob["value"];
export type Range = Extract<Knob, { kind: "range" }>;
export type Choice = Extract<Knob, { kind: "choice" }>;
export type List = Extract<Knob, { kind: "list" }>;

const same = (a: KnobValue | undefined, b: KnobValue | undefined) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** The knobs with one of them at another value. */
export const turned = (all: Knob[], id: string, value: KnobValue): Knob[] =>
  all.map((k) => (k.id === id ? ({ ...k, value } as Knob) : k));

/** Which knobs stand elsewhere than when the page was opened, with their old values. */
export const moved = (all: Knob[], opened: Knob[]): { id: string; value: KnobValue }[] =>
  all.flatMap((k) => {
    const was = opened.find((o) => o.id === k.id && o.kind === k.kind);
    return was && !same(was.value, k.value) ? [{ id: k.id, value: was.value }] : [];
  });

/**
 * What "how it was" means after the file was read again. A value the user set
 * keeps its old one; what the cat has changed counts from now on.
 */
export const rebase = (opened: Knob[], before: Knob[], read: Knob[]): Knob[] =>
  read.map((k) => {
    const was = opened.find((o) => o.id === k.id && o.kind === k.kind);
    const had = before.find((b) => b.id === k.id);
    return was && had && same(had.value, k.value) ? ({ ...k, value: was.value } as Knob) : k;
  });

/** The knobs as they stand in a mood. Those it says nothing about stay. */
export const inMood = (all: Knob[], { values }: Mood): Knob[] =>
  all.map((k) => (Object.hasOwn(values, k.id) ? ({ ...k, value: values[k.id] } as Knob) : k));

/** The mood the knobs stand at, or null when somebody went a way of their own. */
export const moodOf = (moods: Mood[], all: Knob[]): MoodId | null =>
  moods.find((m) =>
    Object.entries(m.values).every(([id, v]) => same(all.find((k) => k.id === id)?.value, v)),
  )?.id ?? null;

/** Rows in which nothing is written are not worth sending. */
export const filled = (rows: string[][]) => rows.filter((r) => r.some((c) => c.trim()));

/** A number as it fits on the cap: 0.1 + 0.2 is no 0.30000000000000004. */
export const shortNumber = (n: number) => String(Math.round(n * 100) / 100);

/** Where a value lies between its ends, from 0 to 1. */
export const shareOf = ({ min, max, value }: Pick<Range, "min" | "max" | "value">) =>
  max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;

/** How many places the slider has, when they are few enough to show each. */
export const places = ({ min, max, step }: Pick<Range, "min" | "max" | "step">) => {
  const n = Math.round((max - min) / step) + 1;
  return n >= 2 && n <= 13 ? n : 0;
};

/** The colours to begin with. The first is no better than the last. */
export const INKS: [string, string][] = [
  ["Green", "#63c176"],
  ["Blue", "#79aef5"],
  ["Violet", "#a98be8"],
  ["Pink", "#f28ba5"],
  ["Orange", "#f4a254"],
  ["White", "#e6e0d8"],
];
