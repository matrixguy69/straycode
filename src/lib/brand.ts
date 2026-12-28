import { useSyncExternalStore } from "react";

/**
 * The Straycode cat: the mascot, the logo and the app icon are this one
 * drawing. b fur, d stripes, l light fur, p pink, e eye, w the light in it.
 *
 * This is its head, 16 x 12. The body, the tail and the moods are in pets.ts.
 */
export const CAT = [
  "..b..........b..",
  ".bpb........bpb.",
  ".bppb......bppb.",
  ".bbbbbddddbbbbb.",
  "bbbbbbbddbbbbbbb",
  "bbbbbbbbbbbbbbbb",
  "bbbewbbbbbbewbbb",
  "bbbeebbbbbbeebbb",
  "bbpeebbppbbeepbb",
  "dbbbblleellbbbbd",
  ".bbbbllllllbbbb.",
  "..bbbbbbbbbbbb..",
];

/** What it sits on, 16 x 5, without its tail. */
export const BODY = [
  "..dbbbbbbbbbbd..",
  ".bbbbbbbbbbbbbb.",
  ".bdbbbbbbbbbbdb.",
  ".bbbllbbbbllbbb.",
  ".bbblll..lllbbb.",
];

export const INK: Record<string, string> = {
  b: "#f4a254",
  d: "#cf7430",
  l: "#ffe6c4",
  p: "#f28ba5",
  e: "#1c1420",
  w: "#ffffff",
};

/** The same cat in other coats: the helpers. */
export const COATS: Record<"scout" | "reviewer", Record<string, string>> = {
  scout: { ...INK, b: "#9fb3c8", d: "#6b829b", l: "#eef4fa" },
  reviewer: { ...INK, b: "#dcd3c3", d: "#978b78", l: "#ffffff" },
};

/** Only the face, drawn again for places as small as a button: 12 x 10. */
export const FACE = [
  ".b........b.",
  ".bb......bb.",
  ".bpb....bpb.",
  ".bbbbddbbbb.",
  "bbbbbddbbbbb",
  "bbewbbbbewbb",
  "bbeebbbbeebb",
  "bbeebeebeebb",
  "bpbbllllbbpb",
  ".bbbllllbbb.",
];

/**
 * How large one pixel of a drawing is shown, in points: as asked, but always a
 * whole number of the screen's own pixels, or some would be wider than others.
 */
export const sharp = (size: number, ratio: number) => Math.max(1, Math.round(size * ratio)) / ratio;

/** Calls back when the window comes to a screen with another scale. */
export function onRatio(changed: () => void) {
  let query: MediaQueryList;
  const watch = () => {
    query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    query.addEventListener("change", again, { once: true });
  };
  const again = () => {
    watch();
    changed();
  };
  watch();
  return () => query.removeEventListener("change", again);
}

/** The screen's own pixels in one point: 1.25 at a Windows scale of 125 %. */
export const useRatio = () => useSyncExternalStore(onRatio, () => devicePixelRatio);

export const useSharp = (size: number) => sharp(size, useRatio());

export interface Path {
  colour: string;
  d: string;
}

/** Pixels as one path for each colour, neighbours in a row joined: light to draw. */
export function paths(all: { x: number; y: number; colour: string }[]): Path[] {
  // What is drawn later covers what is below.
  const seen = new Map<string, { x: number; y: number; colour: string }>();
  for (const p of all) seen.set(`${p.x},${p.y}`, p);
  const out = new Map<string, string>();
  const sorted = [...seen.values()].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i < sorted.length; ) {
    const from = sorted[i];
    if (!from) break;
    let n = 1;
    for (; ; n++) {
      const next = sorted[i + n];
      if (next?.y !== from.y || next.x !== from.x + n || next.colour !== from.colour) break;
    }
    out.set(from.colour, `${out.get(from.colour) ?? ""}M${from.x} ${from.y}h${n}v1h-${n}z`);
    i += n;
  }
  return [...out].map(([colour, d]) => ({ colour, d }));
}

/** A drawing in letters as pixels, with the colours for its letters. */
export const inked = (rows: string[], ink: Record<string, string>, left = 0, top = 0) =>
  rows.flatMap((row, y) =>
    [...row].flatMap((c, x) => {
      const colour = ink[c];
      return colour ? [{ x: left + x, y: top + y, colour }] : [];
    }),
  );

/** The house of the street, small, for the way to one's own things: 12 x 12. */
export const HOUSE = [
  ".....rr.....",
  "...rrrrrr...",
  ".rrrrrrrrrr.",
  "rrrrrrrrrrrr",
  ".bbbbbbbbbb.",
  ".b..bbbb..b.",
  ".b..bbbb..b.",
  ".bbbbbbbbbb.",
  ".b..bddb..b.",
  ".b..bddb..b.",
  ".bbbbddbbbb.",
  ".bbbbddbbbb.",
];
/** r roof, b brick, d door. */
export const HOUSE_INK: Record<string, string> = { r: "#7a83c9", b: "#c4694f", d: "#5fb0b0" };
/** The upper left corner of each of its windows, 2 x 2, in the order they light up. */
export const HOUSE_PANES = [
  [2, 5],
  [8, 5],
  [2, 8],
  [8, 8],
] as const;

/** Colours of what leaves the app or celebrates, the same in every theme. */
export const PAINT = {
  cat: "#f4a254",
  sky: "#86b6ff",
  good: "#63c176",
  gone: "#f0817c",
  ground: "#18171d",
  line: "#3a3744",
  text: "#f0eeeb",
  muted: "#a09ca8",
};

/** Paint for the pictures of the starters: the same in every theme. */
export const POSTER = {
  // The game: grass, a snake and an apple.
  grass: "#12291c",
  grass2: "#17331f",
  leaf: "#63c176",
  leafLow: "#3f8f55",
  leafLight: "#8fe0a0",
  apple: "#f0817c",
  appleLight: "#ffc9c4",
  tongue: "#f0637c",
  stalk: "#8a5a3c",
  white: "#ffffff",
  ink: "#1c1420",
  // The room of the cat.
  wall: "#4a3054",
  wall2: "#54385f",
  skirting: "#6d4a72",
  floor: "#7a4b45",
  floor2: "#693f3d",
  frame: "#a88099",
  night: "#17173a",
  moon: "#efe6cb",
  star: "#cfd3ee",
  cushion: "#b05a78",
  cushion2: "#cc7390",
  // The quiz.
  sea: "#152238",
  sea2: "#1b2c48",
  card: "#efeae2",
  cardLow: "#a99fb0",
  sky: "#79aef5",
  skyLow: "#4f86d6",
  line: "#c9c1b6",
  // The page.
  desk: "#3a1f33",
  desk2: "#45273d",
  banner: "#f28ba5",
  heading: "#8d849b",
  // The chat.
  dusk: "#1b1d3d",
  dusk2: "#23264d",
  talk: "#5865f2",
  talkLight: "#c3c8ff",
  quiet: "#3d4170",
  quietLight: "#9aa0d6",
  // The week.
  straw: "#2f2814",
  straw2: "#3a321a",
  lamp: "#ffc774",
  lampLow: "#c98f45",
  // The overlay.
  violet: "#b58cff",
};
