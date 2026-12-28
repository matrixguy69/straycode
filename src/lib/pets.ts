/**
 * Pixel-art pets: our own drawings, 16 pixels wide, in the style people know
 * from Hermes. The cat of the logo is put together from its head, body and tail;
 * the others are drawn as their left half and mirrored. Letters stand for
 * colours: o outline, b body, l light, d darker, p pink, e eye, w its shine.
 */

import type { Run, Step } from "./api";
import { BODY, CAT, INK, inked } from "./brand";

export type Species = "cat" | "bunny" | "slime" | "robot";
/** Other fur for the cat: which colour takes the place of which. Eyes and nose stay. */
export const PET_COATS = {
  ginger: {},
  grey: { b: "#9fb3c8", d: "#6b829b", l: "#eef4fa" },
  cream: { b: "#e6dcc8", d: "#ab9a7f", l: "#ffffff" },
  smoke: { b: "#68647c", d: "#474358", l: "#c3bfd2" },
} satisfies Record<string, Partial<Record<"b" | "d" | "l", string>>>;
export type PetCoat = keyof typeof PET_COATS;

/** The pictures of the ginger cat in another coat. */
export function dyed(all: Pixel[][], coat: PetCoat): Pixel[][] {
  const swap = new Map(Object.entries(PET_COATS[coat]).map(([part, to]) => [INK[part], to]));
  if (!swap.size) return all;
  return all.map((f) => f.map((p) => ({ ...p, colour: swap.get(p.colour) ?? p.colour })));
}

export type Mood =
  | "idle"
  | "sleeping"
  | "thinking"
  | "working"
  | "waiting"
  | "wave"
  | "celebrate"
  | "pounce"
  | "walk"
  | "failed";

interface Drawing {
  name: string;
  colours: Record<string, string>;
  /** The left half, mirrored. The cat has none: see `cat` below. */
  half?: string[];
}

/** The picture as rows of 16. */
export const rowsOf = (d: Drawing): string[] =>
  d.half ? d.half.map((r) => r + [...r].reverse().join("")) : [...CAT, ...BODY];

export const SPECIES: Record<Species, Drawing> = {
  cat: {
    name: "The Straycode cat",
    colours: INK,
  },
  bunny: {
    name: "Bunny",
    colours: { o: "#3a3440", b: "#f4f1f6", l: "#ffffff", p: "#f4a6b8", e: "#2b2530", d: "#d9d3de" },
    half: [
      "...oo...",
      "..obpo..",
      "..obpo..",
      "..obpo..",
      "..obbo..",
      "..obbooo",
      ".obbbbbb",
      ".obbbbbb",
      ".obbeebb",
      ".obbeebb",
      ".obpbbbp",
      ".obbbbll",
      "..obblll",
      "..obblll",
      "...ooooo",
      "........",
    ],
  },
  slime: {
    name: "Slime",
    colours: { o: "#1f4d2b", b: "#6fd18a", l: "#b9f2c8", p: "#f29bb0", e: "#173a20", d: "#4fb36c" },
    half: [
      "........",
      "........",
      "........",
      "........",
      "......oo",
      "....oolb",
      "...olbbb",
      "..olbbbb",
      "..obbeeb",
      ".obbbeeb",
      ".obpbbbb",
      "obbbbbbb",
      "obddbbbb",
      "obbbbbbb",
      ".ooooooo",
      "........",
    ],
  },
  robot: {
    name: "Robot",
    colours: { o: "#26303d", b: "#8fb3d9", l: "#cfe1f5", p: "#f2a65a", e: "#7ff0ff", d: "#5f84ad" },
    half: [
      ".......o",
      ".......p",
      ".......o",
      "...ooooo",
      "..olllll",
      "..obbbbb",
      "..obdddd",
      "..obdeed",
      "..obdeed",
      "..obdddd",
      "..obbbbb",
      "..obbopo",
      "..obbbbb",
      "...ooooo",
      "...o..o.",
      "...oo.oo",
    ],
  },
};

