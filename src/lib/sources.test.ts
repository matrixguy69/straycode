import { expect, test } from "vitest";
import { sources } from "./sources";

test("finds titles and addresses in text and in JSON", () => {
  const text =
    "Detailed Results:\n\nTitle: Vite guide\nURL: https://www.vite.dev/guide\nContent: see https://vite.dev/config.\n\nTitle: No lock\nURL: http://plain.example\n";
  expect(sources(text)).toEqual([
    { title: "Vite guide", url: "https://www.vite.dev/guide", host: "vite.dev" },
    { title: "vite.dev", url: "https://vite.dev/config", host: "vite.dev" },
  ]);
  const json =
    '{"results":[{"title":"A, B","url":"https://a.example/x"},{"title":"C","url":"https://a.example/x"}]}';
  expect(sources(json).map((s) => s.url)).toEqual(["https://a.example/x"]);
  expect(sources("nothing here")).toEqual([]);
});
