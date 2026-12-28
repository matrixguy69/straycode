import type { Box, Plan } from "./streetPlan";

/**
 * The drawings of the street, pixel by pixel. What never moves is painted once;
 * the `…Live` parts are what changes with the mouse or with time.
 * A list of rectangles is written "x y width height colour, …".
 */

export type Brush = (x: number, y: number, w: number, h: number, colour: string) => void;

/** Colours that are others by day. */
export type Swap = ReadonlyMap<string, string>;

export const brush = (c: CanvasRenderingContext2D, swap?: Swap): Brush =>
  swap
    ? (x, y, w, h, k) => {
        c.fillStyle = swap.get(k) ?? k;
        c.fillRect(x, y, w, h);
      }
    : (x, y, w, h, k) => {
        c.fillStyle = k;
        c.fillRect(x, y, w, h);
      };

function put(r: Brush, list: string, dx = 0, dy = 0) {
  for (const one of list.split(",")) {
    const [x, y, w, h, k] = one.trim().split(/\s+/);
    r(Number(x) + dx, Number(y) + dy, Number(w), Number(h), `#${k}`);
  }
}

/** A drawing in letters. */
export function rows(r: Brush, x: number, y: number, all: string[], ink: Record<string, string>) {
  all.forEach((row, j) => {
    [...row].forEach((letter, i) => {
      const colour = ink[letter];
      if (colour) r(x + i, y + j, 1, 1, colour);
    });
  });
}

// ---------- Small signs: they hang in windows and lists without a picture ----------

export const INKS: Record<string, string> = {
  w: "#fff4dc",
  k: "#1c1420",
  r: "#f0676b",
  o: "#f4a254",
  d: "#cf7430",
  c: "#ffe6c4",
  p: "#f28ba5",
  y: "#ffd98a",
  g: "#8fe08a",
  G: "#4fae62",
  b: "#79aef5",
  l: "#57576e",
};

const sign = (ground: string, art: string) => ({ ground, rows: art.trim().split(/\s+/) });
/** 12 x 12 each. */
export const SIGNS = {
  snake: sign(
    "#1f5a3c",
    "............ ...gggggkg.. ..ggggggggp. ..gg........ ..gg........ ..gggggggg.. ..Ggggggggg. ........ggg. .l.......gg. rrr.ggggggg. rrr.GGGGGG.. ............",
  ),
  quiz: sign(
    "#2f55a4",
    "............ ...wwwwww... ..wwwwwwww.. ..ww....ww.. ........ww.. ......wwww.. .....www.... .....ww..... ............ .....ww..... .....ww..... ............",
  ),
  cat: sign(
    "#6b4bb0",
    "............ .o........o. .oo......oo. .opo....opo. .oooddddooo. .oooooooooo. .okkooookko. .okkooookko. .opookkoopo. .dooccccood. ..oooooooo.. ............",
  ),
  rocket: sign(
    "#27408a",
    ".....ww..... ....wwww.... ....wwww.... ...wwbbww... ...wwbbww... ...wwwwww... ..rwwwwwwr.. .rrwwwwwwrr. .rr.wwww.rr. ....yyyy.... .....oo..... ............",
  ),
  car: sign(
    "#7a3558",
    "............ ............ ....wwwww... ...wbbwbbw.. ...wbbwbbw.. .rrrrrrrrrr. yrrrrrrrrrrr rrkkrrrrkkrr .kllk..kllk. ..kk....kk.. llllllllllll ............",
  ),
  page: sign(
    "#2f7f8a",
    "............ .wwwwwwwwww. .wppppppppw. .wppppppppw. .wppppppppw. .wwwwwwwwww. .wkkkkkkwww. .wwwwwwwwww. .wllllllllw. .wlllllwwww. .wwwwwwwwww. ............",
  ),
  pad: sign(
    "#8a3f6c",
    "............ ............ ..wwwwwwww.. .wwwwwwwwww. .wwkwwwwrww. .wkkkwwbwww. .wwkwwwwwww. .wwwwwwwwww. .www....www. .ww......ww. ............ ............",
  ),
  cake: sign(
    "#a04a72",
    "............ ...y..y..y.. ...b..b..b.. ...b..b..b.. ..wwwwwwwww. ..wpwwpwwpw. ..ppppppppp. ..ppppppppp. ..ccccccccc. ..ppppppppp. .wwwwwwwwwww ............",
  ),
  marks: sign(
    "#2f6b5e",
    "............ .wwwwwwwwww. .wkkkkwwggw. .wwwwwwwggw. .wkkkkwwwww. .wwwwwwwyyw. .wkkkwwwyyw. .wwwwwwwwww. .wkkkkwwggw. .wwwwwwwggw. .wwwwwwwwww. ............",
  ),
  ticks: sign(
    "#7a5a1e",
    "............ .yyy.yyy.yyy .yyy.yyy.yyy .yyy.yyy.yyy ............ .yyy.lll.yyy .yyy.lll.yyy .yyy.lll.yyy ............ .yyy.yyy.lll .yyy.yyy.lll .yyy.yyy.lll",
  ),
  stream: sign(
    "#4a3a78",
    "............ .llllllllll. .lkkkkkkkkl. .lkkkkkrrkl. .lkkkkkkkkl. .lppppkkkkl. .lpwwpkkkkl. .lpwwpkbbkl. .lppppkkkkl. .llllllllll. ............ ............",
  ),
  star: sign(
    "#3d3488",
    "............ .....yy..... .....yy..... ....yyyy.... .yyyyyyyyyy. ..yyyyyyyy.. ...yyyyyy... ...yyyyyy... ..yyyooyyy.. ..yyo..oyy.. ............ ............",
  ),
};
export type Sign = keyof typeof SIGNS;