/** The canvas around the pet: room above for jumps and on the right for signs. */
export const WIDTH = 26;
export const HEIGHT = 23;
/** The row that lies over the edge it sits on: only paws reach it. */
export const EDGE = 22;
/** Where the 16 columns of a pet begin. */
const LEFT = 2;

export interface Pixel {
  x: number;
  y: number;
  colour: string;
}

const SIGNS = {
  warn: "#e8a33d",
  sleep: "#9aa6b2",
  think: "#8d97a8",
  star: "#ffd54a",
  heart: "#ff6b8a",
  drop: "#6cb8ff",
};

type Eyes = "open" | "closed" | "happy" | "sad";
/** Where it looks: one step to a side, up or down. */
export type Look = readonly [x: -1 | 0 | 1, y: -1 | 0 | 1];
const AHEAD: Look = [0, 0];

const at = (colour: string, x: number, y: number, w = 1, h = 1): Pixel[] =>
  Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w), colour }));

const { b: FUR = "", d: STRIPE = "", l: LIGHT = "", e: DARK = "", w: SHINE = "" } = INK;

/** The cat's head with its top left corner at x, y. */
function head(x: number, y: number, eyes: Eyes, [lx, ly]: Look = AHEAD): Pixel[] {
  const out = inked(CAT, INK, x, y);
  if (eyes === "sad") {
    // The ears hang down at the sides.
    for (const p of out) if (p.y < y + 3) p.x = -99;
    out.push(...at(FUR, x - 1, y + 4, 2), ...at(FUR, x + 15, y + 4, 2));
    out.push(...at(FUR, x - 2, y + 5, 3), ...at(FUR, x + 15, y + 5, 3));
    out.push(...at(STRIPE, x - 2, y + 6, 2), ...at(STRIPE, x + 16, y + 6, 2));
  }
  for (const left of [3, 11]) {
    const e = x + left;
    if (eyes !== "open" || lx || ly) out.push(...at(FUR, e, y + 6, 2, 3));
    if (eyes === "open") {
      out.push(...at(DARK, e + lx, y + 6 + ly, 2, 3));
      out.push(...at(SHINE, e + lx + (lx < 0 ? 0 : 1), y + 6 + ly));
    } else if (eyes === "closed") out.push(...at(DARK, e, y + 8, 2));
    else if (eyes === "sad") {
      // Half shut, and lower on the outside.
      out.push(...at(DARK, e, y + 7, 2, 2));
      out.push(...at(FUR, left === 3 ? e : e + 1, y + 7));
    } else {
      // A bow, the same on both sides.
      const from = left === 3 ? e : e - 1;
      out.push(
        ...at(DARK, from, y + 8),
        ...at(DARK, from + 1, y + 7),
        ...at(DARK, from + 2, y + 8),
      );
    }
  }
  return out.filter((p) => p.x >= 0);
}

/** The last two pixels of its tail, which is all that moves of it. */
const TAIL = [
  [20, 20],
  [19, 20],
  [18, 18],
  [19, 20],
] as const;
const tail = (x: number, y: number, wag: number): Pixel[] => {
  const [a, b] = TAIL[wag % 4] ?? TAIL[0];
  return [
    ...at(FUR, x + 15, y + 14, 3),
    ...at(FUR, x + 18, y + 13),
    ...at(FUR, x + 19, y + 11, 1, 2),
    ...at(FUR, x + a, y + 10),
    ...at(STRIPE, x + b, y + 9),
  ];
};

interface Pose {
  eyes?: Eyes;
  look?: Look;
  /** Moved to the right and down. */
  dx?: number;
  dy?: number;
  /** Only the head, further down. */
  nod?: number;
  wag?: number;
  /** Its front paws lie over the edge. */
  paws?: boolean;
}

/** The cat as it sits, seen from the front. */
function cat({ eyes = "open", look, dx = 0, dy = 0, nod = 0, wag = 0, paws = true }: Pose) {
  const [x, y] = [LEFT + dx, EDGE - 17 + dy];
  return [
    ...tail(x, y, wag),
    ...inked(BODY, INK, x, y + 12),
    ...head(x, y + nod, eyes, look),
    ...(paws
      ? [
          ...at(FUR, x + 4, y + 17, 3),
          ...at(LIGHT, x + 5, y + 17, 2),
          ...at(FUR, x + 9, y + 17, 3),
          ...at(LIGHT, x + 9, y + 17, 2),
        ]
      : []),
  ];
}

