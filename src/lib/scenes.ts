export const SCENES = ["street", "stars", "aurora", "rain", "embers", "fireflies"] as const;
export type SceneKind = (typeof SCENES)[number];

type Paint = (ctx: CanvasRenderingContext2D, w: number, h: number, time: number) => void;

export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The same numbers every time, so a scene looks the same after each start. */
function numbers(seed: number) {
  let n = seed;
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}
const wrap = (n: number) => n - Math.floor(n);

/**
 * Draws one moment of a scene. Everything follows from the time alone, so it
 * can stop and go on without keeping anything. Small squares, like the pet.
 * w and h count the pixels of the drawing; how large they are shown is up to
 * the caller. On `clear` stand words: no stars there.
 */
export function painter(
  kind: SceneKind,
  colour: (name: string) => string,
  clear: () => Area | null = () => null,
): Paint {
  const next = numbers(kind.length * 7919);
  const many = (n: number) =>
    Array.from({ length: n }, () => ({ x: next(), y: next(), a: next(), b: next() }));
  const text = colour("--text");
  const warm = colour("--warn");
  const track = colour("--track");
  switch (kind) {
    case "street":
      return street(colour, clear);
    case "stars": {
      const all = many(110);
      return (ctx, w, h, t) => {
        for (const s of all) {
          ctx.fillStyle = s.b > 0.93 ? warm : s.b > 0.85 ? track : text;
          ctx.globalAlpha = 0.1 + 0.34 * (0.5 + 0.5 * Math.sin(t * (0.4 + s.a) + s.b * 40));
          const size = s.a > 0.9 ? 3 : s.a > 0.5 ? 2 : 1;
          ctx.fillRect(Math.round(s.x * w), Math.round(wrap(s.y + t * 0.0012) * h), size, size);
        }
        // Now and then one falls.
        const p = wrap(t / 11);
        if (p < 0.07) {
          const n = Math.floor(t / 11);
          const x = wrap(n * 0.37 + 0.2) * w;
          const y = wrap(n * 0.23) * h * 0.5;
          ctx.fillStyle = text;
          for (let i = 0; i < 12; i++) {
            ctx.globalAlpha = Math.max(0, 0.6 - i * 0.05) * (1 - p / 0.07);
            const d = (p / 0.07) * 260 - i * 7;
            if (d > 0) ctx.fillRect(Math.round(x + d), Math.round(y + d * 0.45), 2, 2);
          }
        }
      };
    }
    case "rain": {
      const all = many(90);
      return (ctx, w, h, t) => {
        ctx.fillStyle = track;
        for (const s of all) {
          const y = wrap(s.y + t * (0.35 + s.a * 0.4)) * (h + 40) - 20;
          ctx.globalAlpha = 0.08 + s.a * 0.16;
          ctx.fillRect(Math.round(s.x * w), Math.round(y), 1, 8 + Math.round(s.a * 10));
          // Where it lands it splashes.
          if (y > h - 14) {
            ctx.fillRect(Math.round(s.x * w) - 3, h - 3, 2, 1);
            ctx.fillRect(Math.round(s.x * w) + 3, h - 4, 2, 1);
          }
        }
      };
    }
    case "embers": {
      const all = many(55);
      const hot = colour("--removed");
      return (ctx, w, h, t) => {
        for (const s of all) {
          const up = wrap(s.y + t * (0.02 + s.a * 0.045));
          ctx.fillStyle = s.b > 0.5 ? warm : hot;
          ctx.globalAlpha = (1 - up) * (0.25 + 0.35 * Math.abs(Math.sin(t * 2 + s.b * 30)));
          const size = s.a > 0.6 ? 3 : 2;
          const x = s.x * w + Math.sin(t * 0.7 + s.b * 20) * 22;
          ctx.fillRect(Math.round(x), Math.round((1 - up) * h), size, size);
        }
      };
    }
    case "fireflies": {
      const all = many(26);
      const glow = colour("--added");
      return (ctx, w, h, t) => {
        for (const s of all) {
          const x = (s.x + 0.06 * Math.sin(t * 0.21 + s.a * 30)) * w;
          const y = (s.y + 0.08 * Math.sin(t * 0.17 + s.b * 30)) * h;
          const light = Math.max(0, Math.sin(t * (0.5 + s.a * 0.6) + s.b * 50));
          ctx.fillStyle = s.a > 0.5 ? warm : glow;
          ctx.globalAlpha = light * 0.14;
          ctx.fillRect(Math.round(x) - 4, Math.round(y) - 4, 11, 11);
          ctx.globalAlpha = light * 0.7;
          ctx.fillRect(Math.round(x), Math.round(y), 3, 3);
        }
      };
    }
    case "aurora": {
      const inks = [track, colour("--added"), colour("--syn-keyword"), track];
      return (ctx, w, h, t) => {
        inks.forEach((ink, i) => {
          const x = w * (0.5 + 0.42 * Math.sin(t * 0.05 * (i + 1) + i * 2.1));
          const y = h * (0.12 + 0.16 * Math.sin(t * 0.07 + i * 1.7));
          const r = w * (0.34 + 0.08 * Math.sin(t * 0.09 + i));
          const light = ctx.createRadialGradient(x, y, 0, x, y, r);
          light.addColorStop(0, ink);
          light.addColorStop(1, "transparent");
          ctx.globalAlpha = 0.17;
          ctx.fillStyle = light;
          ctx.fillRect(0, 0, w, h);
        });
      };
    }
  }
}

