import { expect, test } from "vitest";
import { readClip } from "./friend";

test("only a film in the agreed form is taken from a page", () => {
  const data = new ArrayBuffer(8);
  expect(readClip({ straycode: "clip", data, type: "video/webm;codecs=vp9" })).toEqual({
    data,
    type: "video/webm",
  });
  expect(readClip({ straycode: "clip", error: "none" })).toBe("none");
  expect(readClip({ straycode: "clip", error: "busy" })).toBe("failed");
  for (const bad of [
    null,
    "clip",
    { straycode: "pointed" },
    { straycode: "clip", data, type: "text/html" },
    { straycode: "clip", data, type: "video/webm\nx: y" },
    { straycode: "clip", data: "AAAA", type: "video/webm" },
    { straycode: "clip" },
  ])
    expect(readClip(bad)).toBeNull();
});