/** The cat on its way to the left: the head in front, the body behind it. */
function walking(step: number): Pixel[] {
  const [x, y] = [0, EDGE - 17];
  const up = step % 2;
  const leg = (from: number, turn: number, colour: string): Pixel[] => {
    const now = (step + turn) % 4;
    return at(colour, x + from + ([1, 0, -1, 0][now] ?? 0), y + 13, 2, now === 1 ? 3 : 4);
  };
  return [
    // The far legs are darker.
    ...leg(9, 2, STRIPE),
    ...leg(19, 0, STRIPE),
    ...at(FUR, x + 8, y + 7, 14, 7),
    ...at(FUR, x + 22, y + 8, 1, 4),
    ...at(STRIPE, x + 17, y + 7, 1, 3),
    ...at(STRIPE, x + 20, y + 7, 1, 3),
    ...at(LIGHT, x + 10, y + 13, 9),
    ...at(FUR, x + 23, y + 8),
    ...at(FUR, x + 24, y + 5 + up, 1, 3),
    ...at(STRIPE, x + 24, y + 3 + up, 1, 2),
    ...leg(6, 0, FUR),
    ...leg(17, 2, FUR),
    ...head(x, y - 1 + up, "open"),
  ];
}

/** One picture of the pet: moved, and with its eyes as given. */
function body(kind: Species, pose: Pose): Pixel[] {
  if (kind === "cat") return cat(pose);
  const { eyes = "open", dx = 0, dy = 0, nod = 0 } = pose;
  const d = SPECIES[kind];
  const rows = rowsOf(d);
  // It stands on the edge, however many empty rows are below it.
  const top = EDGE - 1 - rows.findLastIndex((r) => /[^.]/.test(r));
  // Eyes are 2 × 2 blocks; each one's top-left is where its shine goes.
  const eye = (x: number, y: number) => rows[y]?.[x] === "e";
  const out: Pixel[] = [];
  rows.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c === ".") return;
      let colour = d.colours[c] ?? "#000";
      if (c === "e") {
        const upper = !eye(x, y - 1);
        const left = !eye(x - 1, y);
        const keep =
          eyes === "open" ||
          (eyes === "closed" && !upper) ||
          (eyes === "happy" && upper) ||
          (eyes === "sad" && !upper);
        // A closed eye takes the colour around it: the face, or a robot's screen.
        if (!keep) colour = d.colours[kind === "robot" ? "d" : "b"] ?? colour;
        else if (eyes === "open" && upper && left && kind === "slime") colour = "#ffffff";
      }
      out.push({ x: x + LEFT + dx, y: y + top + dy + (nod > 1 ? 1 : 0), colour });
    });
  });
  return out;
}

const pixels = (colour: string, at: [number, number][]): Pixel[] =>
  at.map(([x, y]) => ({ x, y, colour }));

const bang = [...at(SIGNS.warn, 22, 1, 2, 5), ...at(SIGNS.warn, 22, 7, 2, 2)];
const zee = (up: number) =>
  pixels(SIGNS.sleep, [
    [20, 4 - up],
    [21, 4 - up],
    [22, 4 - up],
    [23, 4 - up],
    [22, 5 - up],
    [21, 6 - up],
    [20, 7 - up],
    [21, 7 - up],
    [22, 7 - up],
    [23, 7 - up],
  ]);
const dots = (n: number) =>
  [0, 1, 2].slice(0, n).flatMap((i) => at(SIGNS.think, 17 + i * 3, 3, 2, 2));