const KINDS: [RegExp, Sign][] = [
  [/snake|worm/i, "snake"],
  [/quiz|question|test|learn|vocab|flag|cards\b/i, "quiz"],
  [/grade|marks|calculator/i, "marks"],
  [/habit|tracker|streak|to-?do/i, "ticks"],
  [/stream|overlay|soundboard/i, "stream"],
  [/\b(cat|kitten|dog|pet)s?\b/i, "cat"],
  [/space|rocket|ship|alien|planet/i, "rocket"],
  [/\bcar|race|racing|drive/i, "car"],
  [/birthday|party|invit|cake/i, "cake"],
  [/game|jump|play|pong|tetris|brick/i, "pad"],
  [/page|site|shop|menu|about|blog|band/i, "page"],
];
/** What to draw for something that has only a name. */
export const signFor = (name: string): Sign =>
  KINDS.find(([about]) => about.test(name))?.[1] ?? "star";

// ---------- Letters for the neon signs, two pixels thick ----------

const letter = (art: string) => art.split("|");
const ABC: Record<string, string[]> = {
  T: letter("######|######|..##..|..##..|..##..|..##..|..##..|..##..|..##..|..##.."),
  l: letter("##|##|##|##|##|##|##|##|##|##"),
  G: letter(".#####.|#######|##...##|##.....|##.....|##.####|##.####|##...##|#######|.#####."),
  P: letter("######.|#######|##...##|##...##|#######|######.|##.....|##.....|##.....|##....."),
  Y: letter(
    "##....##|##....##|##....##|.##..##.|..####..|...##...|...##...|...##...|...##...|...##...",
  ),
  a: letter("|||.####.|....##|.#####|##..##|##..##|##..##|.#####"),
  m: letter("|||#########.|##########|##..##..##|##..##..##|##..##..##|##..##..##|##..##..##"),
  e: letter("|||.####.|##..##|##..##|######|##....|##..##|.####."),
  s: letter("|||.#####|##....|##....|.####.|....##|....##|#####."),
  g: letter("|||.#####|##..##|##..##|##..##|##..##|.#####|....##|#...##|.####."),
  o: letter("|||.####.|##..##|##..##|##..##|##..##|##..##|.####."),
  u: letter("|||##..##|##..##|##..##|##..##|##..##|##..##|.#####"),
  r: letter("|||##.##|#####|###..|##...|##...|##...|##..."),
};
const widths = Object.fromEntries(
  Object.entries(ABC).map(([l, art]) => [l, Math.max(...art.map((row) => row.length))]),
);
const wordWidth = (w: string) => [...w].reduce((sum, l) => sum + (widths[l] ?? 0) + 1, -1);
function word(r: Brush, text: string, x: number, y: number, colour: string, upTo = 99) {
  for (const l of text) {
    rows(r, x, y, (ABC[l] ?? []).slice(0, upTo), { "#": colour });
    x += (widths[l] ?? 0) + 1;
  }
}

export const NEON = {
  games: { off: "#b0607f", on: "#ff86ab", top: "#ffc4d4", halo: "#8a2f5c", pool: "#ff6f9c" },
  pages: { off: "#4f9691", on: "#7eead6", top: "#d2fff4", halo: "#1f6f72", pool: "#5fd8c8" },
  yours: { off: "#b87a48", on: "#ffa95c", top: "#ffe0b0", halo: "#8a4524", pool: "#ff9f52" },
};
/** A name in neon, its middle at x. */
export function neon(
  r: Brush,
  text: string,
  middle: number,
  y: number,
  on: boolean,
  c: (typeof NEON)["games"],
) {
  const x = middle - (wordWidth(text) >> 1);
  if (!on) {
    word(r, text, x, y + 1, "#0d0a18");
    word(r, text, x, y, c.off);
    return;
  }
  for (const [a, b] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const)
    word(r, text, x + a, y + b, c.halo);
  word(r, text, x, y, c.on);
  word(r, text, x, y, c.top, 4);
}

