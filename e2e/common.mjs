// What the suites of the beginner's app have in common. Not a suite.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { call, sleep } from "./scripted.mjs";

const examples = fileURLToPath(new URL("../crates/core/base/examples", import.meta.url));

/** The two files a model writes for a small game, as the base's own example has them. */
export function example(kind) {
  const read = (part) => fs.readFileSync(path.join(examples, `${kind}.${part}.js`), "utf8");
  return { knobs: read("knobs"), game: read("game") };
}

/** A scripted model's two writes for a new small game. */
export const writes = (kind) => {
  const { knobs, game } = example(kind);
  return [
    call("write_file", { path: "knobs.js", content: knobs }),
    call("write_file", { path: "game.js", content: game }),
  ];
};

export async function until(is, what, tries = 100) {
  for (let i = 0; i < tries; i++) {
    if (await is()) return;
    await sleep(100);
  }
  assert.fail(what);
}

/** Asks the app's core directly, as the window would. */
export const invoke = (page, command, args) =>
  page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);

/** The settings as they are saved, not as they are shown. */
export const saved = async (page) => JSON.parse((await invoke(page, "startup")).settings ?? "{}");

/** Every file below a folder. */
export function* files(folder) {
  for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
    const at = path.join(folder, e.name);
    if (e.isDirectory()) yield* files(at);
    else yield at;
  }
}

/** The files that hold this text, in either way Windows writes it. */
export function holding(folder, text, skip = () => false) {
  const found = [];
  for (const f of files(folder)) {
    if (skip(f)) continue;
    let bytes;
    try {
      bytes = fs.readFileSync(f);
    } catch {
      continue; // Held by the web view. Looked at again after the app has closed.
    }
    if (bytes.includes(text) || bytes.includes(Buffer.from(text, "utf16le"))) found.push(f);
  }
  return found;
}

/** Tab until the control with such a name has the keyboard. */
export async function tabTo(page, name, key = "Tab") {
  for (let i = 0; i < 40; i++) {
    const has = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? el.getAttribute("aria-label") || el.textContent.trim() : "";
    });
    if (name.test(has)) return;
    await page.keyboard.press(key);
  }
  assert.fail(`the keyboard never got to ${name}`);
}
