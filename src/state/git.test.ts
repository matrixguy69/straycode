import { expect, test } from "vitest";
import { firstChoice } from "./git";

const files = [
  { path: "a.ts", does: "edit" as const, secret: false },
  { path: "b.ts", does: "create" as const, secret: false },
  { path: ".env", does: "create" as const, secret: true },
];

test("offers the files of the task, or all, but never a file with passwords", () => {
  expect(firstChoice(files, ["a.ts", ".env", "gone.ts"])).toEqual({
    paths: ["a.ts"],
    fromTask: true,
  });
  expect(firstChoice(files, [".env"])).toEqual({ paths: ["a.ts", "b.ts"], fromTask: false });
  expect(firstChoice([], ["a.ts"]).paths).toEqual([]);
});
