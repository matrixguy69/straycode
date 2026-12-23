// The side panel in the real Windows app: the user's own terminal, what runs in
// the background, and files shown as they are meant to look. Only the model is
// scripted; the terminal is a real PowerShell.
// Usage: node e2e/panel.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { flaws, launch, picture } from "./driver.mjs";
import { call, say, scripted, sleep } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-panel-"));
const data = path.join(work, "data");
const root = path.join(data, "Sample project");
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(
  path.join(root, "README.md"),
  "# Cat cafe\n\nA **small** page.\n\n| Cat | Age |\n|---|---|\n| Mia | 3 |\n\n<img src=x onerror=\"document.title='broken in'\">\n",
);
fs.writeFileSync(
  path.join(root, "logo.svg"),
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><script>document.title="broken in"</script><rect width="40" height="30" fill="orange"/></svg>',
);
fs.writeFileSync(
  path.join(root, "dot.png"),
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
);
fs.writeFileSync(
  path.join(root, "server.js"),
  "require('http').createServer((q, r) => r.end('hello')).listen(0, '127.0.0.1', function () { console.log('Ready: http://127.0.0.1:' + this.address().port + '/') })",
);
const problems = [];
const model = scripted(11507);
const { script, asked } = model;
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);

/** Waits for something outside the window, such as a file. */
async function until(what, why, most = 30_000) {
  const end = Date.now() + most;
  while (!what()) {
    assert.ok(Date.now() < end, why);
    await sleep(100);
  }
}

