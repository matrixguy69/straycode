/**
 * Pixel-art pets: our own drawings, 16 × 16 pixels, in the style people know
 * from Hermes. Each is drawn as its left half and mirrored. Letters stand for
 * colours: o outline, b body, l light, d darker, p pink, e eye, a shine.
 */

import { CAT, INK, STEP } from "./brand";

export type Species = "cat" | "bunny" | "slime" | "robot";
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
  /** The left half, mirrored; or the whole picture, for one that has a tail. */
  half?: string[];
  whole?: string[];
}

/** The picture as 16 rows of 16. */
export const rowsOf = (d: Drawing): string[] =>
  d.whole ?? (d.half ?? []).map((r) => r + [...r].reverse().join(""));

export const SPECIES: Record<Species, Drawing> = {
  cat: {
    name: "The Straycode cat",
    colours: INK,
    whole: [...Array<string>(4).fill("................"), ...CAT],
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
export const WIDTH = 22;
export const HEIGHT = 21;
const LEFT = 2;
const TOP = 4;

export interface Pixel {
  x: number;
  y: number;
  colour: string;
}

const SIGNS = {
  warn: "#e8a33d",
  sleep: "#9aa6b2",
  think: "#c4ccd4",
  star: "#ffd54a",
  heart: "#ff6b8a",
  drop: "#6cb8ff",
};

type Eyes = "open" | "closed" | "happy" | "cross";

/** One picture of the pet: its pixels moved up or down, with its eyes as given. */
function body(kind: Species, eyes: Eyes, dy: number, dx = 0, stepping = false): Pixel[] {
  const d = SPECIES[kind];
  const rows = [...rowsOf(d)];
  if (stepping && d.whole) rows[15] = STEP;
  // Eyes are 2 × 2 blocks; each one's top-left is where its shine goes.
  const eye = (x: number, y: number) => rows[y]?.[x] === "e";
  const out: Pixel[] = [];
  rows.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c === ".") return;
      let colour = d.colours[c] ?? "#000";
      if (c === "e") {
        const top = !eye(x, y - 1);
        const left = !eye(x - 1, y);
        const keep =
          eyes === "open" ||
          (eyes === "closed" && !top) ||
          (eyes === "happy" && top) ||
          (eyes === "cross" && top === left);
        // A closed eye takes the colour around it: the face, or a robot's screen.
        if (!keep) colour = d.colours[kind === "robot" ? "d" : "b"] ?? colour;
        else if (eyes === "open" && top && left && !d.whole && kind !== "robot") colour = "#ffffff";
      }
      out.push({ x: x + LEFT + dx, y: y + TOP + dy, colour });
    });
  });
  return out;
}

const pixels = (colour: string, at: [number, number][]): Pixel[] =>
  at.map(([x, y]) => ({ x, y, colour }));

const bang = pixels(SIGNS.warn, [
  [20, 0],
  [20, 1],
  [20, 2],
  [20, 4],
]);
const zee = (up: number) =>
  pixels(SIGNS.sleep, [
    [17, 2 - up],
    [18, 2 - up],
    [19, 2 - up],
    [20, 2 - up],
    [19, 3 - up],
    [18, 4 - up],
    [17, 5 - up],
    [18, 5 - up],
    [19, 5 - up],
    [20, 5 - up],
  ]);
const dots = (n: number) =>
  pixels(
    SIGNS.think,
    [
      [16, 2],
      [18, 2],
      [20, 2],
    ].slice(0, n) as [number, number][],
  );
const heart = (up: number) =>
  pixels(SIGNS.heart, [
    [17, 2 - up],
    [19, 2 - up],
    [16, 3 - up],
    [17, 3 - up],
    [18, 3 - up],
    [19, 3 - up],
    [20, 3 - up],
    [17, 4 - up],
    [18, 4 - up],
    [19, 4 - up],
    [18, 5 - up],
  ]);
const stars = (n: number) =>
  pixels(
    SIGNS.star,
    (
      [
        [1, 3],
        [20, 4],
        [0, 9],
        [21, 10],
        [3, 1],
        [18, 1],
      ] as [number, number][]
    ).filter((_, i) => (i + n) % 2 === 0),
  );
