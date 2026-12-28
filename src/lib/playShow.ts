/**
 * The show while a first version is made, from drawing 4: the cat lays the
 * floor of the game, as far as the work has really come, and hammers where it
 * stands. Everything is drawn in whole pixels of its own.
 */
import { frames, type Mood, type Pixel } from "./pets";

/** Paint of the stage. The same in every theme: it stands for the game to come. */
const C = {
  night: "#0b0b18",
  dot: "#262636",
  dotNear: "#3b3b55",
  wall: "#23232f",
  brick: "#2c2c3a",
  floor: "#10241b",
  floor2: "#17301f",
  fresh: "#2b5a3e",
  line: "#14141c",
  shade: "#00000055",
  stick: "#b98a5a",
  crate: "#7d5636",
  iron: "#c9cbd8",
  ironLight: "#eef0f7",
  spark: "#ffc774",
  sparkLight: "#ffe6c4",
};
const PARTY = ["#f28ba5", "#ffe6c4", "#79aef5"];

type Draw = CanvasRenderingContext2D;
const box = (c: Draw, x: number, y: number, w: number, h: number, colour: string) => {
  c.fillStyle = colour;
  c.fillRect(Math.round(x), Math.round(y), w, h);
};

const drawings = new Map<Mood, Pixel[][]>();
const pictures = (mood: Mood) => {
  let all = drawings.get(mood);
  if (!all) {
    all = frames("cat", mood);
    drawings.set(mood, all);
  }
  return all;
};

