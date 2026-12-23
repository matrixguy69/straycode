export const SCENES = ["stars", "aurora", "rain", "embers", "fireflies"] as const;
export type SceneKind = (typeof SCENES)[number];

type Paint = (ctx: CanvasRenderingContext2D, w: number, h: number, time: number) => void;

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
 */
export function painter(kind: SceneKind, colour: (name: string) => string): Paint {
  const next = numbers(kind.length * 7919);
  const many = (n: number) =>
    Array.from({ length: n }, () => ({ x: next(), y: next(), a: next(), b: next() }));
  const text = colour("--text");
  const warm = colour("--warn");
  const track = colour("--track");
  switch (kind) {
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