/** Height of the street, in points of the screen. */
export const STREET = 300;

/** How large one pixel of a scene is asked for, in points, when it is w points wide. */
export const grain = (kind: SceneKind, w: number) =>
  kind === "street" ? Math.max(4, Math.round(w / 230)) : 1;

/**
 * Houses at night with a moon, or a morning in light themes. The houses are
 * drawn once for a size and then only copied; what moves are a few stars and
 * the light in one window or another.
 */
function street(colour: (name: string) => string, clear: () => Area | null): Paint {
  const [sky, far, near, ridge] = ["--sky", "--far", "--near", "--ridge"].map(colour) as [
    string,
    string,
    string,
    string,
  ];
  const lamp = colour("--lamp");
  const text = colour("--text");
  const track = colour("--track");
  const night = colour("--night") !== "0";
  let still: OffscreenCanvas | null = null;
  let stars: { x: number; y: number; c: string; a: number }[] = [];
  let panes: { x: number; y: number; a: number }[] = [];
  let key = "";
  const build = (cols: number, rows: number, words: Area | null) => {
    const next = numbers(4711);
    const int = (n: number) => Math.floor(next() * n);
    const page = new OffscreenCanvas(cols, rows);
    const ctx = page.getContext("2d");
    if (!ctx) return page;
    const dot = (x: number, y: number, a: number, b: number, c: string) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, a, b);
    };
    dot(0, 0, cols, rows, sky);
    stars = [];
    panes = [];
    if (night) {
      for (let i = 0; i < cols * 0.42; i++) {
        const x = int(cols);
        const y = int(rows * 0.66);
        const c = [track, track, text][i % 3] ?? text;
        const a = next();
        if (words && x >= words.left && x < words.right && y >= words.top && y < words.bottom)
          continue;
        if (i % 4 === 0) stars.push({ x, y, c, a });
        else {
          ctx.globalAlpha = 0.25 + a * 0.4;
          dot(x, y, 1, 1, c);
        }
      }
      ctx.globalAlpha = 1;
    }
    // The moon, or the sun behind the houses.
    const mx = Math.round(cols * 0.88);
    const round = [5, 7, 9, 11, 11, 11, 11, 9, 7, 5];
    const disc = night ? "#efe6cb" : lamp;
    for (const [y, a] of round.entries()) dot(mx - Math.floor(a / 2), 4 + y, a, 1, disc);
    if (night) {
      dot(mx - 3, 7, 3, 2, "#d8cda9");
      dot(mx + 1, 10, 2, 2, "#d8cda9");
    }
    for (let x = 0; x < cols; ) {
      const a = 8 + int(9);
      const b = 10 + int(13);
      dot(x, rows - b, a, b, far);
      x += a;
    }
    for (let x = -3; x < cols; ) {
      const a = 10 + int(12);
      const b = 5 + int(12);
      const y = rows - b;
      dot(x, y, a, b, near);
      dot(x, y, a, 1, ridge);
      if (next() > 0.55) dot(x + 2, y - 3, 2, 3, near);
      for (let py = y + 2; py < rows - 1; py += 3) {
        for (let px = x + 2; px < x + a - 1; px += 3) {
          if (next() < 0.64) continue;
          if (next() < 0.16) panes.push({ x: px, y: py, a: next() });
          else {
            ctx.globalAlpha = night ? 0.45 + next() * 0.5 : 0.5;
            dot(px, py, 1, 1, lamp);
            ctx.globalAlpha = 1;
          }
        }
      }
      x += a;
    }
    return page;
  };
  return (ctx, w, h, t) => {
    const words = clear();
    const now = [w, h, words?.left, words?.top, words?.right, words?.bottom].join();
    if (!still || key !== now) still = build(w, h, words);
    key = now;
    ctx.globalAlpha = 1;
    ctx.drawImage(still, 0, 0);
    for (const s of stars) {
      ctx.fillStyle = s.c;
      ctx.globalAlpha = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * (0.5 + s.a) + s.a * 40));
      ctx.fillRect(s.x, s.y, 1, 1);
    }
    ctx.fillStyle = lamp;
    for (const p of panes) {
      // Somebody comes home, somebody goes to bed.
      if (Math.sin(t * 0.07 + p.a * 60) < -0.2) continue;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(p.x, p.y, 1, 1);
    }
    ctx.globalAlpha = 1;
  };
}
