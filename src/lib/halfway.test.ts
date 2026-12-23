import { expect, test } from "vitest";
import { halfway } from "./halfway";

test.each([
  ["Plain words", "Plain words"],
  ["It is **bo", "It is **bo**"],
  ["It is **bold*", "It is **bold**"],
  ["It is **bold**", "It is **bold**"],
  ["It is **", "It is "],
  ["It is *", "It is "],
  ["Open `index.ht", "Open `index.ht`"],
  ["Open `", "Open "],
  ["Open `a.js` and **run `b", "Open `a.js` and **run `b`**"],
  ["**Open `", "**Open **"],
  ["`a ** b", "`a ** b`"],
  ["2 ** 3 is 8", "2 ** 3 is 8"],
  ["- **One", "- **One**"],
])("%j is shown as %j", (written, shown) => {
  expect(halfway(written)).toBe(shown);
});

test("only the last line is still open", () => {
  expect(halfway("a **b\nc `d")).toBe("a **b\nc `d`");
});

test("code in a fence stays as it is, and a fence is never seen half", () => {
  expect(halfway("```js\nconst a = `b")).toBe("```js\nconst a = `b");
  expect(halfway("```js\na ** b\n``")).toBe("```js\na ** b\n");
  expect(halfway("Look:\n``")).toBe("Look:\n");
  expect(halfway("Look:\n```js")).toBe("Look:\n```js");
  expect(halfway("```js\na\n```\nNow **b")).toBe("```js\na\n```\nNow **b**");
});

test("no piece of an answer ever shows a lone mark", () => {
  const all = "Made **a cat** in `cat.js`. Run `node cat.js`, **then `look`**.";
  for (let n = 0; n <= all.length; n++) {
    const left = halfway(all.slice(0, n))
      .replace(/\*\*[^*]+\*\*/g, (m) => m.slice(2, -2))
      .replace(/`[^`]+`/g, "");
    expect(left, all.slice(0, n)).not.toMatch(/[*`]/);
  }
});
