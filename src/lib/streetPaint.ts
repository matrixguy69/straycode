import {
  arcade,
  arcadeDoor,
  arcadeScreens,
  type Brush,
  backdrop,
  brush,
  bulbs,
  DAY,
  darkWindow,
  home,
  homeDoor,
  lampPost,
  litWindow,
  NEON,
  NIGHT,
  neon,
  rows,
  SCREENS,
  type Swap,
  shop,
  shopLive,
  train,
} from "./streetArt";
import { DAYLIGHT } from "./streetDay";
import { HOUSES, type House, type Plan, windowAt } from "./streetPlan";
import { TILE } from "./streetTile";
import { drawWeather, type Weather } from "./streetWeather";

/** How often it is drawn at most, and how often when only small things move. */
export const FAST = 1000 / 12;
export const SLOW = 1000 / 6;

/** Room round the drawing of a house, for what stands out of it. */
const SIDE = 2;
const ABOVE = 14;
/** The train comes every so many seconds, and needs so long to pass. */
const ROUND = 34;
const PASS = 13;
const JOY = 1.5;

/** Light in flat steps. At night it adds to what is there, by day it covers it. */
const LIGHT = {
  night: { mode: "screen", more: 1, veil: "#0b0b18", dim: 0.5 },
  day: { mode: "source-over", more: 1.7, veil: "#5a5290", dim: 0.36 },
} as const;

/** One thing in a window. Without `born` it was always there. */
export interface Pane {
  tile: HTMLCanvasElement;
  /** When its light goes on, in seconds; not yet when that is to come. */
  born?: number;
}

const layer = (w: number, h: number) => {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  // Few pixels and many small strokes: the processor is quicker than the graphics card.
  return el.getContext("2d", { willReadFrequently: true });
};
type Layer = NonNullable<ReturnType<typeof layer>>;

interface Layers {
  back: Layer;
  fronts: Record<House, Layer>;
  /** All that only changes with the mouse, put together. */
  base: Layer;
  /** The strip in which the train goes. */
  track: Layer;
  stars: [number, number][];
}

/**
 * The street on one canvas. What stands still is painted once; a picture is
 * that, copied, and a few small moving parts on top. Times are in seconds.
 */
export class StreetPainter {
  over: House | null = null;
  overSince = 0;
  press: House | null = null;
  open: House | null = null;
  moving = true;
  weather: Weather = "clear";
  panes: Pane[] = [];
  /** The window that is being celebrated, and since when. */
  joy: { at: number; pane: number } | null = null;

