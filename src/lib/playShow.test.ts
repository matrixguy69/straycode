import { expect, test } from "vitest";
import { drawParty, drawShow, type Show, staged } from "./playShow";

/** Counts what is painted in each colour, inside the picture. */
function painter(w: number, h: number) {
  const seen = new Map<string, string>();
  let colour = "";
  let outside = 0;
  return {
    seen,
    outside: () => outside,
    ctx: {
      set fillStyle(c: string) {
        colour = c;
      },
      clearRect: () => seen.clear(),
      fillRect(x: number, y: number, a: number, b: number) {
        if (!Number.isInteger(x) || !Number.isInteger(y)) outside++;
        for (let i = x; i < Math.min(w, x + a); i++)
          for (let j = y; j < Math.min(h, y + b); j++) seen.set(`${i},${j}`, colour);
      },
    } as unknown as CanvasRenderingContext2D,
  };
}
const floor = (front: number, more: Partial<Show> = {}) => {
  const p = painter(160, 100);
  drawShow(p.ctx, {
    w: 160,
    h: 100,
    t: 1,
    front,
    walks: false,
    does: "builds",
    still: true,
    ...more,
  });
  expect(p.outside()).toBe(0);
  return [...p.seen.values()].filter((c) => c === "#10241b" || c === "#17301f").length;
};

test("no floor before anything is made, and all of it at the end", () => {
  expect(floor(0)).toBe(0);
  expect(floor(0.4)).toBeGreaterThan(1000);
  expect(floor(1)).toBeGreaterThan(floor(0.4));
});

test("the cat is at it from the first second, and never done by itself", () => {
  expect(staged(0)).toBe(0);
  expect(staged(3)).toBeGreaterThan(0.04);
  expect(staged(60)).toBeGreaterThan(staged(30));
  expect(staged(100_000)).toBeLessThan(0.95);
});

test("the party is over by itself", () => {
  const p = painter(120, 40);
  drawParty(p.ctx, 120, 40, 0.6, false);
  const wild = p.seen.size;
  drawParty(p.ctx, 120, 40, 5, false);
  expect(p.seen.size).toBeLessThan(wild);
});