// ---------- The arcade ----------

export function arcade(r: Brush) {
  // What is on the roof.
  put(r, "62 -7 13 7 3b3658, 62 -7 13 1 5a5480");
  for (let i = 0; i < 4; i++) r(64 + i * 3, -5, 1, 4, "#25213c");
  put(r, "9 -11 1 11 3b3658, 6 -10 7 1 3b3658, 7 -7 5 1 3b3658");
  // Walls: the light comes from the lamp at the right.
  put(r, "0 3 84 67 432c66, 0 3 2 67 35224f, 81 3 3 62 553a80");
  for (const [x, y] of [
    [4, 8],
    [5, 11],
    [4, 22],
    [75, 9],
    [74, 12],
    [76, 21],
    [4, 25],
    [74, 24],
  ] as const)
    put(r, "0 0 5 2 4e3476, 0 2 5 1 382453", x, y);
  put(r, "-1 0 86 1 9670c4, -1 1 86 2 64478f, 0 3 84 1 271740");
  for (let x = 2; x < 84; x += 6) r(x, 1, 1, 2, "#51387a");
  // The board of the sign, and the ledge.
  put(r, "11 6 62 21 130c22, 12 7 60 19 7a4c8f, 13 8 58 17 1b1130, 11 27 62 1 2b1b44");
  put(r, "-1 30 86 1 8059ab, -1 31 86 1 5a3f84, 0 32 84 1 271740");
  // The glass front.
  put(r, "4 34 52 31 1a1030, 5 35 50 29 2c1853, 5 35 50 1 e07fb4, 5 36 50 1 6a3478");
  put(r, "5 37 50 6 34205f");
  for (let y = 60; y < 64; y += 2)
    for (let x = 5; x < 55; x += 4) {
      r(x + (y % 4 ? 2 : 0), y, 2, 2, "#5a3a86");
      r(x + (y % 4 ? 0 : 2), y, 2, 2, "#3b2467");
    }
  cabinet(r, 8, "#3f6fc4", "#79aef5", "#2a4785");
  cabinet(r, 24, "#c44a70", "#f28ba5", "#80304e");
  cabinet(r, 40, "#3f9a5c", "#8fe08a", "#28643e");
  put(r, "4 65 52 1 8059ab, 0 66 84 4 2d1d47");
  for (let x = 3; x < 58; x += 8) r(x, 66, 1, 4, "#241639");
  // The frame of the door.
  put(r, "0 69 84 1 1d1230, 59 34 20 36 1a1030, 60 35 18 1 8059ab, 60 36 18 5 4d2f78");
  put(r, "62 38 14 1 e07fb4");
}

function cabinet(r: Brush, x: number, mid: string, light: string, dark: string) {
  put(r, "1 62 11 1 150c28", x);
  r(x, 38, 13, 24, dark);
  r(x + 1, 38, 11, 24, mid);
  r(x + 11, 39, 1, 22, dark);
  r(x + 1, 38, 11, 4, light);
  put(r, "2 39 9 2 fff4dc", x);
  r(x + 3, 39, 2, 1, mid);
  r(x + 6, 39, 1, 1, mid);
  r(x + 8, 39, 2, 1, mid);
  put(r, "1 42 11 9 120b20", x);
  r(x, 51, 13, 3, light);
  r(x, 53, 13, 1, dark);
  put(r, "2 50 1 2 1c1420, 2 49 1 1 f0676b, 7 51 1 1 1c1420, 9 51 1 1 1c1420", x);
  r(x + 4, 56, 5, 4, dark);
  put(r, "5 57 1 2 ffd98a, 7 57 1 2 ffd98a", x);
}

export function arcadeDoor(r: Brush, on: boolean, open: boolean) {
  if (open) {
    put(r, "61 42 16 28 f59ac0, 63 44 12 26 ffd9c4, 65 47 8 23 fff4dc, 60 42 3 28 6a4498");
    put(r, "62 54 1 4 ffd98a, 75 42 3 28 6a4498, 75 54 1 4 ffd98a");
    return;
  }
  for (const x of [61, 69]) {
    put(r, "0 42 8 28 70499f", x);
    r(x + 1, 43, 6, 18, on ? "#8a4c94" : "#4a2b70");
    r(x + 1, 43, 6, 1, on ? "#d077a8" : "#5d3a88");
    put(r, "1 63 6 5 5c3a88", x);
    r(x + 4, 45, 1, 5, on ? "#d077a8" : "#64428f");
    r(x + 3, 50, 1, 4, on ? "#d077a8" : "#64428f");
  }
  put(r, "69 42 1 28 2d1d47, 67 53 1 5 ffd98a, 71 53 1 5 ffd98a");
}