await model.on().catch(() => {
  console.error("Port 11507 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
});
const app = await launch({
  exe,
  work,
  data,
  port: 9397,
  problems,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11507" },
});
const { page } = app;
try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const tab = (name) => page.getByRole("tab", { name });
  const terminal = page.getByRole("region", { name: "Terminal" });
  const screen = terminal.locator(".xterm-rows");
  const open = async (file) => {
    await page.keyboard.press("Control+p");
    await page.getByRole("dialog").locator("input").fill(file);
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    await tab(file).waitFor();
  };

  step("a real terminal in the project's folder, one key away");
  await button(/Try the sample project/, false).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  await page.getByRole("textbox", { name: "Describe the task" }).waitFor();
  await page.keyboard.press("Control+`");
  await terminal.waitFor();
  await screen.getByText(/PS .*Sample project>/).waitFor({ timeout: 40_000 });
  await page.keyboard.type("Set-Content typed.txt ('mi' + 'aow'); 'all ' + 'there'");
  await page.keyboard.press("Enter");
  await screen.getByText("all there").waitFor();
  const typed = path.join(root, "typed.txt");
  await until(() => fs.existsSync(typed), "nothing was typed in the right folder");
  assert.equal(fs.readFileSync(typed, "utf8").trim(), "miaow");
  await shot(page, "panel-1-terminal");

  step("keys belong to the shell, and it goes on while it is out of sight");
  await page.keyboard.press("Control+e");
  assert.equal(await tab("Terminal").getAttribute("aria-selected"), "true");
  await page.keyboard.press("Escape");
  await page.keyboard.type("Start-Sleep 1; Set-Content later.txt x");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+`");
  await terminal.waitFor({ state: "detached" });
  await until(() => fs.existsSync(path.join(root, "later.txt")), "it stopped while hidden");
  await page.keyboard.press("Control+`");
  await screen.getByText("all there").waitFor();

  step("a flood of output does not stall it");
  await page.keyboard.type("1..20000; 'the' + ' end'");
  await page.keyboard.press("Enter");
  await screen.getByText("the end").waitFor({ timeout: 40_000 });

  step("full width and back");
  await button("Full width").click();
  await page.getByRole("textbox", { name: "Describe the task" }).waitFor({ state: "detached" });
  await shot(page, "panel-2-full-width");
  await button("Show the conversation beside it").click();
  await page.getByRole("textbox", { name: "Describe the task" }).waitFor();

  step("a terminal cannot be misused from the window");
  const tries = await page.evaluate(async () => {
    const invoke = (cmd, args) =>
      window.__TAURI_INTERNALS__.invoke(cmd, args).then(
        () => "allowed",
        (e) => `refused: ${e?.message ?? e}`,
      );
    const output = `__CHANNEL__:${window.__TAURI_INTERNALS__.transformCallback(() => {})}`;
    const start = (id) => invoke("open_terminal", { id, columns: 80, rows: 24, output });
    return {
      unknown: await start(9999),
      nobody: await invoke("write_terminal", { terminal: 777, text: "dir\r" }),
      giant: await invoke("write_terminal", { terminal: 1, text: "x".repeat(70_000) }),
      outside: await invoke("project_picture", { id: 1, path: "../patchbay.db" }),
      text: await invoke("project_picture", { id: 1, path: "server.js" }),
    };
  });
  for (const [name, result] of Object.entries(tries)) {
    assert.match(result, /^refused/, name);
    assert.doesNotMatch(result, /invalid args|missing required key/, name);
  }

  step("closing the tab ends everything started in it");
  await terminal.locator(".xterm-screen").click();
  await page.keyboard.type(
    "$p = Start-Process ping -ArgumentList '-n','90','127.0.0.1' -WindowStyle Hidden -PassThru; Set-Content pid.txt $p.Id",
  );
  await page.keyboard.press("Enter");
  const pidFile = path.join(root, "pid.txt");
  const pid = () =>
    fs.existsSync(pidFile) ? Number.parseInt(fs.readFileSync(pidFile, "utf8"), 10) : 0;
  await until(() => pid() > 0, "the program did not start");
  const alive = () => {
    try {
      return process.kill(pid(), 0);
    } catch {
      return false;
    }
  };
  assert.ok(alive());
  await button("Close Terminal").click();
  await terminal.waitFor({ state: "detached" });
  await until(() => !alive(), "it went on after the terminal was closed", 10_000);

  step("the background tab says honestly when nothing runs, then shows a server");
  await page.keyboard.press("Control+2");
  await button("Open a tab").click();
  await page.getByRole("menuitem", { name: "Background tasks" }).click();
  await page.getByText("Nothing runs in the background").waitFor();
  await shot(page, "panel-3-background-empty");
  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /^scripted:1b/ }).click();
  script.push(call("start_program", { command: "node server.js" }), say("The server is up."));
  await page.getByRole("textbox", { name: "Describe the task" }).fill("Start the server");
  await button("Send").click();
  await button("Allow").click();
  await page.getByText("The server is up.").waitFor({ timeout: 30_000 });
  const background = page.getByRole("region", { name: "Background tasks" });
  await background.getByText(/Ready: http/).waitFor();
  await background.getByRole("button", { name: "Open in the browser" }).waitFor();
  await tab("Background tasks (1)").waitFor();
  await shot(page, "panel-4-background");
  await background.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByText("Nothing runs in the background").waitFor();
  await button("Close Background tasks").click();

  step("a Markdown file and pictures can be looked at, and nothing in them runs");
  await open("README.md");
  await button("Preview").click();
  await page.getByRole("heading", { name: "Cat cafe" }).waitFor();
  await page.getByRole("cell", { name: "Mia" }).waitFor();
  await shot(page, "panel-5-preview");
  assert.deepEqual(await flaws(page), []);
  await button("Outline of this file").click();
  await page
    .getByRole("menu", { name: "Outline" })
    .getByRole("menuitem", { name: /Cat cafe/ })
    .waitFor();
  await shot(page, "panel-5b-outline");
  await page.keyboard.press("Escape");
  await button("Code", true).last().click();
  await page.locator(".cm-content").waitFor();
  await open("logo.svg");
  await button("Preview").click();
  await page.getByText("40 × 30").waitFor();
  await open("dot.png");
  await page.getByText("1 × 1").waitFor();
  await page.setViewportSize({ width: 720, height: 480 });
  await shot(page, "panel-6-small");
  assert.deepEqual(await flaws(page), []);
  assert.notEqual(await page.title(), "broken in");

  assert.deepEqual(script, [], "the model was asked less often than expected");
  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll panel checks passed.");
} catch (e) {
  await shot(page, "panel-failure").catch(() => {});
  console.error("console problems:", problems, "last told:", asked.at(-1)?.messages.at(-1));
  throw e;
} finally {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  await model.off().catch(() => {});
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
process.exit(0);
