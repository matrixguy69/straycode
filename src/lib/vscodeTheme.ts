/**
 * Turns a VS Code colour theme into one for this app. Only colours are taken,
 * each one checked, so a theme file can never bring in anything else. Colours
 * that would be hard to read here are moved until they are readable.
 */

export interface MyTheme {
  name: string;
  dark: boolean;
  /** Our own colour names, without the dashes, each as #rrggbb. */
  colours: Record<string, string>;
}

/** Every colour a theme of this app has. */
export const COLOURS = [
  "stage",
  "wing",
  "raised",
  "hover",
  "box",
  "rule",
  "fill",
  "fill-hover",
  "edge",
  "text",
  "muted",
  "switch",
  "track",
  "added",
  "removed",
  "warn",
  "danger",
  "danger-fill",
  "on-danger",
  "syn-keyword",
  "syn-string",
  "syn-number",
  "syn-comment",
  "syn-function",
  "syn-type",
  "syn-property",
] as const;

const HEX = /^#[0-9a-f]{6}$/;

export const isMyTheme = (v: unknown): v is MyTheme => {
  const t = v as MyTheme | null;
  return (
    !!t &&
    typeof t === "object" &&
    typeof t.name === "string" &&
    t.name.length <= 80 &&
    typeof t.dark === "boolean" &&
    !!t.colours &&
    COLOURS.every((c) => typeof t.colours[c] === "string" && HEX.test(t.colours[c]))
  );
};

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hex = (c: number[]) =>
  `#${c
    .map((n) =>
      Math.round(Math.min(255, Math.max(0, n)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
/** `share` of b in a. */
const mix = (a: string, b: string, share: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return hex(x.map((n, i) => n + ((y[i] ?? 0) - n) * share));
};
const light = (c: string) => {
  const [r, g, b] = rgb(c).map((n) => {
    const v = n / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** Moves a colour towards black or white until it can be read on every ground. */
function readable(ink: string, grounds: string[], least: number, dark: boolean): string {
  const end = dark ? "#ffffff" : "#000000";
  for (let i = 0; i <= 20; i++) {
    const now = mix(ink, end, i / 20);
    if (grounds.every((g) => contrast(now, g) >= least)) return now;
  }
  return end;
}

/** JSON as VS Code writes it: with comments and a comma too many. */
export function looseJson(text: string): unknown {
  const bare = text
    .replace(/^\uFEFF/, "")
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, kept) => kept ?? "");
  return JSON.parse(bare.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, kept) => kept ?? ""));
}

const MOST = 2_000_000;

/** Reads a theme file. Throws words for the user when it isn't one. */
export function fromVsCode(written: string, file: string): MyTheme {
  if (written.length > MOST) throw new Error("This file is too big to be a colour theme.");
  let raw: Record<string, unknown>;
  try {
    raw = looseJson(written) as Record<string, unknown>;
  } catch {
    throw new Error("This file can't be read. A VS Code theme is a .json file with colours in it.");
  }
  const colours = raw?.colors as Record<string, unknown> | undefined;
  if (!colours || typeof colours !== "object" || Array.isArray(colours)) {
    throw new Error(
      raw?.include
        ? "This theme takes its colours from another file. Use the one that VS Code makes with Developer: Generate Color Theme From Current Settings."
        : "There are no colours in this file, so it is not a VS Code colour theme.",
    );
  }
  /** #rgb, #rgba and #rrggbbaa too. What is see-through is laid over the ground. */
  const clean = (v: unknown, ground?: string): string | undefined => {
    if (typeof v !== "string") return;
    let h = v.trim().toLowerCase();
    if (/^#[0-9a-f]{3,4}$/.test(h)) h = `#${[...h.slice(1)].map((c) => c + c).join("")}`;
    if (HEX.test(h)) return h;
    if (!/^#[0-9a-f]{8}$/.test(h)) return;
    const share = Number.parseInt(h.slice(7), 16) / 255;
    return ground ? mix(ground, h.slice(0, 7), share) : h.slice(0, 7);
  };
  const stage = clean(colours["editor.background"]);
  if (!stage) throw new Error("This theme does not say what its background is.");
  const dark = light(stage) < 0.2;
  const first = (names: string[], or: string) => {
    for (const n of names) {
      const c = clean(colours[n], stage);
      if (c) return c;
    }
    return or;
  };
  const ink = readable(
    first(["editor.foreground", "foreground"], dark ? "#ececec" : "#1a1a1a"),
    [stage],
    7,
    dark,
  );
  // The side is a shade of its own, but never a different world.
  const side = first(["sideBar.background"], mix(stage, "#000000", dark ? 0.25 : 0.03));
  const wing = contrast(side, stage) < 1.6 ? side : mix(stage, side, 0.3);
  const raised = mix(stage, ink, dark ? 0.06 : 0.07);
  const box = dark ? raised : stage;
  const grounds = [stage, wing, box, raised];
  const text = readable(ink, grounds, 7, dark);
  const on = (names: string[], or: string, least = 3) =>
    readable(first(names, or), grounds, least, dark);

  /** The colour of a kind of code: the most exact rule that names it. */
  const rules = Array.isArray(raw.tokenColors) ? raw.tokenColors : [];
  const code = (scopes: string[], or: string) => {
    for (const wanted of scopes) {
      let best: { exact: number; colour: string } | undefined;
      for (const rule of rules) {
        const colour = clean(rule?.settings?.foreground, stage);
        if (!colour) continue;
        const named: unknown[] = Array.isArray(rule.scope)
          ? rule.scope
          : String(rule.scope ?? "").split(",");
        for (const s of named) {
          const scope = String(s).trim();
          // Rules for "keyword" also count for "keyword.control".
          if (scope && (wanted === scope || wanted.startsWith(`${scope}.`))) {
            if (!best || scope.length >= best.exact) best = { exact: scope.length, colour };
          }
        }
      }
      if (best) return readable(best.colour, [stage, wing], 3, dark);
    }
    return readable(or, [stage, wing], 3, dark);
  };
  const track = on(
    ["textLink.foreground", "focusBorder", "button.background"],
    dark ? "#79aef5" : "#2366c4",
  );
  const danger = on(["errorForeground", "editorError.foreground"], dark ? "#f0817c" : "#b3261e");
  const name = String(raw.name ?? file.replace(/(-color-theme)?\.jsonc?$/i, "")).trim();
  return {
    name: name.slice(0, 80) || "My theme",
    dark,
    colours: {
      stage,
      wing,
      raised,
      hover: mix(stage, ink, 0.04),
      box,
      rule: mix(stage, ink, 0.1),
      fill: mix(stage, ink, 0.12),
      "fill-hover": mix(stage, ink, 0.17),
      edge: mix(stage, ink, 0.3),
      text,
      muted: readable(mix(stage, ink, 0.62), grounds, 4.5, dark),
      // White stands on it.
      switch: readable(first(["button.background"], track), ["#ffffff"], 3, false),
      track,
      added: on(
        ["gitDecoration.addedResourceForeground", "terminal.ansiGreen"],
        dark ? "#63c176" : "#1c7433",
      ),
      removed: on(
        ["gitDecoration.deletedResourceForeground", "terminal.ansiRed"],
        dark ? "#f0817c" : "#b3261e",
      ),
      warn: on(["editorWarning.foreground", "terminal.ansiYellow"], dark ? "#e0ab4a" : "#8a5a00"),
      danger,
      "danger-fill": danger,
      "on-danger":
        contrast("#ffffff", danger) > contrast("#1a1a1a", danger) ? "#ffffff" : "#1a1a1a",
      "syn-keyword": code(["keyword.control", "storage.type"], dark ? "#c9a9f5" : "#7a3e9d"),
      "syn-string": code(["string.quoted"], dark ? "#98cfa4" : "#1c7433"),
      "syn-number": code(["constant.numeric"], dark ? "#e8bd6a" : "#8a5a00"),
      "syn-comment": code(["comment.line"], mix(stage, ink, 0.5)),
      "syn-function": code(
        ["entity.name.function", "support.function"],
        dark ? "#86c1f7" : "#2366c4",
      ),
      "syn-type": code(
        ["entity.name.type.class", "support.type", "entity.name.class"],
        dark ? "#f2a7bb" : "#a3315c",
      ),
      "syn-property": code(
        ["variable.other.property", "support.type.property-name", "variable.other"],
        ink,
      ),
    },
  };
}

/** The theme as rules. Every value was checked to be a colour. */
export function themeRules(t: MyTheme): string {
  if (!isMyTheme(t)) return "";
  const c = t.colours;
  const own = COLOURS.filter((n) => n !== "track" && n !== "switch").map((n) => `--${n}: ${c[n]};`);
  own.push(
    `--added-tint: ${c.added}1f;`,
    `--removed-tint: ${c.removed}1f;`,
    `--selection: ${c.text}26;`,
    `--float: ${t.dark ? "0 12px 32px #00000073, 0 2px 6px #0000004d" : "0 12px 32px #0000001f, 0 2px 6px #00000014"};`,
    `--scrim: ${t.dark ? "#00000099" : "#00000059"};`,
    `color-scheme: ${t.dark ? "dark" : "light"};`,
  );
  // A colour the user chose stands above the theme's own.
  return `[data-theme="mine"] { ${own.join(" ")} }
[data-theme="mine"]:not([data-accent]), [data-theme="mine"][data-accent="theme"] { --track: ${c.track}; --switch: ${c.switch}; }`;
}
