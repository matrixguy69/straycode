import { useLayoutEffect, useRef, useState } from "react";
import { CAT, COATS, FACE, INK, inked, type Path, POSTER, paths, useRatio } from "../lib/brand";
import { frames } from "../lib/pets";
import { PixelArt } from "./ui";

/** One picture is 80 x 50 pixels. What lies around it shows when its frame is wider. */
const [W, H] = [80, 50];
/** As much on each side may be cut off, so nothing that matters is drawn there. */
const MARGIN = 5;
const OUT = 60;

/** x, y, width, height, colour */
type Block = [number, number, number, number, string];

const p = POSTER;

/** Blocks as paths, in their order: what comes later lies on top. */
const blocks = (all: Block[]): Path[] => {
  const out: Path[] = [];
  for (const [x, y, w, h, colour] of all) {
    const d = `M${x} ${y}h${w}v${h}h-${w}z`;
    const last = out.at(-1);
    if (last?.colour === colour) last.d += d;
    else out.push({ colour, d });
  }
  return out;
};

/** The same thing again and again from one end to the other. */
const row = (from: number, to: number, step: number, draw: (x: number) => Block[]): Block[] => {
  const out: Block[] = [];
  for (let x = from; x < to; x += step) out.push(...draw(x));
  return out;
};

const snake = () => {
  const s = 8;
  const at = (x: number, y: number) => [x * s, y * s + 1] as const;
  const way = [
    [1, 4],
    [2, 4],
    [3, 4],
    [4, 4],
    [4, 3],
    [4, 2],
    [5, 2],
    [6, 2],
  ] as const;
  const body = way.flatMap(([a, b], i): Block[] => {
    const [x, y] = at(a, b);
    const next = way[i + 1];
    const out: Block[] = [
      [x + 1, y + 1, 6, 6, p.leaf],
      [x + 1, y + 6, 6, 1, way[i - 1]?.[1] === b + 1 ? p.leaf : p.leafLow],
    ];
    if (next) {
      // Joined to the one before it.
      if (next[1] === b) out.push([x + 7, y + 1, 2, 5, p.leaf], [x + 7, y + 6, 2, 1, p.leafLow]);
      else out.push([x + 1, y - 1, 6, 2, p.leaf]);
    }
    if (i % 2) out.push([x + 3, y + 2, 2, 2, p.leafLight]);
    return out;
  });
  const [hx, hy] = at(6, 2);
  const [ax, ay] = at(8, 2);
  return blocks([
    ...row(-6, 16, 1, (x) =>
      row(-4, 11, 1, (y) => [[x * s, y * s + 1, s, s, (x + y) % 2 ? p.grass : p.grass2]]),
    ),
    ...body,
    [hx + 1, hy, 7, 8, p.leaf],
    [hx + 8, hy + 1, 1, 6, p.leaf],
    [hx + 1, hy + 7, 7, 1, p.leafLow],
    [hx + 5, hy + 1, 2, 2, p.white],
    [hx + 6, hy + 1, 1, 2, p.ink],
    [hx + 5, hy + 5, 2, 2, p.white],
    [hx + 6, hy + 5, 1, 2, p.ink],
    [hx + 9, hy + 4, 2, 1, p.tongue],
    [ax + 1, ay + 2, 7, 4, p.apple],
    [ax + 2, ay + 1, 5, 6, p.apple],
    [ax + 4, ay - 1, 1, 2, p.stalk],
    [ax + 5, ay - 1, 2, 1, p.leaf],
    [ax + 2, ay + 2, 1, 2, p.appleLight],
  ]);
};

