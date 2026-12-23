import { expect, test } from "vitest";
import { coloured } from "./colours";

test("code is cut into coloured pieces, and nothing gets lost", async () => {
  const code = 'const cat = "tom"; // purr\nlet n = 1;\n\nfunction hi() {}';
  const lines = await coloured(code, { path: "a/cat.js" });
  expect(lines?.map((l) => l.map((p) => p.text).join("")).join("\n")).toBe(code);
  const kind = (text: string) => lines?.flat().find((p) => p.text === text)?.kind;
  expect(kind("const")).toContain("tok-keyword");
  expect(kind('"tom"')).toContain("tok-string");
  expect(kind("// purr")).toContain("tok-comment");
});

test("the word after the fence is enough, and an unknown one is left alone", async () => {
  expect((await coloured("x = 1", { name: "py" }))?.flat().length).toBeGreaterThan(1);
  expect((await coloured("x = 1", { name: "python" }))?.flat().length).toBeGreaterThan(1);
  expect(await coloured("x", { name: "nonsense" })).toBeNull();
  expect(await coloured("x", { path: "notes.unknown" })).toBeNull();
});
