import assert from "node:assert/strict";
import { test } from "node:test";
import { clean, markdown } from "./clean.js";

const at = (rest) => `https://example.com/${rest}`;

test("tracking parts go, the rest stays as it was", () => {
  assert.equal(clean(at("a?utm_source=x&q=a%20b&fbclid=1#top")), at("a?q=a%20b#top"));
  assert.equal(clean(at("a?utm_medium=y")), at("a"));
  assert.equal(clean(at("a?id=7")), at("a?id=7"));
});

test("a Markdown link survives brackets", () => {
  assert.equal(markdown(" The [best]\npage ", at("a_(b)")), `[The \\[best\\] page](${at("a_%28b%29")})`);
});