const pet = () => [
  ...blocks([
    [-OUT, -OUT, W + 2 * OUT, OUT + 36, p.wall],
    ...row(-OUT + 6, W + OUT, 12, (x) => [[x, -OUT, 1, OUT + 34, p.wall2]]),
    [-OUT, 34, W + 2 * OUT, 2, p.skirting],
    [-OUT, 36, W + 2 * OUT, 70, p.floor],
    [-OUT, 41, W + 2 * OUT, 1, p.floor2],
    [-OUT, 47, W + 2 * OUT, 1, p.floor2],
    // The window.
    [8, 6, 22, 20, p.frame],
    [10, 8, 18, 16, p.night],
    [12, 11, 1, 1, p.star],
    [15, 19, 1, 1, p.star],
    [25, 20, 1, 1, p.star],
    [22, 10, 3, 5, p.moon],
    [21, 11, 5, 3, p.moon],
    [18, 8, 1, 16, p.frame],
    [6, 26, 26, 2, p.cushion2],
    // Something to eat.
    [13, 36, 9, 3, p.stalk],
    [15, 35, 5, 1, p.stalk],
    [15, 36, 1, 1, p.lampLow],
    [18, 37, 1, 1, p.lampLow],
    [20, 36, 1, 1, p.lampLow],
    [11, 40, 13, 4, p.skyLow],
    [10, 38, 15, 3, p.sky],
    // What it sits on.
    [35, 42, 38, 4, p.cushion],
    [37, 41, 34, 6, p.cushion],
    [39, 42, 30, 2, p.cushion2],
  ]),
  ...paths((frames("cat", "wave")[3] ?? []).map((d) => ({ ...d, x: d.x + 43, y: d.y + 20 }))),
];

const MARK = [".####.", "##..##", "....##", "...##.", "..##..", "......", "..##.."];
const quiz = () => {
  const answer = (x: number, tick: boolean): Block[] => [
    [x, 30, 26, 12, tick ? p.leaf : p.sky],
    [x + 1, 29, 24, 14, tick ? p.leaf : p.sky],
    [x + 1, 42, 24, 1, tick ? p.leafLow : p.skyLow],
    [x + (tick ? 11 : 4), 35, tick ? 10 : 17, 2, p.white],
    ...((tick
      ? [
          [x + 4, 35, 2, 2, p.white],
          [x + 5, 36, 2, 2, p.white],
          [x + 6, 35, 2, 2, p.white],
          [x + 7, 34, 2, 2, p.white],
        ]
      : []) as Block[]),
  ];
  return [
    ...blocks([
      [-OUT, -OUT, W + 2 * OUT, H + 2 * OUT, p.sea],
      ...row(-OUT, W + OUT, 8, (x) => row(-OUT + 4, H + OUT, 8, (y) => [[x, y, 1, 1, p.sea2]])),
      // The question.
      [12, 7, 56, 17, p.card],
      [13, 6, 54, 19, p.card],
      [13, 24, 54, 1, p.cardLow],
      [34, 11, 28, 3, p.heading],
      [34, 17, 20, 2, p.line],
      ...answer(12, false),
      ...answer(42, true),
    ]),
    ...blocks(
      inked(MARK, { "#": p.skyLow }).map((d) => [17 + d.x * 2, 8 + d.y * 2, 2, 2, d.colour]),
    ),
  ];
};

const page = () => [
  ...blocks([
    [-OUT, -OUT, W + 2 * OUT, H + 2 * OUT, p.desk],
    ...row(-OUT, W + OUT, 8, (x) => row(-OUT + 4, H + OUT, 8, (y) => [[x, y, 1, 1, p.desk2]])),
    // The window of the page, which goes on below.
    [13, 6, 54, OUT, p.card],
    [12, 7, 56, OUT, p.card],
    [13, 6, 54, 4, p.cardLow],
    [12, 7, 56, 3, p.cardLow],
    [15, 7, 2, 2, p.apple],
    [18, 7, 2, 2, p.lamp],
    [21, 7, 2, 2, p.leaf],
    [12, 10, 56, 13, p.banner],
    [36, 14, 22, 3, p.white],
    [36, 19, 15, 2, p.appleLight],
    [18, 33, 44, 2, p.line],
    [18, 37, 38, 2, p.line],
    [18, 42, 12, OUT, p.sky],
    [34, 42, 12, OUT, p.lamp],
    [50, 42, 12, OUT, p.leaf],
    // The picture of who it is about.
    [17, 13, 16, 16, p.card],
    [18, 14, 14, 14, p.night],
    [36, 26, 20, 2, p.heading],
  ]),
  ...paths(inked(FACE, INK, 19, 17)),
];

