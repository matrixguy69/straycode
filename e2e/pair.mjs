// Two conversations side by side and the side panel on another edge, in the
// real Windows app. The model is scripted.
// Usage: node e2e/pair.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { flaws, launch, picture } from "./driver.mjs";
import { say, scripted } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-pair-"));
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);
const model = scripted(11510);
await model.on().catch(() => {
  console.error("Port 11510 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
});
const app = await launch({
  exe,
  work,
  data: path.join(work, "data"),
  port: 9381,
  problems,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11510" },
});
const { page } = app;
let failed = true;
try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const tasks = page.getByRole("navigation", { name: "Tasks" });
  const row = (name) => tasks.getByRole("button", { name: new RegExp(`^${name}`) });
  const left = page.getByRole("region", { name: "Left conversation" });
  const right = page.getByRole("region", { name: "Right conversation" });
  const message = { name: "Message the agent" };
  const inUse = () => page.locator("[data-in-use=true]").getAttribute("aria-label");

  step("two tasks to look at");
  await button(/Try the sample project/, false).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  for (const name of ["Ears", "Tails"]) {
    await page.getByRole("textbox", { name: "Describe the task" }).fill(name);
    if (name === "Ears") {
      await button(/^Model:/, false).click();
      await page.getByRole("menuitem", { name: /^scripted:1b/ }).click();
    }
    model.script.push(say(`${name} are done.`));
    await button("Send").click();
    await page.getByText(`${name} are done.`).waitFor();
    await button("Send").waitFor();
    if (name === "Ears") await page.keyboard.press("Control+n");
  }

  step("one opens beside the other, from its menu");
  await row("Ears").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open beside" }).click();
  await left.getByText("Tails are done.").waitFor();
  await right.getByText("Ears are done.").waitFor();
  assert.equal(await inUse(), "Right conversation");
  const first = await left.getByText("Tails", { exact: true }).last().boundingBox();
  assert.ok(first.y < 200, "the conversation begins right below its name");
  await page.waitForTimeout(400);
  await shot(page, "pair-1-both");
  assert.deepEqual(await flaws(page), []);

  step("each keeps its own text, and answers come where they belong");
  await right.getByRole("textbox", message).fill("Not sent yet");
  await left.getByRole("textbox", message).click();
  assert.equal(await inUse(), "Left conversation");
  model.script.push(say("Longer tails, then."));
  await page.keyboard.type("Make them longer");
  await page.keyboard.press("Enter");
  await left.getByText("Longer tails, then.").waitFor();
  assert.equal(await right.getByText("Longer tails, then.").count(), 0);
  assert.equal(await right.getByRole("textbox", message).inputValue(), "Not sent yet");

  step("another task takes the place in use, and Ctrl+\\ closes and opens the second");
  await right.getByRole("textbox", message).click();
  await page.keyboard.press("Control+n");
  await right.getByRole("textbox", { name: "Describe the task" }).waitFor();
  await left.getByText("Tails are done.").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "pair-2-new");
  await row("Ears").click();
  await right.getByText("Ears are done.").waitFor();
  await page.keyboard.press("Control+\\");
  await left.waitFor({ state: "detached" });
  await page.getByText("Ears are done.").waitFor();
  await page.keyboard.press("Control+\\");
  await right.getByRole("textbox", { name: "Describe the task" }).waitFor();
  await right.getByRole("button", { name: "Close New chat" }).click();
  await right.waitFor({ state: "detached" });

  step("a task can be dragged from the list to either half");
  const stage = await page.locator("main").boundingBox();
  const from = await row("Tails").boundingBox();
  await page.mouse.move(from.x + 40, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(from.x + 90, from.y + 30, { steps: 4 });
  await page.waitForTimeout(200);
  await page.mouse.move(stage.x + 120, stage.y + 300, { steps: 6 });
  await page.getByText("Open it here").waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, "pair-3-drag.png") });
  await page.mouse.up();
  await left.getByText("Tails are done.").waitFor();
  await right.getByText("Ears are done.").waitFor();

  step("a small window shows one and names both");
  await page.setViewportSize({ width: 720, height: 480 });
  const both = page.getByRole("group", { name: "Open conversations" });
  await both.waitFor();
  await page.getByText("Tails are done.").waitFor();
  await shot(page, "pair-4-small");
  assert.deepEqual(await flaws(page), []);
  await both.getByRole("button", { name: "Ears", exact: true }).click();
  await page.getByText("Ears are done.").waitFor();
  await page.setViewportSize({ width: 1200, height: 780 });
  await right.waitFor();
  await left.getByRole("button", { name: "Close Tails" }).click();
  await left.waitFor({ state: "detached" });

  step("the side panel is dragged to the bottom, and chosen from its menu");
  await button("Open the side panel").click();
  const panel = page.getByRole("region", { name: "Editor" });
  await panel.waitFor();
  const grip = button("Move the panel: drag, or click for places");
  const at = await grip.boundingBox();
  await page.mouse.move(at.x + 12, at.y + 12);
  await page.mouse.down();
  await page.mouse.move(at.x - 60, at.y + 200, { steps: 5 });
  const place = await page.locator("[data-place=bottom]").boundingBox();
  await page.mouse.move(place.x + 80, place.y + 80, { steps: 5 });
  if (shots) await page.screenshot({ path: path.join(shots, "pair-5-places.png") });
  await page.mouse.up();
  await page.locator("[data-place]").first().waitFor({ state: "detached" });
  const box = async () => [await page.locator("main").boundingBox(), await panel.boundingBox()];
  let [chat, below] = await box();
  assert.ok(below.y >= chat.y + chat.height - 2, "it is below the conversation");
  await page.waitForTimeout(300);
  await shot(page, "pair-6-bottom");
  assert.deepEqual(await flaws(page), []);
  // The border between them moves with keys too.
  const border = page.getByRole("separator", { name: "Share of the window for the task" });
  await border.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  const higher = (await box())[1];
  assert.ok(higher.height > below.height, "the panel grew");
  await grip.click();
  await page.getByRole("menuitem", { name: "On the left" }).click();
  [chat, below] = await box();
  assert.ok(below.x + below.width <= chat.x + 2, "it is left of the conversation");
  await page.waitForTimeout(300);
  await shot(page, "pair-7-left");
  await page.keyboard.press("Control+`");
  await page.getByRole("region", { name: "Terminal" }).waitFor();

  assert.deepEqual(model.script, [], "the model was asked less often than expected");
  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll checks for two conversations passed.");
  failed = false;
} catch (e) {
  await shot(page, "pair-failure").catch(() => {});
  console.error("console problems:", problems);
  throw e;
} finally {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  await model.off();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  if (!failed) process.exit(0);
}
