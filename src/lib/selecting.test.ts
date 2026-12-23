import { expect, test } from "vitest";
import { selecting } from "./selecting";

test("knows whether text inside is selected", () => {
  document.body.innerHTML = "<article>Some words</article><p>Others</p>";
  const [chat, other] = [...document.body.children] as [HTMLElement, HTMLElement];
  const chosen = getSelection()!;
  expect(selecting(chat)).toBe(false);
  chosen.selectAllChildren(other);
  expect(selecting(chat)).toBe(false);
  chosen.selectAllChildren(chat);
  expect(selecting(chat)).toBe(true);
  chosen.collapse(chat.firstChild, 2);
  expect(selecting(chat)).toBe(false);
});