/** The way of the snake that always plays. */
const LOOP: [number, number][] = [
  ...[1, 2, 3, 4, 5, 6, 7].map((x): [number, number] => [x, 1]),
  [7, 2],
  [7, 3],
  ...[6, 5, 4, 3].map((x): [number, number] => [x, 3]),
  [3, 4],
  [3, 5],
  [2, 5],
  [1, 5],
  [1, 4],
  [1, 3],
  [1, 2],
];
const pick = (all: number[], i: number) => all[i % all.length] ?? 0;

/** Where the three screens are, inside the house: they never stand still. */
export const SCREENS: Box = { x: 9, y: 43, w: 41, h: 7 };
/** Left a ship and its foes, in the middle the snake, right the bricks. */
export function arcadeScreens(r: Brush, snake: number, others: number) {
  put(r, "9 43 9 7 10204a, 25 43 9 7 123a26, 41 43 9 7 3a1c4a");
  for (let i = 0; i < 3; i++) r(10 + i * 3, 44 + (others % 2), 2, 1, "#8fe08a");
  const ship = pick([0, 1, 2, 1], others);
  r(12 + ship, 48, 3, 1, "#fff4dc");
  r(13 + ship, 47 - (others % 3), 1, 1, "#ffd98a");
  r(30, 48, 1, 1, "#f0676b");
  for (let i = 0; i < 6; i++) {
    const [x, y] = LOOP[(snake + i) % LOOP.length] ?? [1, 1];
    r(25 + x, 43 + y, 1, 1, i === 5 ? "#e6ffd8" : "#8fe08a");
  }
  put(r, "42 44 1 1 f0676b, 44 44 1 1 f0676b, 48 44 1 1 f0676b");
  put(r, "42 45 1 1 ffd98a, 46 45 1 1 ffd98a, 48 45 1 1 ffd98a");
  const bat = [0, 1, 2, 3, 2, 1];
  r(43 + pick(bat, others), 48, 3, 1, "#79aef5");
  r(44 + pick(bat, others + 1), 46 + (others % 2), 1, 1, "#fff4dc");
}
/** The bulbs round the sign. They run while the mouse is there. */
export function bulbs(r: Brush, on: boolean, step: number) {
  for (let i = 0; i < 16; i++) {
    const colour = !on ? "#5a3a60" : (i + step) % 2 ? "#fff0c4" : "#d08a5a";
    const x = 13 + i * 4 - (i > 14 ? 2 : 0);
    r(x, 7, 1, 1, colour);
    r(x, 25, 1, 1, colour);
  }
}

// ---------- The print shop ----------

export function shop(r: Brush, h: number, tall: boolean) {
  put(r, "8 -6 8 7 3a4660, 7 -7 10 1 5a6a88, 10 -9 4 2 2c3650");
  r(0, 3, 64, h - 3, "#22505a");
  r(0, 3, 2, h - 3, "#1a3e48");
  r(61, 3, 3, h - 6, "#377582");
  put(r, "-1 0 66 1 6fb0b4, -1 1 66 2 3c7a84, 0 3 64 1 143038");
  for (let x = 3; x < 62; x += 5) r(x, 4, 2, 1, "#143038");
  if (tall) {
    for (const x of [8, 26, 44]) {
      put(r, "-1 8 13 14 143038, 0 9 11 12 122430, 5 9 1 12 2d6470, 0 14 11 1 2d6470", x);
      put(r, "-2 21 15 1 6fb0b4, -2 22 15 1 2d6470", x);
    }
    // Somebody upstairs still works.
    put(r, "26 9 5 5 e0a45e, 32 9 5 5 e0a45e, 26 15 5 6 c98a4e, 32 15 5 6 c98a4e");
    put(r, "27 17 3 4 4b3040, 28 15 1 2 4b3040, 33 18 4 3 4b3040");
    // Flowers.
    put(r, "43 19 13 3 7a4634, 43 19 13 1 9a6048");
    put(r, "44 17 2 2 f28ba5, 47 17 2 2 ffd98a, 50 17 2 2 f28ba5, 53 17 2 2 efeae2");
    for (const x of [45, 48, 51, 54]) r(x, 18, 2, 1, "#4fae62");
    put(r, "9 10 2 4 1f3c4a");
  }
  put(r, "6 0 52 17 0d1e26, 7 1 50 15 3f838a, 8 2 48 13 10262e, 6 17 52 1 173a42", 0, h - 54);
  // The awning.
  const a = h - 36;
  for (let i = 0; i < 9; i++) {
    const x = -1 + i * 7 + (i > 4 ? 1 : 0) + (i > 6 ? 1 : 0);
    const w = i === 4 ? 8 : 7;
    const pale = i % 2;
    r(x, a, w, 7, pale ? "#e8dcc4" : "#c8566a");
    r(x, a, w, 1, pale ? "#fff4dc" : "#e88490");
    r(x, a + 5, w, 2, pale ? "#bfb29c" : "#963c52");
    r(x + 1, a + 7, w - 2, 1, pale ? "#bfb29c" : "#963c52");
  }
  put(r, "0 8 64 2 12303a", 0, a);
  // The window with the pages, and the frame of the door.
  put(r, "4 -26 37 20 0f262e, 5 -25 35 18 2e6a72, 5 -25 35 5 398089, 5 -23 35 1 14343c", 0, h);
  put(r, "4 -6 37 1 6fb0b4, 4 -5 37 1 2d6470, 0 -4 64 4 183a44, 0 -1 64 1 0f2830", 0, h);
  put(r, "43 -26 18 26 0f262e", 0, h);
}

