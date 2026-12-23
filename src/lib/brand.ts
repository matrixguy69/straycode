/**
 * The Straycode cat: the mascot, the logo and the app icon are this one
 * drawing. A street cat, so the tip of one ear is missing. Flat, few colours,
 * and still a cat at 32 pixels.
 */
export const CAT = [
  ".b..............",
  ".bb.....b.b.....",
  ".bbb...bbbb...b.",
  "bbbbbbbbbbbb..bb",
  "bdbbbbbbbbdb...b",
  "bbebbbbbbebb...b",
  "bbebbbbbbebb..bb",
  "bbbbbppbbbbbbbb.",
  ".bbbbllbbbdbdbb.",
  ".bbbbllbbbdbdbb.",
  ".bbbbbbbbbbbbbb.",
  ".bb.bb...bb.bb..",
];

/** Its legs while it walks. */
export const STEP = "..bb.bb.bb.bb...";

export const INK: Record<string, string> = {
  b: "#f2a65a",
  d: "#c8752f",
  l: "#ffe3bf",
  p: "#ef7f8e",
  e: "#231812",
};

/** The same cat in other coats: the helpers. */
export const COATS: Record<"scout" | "reviewer", Record<string, string>> = {
  scout: { ...INK, b: "#9fb3c8", d: "#70879e", l: "#eef4fa" },
  reviewer: { ...INK, b: "#d9d2c5", d: "#8b8375", l: "#ffffff" },
};

/** Only the face, for places as small as a button. */
export const FACE = CAT.slice(0, 9).map((row) => row.slice(0, 12));

/** Colours of what leaves the app or celebrates, the same in every theme. */
export const PAINT = {
  cat: "#f2a65a",
  sky: "#86b6ff",
  good: "#63c176",
  gone: "#f0817c",
  ground: "#18171d",
  line: "#3a3744",
  text: "#f0eeeb",
  muted: "#a09ca8",
};

/** Paint for the posters of the starters: they are pictures, the same in every theme. */
export const POSTER = {
  garden: "#10231b",
  leaf: "#6fd18a",
  apple: "#f0817c",
  plum: "#2b1836",
  sea: "#14304a",
  water: "#2a5478",
  sky: "#79aef5",
  clay: "#4a2a18",
  dusk: "#23264d",
  talk: "#5865f2",
  quiet: "#3d4170",
  straw: "#3d3416",
  lamp: "#ffc774",
};
