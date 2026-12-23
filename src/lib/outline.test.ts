import { expect, test } from "vitest";
import { outline } from "./outline";

const names = (path: string, text: string) =>
  outline(path, text).map((n) => `${n.line} ${"-".repeat(n.depth)}${n.name}`);

test("names functions and types of many languages", () => {
  expect(
    names(
      "a.ts",
      "import x from 'x';\nexport async function load() {\n  const inner = 1;\n}\nexport const Page = () => {\n};\nconst n = 5;\nexport interface Row {}\nif (function_like) {}",
    ),
  ).toEqual(["2 load", "5 Page", "8 Row"]);
  expect(
    names("a.rs", "pub(crate) fn go<T>() {}\nimpl Drop for Server {\n    fn drop(&mut self) {}\n}"),
  ).toEqual(["1 go<T>", "2 Drop for Server", "3 -drop"]);
  expect(names("a.py", "class Cat:\n    def purr(self):\n        pass")).toEqual([
    "1 Cat",
    "2 -purr",
  ]);
});

test("headings of a text, but not those inside code", () => {
  expect(names("a.md", "# One\n```\n# not this\n```\n## **Two**")).toEqual(["1 One", "5 -Two"]);
});
