import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const dir = "src/components";
const sources = readdirSync(dir, { recursive: true })
  .map(String)
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => [f, readFileSync(`${dir}/${f}`, "utf8")] as const);
const css = readFileSync("src/styles.css", "utf8");

test("components use design tokens, not one-off values", () => {
  for (const [file, text] of sources) {
    expect(text.match(/#[0-9a-f]{3,8}\b(?=["'`;])/gi), `${file}: raw colour`).toBeNull();
    expect(text.match(/\b(text|rounded)-\[[^\]]*\]/g), `${file}: one-off size`).toBeNull();
  }
});

/** `share` of one colour over another. */
const blend = (over: string, under: string, share: number) =>
  `#${[1, 3, 5]
    .map((i) => {
      const [a, b] = [over, under].map((c) => Number.parseInt(c.slice(i, i + 2), 16)) as [
        number,
        number,
      ];
      return Math.round(a * share + b * (1 - share))
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;

/** WCAG contrast ratio between two hex colours. */
function contrast(a: string, b: string) {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

test.each(["dark", "light"])("text is readable in the %s theme", (theme) => {
  const block = css.split(`[data-theme="${theme}"] {`)[1]!.split("}")[0]!;
  const token = (name: string) => block.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))![1]!;
  const check = (text: string, behind: string, least = 4.5) =>
    expect(
      contrast(token(text), token(behind)),
      `${text} on ${behind} (${theme})`,
    ).toBeGreaterThanOrEqual(least);

  for (const behind of ["stage", "wing", "raised"]) {
    check("text", behind);
    check("muted", behind);
    // Under the mouse the ground takes on a little of the text's colour.
    const share = Number(css.match(/--wash: color-mix\(in srgb, var\(--text\) (\d+)%/)![1]) / 100;
    const under = blend(token("text"), token(behind), share);
    expect(contrast(token("text"), under), `text on a hovered ${behind}`).toBeGreaterThanOrEqual(
      4.5,
    );
    // It is seen: a row that only changes a little looks dead.
    expect(contrast(under, token(behind)), `hover on ${behind}`).toBeGreaterThanOrEqual(1.1);
  }
  for (const syntax of ["keyword", "string", "number", "comment", "function", "type", "property"]) {
    check(`syn-${syntax}`, "wing");
  }
  check("danger", "stage");
  check("danger", "raised");
  check("on-danger", "danger-fill");
  for (const behind of ["stage", "wing", "raised"]) {
    check("added", behind);
    check("removed", behind);
    check("warn", behind);
    // Shapes, not text, so the limit is 3:1.
    check("track", behind, 3);
  }
  // Code on a changed line. The last two digits say how strong the tint is.
  for (const kind of ["added", "removed"]) {
    const [, tint, alpha] = block.match(
      new RegExp(`--${kind}-tint: (#[0-9a-f]{6})([0-9a-f]{2});`),
    )!;
    const share = Number.parseInt(alpha!, 16) / 255;
    const mixed = [1, 3, 5].map((i) => {
      const [over, under] = [tint!, token("wing")].map((c) =>
        Number.parseInt(c.slice(i, i + 2), 16),
      ) as [number, number];
      return Math.round(over * share + under * (1 - share))
        .toString(16)
        .padStart(2, "0");
    });
    const behind = `#${mixed.join("")}`;
    for (const ink of ["text", "muted", kind]) {
      expect(contrast(token(ink), behind), `${ink} on ${kind} (${theme})`).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  }
});