/** The cat, with a dark line around it, so that it never melts into what is behind it. */
export function drawCat(c: Draw, x: number, y: number, mood: Mood, t: number) {
  const all = pictures(mood);
  const now = all[Math.floor(t / 0.18) % all.length] ?? [];
  for (const p of now)
    for (const [a, b] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      box(c, x + p.x + a, y + p.y + b, 1, 1, C.line);
  for (const p of now) box(c, x + p.x, y + p.y, 1, 1, p.colour);
}

/** Always the same numbers, so that the edge of the floor does not flicker. */
const rough = (x: number, y: number) => ((x * 73 + y * 151) % 17) / 17;

/**
 * How much of the floor lies there after so many seconds, even if nothing is
 * made yet: the cat never stands around, and it never comes to an end by itself.
 */
export const staged = (seconds: number) => 0.94 * (1 - 1 / (1 + Math.max(0, seconds) / 25));

const CELL = 10;
const WALL = 6;

export interface Show {
  /** Width and height in pixels of the drawing. */
  w: number;
  h: number;
  /** Seconds. */
  t: number;
  /** How far the floor is laid, 0 to 1. */
  front: number;
  /** It is on its way to where the floor has to go on. */
  walks: boolean;
  /** thinks: it has nothing in its paws yet. builds: it hammers. rests: it was stopped. */
  does: "thinks" | "builds" | "rests";
  still: boolean;
}

export function drawShow(c: Draw, s: Show) {
  const { w, h, t, still } = s;
  box(c, 0, 0, w, h, C.night);
  // A plan of the board: one dot for each corner.
  const left = Math.floor((w % CELL) / 2);
  const top = Math.floor((h % CELL) / 2);
  const wave = still ? -99 : ((t * 40) % (w + h + 120)) - 40;
  for (let y = top; y < h; y += CELL)
    for (let x = left; x < w; x += CELL)
      box(c, x, y, 1, 1, Math.abs(x + y - wave) < 16 ? C.dotNear : C.dot);
  // The floor, as far as it is.
  const end = WALL + s.front * (w - 2 * WALL);
  for (let y = top, j = 0; y < h; y += CELL, j++)
    for (let x = left, i = 0; x < w; x += CELL, i++) {
      const at = end - x - rough(i, j) * 24 * (s.front < 1 ? 1 : 0);
      if (at < CELL) continue;
      const fresh = s.front < 1 && at < 20;
      box(c, x, y, CELL, CELL, fresh ? C.fresh : (i + j) % 2 ? C.floor2 : C.floor);
    }
  // Boxes and lamps it has brought along, always at the same places.
  for (let y = top + CELL, j = 1; y < h - 3 * CELL; y += CELL, j++)
    for (let x = left + CELL, i = 1; x < w - 2 * CELL; x += CELL, i++) {
      if (end - x < 5 * CELL) continue;
      const pick = (i * 31 + j * 57 + i * j * 7) % 43;
      if (pick === 0 || pick === 1) {
        box(c, x + 1, y + 1, 8, 8, C.line);
        box(c, x + 2, y + 2, 6, 6, C.crate);
        box(c, x + 2, y + 2, 6, 1, C.stick);
        box(c, x + 2, y + 5, 6, 1, C.line);
      } else if (pick === 2) {
        const lit = still || Math.floor(t * 2 + i) % 5 > 0;
        box(c, x + 4, y + 4, 2, 5, C.line);
        box(c, x + 3, y + 1, 4, 4, lit ? C.spark : C.stick);
        box(c, x + 4, y + 2, 2, 2, C.sparkLight);
      }
    }
  // The wall around it.
  const brick = (x: number, y: number) => {
    if (x > end) return;
    box(c, x, y, WALL, WALL, C.wall);
    box(c, x + 1, y + 1, WALL - 2, WALL - 2, C.brick);
  };
  if (s.front > 0) {
    for (let x = 0; x < w; x += WALL) {
      brick(x, 0);
      brick(x, h - WALL);
    }
    for (let y = WALL; y < h - WALL; y += WALL) {
      brick(0, y);
      brick(w - WALL, y);
    }
  }
  // Its paws stand on the lower wall.
  const x = Math.round(Math.max(10, Math.min(w - 32, end - 14)));
  const y = h - WALL - 22 - (s.walks && !still ? Math.floor(t * 7) % 2 : 0);
  box(c, x + 3, h - WALL + 1, 17, 2, C.shade);
  if (s.does !== "builds") {
    drawCat(c, x, y, s.does === "rests" ? "sleeping" : "thinking", still ? 0 : t);
    return;
  }
  drawCat(c, x, y, "idle", still ? 0 : t);
  const down = still || Math.floor(t * 3) % 2 === 1;
  const tool = (a: number, b: number, tw: number, th: number, colour: string) =>
    box(c, x + 2 + a, y + 5 + b, tw, th, colour);
  if (down) {
    tool(-5, 13, 6, 1, C.stick);
    tool(-8, 11, 3, 5, C.iron);
    tool(-8, 11, 3, 1, C.ironLight);
    if (!still) {
      tool(-10, 15, 1, 1, C.spark);
      tool(-11, 12, 1, 1, C.sparkLight);
      tool(-9, 9, 1, 1, C.spark);
    }
  } else {
    tool(-2, 6, 1, 7, C.stick);
    tool(-4, 3, 5, 3, C.iron);
    tool(-4, 3, 5, 1, C.ironLight);
  }
}

/* The one party: small things fly up from the cat and fall down to its feet. */
const SHAPES = [
  [".1.1.", "11111", ".111.", "..1.."],
  [".1.", "111", ".1."],
  [".11.1", "11111", ".11.1"],
];
const BITS = Array.from({ length: 15 }, (_, i) => {
  const a = -Math.PI * (0.08 + (0.84 * i) / 14);
  const r = ((i * 7919) % 101) / 101;
  const speed = 26 + r * 18;
  return {
    vx: Math.cos(a) * speed * 1.25,
    vy: Math.sin(a) * speed * 1.35,
    late: ((i * 104729) % 97) / 97 / 8,
    shape: SHAPES[i % 3] ?? [],
    colour: PARTY[i % 3] ?? "",
  };
});

export function drawParty(c: Draw, w: number, h: number, t: number, still: boolean) {
  c.clearRect(0, 0, w, h);
  const mid = Math.round(w / 2 - 11);
  if (!still && t < 1.7) {
    const now = Math.floor(t * 15) / 15;
    for (const b of BITS) {
      const a = now - b.late;
      if (a < 0 || a > 1.25) continue;
      const x = Math.round(mid + 8 + b.vx * a * 1.1);
      const y = Math.round(h - 12 + b.vy * a + 26 * a * a);
      if (y > h - 4) continue;
      b.shape.forEach((row, j) => {
        for (let i = 0; i < row.length; i++)
          if (row[i] === "1") box(c, x + i, y + j, 1, 1, b.colour);
      });
    }
  }
  const hop = still || t > 1.3 ? 0 : Math.round(Math.abs(Math.sin((t * Math.PI) / 0.43)) * 5);
  drawCat(c, mid, h - 23 - hop, t < 1.3 ? "wave" : "idle", still ? 0 : t);
}

/** Arrow keys as in drawing 2, and the other small signs of the toy: rows of pixels. */
export const SIGNS = {
  play: ["11....", "1111..", "11111.", "111111", "11111.", "1111..", "11...."],
  again: ["..1111.1", ".1....11", "1....111", "1.......", "1......1", ".1....1.", "..1111.."],
};
export const SIGN_INK = "#1c1828";

/** The plastic of the things on the shelf, dark enough for white letters. */
export const CARTS: Record<string, string> = {
  snake: "#2f7d4a",
  "pet-cat": "#b3602a",
  "school-quiz": "#3c69b0",
  "about-me": "#b04f70",
  "habit-tracker": "#7a5a1e",
  "grade-calculator": "#1f6f68",
  flashcards: "#8a3f66",
  "stream-overlay": "#6247a8",
};
const MORE = ["#7552b8", "#1f7a80", "#a8483e", "#566a2c"];
export const NEW_CART = "#4a4362";
/** The one thing to go on with, in front of the games. */
export const LAST_CART = "#8a5a1c";
export const cartColour = (id: string) =>
  CARTS[id] ?? MORE[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % MORE.length] ?? NEW_CART;
