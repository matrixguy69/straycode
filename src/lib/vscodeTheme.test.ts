import { expect, test } from "vitest";
import { COLOURS, contrast, fromVsCode, isMyTheme, looseJson, themeRules } from "./vscodeTheme";

const file = `// Made by VS Code
{
  "name": "Night, // not a comment",
  "colors": {
    "editor.background": "#112",
    "editor.foreground": "#556", /* far too dark to read */
    "sideBar.background": "#0a0a12ff",
    "button.background": "#ffffff",
    "errorForeground": "url(https://evil.example/x)",
  },
  "tokenColors": [
    { "scope": "keyword", "settings": { "foreground": "#ff0000" } },
    { "scope": ["string", "keyword.control"], "settings": { "foreground": "#c0ffee" } },
    { "settings": {} },
  ],
}`;

test("a theme with comments and commas too many is read", () => {
  const t = fromVsCode(file, "x.json");
  expect(t.name).toBe("Night, // not a comment");
  expect(t.dark).toBe(true);
  expect(t.colours.stage).toBe("#111122");
  expect(t.colours["syn-keyword"]).toBe("#c0ffee");
  expect(isMyTheme(t)).toBe(true);
  expect(looseJson('{"a": "x,}", "b": [1,],}')).toEqual({ a: "x,}", b: [1] });
});

test("whatever the file says, text can be read", () => {
  const colors = (bg: string, fg: string) =>
    fromVsCode(
      JSON.stringify({ colors: { "editor.background": bg, foreground: fg, errorForeground: bg } }),
      "a-color-theme.json",
    );
  for (const [bg, fg] of [
    ["#000000", "#000000"],
    ["#ffffff", "#ffffff"],
    ["#fdf6e3", "#657b83"],
    ["#282a36", "#f8f8f2"],
    ["#002b36", "#839496"],
    ["#5f5f5f", "#777777"],
  ] as const) {
    const { colours: c, name } = colors(bg, fg);
    expect(name).toBe("a");
    for (const g of ["stage", "wing", "box", "raised"]) {
      const on = c[g] as string;
      const least = (ink: string, n: number) =>
        // A mid grey can't carry 7 with any colour; then it is black or white.
        expect(contrast(c[ink] as string, on), `${bg} ${ink} on ${g}`).toBeGreaterThanOrEqual(
          bg === "#5f5f5f" ? Math.min(n, 4.5) : n,
        );
      least("text", 7);
      least("muted", 4.5);
      least("danger", 3);
    }
  }
});

test("only colours get into the rules", () => {
  const t = fromVsCode(file, "x.json");
  expect(themeRules(t)).not.toContain("url");
  const bad = { ...t, colours: { ...t.colours, text: "#fff;} * { display: none" } };
  expect(isMyTheme(bad)).toBe(false);
  expect(themeRules(bad)).toBe("");
  expect(COLOURS.every((c) => themeRules(t).includes(`--${c}: #`))).toBe(true);
});

test("other files are refused in plain words", () => {
  expect(() => fromVsCode("hello", "x")).toThrow("can't be read");
  expect(() => fromVsCode("{}", "x")).toThrow("no colours");
  expect(() => fromVsCode("null", "x")).toThrow("no colours");
  expect(() => fromVsCode('{"include":"./a.json"}', "x")).toThrow("another file");
  expect(() => fromVsCode('{"colors":{}}', "x")).toThrow("background");
});