export function shopLive(r: Brush, h: number, on: boolean, open: boolean) {
  const y = h - 23;
  const paper = on ? "#fff8e6" : "#e6dcc6";
  // Small pages left and right, one big one in the middle.
  r(7, y + 2, 8, 11, paper);
  put(r, "8 3 6 4 79aef5, 8 8 5 1 57576e, 8 10 6 1 a5a2b5, 10 0 2 2 c8566a", 0, y);
  r(31, y + 2, 8, 11, paper);
  put(r, "32 3 6 1 1c1420, 32 5 2 2 4fae62, 35 5 3 1 a5a2b5, 35 6 2 1 a5a2b5", 0, y);
  put(r, "32 9 2 2 ffb45e, 35 9 3 1 a5a2b5, 35 10 2 1 a5a2b5, 34 0 2 2 c8566a", 0, y);
  r(17, y + 1, 12, 15, paper);
  put(r, "17 16 12 1 1d4850, 18 2 10 6 6b4bb0, 21 4 1 1 f4a254, 24 4 1 1 f4a254", 0, y);
  put(r, "21 5 4 3 f4a254, 22 6 1 1 1c1420, 24 6 1 1 1c1420, 18 9 7 1 1c1420", 0, y);
  put(r, "18 11 10 1 a5a2b5, 18 13 5 2 f0676b, 19 -1 2 2 c8566a, 25 -1 2 2 c8566a", 0, y);
  put(r, "38 -24 1 5 5fa3aa, 37 -19 1 4 4a8d95", 0, h);
  if (open) {
    put(r, "44 -25 16 25 7fd8cc, 46 -23 12 23 d8f5e4, 48 -20 8 20 fff4dc", 0, h);
    put(r, "44 -25 4 25 3c7a84, 47 -14 1 3 ffd98a", 0, h);
    return;
  }
  put(r, "44 -25 16 25 3c7a84, 44 -25 16 1 5fa3aa", 0, h);
  r(46, h - 23, 12, 13, on ? "#7fc8b8" : "#1b414b");
  put(r, "51 -23 1 13 3c7a84", 0, h);
  r(47, h - 22, 1, 4, on ? "#d2fff4" : "#2f646f");
  r(53, h - 22, 1, 4, on ? "#d2fff4" : "#2f646f");
  put(r, "46 -8 12 6 2d6470, 47 -7 10 4 357280, 57 -9 1 3 ffd98a", 0, h);
  put(r, "49 -17 6 4 fff4dc, 50 -16 4 1 c8566a, 50 -14 3 1 a5a2b5", 0, h);
}

// ---------- The house for what was made ----------

