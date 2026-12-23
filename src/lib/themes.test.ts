import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync("src/styles.css", "utf8");

/** Every theme and its colours, as written in styles.css. */
function themes(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const m of css.matchAll(/\[data-theme="([a-z]+)"\] \{([^}]*)\}/g)) {
    const name = m[1] ?? "";
    out[name] = Object.fromEntries(
      [...(m[2] ?? "").matchAll(/(--[a-z-]+): (#[0-9a-f]{6});/g)].map((t) => [t[1], t[2]]),
    );
  }
  return out;
}

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

test("there are many themes", () => {
  expect(Object.keys(themes()).length).toBeGreaterThanOrEqual(10);
});

test("text is readable on every surface of every theme", () => {
  const problems: string[] = [];
  for (const [name, t] of Object.entries(themes())) {
    for (const ground of ["--stage", "--wing", "--box", "--raised"]) {
      const g = t[ground];
      if (!g) continue;
      const need: [string, number][] = [
        ["--text", 7],
        ["--muted", 4.5],
        ["--added", 3],
        ["--removed", 3],
        ["--warn", 3],
        ["--danger", 3],
        ["--track", 3],
      ];
      for (const [ink, least] of need) {
        const i = t[ink];
        if (i && contrast(i, g) < least)
          problems.push(`${name}: ${ink} on ${ground} is ${contrast(i, g).toFixed(2)}`);
      }
    }
  }
  expect(problems).toEqual([]);
});
