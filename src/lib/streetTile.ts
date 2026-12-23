import { api } from "./api";
import { INKS, rows, SIGNS, type Sign } from "./streetArt";

/** Pixels in a window, each way. */
export const TILE = 12;
/** So many points of the picture are looked at for one pixel, each way. */
const FINE = 8;

interface Points {
  data: Uint8ClampedArray;
  wide: number;
  high: number;
}
type Colour = [r: number, g: number, b: number];

const at = ({ data, wide }: Points, x: number, y: number): Colour => {
  const i = (y * wide + x) * 4;
  return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
};
/** 4 bits for each colour are enough to say what is alike. */
const like = ([r, g, b]: Colour) => (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
const plain = (k: number): Colour => [(k >> 8) * 17, ((k >> 4) & 15) * 17, (k & 15) * 17];

/** The colour most of the picture has. */
function groundOf(p: Points): number {
  const all = new Map<number, number>();
  for (let y = 0; y < p.high; y++)
    for (let x = 0; x < p.wide; x++) {
      const k = like(at(p, x, y));
      all.set(k, (all.get(k) ?? 0) + 1);
    }
  return [...all].sort((m, n) => n[1] - m[1])[0]?.[0] ?? 0;
}

/** Where a square of this size sees most: what stands out most from the ground. */
export function busiest(p: Points, side: number, step = FINE): { x: number; y: number } {
  const ground = plain(groundOf(p));
  const [cols, lines] = [Math.floor(p.wide / step), Math.floor(p.high / step)];
  const cells: number[] = [];
  for (let j = 0; j < lines; j++)
    for (let i = 0; i < cols; i++) {
      let sum = 0;
      for (let y = 0; y < step; y += 2)
        for (let x = 0; x < step; x += 2) {
          const far = at(p, i * step + x, j * step + y).map((v, c) =>
            Math.abs(v - (ground[c] ?? 0)),
          );
          sum += Math.max(0, Math.max(...far) - 40);
        }
      cells.push(sum);
    }
  const n = Math.floor(side / step);
  let best = { x: 0, y: 0, sum: -1 };
  for (let j = 0; j + n <= lines; j++)
    for (let i = 0; i + n <= cols; i++) {
      let sum = 0;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) sum += cells[(j + y) * cols + i + x] ?? 0;
      // Of equals the one nearest to the middle.
      sum -= Math.abs(i + n / 2 - cols / 2) + Math.abs(j + n / 2 - lines / 2);
      if (sum > best.sum) best = { x: i * step, y: j * step, sum };
    }
  return { x: best.x, y: best.y };
}

/** There is light behind the window: a dark picture gets brighter, its colours stronger. */
function shining(colour: Colour, power: number): Colour {
  const up = colour.map((v) => 255 * (v / 255) ** power);
  const grey = up.reduce((a, v) => a + v, 0) / 3;
  const strong = power < 1 ? 1.35 : 1;
  return up.map((v) =>
    Math.round(Math.max(0, Math.min(255, grey + (v - grey) * strong))),
  ) as Colour;
}

/**
 * A square of a picture as 12 x 12 pixels. Only picking every n-th point loses
 * thin things and blurring makes mud, so each pixel takes the colour most of
 * its part has, and what is not the ground of the picture wins from a quarter on.
 */
export function shrink(p: Points, left = 0, top = 0, size = TILE, fine = FINE): string[] {
  const ground = groundOf(p);
  const [r, g, b] = plain(ground);
  const light = Math.max(0.03, (0.3 * r + 0.59 * g + 0.11 * b) / 255);
  const power = light < 0.3 ? Math.max(0.5, Math.log(0.3) / Math.log(light)) : 1;
  const out: string[] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const found = new Map<number, { n: number; sum: Colour }>();
      for (let j = 0; j < fine; j++)
        for (let i = 0; i < fine; i++) {
          const c = at(p, left + x * fine + i, top + y * fine + j);
          const k = like(c);
          const one = found.get(k) ?? { n: 0, sum: [0, 0, 0] };
          one.n++;
          one.sum = [one.sum[0] + c[0], one.sum[1] + c[1], one.sum[2] + c[2]];
          found.set(k, one);
        }
      const order = [...found].sort((m, n) => n[1].n - m[1].n);
      const other = order.find(([k, { n }]) => k !== ground && n >= (fine * fine) / 4);
      const { n, sum } = (other ?? order[0])?.[1] ?? { n: 1, sum: [0, 0, 0] as Colour };
      const [cr, cg, cb] = shining([sum[0] / n, sum[1] / n, sum[2] / n], power);
      out.push(`#${((cr << 16) | (cg << 8) | cb).toString(16).padStart(6, "0")}`);
    }
  return out;
}

const canvas = (w: number, h: number) =>
  Object.assign(document.createElement("canvas"), { width: w, height: h });

/** A sign as it hangs in a window. */
export function signTile(sign: Sign): HTMLCanvasElement {
  const el = canvas(TILE, TILE);
  const c = el.getContext("2d");
  if (!c) return el;
  c.fillStyle = SIGNS[sign].ground;
  c.fillRect(0, 0, TILE, TILE);
  rows(
    (x, y, w, h, k) => {
      c.fillStyle = k;
      c.fillRect(x, y, w, h);
    },
    0,
    0,
    SIGNS[sign].rows,
    INKS,
  );
  return el;
}

/** Each picture is made small once; it never changes, and a tile is tiny. */
const made = new Map<string, HTMLCanvasElement>();

/** The picture of something made, small enough for its window. Null when it can't be read. */
export async function pictureTile(name: string): Promise<HTMLCanvasElement | null> {
  const have = made.get(name);
  if (have) return have;
  try {
    const img = new Image();
    img.src = await api.picture(name);
    await img.decode();
    // Looked at so small that the window sees a good half of its height.
    const side = TILE * FINE;
    const high = Math.round(side * 1.8);
    const wide = Math.max(side, Math.round((img.width / img.height) * high));
    const big = canvas(wide, high).getContext("2d", { willReadFrequently: true });
    const el = canvas(TILE, TILE);
    const c = el.getContext("2d");
    if (!big || !c) return null;
    big.imageSmoothingQuality = "high";
    big.drawImage(img, 0, 0, wide, high);
    const points = { data: big.getImageData(0, 0, wide, high).data, wide, high };
    const from = busiest(points, side);
    shrink(points, from.x, from.y).forEach((colour, i) => {
      c.fillStyle = colour;
      c.fillRect(i % TILE, Math.floor(i / TILE), 1, 1);
    });
    made.set(name, el);
    return el;
  } catch {
    return null;
  }
}
