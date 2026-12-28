import type { Plan } from "./streetPlan";

export const WEATHER = ["clear", "rain", "snow"] as const;
export type Weather = (typeof WEATHER)[number];

export interface Drop {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The same numbers every time, so it falls the same after each start. */
function numbers(n: number) {
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}

/**
 * What is in the air at the moment t, in pixels of the drawing. Everything
 * follows from the time alone, so it can stop and go on without keeping anything.
 */
export function falling(kind: Weather, w: number, h: number, t: number): Drop[] {
  if (kind === "clear") return [];
  const next = numbers(kind === "rain" ? 311 : 733);
  const rain = kind === "rain";
  const many = Math.min(rain ? 170 : 130, Math.round((w * h) / (rain ? 260 : 340)));
  return Array.from({ length: many }, () => {
    const [x, y, a, b] = [next(), next(), next(), next()];
    if (rain) {
      const long = a > 0.6 ? 4 : 3;
      const at = y * h + t * (95 + a * 45);
      const down = Math.floor(at % (h + long)) - long;
      // The wind takes it a little to the left.
      const aside = Math.floor((((x * w - down * 0.2) % w) + w) % w);
      return { x: aside, y: down, w: 1, h: long };
    }
    const size = a > 0.8 ? 2 : 1;
    const down = Math.floor((y * h + t * (7 + a * 9)) % (h + size)) - size;
    const sway = Math.sin(t * (0.5 + b * 0.6) + b * 40) * 3;
    return { x: Math.floor((((x * w + sway) % w) + w) % w), y: down, w: size, h: size };
  });
}

/** Down to the road. The message box stands before it. */
export function drawWeather(
  c: CanvasRenderingContext2D,
  kind: Weather,
  p: Plan,
  t: number,
  day: boolean,
) {
  c.fillStyle = kind === "snow" ? "#ffffff" : day ? "#4f6596" : "#a9bbfc";
  c.globalAlpha = kind === "snow" ? 0.85 : 0.42;
  for (const d of falling(kind, p.w, p.ground + p.walk, t)) c.fillRect(d.x, d.y, d.w, d.h);
  c.globalAlpha = 1;
}
