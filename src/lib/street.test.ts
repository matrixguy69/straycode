import { afterEach, expect, test } from "vitest";
import { signFor } from "./streetArt";
import { DAYLIGHT } from "./streetDay";
import {
  freshOf,
  HOUSES,
  PANEL,
  placePanel,
  planStreet,
  readSeen,
  windowAt,
  writeSeen,
} from "./streetPlan";
import { busiest, shrink } from "./streetTile";

test("the street fits every window at every scale of Windows, in whole pixels", () => {
  for (const ratio of [1, 1.25, 1.5, 1.75, 2, 2.5])
    for (const [w, h] of [
      [720, 436],
      [900, 556],
      [1024, 600],
      [1280, 756],
      [1366, 700],
      [1600, 956],
      [1920, 1036],
      [2560, 1396],
      [3440, 1396],
    ] as const) {
      const p = planStreet(w, h, ratio);
      const at = `${w} x ${h} at ${ratio}`;
      expect(p, at).not.toBeNull();
      if (!p) continue;
      expect(p.unit * ratio, at).toBeCloseTo(Math.round(p.unit * ratio), 6);
      expect(p.w * p.unit, at).toBeGreaterThanOrEqual(w - 0.01);
      const { games, pages, yours } = p.houses;
      expect(games.x, at).toBeGreaterThanOrEqual(0);
      expect(pages.x, at).toBeGreaterThan(games.x + games.w);
      expect(yours.x, at).toBeGreaterThan(pages.x + pages.w);
      expect((yours.x + yours.w) * p.unit, at).toBeLessThanOrEqual(w);
      for (const house of HOUSES) {
        expect(p.houses[house].y, at).toBeGreaterThanOrEqual(0);
        const panel = placePanel(p, house, w, h);
        expect(panel.left, at).toBeGreaterThanOrEqual(12);
        expect(panel.left + PANEL, at).toBeLessThanOrEqual(w - 12);
        expect(panel.maxHeight, at).toBeGreaterThan(200);
      }
      // The message box stands on the road, not in front of the doors.
      expect(p.box.y, at).toBeGreaterThan(p.ground + p.walk);
    }
});

test("where a street has no room there is none", () => {
  expect(planStreet(560, 400, 1)).toBeNull();
  expect(planStreet(900, 300, 1)).toBeNull();
});

test("every thing has a window of its own, until all are taken", () => {
  for (const rows of [2, 3, 4]) {
    const all = Array.from({ length: rows * 4 }, (_, i) => windowAt(i, rows));
    expect(new Set(all.map((a) => `${a.x},${a.y}`)).size).toBe(rows * 4);
    expect(Math.min(...all.map((a) => a.y))).toBeGreaterThanOrEqual(24);
    expect(windowAt(rows * 4, rows)).toEqual(windowAt(0, rows));
  }
});

test("only what is new since the last visit is celebrated", () => {
  // Made before there was a street.
  expect(freshOf(null, ["2/index.html"])).toEqual([]);
  expect(freshOf([], ["2/index.html"])).toEqual(["2/index.html"]);
  expect(freshOf(["2/index.html"], ["2/index.html", "3"])).toEqual(["3"]);
  // It was already there, only without a picture. A second page is new.
  expect(freshOf(["3"], ["3/index.html"])).toEqual([]);
  expect(freshOf(["3"], ["3/index.html", "3/more.html"])).toEqual(["3/more.html"]);
});

afterEach(() => localStorage.clear());
test("what was seen is kept, and rubbish in its place does no harm", () => {
  expect(readSeen()).toBeNull();
  writeSeen(["1", "2/a"]);
  expect(readSeen()).toEqual(["1", "2/a"]);
  localStorage.setItem("straycode.street.seen", "{");
  expect(readSeen()).toBeNull();
  localStorage.setItem("straycode.street.seen", '["1", 5]');
  expect(readSeen()).toEqual(["1"]);
});

/** A picture of one colour with a square of another in it. */
function picture(wide: number, high: number, x: number, y: number, side: number) {
  const data = new Uint8ClampedArray(wide * high * 4);
  for (let j = 0; j < high; j++)
    for (let i = 0; i < wide; i++) {
      const inside = i >= x && i < x + side && j >= y && j < y + side;
      data.set(inside ? [240, 160, 80, 255] : [250, 250, 250, 255], (j * wide + i) * 4);
    }
  return { data, wide, high };
}
test("a window shows the part of a picture where something is", () => {
  const p = picture(160, 120, 120, 80, 32);
  const from = busiest(p, 96);
  expect(from.x).toBeGreaterThanOrEqual(56);
  expect(from.y).toBeGreaterThanOrEqual(16);
  const tile = shrink(p, from.x, from.y);
  expect(tile).toHaveLength(144);
  expect(tile.filter((c) => c === "#f0a050")).toHaveLength(16);
  expect(tile[0]).toBe("#fafafa");
});
test("a dark picture gets light behind it", () => {
  const p = { data: new Uint8ClampedArray(96 * 96 * 4).fill(28), wide: 96, high: 96 };
  expect(Number.parseInt(shrink(p)[0]?.slice(1, 3) ?? "0", 16)).toBeGreaterThan(60);
});

test("what has only a name gets a fitting sign", () => {
  expect(signFor("Snake in space")).toBe("snake");
  expect(signFor("My cat")).toBe("cat");
  expect(signFor("Education")).toBe("star");
  expect(signFor("Anna's birthday")).toBe("cake");
});

test("every colour of the evening is a real one", () => {
  expect(DAYLIGHT.size).toBeGreaterThan(100);
  for (const pair of DAYLIGHT) for (const colour of pair) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
});