/** A cat in the middle of its jump from one roof to the next. */
const RUNNER = [
  "o........o.....o",
  "oo.......oo...oo",
  "o........ooooooo",
  "o........okoooko",
  ".ooodoodoooopooo",
  ".ooooooooocccoo.",
  ".ooooooooooooo..",
  "..ooccccoooo....",
  "ooo........ooo..",
];
const fish = (x: number, y: number): Block[] => [
  [x + 1, y, 4, 5, p.sky],
  [x, y + 1, 6, 3, p.sky],
  [x + 6, y + 1, 1, 3, p.sky],
  [x + 7, y, 1, 5, p.sky],
  [x + 1, y + 1, 1, 1, p.ink],
  [x + 2, y + 4, 3, 1, p.quietLight],
];
const moon = (x: number, y: number): Block[] => [
  [x + 3, y, 8, 14, p.moon],
  [x + 1, y + 1, 12, 12, p.moon],
  [x, y + 3, 14, 8, p.moon],
  [x + 4, y + 4, 3, 3, p.line],
  [x + 9, y + 8, 2, 2, p.line],
];
const lit = (x: number, y: number, w: number, h: number, step: number): Block[] =>
  row(x, x + w - 3, step, (a) =>
    row(y, y + h, step, (b) => [[a, b, 3, 3, (a * 7 + b * 5) % 4 ? p.wall : p.lamp] as Block]),
  );

const roofs = () => [
  ...blocks([
    [-OUT, -OUT, W + 2 * OUT, H + 2 * OUT, p.night],
    ...row(-OUT, W + OUT, 17, (x) => [
      [x, 5 + (Math.abs(x) % 9), 1, 1, p.star],
      [x + 8, 15 + (Math.abs(x) % 7), 1, 1, p.quietLight],
    ]),
    ...moon(56, 5),
    ...row(-OUT, W + OUT, 26, (x) => [
      [x, 27, 15, 80, p.dusk2],
      [x + 15, 32, 11, 80, p.dusk2],
    ]),
    [-OUT, 38, OUT + 24, 60, p.wall],
    [-OUT, 36, OUT + 25, 3, p.talk],
    [-OUT, 36, OUT + 25, 1, p.quietLight],
    [55, 40, OUT + 25, 60, p.wall],
    [54, 38, OUT + 26, 3, p.talk],
    [54, 38, OUT + 26, 1, p.quietLight],
    ...[8, 16, 60, 68].map((x): Block => [x, 43, 4, 4, x === 16 || x === 60 ? p.lamp : p.wall2]),
    ...fish(48, 17),
    ...fish(58, 24),
  ]),
  ...paths(inked(RUNNER, { o: INK.b!, d: INK.d!, c: INK.l!, k: p.ink, p: p.banner }, 29, 19)),
];

const drive = () => {
  const from = 23;
  const road = row(from, H + OUT, 1, (y) => {
    const half = 2 + (y - from) * 1.35;
    const left = Math.round(40 - half);
    const wide = Math.round(half * 2);
    const near = Math.floor(90 / (y - from + 4)) % 2;
    const line = Math.max(1, Math.round(half / 14));
    const dash = Math.round(half / 3);
    return [
      [left - line, y, wide + 2 * line, 1, near ? p.banner : p.white],
      [left, y, wide, 1, p.quiet],
      ...((near ? [40 - dash, 40 + dash - line] : []).map((x) => [
        x,
        y,
        line,
        1,
        p.lamp,
      ]) as Block[]),
    ];
  });
  return blocks([
    [-OUT, -OUT, W + 2 * OUT, OUT + 12, p.night],
    [-OUT, 12, W + 2 * OUT, 6, p.wall],
    [-OUT, 18, W + 2 * OUT, 5, p.cushion],
    [-OUT, 23, W + 2 * OUT, 90, p.dusk],
    ...moon(55, 3),
    ...row(-OUT, W + OUT, 22, (x) => [
      [x, 13, 9, 10, p.dusk],
      [x + 9, 17, 7, 6, p.dusk],
      [x + 2, 15, 1, 1, p.lamp],
      [x + 5, 18, 1, 1, p.lamp],
      [x + 11, 19, 1, 1, p.lamp],
      [x + 17, 6, 1, 1, p.star],
    ]),
    ...road,
    // The car, seen from behind.
    [29, 31, 13, 2, p.apple],
    [27, 33, 17, 4, p.apple],
    [29, 33, 13, 4, p.night],
    [24, 37, 23, 7, p.apple],
    [25, 38, 21, 1, p.appleLight],
    [25, 40, 4, 2, p.tongue],
    [42, 40, 4, 2, p.tongue],
    [32, 41, 7, 2, p.white],
    [24, 44, 23, 1, p.cushion],
    [25, 45, 4, 2, p.ink],
    [42, 45, 4, 2, p.ink],
    // A star to catch.
    [51, 27, 2, 7, p.lamp],
    [48, 29, 8, 2, p.lamp],
    [49, 31, 6, 2, p.lamp],
    [49, 33, 2, 2, p.lamp],
    [53, 33, 2, 2, p.lamp],
  ]);
};