const drop = (down: number) =>
  pixels(SIGNS.drop, [
    [17, 7 + down],
    [17, 8 + down],
  ]);

/** A small laptop in front of the pet, with a paw on each side that types. */
const laptop = (kind: Species, i: number): Pixel[] => {
  const out: Pixel[] = [];
  for (let y = 15; y <= 18; y++)
    for (let x = 5; x <= 16; x++) {
      const edge = y === 15 || x === 5 || x === 16;
      out.push({ x, y, colour: edge ? "#aab4be" : "#87929d" });
    }
  // Its mark, and the edge it stands on.
  out.push(
    ...pixels("#dfe6ec", [
      [10, 17],
      [11, 17],
    ]),
  );
  for (let x = 3; x <= 18; x++) out.push({ x, y: 19, colour: "#5f6972" });
  const paw = SPECIES[kind].colours.l ?? "#ffffff";
  const up = (n: number) => 18 - (i % 2 === n ? 1 : 0);
  out.push(
    ...pixels(paw, [
      [3, up(0)],
      [4, up(0)],
      [17, up(1)],
      [18, up(1)],
    ]),
  );
  return out;
};

const bug = (step: number): Pixel[] => [
  ...pixels("#7d5ba6", [
    [19, 17],
    [20, 17],
    [19, 18],
    [20, 18],
  ]),
  ...pixels("#3f2d57", [
    [18 + (step % 2) * 3, 16],
    [18, 19],
    [21, 19],
  ]),
];

/** Six pictures for a mood, shown one after another in about a second. */
export function frames(kind: Species, mood: Mood): Pixel[][] {
  const six = [0, 1, 2, 3, 4, 5];
  switch (mood) {
    case "idle":
      return six.map((i) => body(kind, i === 4 ? "closed" : "open", 0));
    case "sleeping":
      return six.map((i) => [...body(kind, "closed", i < 3 ? 0 : 1), ...zee(i % 2)]);
    case "thinking":
      return six.map((i) => [...body(kind, "open", 0), ...dots((i % 3) + 1)]);
    case "working":
      return six.map((i) => [...body(kind, "open", i % 3 === 2 ? -1 : 0), ...laptop(kind, i)]);
    case "walk":
      return six.map((i) => body(kind, "open", i % 2 ? -1 : 0, 0, i % 2 === 1));
    case "pounce": {
      // Down, up, over, and the bug is gone.
      const path = [
        [0, 0],
        [0, 1],
        [1, -3],
        [3, -2],
        [4, 0],
        [4, 0],
      ] as const;
      return path.map(([dx, dy], i) => [
        ...(i < 4 ? bug(i) : []),
        ...body(kind, i < 4 ? "open" : "happy", dy, dx),
        ...(i > 3 ? stars(i) : []),
      ]);
    }
    case "waiting":
      return six.map((i) => [
        ...body(kind, "open", [0, -1, -2, -1, 0, 0][i] ?? 0),
        ...(i < 4 ? bang : []),
      ]);
    case "wave":
      return six.map((i) => [
        ...body(kind, "happy", 0),
        ...(i > 0 ? heart(Math.min(i, 3) - 1) : []),
      ]);
    case "celebrate":
      return six.map((i) => [...body(kind, "happy", [0, -2, -3, -2, 0, 0][i] ?? 0), ...stars(i)]);
    case "failed":
      return six.map((i) => [...body(kind, "cross", 1), ...drop(i % 3)]);
  }
}

/**
 * What the pet does, from how the agent stands. The most pressing wins:
 * something went wrong, a finished plan, a finished turn, the user's turn,
 * work, thought, and otherwise rest.
 */
export function moodOf(s: {
  state: string | null | undefined;
  phase?: string | null;
  /** The run ended this long ago, in ms. */
  since: number;
  planDone?: boolean;
  /** The tests passed at the end. */
  passed?: boolean;
  cheer?: boolean;
}): Mood {
  if (s.cheer) return "wave";
  if (s.state === "failed" || s.state === "stuck" || s.state === "interrupted")
    return s.since < 10 * 60_000 ? "failed" : "idle";
  if (s.state === "waiting") return "waiting";
  if (s.state === "working")
    return s.phase === "thinking" || s.phase === "reading" ? "thinking" : "working";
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
