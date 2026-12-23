import { expect, test } from "vitest";
import { canPreview, isPicture, pieces, plainLinks } from "./Preview";

test("a Markdown file is taken apart into headings, tables and text", () => {
  const all = pieces(
    "---\nstatus: x\n---\n# Title #\n\nHello\n\n| a | b |\n|---|:-:|\n| 1 | 2 |\n\n---\n```\n# no heading\n| a | b |\n```\n",
  );
  expect(all.map((p) => p.kind)).toEqual(["head", "text", "table", "rule", "text"]);
  expect(all[0]).toEqual({ kind: "head", level: 1, text: "Title", line: expect.any(Number) });
  expect(all[2]).toEqual({
    kind: "table",
    rows: [
      ["a", "b"],
      ["1", "2"],
    ],
  });
  expect(all[4]).toMatchObject({ text: expect.stringContaining("# no heading") });
});

test("nothing in a file can lead or load anything", () => {
  expect(plainLinks("see [docs](https://x.io) ![logo](http://evil/x.png) <!-- hid -->")).toBe(
    "see docs (https://x.io) [picture: logo] ",
  );
  expect(plainLinks("[here](#top)")).toBe("here");
});

test("only what can be shown is offered", () => {
  expect(["a.md", "x/B.MARKDOWN", "i.svg", "a.ts", "md"].map(canPreview)).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
  expect(isPicture("a/b.PNG") && !isPicture("a.svg")).toBe(true);
});