const TACO = [
  ".....rgrgrg.....",
  "..rgggrggrggrg..",
  ".yyyyyyyyyyyygg.",
  ".yyoyyyyoyyyyyg.",
  "yyyyyyoyyyyyoyyy",
  "yyoyyyyyyoyyyyyy",
  "yyyyyyyyyyyyyyyy",
  ".oooooooooooooo.",
];
const shop = () => [
  ...blocks([
    [-OUT, -OUT, W + 2 * OUT, H + 2 * OUT, p.dusk],
    ...row(-OUT, W + OUT, 20, (x) => [[x, 10, 13, 50, p.dusk2]]),
    ...lit(-OUT + 4, 14, W + 2 * OUT - 8, 16, 7).filter(([, , , , colour]) => colour === p.lamp),
    // The roof with its stripes.
    ...row(-OUT, W + OUT, 16, (x) => [
      [x + 4, -OUT, 8, OUT + 9, p.apple],
      [x + 5, 9, 6, 1, p.apple],
      [x + 12, -OUT, 8, OUT + 9, p.card],
      [x + 13, 9, 6, 1, p.card],
    ]),
    // What the guest wants.
    [42, 13, 26, 18, p.white],
    [41, 14, 28, 16, p.white],
    [38, 22, 3, 2, p.white],
    [44, 26, 22, 2, p.line],
    [44, 26, 15, 2, p.leaf],
    // The guest and the counter.
    [18, 32, 18, 20, p.sky],
    [16, 34, 22, 20, p.sky],
    [-OUT, 40, W + 2 * OUT, 70, p.floor],
    [-OUT, 40, W + 2 * OUT, 2, p.lampLow],
    ...row(-OUT + 5, W + OUT, 14, (x) => [[x, 43, 1, 60, p.floor2]]),
  ]),
  ...paths(inked(CAT, COATS.scout, 19, 21)),
  ...paths(inked(TACO, { y: p.lamp, o: p.lampLow, r: p.apple, g: p.leaf }, 47, 16)),
];

const flags = () => {
  const wave = (x: number) => [0, 0, 1, 2, 2, 1, 0, 0][Math.floor(x / 5) % 8] ?? 0;
  const flag = row(0, 40, 1, (x) => {
    const y = 8 + wave(x);
    const inks = x > 10 && x < 18 ? [p.lamp, p.lamp, p.lamp] : [p.skyLow, p.lamp, p.skyLow];
    return [
      [27 + x, y, 1, 10, inks[0]],
      [27 + x, y + 9, 1, 7, inks[1]],
      [27 + x, y + 16, 1, 9, inks[2]],
    ] as Block[];
  });
  return [
    ...blocks([
      [-OUT, -OUT, W + 2 * OUT, H + 2 * OUT, p.sea],
      ...row(-OUT, W + OUT, 8, (x) => row(-OUT + 4, H + OUT, 8, (y) => [[x, y, 1, 1, p.sea2]])),
      [-OUT, 45, W + 2 * OUT, 70, p.leafLow],
      [-OUT, 45, W + 2 * OUT, 1, p.leaf],
      [24, 6, 3, 40, p.cardLow],
      [24, 6, 1, 40, p.card],
      [23, 3, 5, 3, p.lamp],
      ...flag,
    ]),
    ...paths(inked(CAT, INK, 6, 33)),
  ];
};