export function home(r: Brush, h: number, floors: number) {
  // The chimney.
  put(r, "62 -8 8 14 6b3f48, 61 -9 10 2 8f5a5c, 62 -6 2 10 8a5254, 64 -11 4 2 4a2b38");
  // A roof of slates.
  for (let y = 0; y < 20; y++) {
    const i = Math.max(0, 5 - (y >> 2));
    const tone = y % 4 === 3 ? "#262648" : y % 4 === 0 && y ? "#40406e" : "#33335c";
    r(i - 1, y, 80 - i * 2, 1, tone);
    for (let x = i + 2 + ((y >> 2) % 2) * 3; x < 77 - i; x += 6) r(x, y, 1, 1, "#262648");
    r(i - 1, y, 1, 1, "#7a6a80");
  }
  put(r, "4 0 70 1 6c6ca0, -2 20 82 1 b88a72, -2 21 82 1 7a5250, 0 22 78 1 33191f");
  // Brick.
  r(0, 23, 78, h - 23, "#5e353e");
  r(0, 23, 3, h - 23, "#8a5148");
  r(76, 23, 2, h - 23, "#462730");
  for (let y = 24; y < h - 26; y += 3)
    for (const x of [20, 38, 56])
      if ((y * 7 + x) % 5 < 2) r(x, y, 3, 2, "#6d404a");
      else if ((y + x) % 4 === 0) r(x - (y % 2), y, 3, 2, "#533037");
  for (let j = 0; j < floors; j++) r(0, 41 + j * 19, 78, 1, "#4d2a33");
  // The board of the sign.
  put(r, "17 2 44 16 160e1c, 18 3 42 14 8a5a48, 19 4 40 12 20131f");
  put(r, "20 18 2 2 160e1c, 56 18 2 2 160e1c");
  // The ground floor.
  const y = h - 24;
  put(r, "-1 0 80 1 b88a72, -1 1 80 1 7a5250, 0 2 78 22 4c2c38, 0 2 3 22 754540", 0, y);
  put(r, "0 -3 78 3 38202a", 0, h);
  // The pipe at the right.
  r(74, 23, 2, h - 25, "#7a6a80");
  r(75, 23, 1, h - 25, "#4b4258");
  for (const q of [30, 49, h - 14]) r(73, q, 4, 1, "#4b4258");
  // Windows with curtains, and plants below them.
  for (const x of [7, 53]) {
    put(r, "-1 4 18 11 2a161e, 0 5 16 9 241a33, 0 5 3 9 6a4458, 13 5 3 9 543448", x, y);
    put(r, "7 5 1 9 6b3f48, -1 14 18 1 b88a72", x, y);
  }
  for (const x of [5, 52])
    rows(
      r,
      x,
      h - 8,
      [
        "..gg..GG..gg..GG..",
        ".gGgggGgggGgggGgg.",
        "gggGgggGgggGgggGgg",
        "kkkkkkkkkkkkkkkkkk",
        "tttttttttttttttttt",
        "tttttttttttttttttt",
        "dddddddddddddddddd",
        ".dd............dd.",
      ],
      { g: "#2f6b48", G: "#4f9a62", k: "#1f1420", t: "#8a5148", d: "#5e353e" },
    );
  // The frame of the door.
  put(r, "29 3 20 21 2a161e, 28 2 22 2 b88a72, 28 4 22 1 33191f", 0, y);
}

export function homeDoor(r: Brush, h: number, on: boolean, open: boolean) {
  const y = h - 24;
  if (open) {
    put(r, "31 5 16 19 ffbf74, 33 7 12 17 ffe0a8, 35 9 8 15 fff4dc", 0, y);
    put(r, "31 5 4 19 4f7f86, 34 14 1 2 ffd98a", 0, y);
  } else {
    put(r, "31 5 16 19 3f6f78, 31 5 16 1 6aa3a8, 31 5 1 19 6aa3a8", 0, y);
    r(33, y + 7, 5, 6, on ? "#ffd08a" : "#23404a");
    r(40, y + 7, 5, 6, on ? "#ffd08a" : "#23404a");
    put(r, "33 15 12 1 2f5760, 36 18 6 6 2b4f58, 37 19 4 5 1a3038, 44 14 1 2 ffd98a", 0, y);
  }
  put(r, "28 -1 22 1 c79a80", 0, h);
}

export const darkWindow = (r: Brush, x: number, y: number) => {
  put(r, "-1 -1 16 16 33191f, 0 0 14 14 7a4d50, 1 1 12 12 1c1730", x, y);
  put(r, "7 1 1 12 5e3a42, 1 6 12 1 5e3a42, 3 2 1 3 34305a, 2 4 1 2 34305a", x, y);
  put(r, "11 2 1 2 2a264a, -1 14 16 1 a87c6a, -1 15 16 1 4a2831", x, y);
};
/** The frame of a window with light in it; the picture comes into its 12 x 12. */
export function litWindow(r: Brush, x: number, y: number, bright: boolean, flash: boolean) {
  r(x - 2, y - 2, 18, 18, bright ? "#a8644c" : "#814a44");
  put(r, "-1 -1 16 16 3a1c20", x, y);
  r(x, y, 14, 14, flash ? "#ffffff" : "#ffdf9e");
  if (flash) r(x + 1, y + 1, 12, 12, "#fff8e0");
  put(r, "-2 14 18 1 fff0c4, -2 15 18 1 c98a5e", x, y);
}

// ---------- Everything behind the houses, and the pavement ----------

/** The same numbers every time, so the sky is the same after each start. */
function numbers(n: number) {
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}

/** Colours of the sky from above to the roofs, and what hangs in it. */
export interface Sky {
  bands: string[];
  day: boolean;
}
export const NIGHT: Sky = { bands: ["#0b0b18", "#0f0f20", "#131329"], day: false };
export const DAY: Sky = {
  bands: [
    "#e6e9f4",
    "#dae1f4",
    "#d0daf5",
    "#cdd4f4",
    "#d3cff0",
    "#dfcbe8",
    "#edc9da",
    "#f9cfc8",
    "#ffdcbf",
  ],
  day: true,
};

/**
 * Paints what lies behind the houses. `top` is the colour of the bar above, so
 * that the sky goes on where the bar ends. Gives back the stars that twinkle.
 */
