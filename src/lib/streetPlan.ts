/** Where everything in the street stands, in its own pixels, and what was seen there. */

export type House = "games" | "pages" | "yours";
export const HOUSES: House[] = ["games", "pages", "yours"];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Plan {
  /** One pixel of the drawing in points: always whole pixels of the screen. */
  unit: number;
  w: number;
  h: number;
  /** The row where the houses stand and the pavement begins. */
  ground: number;
  /** How deep the pavement is. */
  walk: number;
  /** The upper edge of the railway. */
  rail: number;
  /** Room between the houses, and beside the outer ones. */
  gap: number;
  edge: number;
  small: boolean;
  houses: Record<House, Box>;
  /** Floors with windows in the house for what was made, four windows each. */
  rows: number;
  /** The shop has a floor above it. */
  tall: boolean;
  lamp: number;
  /** The message box: left, upper edge and width, in pixels of the drawing. */
  box: { x: number; y: number; w: number };
}

/** Height of the message box, and what is free below it, in points. */
export const BOX = 50;
const LEAST = { w: 680, h: 400 };

/** Null where a street has no room: then the calm page is shown. */
export function planStreet(width: number, height: number, ratio: number): Plan | null {
  if (width < LEAST.w || height < LEAST.h) return null;
  // Large windows get larger pixels, not an emptier sky.
  const wish = Math.max(3, Math.floor(Math.min(width / 275, height / 170)));
  let px = Math.max(1, Math.round(wish * ratio));
  while (px > 1 && ((width * ratio) / px < 232 || (height * ratio) / px < 138)) px--;
  const unit = px / ratio;
  const w = Math.ceil(width / unit - 0.001);
  const h = Math.ceil(height / unit - 0.001);
  if (w < 232 || h < 138) return null;
  const small = height < 556;
  const bw = Math.round(Math.min(560, width - 240) / unit / 2) * 2;
  const by = Math.floor((height - BOX - (small ? 16 : 24)) / unit);
  const ground = by - (small ? 24 : 28);
  const free = w - 226;
  const gap = Math.max(3, Math.min(36, Math.floor(free * 0.31)));
  const edge = (free - gap * 2) >> 1;
  const rows = Math.max(2, Math.min(4, Math.floor((ground - 70) / 19)));
  const tall = ground > 110;
  const stand = (x: number, bw: number, bh: number) => ({ x, y: ground - bh, w: bw, h: bh });
  const houses = {
    games: stand(edge, 84, 70),
    pages: stand(edge + 84 + gap, 64, tall ? 80 : 66),
    yours: stand(edge + 148 + gap * 2, 78, 46 + 19 * rows),
  };
  return {
    unit,
    w,
    h,
    ground,
    walk: small ? 13 : 15,
    rail: ground - (small ? 77 : 92),
    gap,
    edge,
    small,
    houses,
    rows,
    tall,
    lamp: houses.yours.x - (gap >> 1) - 1,
    box: { x: (w - bw) >> 1, y: by, w: bw },
  };
}

/** The order in which the windows are filled: floor from below, column. */
const ORDER = [
  [0, 0],
  [1, 1],
  [0, 2],
  [1, 3],
  [1, 2],
  [0, 1],
  [1, 0],
  [0, 3],
  [2, 1],
  [2, 2],
  [2, 0],
  [2, 3],
  [3, 1],
  [3, 2],
  [3, 0],
  [3, 3],
] as const;

/** Where the window of the i-th thing is, inside the house. */
export function windowAt(i: number, rows: number) {
  const [row, column] = ORDER[i % (rows * 4)] ?? [0, 0];
  return { x: 5 + column * 18, y: 24 + (rows - 1 - row) * 19 };
}

export const PANEL = 352;

/** Beside its house, over its neighbour, and never out of the window. In points. */
export function placePanel(plan: Plan, house: House, width: number, height: number) {
  const { unit, houses, ground } = plan;
  const b = houses[house];
  const right = (b.x + b.w) * unit + 12;
  const left = b.x * unit - 12 - PANEL;
  const at = house === "games" ? right : left;
  return {
    left: Math.round(Math.max(12, Math.min(width - PANEL - 12, at))),
    bottom: Math.round(height - ground * unit + 8),
    // Room for eight rows where the sky allows it.
    maxHeight: Math.min(580, Math.round(ground * unit - 20)),
    transformOrigin: house === "games" ? "left bottom" : "right bottom",
  };
}

// ---------- What was seen ----------

/** A page is `project/page`; a project that has no picture yet only `project`. */
const projectOf = (key: string) => key.split("/", 1)[0] ?? key;

/**
 * What is new since the last visit. `seen` is null on the very first one: what
 * is there then was made before there was a street, and is just lit. A project
 * that was seen without a picture is not new again when it gets one.
 */
export function freshOf(seen: string[] | null, keys: string[]): string[] {
  if (!seen) return [];
  const known = new Set(seen);
  const taken = new Set<string>();
  return keys.filter((key) => {
    if (known.has(key)) return false;
    const project = projectOf(key);
    if (!known.has(project) || taken.has(project)) return true;
    taken.add(project);
    return false;
  });
}

/**
 * Kept in the window's own storage, not in the settings: it is about one little
 * light on this PC, it grows with what is made, and losing it costs nothing.
 */
const NAME = "straycode.street.seen";
export function readSeen(): string[] | null {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(NAME) ?? "null");
    return Array.isArray(all) ? all.filter((k) => typeof k === "string") : null;
  } catch {
    return null;
  }
}
/** Only what still exists, so the list never outgrows what was made. */
export function writeSeen(keys: string[]) {
  try {
    localStorage.setItem(NAME, JSON.stringify(keys));
  } catch {
    // Then it is joyful once more next time.
  }
}