  private ctx: CanvasRenderingContext2D | null;
  private plan: Plan | null = null;
  private layers: Layers | null = null;
  private swap: Swap | undefined;
  private light: (typeof LIGHT)[keyof typeof LIGHT] = LIGHT.night;
  /** 0 to 3: how far the rest of the street has gone back behind an open house. */
  private dim = 0;
  private key = "";
  private last = "";
  private wave = -1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d", { willReadFrequently: true });
  }

  /** Paints the still layers. `top` is the colour of the bar above the street. */
  setStreet(p: Plan, day: boolean, top: string) {
    const { canvas } = this;
    if (canvas.width !== p.w || canvas.height !== p.h) {
      canvas.width = p.w;
      canvas.height = p.h;
    }
    this.plan = p;
    this.swap = day ? DAYLIGHT : undefined;
    this.light = day ? LIGHT.day : LIGHT.night;
    this.key = "";
    this.last = "";
    const back = layer(p.w, p.h);
    const base = layer(p.w, p.h);
    const track = layer(p.w, 7);
    const front = (house: House, paint: (r: Brush) => void) => {
      const b = p.houses[house];
      const c = layer(b.w + 2 * SIDE, b.h + ABOVE);
      if (!c) return null;
      c.translate(SIDE, ABOVE);
      paint(brush(c, this.swap));
      return c;
    };
    const games = front("games", arcade);
    const pages = front("pages", (r) => shop(r, p.houses.pages.h, p.tall));
    const yours = front("yours", (r) => home(r, p.houses.yours.h, p.rows));
    if (!back || !base || !track || !games || !pages || !yours) {
      this.layers = null;
      return;
    }
    const stars = backdrop(back, p, day ? DAY : NIGHT, top, this.swap);
    this.layers = { back, base, track, fronts: { games, pages, yours }, stars };
  }

  /** Whether more than the small things move right now. */
  busy(t: number) {
    return (
      this.weather !== "clear" ||
      !!this.over ||
      this.dim !== (this.open ? 3 : 0) ||
      this.train(t) !== null ||
      this.celebrates(t) ||
      this.panes.some((p) => p.born !== undefined && t - p.born < 1.4 && p.born - t < 5)
    );
  }

  /** Draws the moment t. Does nothing when it would look the same. */
  draw(t: number) {
    const { ctx, plan: p, layers: l } = this;
    if (!ctx || !p || !l) return;
    if (this.moving) this.dim += Math.sign((this.open ? 3 : 0) - this.dim);
    else this.dim = this.open ? 3 : 0;
    const key = this.stateAt(t);
    const wave = this.moving ? Math.floor(t * 1.4) % 6 : 0;
    const step = this.moving ? Math.floor(t * 5) : 15;
    const lively = this.moving && (this.over === "games" || this.open === "games");
    const others = lively ? Math.floor(t * 4) : 0;
    const x = this.train(t);
    const bright = l.stars.map((_, i) => this.moving && Math.sin(t * 0.8 + i * 2) > 0.75);
    const joy = this.celebrates(t);
    // Without movement it hangs in the air: still to be seen, and calm.
    const fall = this.weather === "clear" ? -1 : this.moving ? Math.floor(t * 12) / 12 : 0;
    const now = [key, wave, step, others, x, bright.join(), joy ? t : "", this.weather, fall].join(
      "|",
    );
    if (now === this.last) return;
    this.last = now;

    const fresh = key !== this.key;
    this.key = key;
    if (fresh) this.compose(t, p, l);
    if (fresh || wave !== this.wave) this.water(wave, p, l);
    this.wave = wave;

    const { dim } = this;
    ctx.globalAlpha = 1;
    ctx.drawImage(l.base.canvas, 0, 0);
    const r = brush(ctx);
    ctx.globalAlpha = 1 - (dim / 3) * this.light.dim;
    l.stars.forEach(([a, b], i) => {
      r(a, b, 1, 1, bright[i] ? "#efeae2" : "#79aef5");
    });
    if (x !== null) this.passing(x, p, l);
    ctx.globalAlpha = 1;

    const g = p.houses.games;
    const down = this.press === "games" ? 1 : 0;
    ctx.save();
    ctx.translate(g.x, g.y + down);
    arcadeScreens(r, step, others);
    if (this.lit("games", t)) bulbs(r, this.moving, step);
    if (dim && this.open !== "games") {
      ctx.globalAlpha = (dim / 3) * this.light.dim;
      for (const at of [0, 16, 32]) r(SCREENS.x + at, SCREENS.y, 9, SCREENS.h, this.light.veil);
    }
    ctx.restore();
    if (fall >= 0) drawWeather(ctx, this.weather, p, fall, this.light === LIGHT.day);
    if (joy) this.celebrate(t, p, r);
  }

  /** Everything the composed picture depends on. */
  private stateAt(t: number) {
    return [
      this.open,
      this.press,
      this.dim,
      ...HOUSES.map((h) => this.lit(h, t)),
      this.flickers(t),
      this.panes.length,
      ...this.panes.map((p) => (p.born === undefined ? "" : this.age(p, t))),
      this.glows(t),
      this.version,
    ].join();
  }
  private version = 0;
  private from = 0;
  /** `from`: so many older things have no window any more. */
  setPanes(panes: Pane[], from = 0) {
    this.panes = panes;
    this.from = from;
    this.version++;
  }

  /** How far a new window has come: dark, on, off for a moment, then row by row. */
  private age({ born = 0 }: Pane, t: number) {
    const a = t - born;
    if (a < 0) return "dark";
    if (a > 0.8) return a < 1.3 ? "bright" : "";
    return a < 0.07 ? "flash" : a < 0.16 ? "dark" : Math.floor((a - 0.16) / 0.05);
  }
  private celebrates = (t: number) =>
    this.moving && !!this.joy && t >= this.joy.at && t - this.joy.at < JOY;
  /** A wave of light goes through all the windows. */
  private glows(t: number) {
    if (!this.celebrates(t) || !this.joy) return -1;
    return Math.floor((t - this.joy.at - 0.2) / 0.06);
  }

  private lit(house: House, t: number) {
    if (this.open === house) return true;
    if (this.over === house) {
      // Neon does not just go on: for one picture it fails.
      const a = t - this.overSince;
      return !this.moving || a < 0.06 || a > 0.14;
    }
    return house === "yours" && this.celebrates(t);
  }
  private flickers(t: number) {
    const k = t % 13;
    return this.moving && ((k > 9 && k < 9.09) || (k > 9.2 && k < 9.32));
  }
  /** Where the train is, or null while there is none. */
  private train(t: number) {
    if (!this.moving || !this.plan) return null;
    const k = (t + 6) % ROUND;
    return k > PASS ? null : Math.round(-70 + (k * (this.plan.w + 80)) / PASS);
  }

  /** Puts all together that only changes with the mouse. */
  private compose(t: number, p: Plan, l: Layers) {
    const c = l.base;
    const r = brush(c);
    const G = p.ground;
    c.globalAlpha = 1;
    c.drawImage(l.back.canvas, 0, 0);
    const pools: Pool[] = [{ x: p.houses.games.x + 30, wide: 30, colour: "#b45fd0", alpha: 0.07 }];
    for (const h of HOUSES) if (h !== this.open) this.house(h, t, c, p, l, pools);
    if (this.dim) {
      c.globalAlpha = (this.dim / 3) * this.light.dim;
      r(0, 0, p.w, G + p.walk + 3, this.light.veil);
      c.globalAlpha = 1;
    }
    if (this.open) this.house(this.open, t, c, p, l, pools);
    // The lamp: its cone in three steps, no blur.
    const low = this.flickers(t);
    const foot = G + 9;
    if (!low) {
      c.globalCompositeOperation = this.light.mode;
      c.globalAlpha = 0.055 * this.light.more;
      for (let s = 0; s < 3; s++)
        for (let y = foot - 53; y < G + 2; y++) {
          const w = Math.floor(4 + (y - foot + 53) * (0.42 - s * 0.11));
          r(p.lamp + 1 - w, y, w * 2, 1, this.light === LIGHT.day ? "#ffe9b8" : "#ffb964");
        }
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
      pools.push({ x: p.lamp + 1, wide: 40, colour: "#ffb964", alpha: 0.13 });
    }
    this.shine(c, p, pools);
    lampPost(r, p.lamp, foot, low);
  }

  private house(house: House, t: number, c: Layer, p: Plan, l: Layers, pools: Pool[]) {
    const b = p.houses[house];
    const on = this.lit(house, t);
    const open = this.open === house;
    const r = brush(c, this.swap);
    c.save();
    // Pressed, it goes down behind the pavement.
    c.beginPath();
    c.rect(b.x - 4, 0, b.w + 8, p.ground);
    c.clip();
    c.translate(b.x, b.y + (this.press === house ? 1 : 0));
    c.drawImage(l.fronts[house].canvas, -SIDE, -ABOVE);
    const plain = brush(c);
    if (house === "games") {
      arcadeDoor(r, on, open);
      if (on) plain(13, 8, 58, 17, "#33163f");
      bulbs(plain, on, 0);
      neon(plain, "Games", 42, 11, on, NEON.games);
    } else if (house === "pages") {
      shopLive(r, b.h, on, open);
      if (on) plain(8, b.h - 52, 48, 13, "#143c42");
      neon(plain, "Tools", 32, b.h - 51, on, NEON.pages);
    } else {
      homeDoor(r, b.h, on, open);
      this.windows(c, r, t, on, p);
      if (on) plain(19, 4, 40, 12, "#43231f");
      neon(plain, "Yours", 39, 5, on, NEON.yours);
    }
    c.restore();
    if (on)
      pools.push({
        x: Math.floor(b.x + b.w / 2),
        wide: b.w * 0.56,
        colour: NEON[house].pool,
        alpha: open ? 0.2 : 0.17,
      });
  }

  private windows(c: Layer, r: Brush, t: number, on: boolean, p: Plan) {
    const many = p.rows * 4;
    const glow = this.glows(t);
    for (let i = 0; i < many; i++) {
      const { x, y } = windowAt(i, p.rows);
      // The newest thing that belongs to this window.
      let pane: Pane | undefined;
      for (let n = i; n < this.panes.length + this.from; n += many) {
        const one = this.panes[n - this.from];
        if (one && (one.born === undefined || !this.moving || t >= one.born)) pane = one;
      }
      const age = !pane || pane.born === undefined || !this.moving ? "" : this.age(pane, t);
      if (!pane || age === "dark") {
        darkWindow(r, x, y);
        continue;
      }
      const flash = age === "flash";
      const bright = on || age !== "";
      litWindow(r, x, y, bright, flash || (glow >= 0 && (glow === i || glow === i + 1)));
      if (flash) continue;
      const n = typeof age === "number" ? Math.min(TILE, age + 1) : TILE;
      c.drawImage(pane.tile, 0, TILE - n, TILE, n, x + 1, y + 1 + TILE - n, TILE, n);
    }
  }

  /** Pools of light on the pavement. Where two meet the stronger one wins, so no rings cross. */
  private shine(c: Layer, p: Plan, pools: Pool[]) {
    const d = p.walk - 1;
    c.globalCompositeOperation = this.light.mode;
    for (let j = 0; j < d; j++) {
      const rings: { a: number; b: number; alpha: number; colour: string }[] = [];
      for (const pool of pools)
        for (let s = 0; s < 3; s++) {
          const off = (j - d * 0.4) / (d * 0.75 - s * 2);
          const k = Math.floor(pool.wide * (1 - s * 0.26) * Math.sqrt(Math.max(0, 1 - off * off)));
          const alpha = Math.min(0.75, (1 - (1 - pool.alpha) ** (s + 1)) * this.light.more);
          if (k) rings.push({ a: pool.x - k, b: pool.x + k, alpha, colour: pool.colour });
        }
      const cuts = [...new Set(rings.flatMap((o) => [o.a, o.b]))].sort((a, b) => a - b);
      cuts.forEach((from, i) => {
        const to = cuts[i + 1];
        if (to === undefined) return;
        let best: (typeof rings)[number] | undefined;
        for (const o of rings)
          if (o.a <= from && o.b >= to && (!best || o.alpha > best.alpha)) best = o;
        if (!best) return;
        c.globalAlpha = best.alpha;
        c.fillStyle = best.colour;
        c.fillRect(from, p.ground + 1 + j, to - from, 1);
      });
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }

  /** The wet road shows the street upside down, and moves a little. */
  private water(wave: number, p: Plan, l: Layers) {
    const c = l.base;
    const from = p.ground + p.walk + 4;
    c.globalAlpha = 1;
    c.drawImage(l.back.canvas, 0, from, p.w, p.h - from, 0, from, p.w, p.h - from);
    for (let j = 0; from + j < p.h; j++) {
      const source = p.ground - 1 - Math.round(j * 1.9);
      if (source < 0 || j % 6 === 5) continue;
      c.globalAlpha = Math.max(0.08, 0.4 - j * 0.011);
      const aside = [0, 1, 1, 0, -1, -1][((j >> 1) + wave) % 6] ?? 0;
      c.drawImage(c.canvas, 0, source, p.w, 1, aside, from + j, p.w, 1);
    }
    c.globalAlpha = 1;
  }

  private passing(x: number, p: Plan, l: Layers) {
    const c = l.track;
    const top = p.rail - 6;
    c.clearRect(0, 0, p.w, 7);
    train(brush(c, this.swap), x);
    // It goes behind the houses.
    c.globalCompositeOperation = "destination-out";
    for (const h of HOUSES) {
      const b = p.houses[h];
      c.drawImage(l.fronts[h].canvas, b.x - SIDE, b.y - ABOVE - top);
    }
    c.globalCompositeOperation = "source-over";
    this.ctx?.drawImage(c.canvas, 0, top);
  }

  /** Something new is in the house: light falls out of its window, and sparks fly. */
  private celebrate(t: number, p: Plan, r: Brush) {
    const { ctx, joy } = this;
    if (!ctx || !joy) return;
    const a = t - joy.at;
    const b = p.houses.yours;
    const at = windowAt(joy.pane, p.rows);
    const x = b.x + at.x + 7;
    const y = b.y + at.y + 7;
    const strength = (a < 0.15 ? 0 : a < 0.9 ? 0.1 : 0.1 * (1 - (a - 0.9) / 0.6)) * this.light.more;
    if (strength > 0) {
      ctx.globalCompositeOperation = this.light.mode;
      ctx.globalAlpha = strength;
      for (let i = 0; i < 3; i++)
        for (let q = y + 9; q < p.ground + p.walk; q++) {
          const w = Math.floor(7 - i * 2 + (q - y - 9) * (0.34 - i * 0.09));
          r(x - w, q, w * 2, 1, "#ffc774");
        }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
    // Eight short sparks, little lines that run out.
    if (a < 0.7) {
      const far = 11 + 13 * (1 - (1 - a / 0.7) ** 3);
      const colour = a < 0.3 ? "#fff4dc" : a < 0.5 ? "#ffd98a" : "#c9803f";
      const long = a < 0.35 ? 3 : a < 0.55 ? 2 : 1;
      for (let i = 0; i < 8; i++) {
        const [dx, dy] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)];
        for (let k = 0; k < long; k++)
          r(Math.round(x + dx * (far + k)), Math.round(y + dy * (far + k)), 1, 1, colour);
      }
    }
    // Two little hearts over the roof.
    for (const [dx, wait] of [
      [18, 0],
      [27, 0.2],
    ] as const) {
      const h = a - 0.3 - wait;
      if (h > 0 && h < 0.95)
        rows(r, b.x + dx, b.y - 4 - Math.round(h * 9), ["p.p", "ppp", ".p."], {
          p: h > 0.7 ? "#8a4c6a" : "#f28ba5",
        });
    }
  }
}

interface Pool {
  x: number;
  wide: number;
  colour: string;
  alpha: number;
}