const chat = () => {
  const said = (x: number, y: number, w: number, h: number, colour: string): Block[] => [
    [x, y + 1, w, h - 2, colour],
    [x + 1, y, w - 2, h, colour],
  ];
  return [
    ...blocks([
      [-OUT, -OUT, W + 2 * OUT, H + 2 * OUT, p.dusk],
      ...row(-OUT, W + OUT, 8, (x) => row(-OUT + 4, H + OUT, 8, (y) => [[x, y, 1, 1, p.dusk2]])),
      ...said(39, 6, 33, 11, p.talk),
      [70, 17, 1, 1, p.talk],
      [44, 9, 23, 2, p.talkLight],
      [44, 13, 14, 1, p.talkLight],
      ...said(28, 21, 38, 14, p.quiet),
      [27, 32, 2, 2, p.quiet],
      [33, 25, 27, 2, p.quietLight],
      [33, 29, 18, 2, p.quietLight],
      ...said(28, 38, 17, 7, p.quiet),
      ...row(32, 42, 4, (x) => [[x, 41, 2, 2, p.quietLight]]),
    ]),
    // The one that answers.
    ...paths(inked(CAT, COATS.scout, 8, 28)),
  ];
};

const week = () => {
  const days = [
    [1, 1, 1, 0, 1, 1, 1],
    [1, 0, 1, 1, 1, 1, 1],
    [1, 1, 0, 1, 1, 0, 1],
  ];
  return blocks([
    [-OUT, -OUT, W + 2 * OUT, H + 2 * OUT, p.straw],
    ...row(-OUT, W + OUT, 8, (x) => row(-OUT + 4, H + OUT, 8, (y) => [[x, y, 1, 1, p.straw2]])),
    [9, 7, 26, 3, p.lamp],
    ...days.flatMap((line, y) =>
      line.flatMap((done, x): Block[] => {
        const [a, b] = [9 + x * 9, 15 + y * 10];
        if (!done)
          return [
            [a, b, 8, 8, p.lampLow],
            [a + 1, b + 1, 6, 6, p.straw],
          ];
        return [
          [a, b, 8, 8, p.lamp],
          [a, b + 7, 8, 1, p.lampLow],
          [a + 1, b + 3, 1, 2, p.straw],
          [a + 2, b + 4, 1, 2, p.straw],
          [a + 3, b + 4, 1, 2, p.straw],
          [a + 4, b + 3, 1, 2, p.straw],
          [a + 5, b + 2, 1, 2, p.straw],
          [a + 6, b + 1, 1, 2, p.straw],
        ];
      }),
    ),
  ]);
};

const art: Record<string, () => Path[]> = {
  "rooftop-cat": roofs,
  "night-drive": drive,
  "taco-shop": shop,
  "flag-quiz": flags,
  snake,
  "pet-cat": pet,
  "school-quiz": quiz,
  "about-me": page,
  "chat-bot": chat,
  "habit-tracker": week,
};
const drawn = new Map<string, Path[]>();
/** Each is worked out once, when it is first seen. */
const pathsOf = (id: string) => {
  let found = drawn.get(id);
  if (!found && art[id]) {
    found = art[id]();
    drawn.set(id, found);
  }
  return found;
};

/**
 * How a picture lies in a frame of w x h of the screen's own pixels: the size
 * of one of its pixels, always whole, and what of it is seen, in its pixels.
 */
export function lay(w: number, h: number) {
  const unit = Math.max(1, Math.floor(Math.min(w / (W - 2 * MARGIN), h / (H - 2 * MARGIN))));
  const [cols, rows] = [Math.ceil(w / unit), Math.ceil(h / unit)];
  return {
    unit,
    cols,
    rows,
    left: Math.round((cols - W) / 2),
    top: Math.round((rows - H) / 2),
  };
}

export function Poster({ id, className = "" }: { id: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const ratio = useRatio();
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const { unit, cols, rows, left, top } = lay(size.w * ratio, size.h * ratio);
  const all = pathsOf(id);
  return (
    <span ref={ref} aria-hidden="true" className={`block size-full overflow-hidden ${className}`}>
      {all && size.w > 0 && (
        <PixelArt all={all} w={cols} h={rows} left={left} top={top} unit={unit / ratio} />
      )}
    </span>
  );
}