const heart = (up: number) => {
  const y = 4 - up;
  return [
    ...at(SIGNS.heart, 20, y),
    ...at(SIGNS.heart, 22, y),
    ...at(SIGNS.heart, 19, y + 1, 5),
    ...at(SIGNS.heart, 20, y + 2, 3),
    ...at(SIGNS.heart, 21, y + 3),
    // The light on it, as on the eyes.
    ...at("#ffc2cd", 20, y + 1),
  ];
};
const stars = (n: number) =>
  pixels(
    SIGNS.star,
    (
      [
        [1, 3],
        [22, 6],
        [0, 11],
        [24, 12],
        [9, 1],
        [20, 1],
      ] as [number, number][]
    )
      .filter((_, i) => (i + n) % 2 === 0)
      .flatMap(([x, y]) => [
        [x, y],
        [x, y - 1],
        [x, y + 1],
        [x - 1, y],
        [x + 1, y],
      ])
      .filter(([x = 0]) => x >= 0 && x < WIDTH) as [number, number][],
  );

/** A small laptop in front of the pet, with a paw on each side that types. */
const laptop = (kind: Species, i: number): Pixel[] => {
  const paw = SPECIES[kind].colours.l ?? "#ffffff";
  const up = (n: number) => 20 - (i % 2 === n ? 1 : 0);
  return [
    ...at("#aab4be", 5, 17, 10, 4),
    ...at("#87929d", 6, 18, 8, 3),
    ...at("#dfe6ec", 9, 19, 2),
    ...at("#5f6972", 3, 21, 14),
    ...at(paw, 3, up(0), 2),
    ...at(paw, 15, up(1), 2),
  ];
};

const bug = (step: number): Pixel[] => [
  ...at("#9a76c9", 22, 19, 3, 2),
  ...pixels("#5b437c", [
    [22 + (step % 2) * 2, 18],
    [22, 21],
    [24, 21],
  ]),
];

/** The raised paw of a cat that waves. */
const waving = (i: number): Pixel[] => {
  const x = LEFT + 16 + (i % 2);
  const y = EDGE - 12;
  return [
    ...at(FUR, LEFT + 14, y + 7, 3, 2),
    ...at(FUR, LEFT + 16, y + 4, 2, 4),
    ...at(FUR, x, y, 3, 4),
    ...at(LIGHT, x + 1, y + 1, 1, 2),
  ];
};

const count = (n: number) => Array.from({ length: n }, (_, i) => i);

/**
 * The pictures of a mood, shown one after another: six in about a second, and
 * more where a second would be a hectic round. `look` is for a pet at rest.
 */
export function frames(kind: Species, mood: Mood, look: Look = AHEAD): Pixel[][] {
  const six = count(6);
  switch (mood) {
    case "idle":
      return count(24).map((i) =>
        // It blinks once in the round, and now and then its tail moves.
        body(kind, { look, eyes: i === 14 ? "closed" : "open", wag: i > 17 ? i - 17 : 0 }),
      );
    case "sleeping":
      return count(12).map((i) => [
        ...body(kind, { eyes: "closed", nod: i < 6 ? 1 : 2 }),
        ...zee(Math.floor(i / 3) % 2),
      ]);
    case "thinking":
      return count(12).map((i) => [
        ...body(kind, { look: [1, -1], wag: Math.floor(i / 3) }),
        ...dots((Math.floor(i / 2) % 3) + 1),
      ]);
    case "working":
      return six.map((i) => [
        ...body(kind, { look: [0, 1], nod: i % 3 === 2 ? 1 : 0, wag: i, paws: false }),
        ...laptop(kind, i),
      ]);
    case "walk":
      return kind === "cat"
        ? count(8).map(walking)
        : six.map((i) => body(kind, { dy: i % 2 ? -1 : 0 }));
    case "pounce": {
      // Down, up, over, and the bug is gone.
      const path = [
        [0, 0, 1],
        [0, 0, 2],
        [1, -3, 0],
        [2, -2, 0],
        [3, 0, 0],
        [3, 0, 0],
      ] as const;
      return path.map(([dx, dy, nod], i) => [
        ...(i < 4 ? bug(i) : []),
        ...body(kind, { eyes: i < 4 ? "open" : "happy", dx, dy, nod, paws: dy === 0, wag: i }),
        ...(i > 3 ? stars(i) : []),
      ]);
    }
    case "waiting":
      return six.map((i) => {
        const dy = [0, -1, -2, -1, 0, 0][i] ?? 0;
        return [...body(kind, { dy, paws: dy === 0, wag: i }), ...(i < 4 ? bang : [])];
      });
    case "wave":
      return six.map((i) => [
        ...body(kind, { eyes: "happy", wag: i }),
        ...(kind === "cat" ? waving(i) : []),
        ...(i > 0 ? heart(Math.min(i, 3) - 1) : []),
      ]);
    case "celebrate":
      return six.map((i) => {
        const dy = [0, -2, -3, -2, 0, 0][i] ?? 0;
        return [...body(kind, { eyes: "happy", dy, paws: dy === 0, wag: i }), ...stars(i)];
      });
    case "failed":
      return six.map((i) => [
        ...body(kind, { eyes: "sad", nod: 1 }),
        ...(i < 5 ? at(SIGNS.drop, LEFT + 2, 15 + Math.floor(i / 2), 1, 2) : []),
      ]);
  }
}

