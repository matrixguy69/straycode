// What somebody saves in a game or tool is still there after the app was
// closed, although the page gets a new address each time. In the real app.
// Usage: node e2e/again.mjs [path to straycode.exe]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clear, launch } from "./driver.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-again-"));
const problems = [];

async function tracker(port) {
  const app = await launch({
    exe,
    work,
    data: path.join(work, "data"),
    port,
    problems,
    coder: false,
    env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11597" },
  });
  const { page } = app;
  await page.getByRole("button", { name: "Tools", exact: true }).first().click();
  await page.getByRole("option", { name: /^Habit tracker/ }).dblclick();
  const tool = page.frameLocator("main iframe");
  await tool.getByText("Drink water").first().waitFor({ timeout: 20_000 });
  const read = () =>
    tool
      .locator("body")
      .evaluate(() => ({ at: location.origin, habits: localStorage.getItem("habits") }));
  return { app, page, tool, read };
}

const first = await tracker(9491);
assert.equal((await first.read()).habits, null, "it starts empty");
await first.tool.locator("button").filter({ hasText: "Mon" }).first().click();
await first.page.waitForTimeout(2500);
const before = await first.read();
assert.ok(before.habits, "the tick is saved");
await first.page.getByRole("button", { name: "Close window" }).click();
await first.app.exited;

const second = await tracker(9492);
const after = await second.read();
second.app.child.kill();
await second.app.exited;
assert.equal(after.habits, before.habits, "the tick is still there");
assert.notEqual(after.at, before.at, "the address is a new one each time");
assert.deepEqual(problems, []);
clear(work);
console.log("What was saved is still there after a restart.");
process.exit(0);