export function backdrop(
  c: CanvasRenderingContext2D,
  p: Plan,
  sky: Sky,
  top: string,
  swap?: Swap,
): [number, number][] {
  const r = brush(c, swap);
  const n = numbers(97);
  const { w, h, ground: G, gap, edge, small } = p;
  const { games, pages } = p.houses;
  if (sky.day) {
    // Broad bands, and between two of them a row of single pixels of both.
    const all = [top, ...sky.bands];
    const deep = (G - 34) / all.length;
    all.forEach((colour, i) => {
      const y = Math.round(i * deep);
      c.fillStyle = colour;
      c.fillRect(0, y, w, h - y);
      if (!i) return;
      for (let x = 0; x < w; x += 2) c.fillRect(x, y - 1, 1, 1);
      for (let x = 1; x < w; x += 4) c.fillRect(x, y - 2, 1, 1);
    });
  } else {
    r(0, 0, w, h, sky.bands[0] ?? "");
    c.fillStyle = top;
    c.fillRect(0, 0, w, 2);
    for (let x = 0; x < w; x += 2) c.fillRect(x, 2, 1, 1);
    r(0, G - 74, w, 80, sky.bands[1] ?? "");
    r(0, G - 50, w, 60, sky.bands[2] ?? "");
  }
  const stars: [number, number][] = [];
  if (!sky.day)
    for (let i = 0; i < w / 7; i++) {
      const x = Math.floor(n() * w);
      const y = Math.floor(3 + n() * (G - 60));
      if (i % 6) r(x, y, 1, 1, i % 3 ? "#3e4a78" : "#8f93b5");
      else if (
        Object.values(p.houses).every((b) => x < b.x - 4 || x > b.x + b.w + 4 || y < b.y - 14)
      )
        stars.push([x, y]);
    }
  const mx = pages.x + 50;
  const my = 10;
  if (!small) {
    const round = [
      [3, 6],
      [1, 10],
      [1, 10],
      [0, 12],
      [0, 12],
      [0, 12],
      [0, 12],
      [1, 10],
      [1, 10],
      [3, 6],
    ] as const;
    round.forEach(([a, wide], y) => {
      r(mx + a, my + y, wide, 1, sky.day ? "#fff0b8" : "#efe6cb");
    });
    if (!sky.day) put(r, "7 2 3 2 d6caa8, 3 5 2 2 d6caa8, 8 7 1 1 d6caa8", mx, my);
  }
  if (sky.day) {
    const cloud = (x: number, y: number, long: number) => {
      r(x + 4, y, long - 12, 2, "#ffffff");
      r(x + 2, y + 2, long - 5, 2, "#ffffff");
      r(x, y + 4, long, 1, "#f3e6ee");
    };
    cloud(Math.round(w * 0.1), small ? 5 : 16, 30);
    if (!small) cloud(Math.round(w * 0.36), 26, 22);
    if (!small) cloud(Math.round(w * 0.66), 30, 26);
    cloud(Math.round(w * (small ? 0.4 : 0.86)), 9, small ? 24 : 34);
  }
  // Far away.
  for (let x = -4, i = 0; x < w; i++) {
    const wide = 14 + ((i * 7) % 9);
    const high = 40 + ((i * 13) % 24);
    r(x, G - high, wide, high, "#17172e");
    r(x, G - high, wide, 1, "#20203c");
    if (i % 3 === 1) r(x + 5, G - high - 5, 1, 5, "#17172e");
    for (let q = 0; q < 3; q++)
      r(
        x + 3 + ((q * 5 + i * 3) % (wide - 5)),
        G - high + 5 + q * 8,
        1,
        2,
        q === i % 3 ? "#8a6b45" : "#272748",
      );
    x += wide;
  }
  // The railway on its pillars.
  const y = p.rail;
  r(0, y, w, 1, "#34345a");
  r(0, y + 1, w, 2, "#23233f");
  for (let x = 6; x < w; x += 30) {
    r(x, y + 3, 3, G - y, "#1d1d37");
    r(x - 2, y + 3, 7, 1, "#23233f");
    r(x - 1, y + 4, 5, 1, "#1d1d37");
  }
  // Houses that are seen in the gaps.
  const near = (x: number, wide: number, high: number, tone: string, lit: number[]) => {
    r(x, G - high, wide, high, tone);
    r(x - 1, G - high, wide + 2, 1, "#383862");
    r(x, G - high + 1, wide, 1, "#15152b");
    for (let j = 0; j * 11 < high - 18; j++)
      for (let i = 0; i * 8 < wide - 7; i++) {
        const on = lit.includes(j * 10 + i);
        const [a, b] = [x + 3 + i * 8, G - high + 6 + j * 11];
        r(a, b, 4, 6, on ? "#d79a58" : "#14142a");
        r(a, b + 6, 4, 1, "#34345c");
        if (on) r(a + 2, b, 1, 6, "#8f5f3f");
      }
  };
  const g1 = games.x + 84;
  const g2 = pages.x + 64;
  const end = p.houses.yours.x + 82;
  if (gap > 12) {
    near(g1 - 4, gap + 8, 56, "#20203d", [11]);
    near(g2 - 4, gap + 8, 48, "#22223f", [1]);
  }
  if (edge > 8) {
    near(-8, edge + 2, 60, "#1f1f3b", [10, 30]);
    near(end, edge + 8, 52, "#1f1f3b", [1, 21]);
  }
  if (edge > 40) {
    near(edge - 34, 30, 44, "#24243f", [11]);
    near(w - edge + 6, 28, 64, "#24243f", [20, 31]);
  }
  // The pavement with its kerb, and the wet road.
  const d = p.walk;
  r(0, G, w, d, "#2e2d47");
  r(0, G, w, 1, "#1b1a2e");
  r(0, G + 1, w, 1, "#25243b");
  for (let x = -8; x < w; x += 20) {
    r(x, G + 2, 1, 5, "#27263e");
    r(x + 10, G + 8, 1, d - 8, "#27263e");
  }
  r(0, G + 7, w, 1, "#27263e");
  r(0, G + d, w, 1, "#55537a");
  r(0, G + d + 1, w, 2, "#3a3957");
  for (let x = 5; x < w; x += 26) r(x, G + d, 1, 3, "#2a2942");
  r(0, G + d + 3, w, h, "#141427");
  r(0, G + d + 3, w, 1, "#0d0d1b");
  // Between the houses: a fence, a bin, a bush.
  if (gap > 12) {
    for (let x = g1; x < g1 + gap; x += 4) {
      r(x, G - 17, 3, 17, "#2c2a4a");
      r(x, G - 18, 2, 1, "#3d3a62");
      r(x + 2, G - 17, 1, 17, "#232140");
    }
    r(g1, G - 13, gap, 1, "#3a375e");
    r(g1, G - 5, gap, 1, "#3a375e");
    const ribs = ".mlmdmdk.";
    rows(
      r,
      g1 + 4,
      G - 14,
      [
        "...kkk...",
        ".mmmmmmm.",
        "lmmmmmmmd",
        "kkkkkkkkk",
        ...Array(8).fill(ribs),
        ".kkkkkkk.",
        "..k...k..",
      ],
      { k: "#1a1a2e", m: "#4d5a78", l: "#7d8bab", d: "#384360" },
    );
    if (gap > 24)
      rows(
        r,
        g1 + 15,
        G - 8,
        [
          "..bbbb..",
          ".bbBbbb.",
          "bbbbbbbb",
          "bBbbbkbb",
          "bbbbbbbb",
          "bbbbbbbb",
          ".bbbbkb.",
          ".kkkkkk.",
        ],
        { b: "#2a2a44", B: "#454468", k: "#1a1a2e" },
      );
  }
  // A fire hydrant on the kerb.
  if (!small)
    rows(
      r,
      g1 + 6 + (gap > 12 ? gap - 10 : -14),
      G + d - 11,
      [
        "..rr..",
        ".Rrrd.",
        "rrrrrd",
        ".Rrrd.",
        "RRrrdd",
        "RRrrdd",
        ".Rrrd.",
        ".Rrrd.",
        ".Rrrd.",
        "rrrrrd",
      ],
      { r: "#b04a52", R: "#e07a74", d: "#7a3040" },
    );
  return stars;
}