/** How it looks at something this far from its eyes, in points of the screen. */
export function lookAt(dx: number, dy: number): Look {
  if (Math.hypot(dx, dy) > 420) return AHEAD;
  return [Math.abs(dx) < 36 ? 0 : dx < 0 ? -1 : 1, dy > 40 ? 1 : dy < -48 ? -1 : 0];
}

/**
 * What a finished run still wants from the user. A plan and an offer have
 * buttons above; a question at the end is only words, and most answers of a
 * chat end in one, so the pet makes no fuss about it.
 */
export function wants(
  run: Pick<Run, "id" | "mode" | "state"> | undefined,
  steps: Pick<Step, "run" | "body">[],
  /** An offer to make a project counts only while there is none. */
  chats = true,
): "choice" | "words" | null {
  if (!run) return null;
  const own = steps.filter((s) => s.run === run.id).map((s) => s.body);
  if (own.some((b) => b.kind === "tool" && b.state === "waiting")) return "choice";
  if (run.state !== "done") return null;
  if (run.mode === "plan" || (chats && own.some((b) => b.kind === "offer"))) return "choice";
  const said = own.findLast((b) => b.kind === "say");
  return said?.kind === "say" && /[?？][\s*_"')\]]*$/.test(said.text) ? "words" : null;
}

/**
 * What the pet does, from how the agent stands. The most pressing wins:
 * something went wrong, the user's turn, work, thought, a finished turn, and
 * otherwise rest.
 */
export function moodOf(s: {
  state: string | null | undefined;
  phase?: string | null;
  /** The run ended this long ago, in ms. */
  since: number;
  planDone?: boolean;
  /** The tests passed at the end. */
  passed?: boolean;
  /** What it left for the user: see `wants`. */
  wants?: "choice" | "words" | null;
  cheer?: boolean;
}): Mood {
  if (s.cheer) return "wave";
  if (s.state === "failed" || s.state === "stuck" || s.state === "interrupted")
    return s.since < 10 * 60_000 ? "failed" : "idle";
  if (s.state === "waiting") return "waiting";
  // Nothing is done while the next step is the user's.
  if (s.state === "done" && s.wants === "choice" && s.since < 10 * 60_000) return "waiting";
  if (s.state === "working")
    return s.phase === "thinking" || s.phase === "reading" ? "thinking" : "working";
  if (s.state === "done" && s.wants === "words" && s.since < 10 * 60_000) return "idle";
  if (s.state === "done" && s.since < 5000 && s.passed) return "pounce";
  if (s.state === "done" && s.since < 4000) return s.planDone ? "celebrate" : "wave";
  return s.since > 10 * 60_000 ? "sleeping" : "idle";
}

/**
 * Kind words to the agent make the pet happy: a short message that starts
 * with them. Matched here, no model is asked.
 */
export const isThanks = (text: string) => {
  const t = text.trim();
  return (
    t.length <= 60 &&
    (/^(thanks?|thank you|thx|ty|good (bot|job|work)|nice( one| work)?|great job|love (it|you)|you rock)(\b|[!. ]|$)/i.test(
      t,
    ) ||
      /^(♥|❤|🙏)/.test(t))
  );
};
