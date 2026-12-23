// Parts of the side panel in windows of their own, in the real Windows app.
// The model is scripted.
// Usage: node e2e/windows.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { flaws, launch, picture } from "./driver.mjs";
import { call, say, scripted } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-windows-"));
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);
const model = scripted(11513);
await model.on().catch(() => {
  console.error("Port 11513 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
});
const data = path.join(work, "data");
const app = await launch({
  exe,
  work,
  data,
  port: 9411,
  problems,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11513" },
});
const { page } = app;
let failed = true;
try {
  const context = page.context();
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const tab = (name) => page.getByRole("tab", { name, exact: true });
  const until = async (what, why) => {
    for (let i = 0; i < 80; i++) {
      if (await what()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.fail(why);
  };
  /** Clicks, and returns the window that opens. */
  const pop = async (name) => {
    await tab(name).click();
    const [next] = await Promise.all([
      context.waitForEvent("page", { timeout: 20_000 }),
      button("Open in a window of its own").click(),
    ]);
    next.setDefaultTimeout(10_000);
    next.on("console", (m) => m.type() === "error" && problems.push(m.text()));
    next.on("pageerror", (e) => problems.push(String(e)));
    await next.getByRole("heading", { name, exact: true }).waitFor();
    return next;
  };

  step("a task that makes a page");
  await button(/Try the sample project/, false).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  await page.getByRole("textbox", { name: "Describe the task" }).waitFor();
  assert.equal(await button("Open in a window of its own").count(), 0, "This PC stays here");
  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /^scripted:1b/ }).click();
  model.script.push(
    call("write_file", { path: "cat.html", content: "<h1>Meow</h1>\n" }),
    say("There it is."),
    say("Looked over."),
  );
  await page.getByRole("textbox", { name: "Describe the task" }).fill("Make a page");
  await button("Send").click();
  await page.getByText("Looked over.").waitFor({ timeout: 30_000 });

  step("the preview goes into its own window and follows the work there");
  const live = await pop("Preview");
  const shown = live.frameLocator('iframe[title="Preview of the project"]');
  await shown.getByRole("heading", { name: "Meow" }).waitFor();
  await until(
    async () => (await tab("Preview").getAttribute("aria-selected")) === "false",
    "it is still in the panel",
  );
  await shot(live, "windows-1-preview");
  assert.deepEqual(await flaws(live), []);
  model.script.push(
    call("edit_file", { path: "cat.html", old_text: "Meow", new_text: "Purr" }),
    say("Changed."),
    say("Checked."),
  );
  await page.getByRole("textbox", { name: "Message the agent" }).fill("Let it purr");
  await page.keyboard.press("Enter");
  await shown.getByRole("heading", { name: "Purr" }).waitFor({ timeout: 20_000 });
  await page.getByText("Checked.").waitFor();

  step("the same one again only comes to the front");
  const before = context.pages().length;
  await tab("Preview").click();
  await button("Open in a window of its own").click();
  await page.waitForTimeout(700);
  assert.equal(context.pages().length, before);

  step("changes are reviewed and taken back there, and the main window knows");
  const changes = await pop("Changes");
  await changes.getByText("cat.html").first().waitFor();
  await shot(changes, "windows-2-changes");
  assert.deepEqual(await flaws(changes), []);
  await changes.getByRole("button", { name: "Undo file" }).click();
  const file = path.join(data, "Sample project", "cat.html");
  await until(() => !fs.existsSync(file), "the file it made is still there");

  step("a window of a panel decides nothing for the others, and cannot be misused");
  const settings = () =>
    page.evaluate(() => window.__TAURI_INTERNALS__.invoke("startup").then((s) => s.settings));
  const saved = await settings();
  await live.keyboard.press("Control+1");
  await live.keyboard.press("Control+Equal");
  await live.waitForTimeout(300);
  assert.equal(await settings(), saved, "a panel changed what is remembered");
  const tries = await live.evaluate(async () => {
    const invoke = (cmd, args) =>
      window.__TAURI_INTERNALS__.invoke(cmd, args).then(
        () => "allowed",
        (e) => `refused: ${e?.message ?? e}`,
      );
    const output = `__CHANNEL__:${window.__TAURI_INTERNALS__.transformCallback(() => {})}`;
    return {
      terminal: await invoke("open_terminal", { id: 1, columns: 80, rows: 24, output }),
      name: await invoke("open_panel", { panel: "https://example.com", id: 1, task: null }),
      project: await invoke("open_panel", { panel: "live", id: 999, task: null }),
      task: await invoke("open_panel", { panel: "live", id: 1, task: 999 }),
      window: await invoke("plugin:webview|create_webview_window", { options: { label: "x" } }),
    };
  });
  for (const [name, result] of Object.entries(tries)) {
    assert.match(result, /^refused/, name);
    assert.doesNotMatch(result, /invalid args|missing required key/, name);
  }

  step("all of them close with the main window");
  await changes.getByRole("button", { name: "Close window" }).click();
  await until(() => changes.isClosed(), "its own button does not close it");
  await button("Close window").click();
  await until(() => !app.child.running(), "the app is still running");

  assert.deepEqual(model.script, [], "the model was asked less often than expected");
  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll checks for windows of their own passed.");
  failed = false;
} catch (e) {
  await shot(page, "windows-failure").catch(() => {});
  for (const [i, p] of page.context().pages().entries())
    await shot(p, `windows-failure-${i}`).catch(() => {});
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
