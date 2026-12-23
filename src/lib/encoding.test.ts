import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// UTF-8 read as Windows-1252 and written back turns "✢" into "âœ¢" and "—" into
// "â€”". It happened once, to the spinner of the live line. Never again.
const GARBLED = /â€|âœ|Â·|â†|Ã[©¨¶¼]/;

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(tsx?|css)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

test("no source file holds garbled characters", () => {
  const bad = files("src").filter((f) => {
    if (f.endsWith("encoding.test.ts")) return false;
    return GARBLED.test(readFileSync(f, "utf8"));
  });
  expect(bad).toEqual([]);
});