/** Three waggons, seen from far away. Their left end is at x. */
export function train(r: Brush, x: number) {
  for (let i = 0; i < 3; i++) {
    const a = x + i * 22;
    r(a, 0, 21, 5, "#3a3a66");
    r(a, 0, 21, 1, "#55558a");
    r(a + 1, 5, 19, 1, "#1c1c36");
    for (let q = 0; q < 4; q++) r(a + 2 + q * 5, 2, 3, 2, "#ffcf87");
  }
  r(x + 65, 3, 1, 1, "#fff4dc");
}

/** The street lamp. Its foot stands on the pavement. */
export function lampPost(r: Brush, x: number, foot: number, low: boolean) {
  const top = foot - 64;
  put(r, "0 11 2 53 23223a, 0 11 1 53 6d6684, -1 22 4 1 7d7490, 0 -1 2 2 23223a", x, top);
  put(r, "-1 -14 4 12 23223a, -1 -14 1 12 7d7490, -2 -2 6 2 23223a, -2 -2 6 1 7d7490", x, foot);
  put(r, "-2 1 6 1 4a4664, -4 2 10 1 23223a", x, top);
  r(x - 3, top + 3, 8, 6, low ? "#9a6a44" : "#ffc774");
  r(x - 2, top + 9, 6, 1, low ? "#9a6a44" : "#ffc774");
  r(x - 1, top + 4, 4, 4, low ? "#c48a55" : "#fff4d6");
  put(r, "-3 3 1 6 23223a, 4 3 1 6 23223a, -2 10 6 1 23223a", x, top);
}
