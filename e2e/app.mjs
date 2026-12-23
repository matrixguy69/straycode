// Drives the real Windows app (not a browser copy) through WebView2's debugging port.
// Usage: node e2e/app.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { picture, launch as start } from "./driver.mjs";

const exe = path.resolve(process.argv[2] ?? "target/release/straycode.exe");
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-e2e-"));
const data = path.join(work, "data");
const sample = path.join(data, "Sample project");
const port = 9333;
const problems = [];

const launch = () =>
  start({ exe, work, data, port, problems, env: { OLLAMA_HOST: "127.0.0.1:11502" } });

/** Stands in for Ollama. Returns null when the real port is already in use. */
const fakeOllama = (models) =>
  new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (d) => {
        body += d;
      });
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/api/chat") {
          res.statusCode = 500;
          return res.end('{"error":"no model here"}');
        }
        if (req.url === "/api/tags") return res.end(JSON.stringify({ models }));
        const { model = "" } = JSON.parse(body || "{}");
        const capabilities = model.startsWith("plain") ? ["completion"] : ["completion", "tools"];
        res.end(JSON.stringify({ capabilities, model_info: { "x.context_length": 40960 } }));
      });
    });
    server.once("error", () => resolve(null));
    server.listen(11502, "127.0.0.1", () => resolve(server));
  });

const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);
const onDisk = (f) => fs.readFileSync(path.join(sample, f), "utf8");

const localModels = [
  { name: "qwen3:4b", size: 2_500_000_000 },
  { name: "plain:7b", size: 4_000_000_000 },
  { name: "huge:cloud", size: 300, remote_host: "https://ollama.com:443" },
];
const ollama = await fakeOllama(localModels);
if (!ollama) {
  console.error("Port 11502 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
}
const tasksAgain = () => app.page.getByRole("navigation", { name: "Tasks" });
let app = await launch();
try {
  let { page } = app;
  step(
    `starts with one box to write in, and needs no folder (${app.ms} ms, includes test connection)`,
  );
  await page.getByRole("heading", { name: /What's up\?$/ }).waitFor();
  await page.getByRole("button", { name: "Where: no folder" }).waitFor();
  assert.equal(await page.getByRole("region", { name: "Editor" }).count(), 0, "no files to show");
  await shot(page, "1-welcome");

  step("a project opens with one box to write in");
  await page.getByRole("button", { name: /Try the sample project/ }).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  await page.waitForTimeout(500);
  await shot(page, "app-1-home");
  // The panel is in sight from the start, and one click hides it.
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("tree").waitFor();
  await page.getByRole("button", { name: "Close the side panel" }).click();
  await page.getByRole("tree").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Open the side panel" }).click();
  await page.getByRole("tree").waitFor();
  const composer = page.getByRole("textbox", { name: "Describe the task" });
  const tasks = page.getByRole("navigation", { name: "Tasks" });

  step("a suggestion only fills the box, and a new user starts with Free Auto");
  await page.getByRole("button", { name: "Find a bug" }).click();
  assert.match(await composer.inputValue(), /Look for a bug/);
  // Nobody has to know models to begin: a free one is picked for each task.
  await page.getByRole("button", { name: "Model: Free Auto" }).waitFor();

  step("attaches files");
  await composer.fill("Fix the result when the number of people is 0\nKeep the last good one");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await shot(page, "app-1b-add");
  await page.getByRole("menuitem", { name: "File from this project" }).click();
  await page.getByRole("combobox").fill("app");
  await page.getByRole("option", { name: "app.js" }).waitFor();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Remove app.js" }).waitFor();
  await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");

  step("offers only local models that can do agent work, and remembers the choice");
  await page.getByRole("button", { name: "Ollama: 2 models" }).waitFor();
  const picker = page.getByRole("button", { name: /^Model:/ });
  await picker.click();
  assert.ok(await page.getByRole("menuitem", { name: /^plain:7b/ }).isDisabled());
  assert.ok(await page.getByRole("menuitem", { name: /^huge:cloud/ }).isDisabled());
  await shot(page, "app-2-models");
  await page.getByRole("menuitem", { name: /^qwen3:4b/ }).click();
  await page.getByRole("button", { name: "Model: qwen3:4b" }).waitFor();

  step("a long list of models opens in full and stays inside the window");
  const extra = Array.from({ length: 12 }, (_, i) => ({ name: `extra${i}:1b`, size: 1e9 + i }));
  localModels.push(...extra);
  await picker.click();
  await page.getByRole("menuitem", { name: "Check for models again" }).click();
  await page.getByRole("button", { name: /^Show \d+ more$/ }).click();
  const menu = page.getByRole("menu", { name: "Models" });
  const inside = async (what) => {
    await page.waitForTimeout(100);
    const box = await what.boundingBox();
    const tall = await page.evaluate(() => innerHeight);
    assert.ok(
      box && box.y >= 0 && box.y + box.height <= tall,
      `off screen: ${JSON.stringify(box)}`,
    );
  };
  await inside(menu);
  const lastModel = page.getByRole("menuitem", { name: /^extra11:1b/ });
  await lastModel.scrollIntoViewIfNeeded();
  await inside(lastModel);
  await shot(page, "app-2b-many-models");
  localModels.splice(3);
  await page.getByRole("menuitem", { name: "Check for models again" }).click();
  await page.keyboard.press("Escape");

  step("a problem with the model is explained, and the task is kept");
  await composer.press("Enter");
  await page.getByText("Ollama reported a problem: no model here").waitFor();
  await tasks.getByText("Didn't work").waitFor();
  await page.keyboard.press("Control+n");
  await page
    .getByRole("region", { name: "Still open" })
    .getByText("Didn't work, just now")
    .waitFor();
  await page.waitForTimeout(500);
  await shot(page, "app-1c-still-open");
  await composer.fill("Temporary");
  await composer.press("Enter");
  await tasks.getByRole("button", { name: /^Temporary/ }).waitFor();
  await page.getByText("Ollama reported a problem").waitFor();
  await tasks.getByRole("button", { name: /^Temporary/ }).hover();
  await tasks.getByRole("button", { name: "Chat menu" }).first().click();
  await page.getByRole("menuitem", { name: "Delete chat" }).click();
  await page
    .getByRole("dialog", { name: "Delete this chat?" })
    .getByRole("button", { name: "Delete chat" })
    .click();
  await tasks.getByRole("button", { name: /^Temporary/ }).waitFor({ state: "detached" });
  await tasks.getByRole("button", { name: /^Fix the result/ }).click();

  step("renames and pins a task");
  await tasks.getByRole("button", { name: /^Fix the result/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Zero people");
  await page.keyboard.press("Enter");
  await tasks.getByRole("button", { name: /^Zero people/ }).click({ button: "right" });
  await shot(page, "app-3-menu");
  await page.getByRole("menuitem", { name: "Pin to the top" }).click();
  const pinned = tasks.getByRole("region", { name: "Pinned" });
  await pinned.getByRole("button", { name: /^Zero people/ }).waitFor();
  await shot(page, "app-3b-groups");
  // A folder in the list opens and closes.
  const folder = tasks.getByRole("region", { name: "Projects" }).getByRole("button", {
    name: "Sample project",
    exact: true,
  });
  assert.equal(await folder.getAttribute("aria-expanded"), "true");
  await folder.click();
  assert.equal(await folder.getAttribute("aria-expanded"), "false");
  await folder.click();

  step("arrow up brings back the last message");
  const message = page.getByRole("textbox", { name: "Message the agent" });
  await message.press("ArrowUp");
  assert.match(await message.inputValue(), /^Fix the result/);
  await message.press("ArrowDown");
  assert.equal(await message.inputValue(), "");

  step("says so when Ollama is gone");
  await new Promise((r) => {
    ollama.close(r);
    ollama.closeAllConnections();
  });
  await picker.click();
  await page.getByRole("menuitem", { name: "Check for models again" }).click();
  await page.getByText("Ollama isn't running on this PC.").waitFor();

  step("opens files beside the task");
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("treeitem", { name: "app.js" }).click();
  const editor = page.getByRole("textbox", { name: "Contents of app.js" });
  await editor.waitFor();
  await page.locator(".cm-line span[class]").first().waitFor(); // highlighting loaded
  await shot(page, "2-editor");

  step("edits and saves to the real file");
  const before = onDisk("app.js");
  await editor.press("Control+Home");
  await page.keyboard.type("// hello\n");
  await page.getByText("Unsaved", { exact: true }).waitFor();
  await page.locator(".cm-changes .cm-gutterElement:not(:first-child) .change-mark").waitFor(); // marks the changed line
  assert.equal(onDisk("app.js"), before);
  await page.keyboard.press("Control+s");
  await page.getByText("Saved", { exact: true }).waitFor();
  assert.equal(onDisk("app.js"), `// hello\n${before}`);

  step("undo and Ctrl+Shift+Z redo");
  await page.keyboard.press("Control+z");
  await page.getByText("Unsaved", { exact: true }).waitFor();
  await page.keyboard.press("Control+Shift+Z");
  await page.getByText("Saved", { exact: true }).waitFor();

  step("refuses to overwrite a change made by another program");
  await page.keyboard.type("x");
  fs.writeFileSync(path.join(sample, "app.js"), "outside");
  await page.keyboard.press("Control+s");
  const conflict = page.getByRole("dialog", { name: "app.js changed on disk" });
  await conflict.waitFor();
  assert.equal(onDisk("app.js"), "outside");
  await shot(page, "3-conflict");
  await conflict.getByRole("button", { name: "Discard mine and reload" }).click();
  await page.locator(".cm-line", { hasText: "outside" }).waitFor();

  step("find and replace");
  await page.getByRole("textbox", { name: "Contents of app.js" }).press("Control+f");
  await page.getByRole("textbox", { name: "Find", exact: true }).fill("side");
  await page.getByText("1 found").waitFor();
  await page.getByRole("textbox", { name: "Replace with" }).fill("side!");
  await page.getByRole("button", { name: "Replace every match" }).click();
  await page.locator(".cm-line", { hasText: "outside!" }).waitFor();
  await page.getByRole("textbox", { name: "Find", exact: true }).press("Escape");
  await page.keyboard.press("Control+z");
  await page.getByText("Saved", { exact: true }).waitFor();

  step("finds a file by name");
  await page.keyboard.press("Control+p");
  await page.getByRole("combobox").fill("styl");
  await page.getByRole("option", { name: "style.css" }).waitFor();
  await shot(page, "4-find");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: "style.css", selected: true }).waitFor();

  step("creates, renames and deletes");
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("notes");
  await page.keyboard.press("Enter");
  await page.getByRole("treeitem", { name: "notes" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "New file" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("todo.md");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: "todo.md", selected: true }).waitFor();
  assert.ok(fs.existsSync(path.join(sample, "notes/todo.md")));
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("treeitem", { name: "todo.md" }).focus();
  await page.keyboard.press("F2");
  await page.getByRole("textbox", { name: "New name" }).fill("done.md");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: "done.md" }).waitFor();
  assert.ok(fs.existsSync(path.join(sample, "notes/done.md")));
  await page.getByRole("treeitem", { name: "done.md" }).focus();
  await page.keyboard.press("Delete");
  const sure = page.getByRole("dialog", { name: "Delete done.md?" });
  await sure.waitFor();
  await page.keyboard.press("Escape");
  assert.ok(fs.existsSync(path.join(sample, "notes/done.md")), "Escape must not delete");
  await page.keyboard.press("Delete");
  await sure.getByRole("button", { name: "Move to Recycle Bin" }).click();
  await page.getByText("done.md is in the Recycle Bin.").waitFor();
  assert.ok(!fs.existsSync(path.join(sample, "notes/done.md")));

  step("opening a file from search reveals it in the tree");
  fs.mkdirSync(path.join(sample, "deep/inner"), { recursive: true });
  fs.writeFileSync(path.join(sample, "deep/inner/hidden.txt"), "x");
  await page.keyboard.press("Control+p");
  await page.getByRole("combobox").fill("hidden");
  await page.getByRole("option", { name: "hidden.txt" }).click();
  await page.getByRole("tab", { name: "hidden.txt", selected: true }).waitFor();
  await page.keyboard.press("Control+w");
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("treeitem", { name: "hidden.txt" }).waitFor();

  step("the file tree works with the keyboard alone");
  await page.getByRole("treeitem", { name: "deep" }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.getByRole("treeitem", { name: "inner" }).waitFor({ state: "detached" });
  await page.keyboard.press("ArrowRight");
  await page.getByRole("treeitem", { name: "inner" }).waitFor();
  await page.keyboard.press("ArrowRight");
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("data-path"));
  assert.equal(await focused(), "deep/inner");
  await page.keyboard.press("Home");
  assert.equal(await focused(), "deep");

  step("refuses bad names");
  await page.getByRole("button", { name: "New file" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("../escape.txt");
  await page.keyboard.press("Enter");
  await page.getByRole("alert").filter({ hasText: "not allowed" }).waitFor();
  assert.ok(!fs.existsSync(path.join(data, "escape.txt")));
  await page.getByRole("button", { name: "Dismiss" }).last().click();

  step("the web view cannot reach files, plugins or the internet directly");
  const attempts = await page.evaluate(async () => {
    const call = (cmd, args) =>
      window.__TAURI_INTERNALS__.invoke(cmd, args).then(
        () => "allowed",
        (e) => `refused: ${e?.code ?? e}`,
      );
    return {
      traversal: await call("read_file", { id: 1, path: "../patchbay.db" }),
      absolute: await call("read_file", { id: 1, path: "C:\\Windows\\win.ini" }),
      unknownProject: await call("read_file", { id: 999, path: "x" }),
      fsPlugin: await call("plugin:fs|read_text_file", { path: "C:\\Windows\\win.ini" }),
      dialogPlugin: await call("plugin:dialog|open", { options: {} }),
      network: await fetch("https://example.com").then(
        () => "allowed",
        () => "refused",
      ),
    };
  });
  for (const [name, result] of Object.entries(attempts)) assert.match(result, /^refused/, name);
  // The line above makes the browser log its own block; that is the expected result.
  for (let i = problems.length - 1; i >= 0; i--) {
    if (/example\.com/.test(problems[i])) problems.splice(i, 1);
  }

  step("layouts and the sidebar");
  const shown = async (name) => (await page.getByRole("region", { name }).count()) === 1;
  await page.keyboard.press("Control+1");
  await page.getByRole("region", { name: "Editor" }).waitFor({ state: "detached" });
  await page.keyboard.press("Control+3");
  await page.getByRole("region", { name: "Editor" }).waitFor();
  assert.equal(await page.locator("main").count(), 0, "only the editor");
  await page.keyboard.press("Control+2");
  await page.locator("main").waitFor();
  assert.ok(await shown("Editor"));
  const border = page.getByRole("separator", { name: "Share of the window for the task" });
  const share = async () => Number(await border.getAttribute("aria-valuenow"));
  const was = await share();
  await border.press("ArrowRight");
  assert.ok((await share()) > was, "arrow keys move the border");
  const box = await border.boundingBox();
  await page.mouse.move(box.x + 4, 300);
  await page.mouse.down();
  await page.mouse.move(box.x - 96, 300, { steps: 5 });
  await page.mouse.up();
  assert.ok((await share()) < was, "dragging moves it too");
  const places = page.getByRole("region", { name: "Projects" });
  await page.keyboard.press("Control+b");
  await places.waitFor({ state: "detached" });
  await page.keyboard.press("Control+b");
  await places.waitFor();

  step("search finds tasks, files and commands; tips show shortcuts");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("zero");
  await page.getByRole("option", { name: /Zero people/ }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Fold the sidebar" }).hover();
  await page.locator("[aria-hidden=true]", { hasText: /^Fold the sidebarCtrlB$/ }).waitFor();

  step("settings: light theme");
  await page.keyboard.press("Control+,");
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByText("Light", { exact: true }).click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  await shot(page, "5-settings-light");
  await page.getByRole("button", { name: "Back to app" }).click();
  await page.getByRole("tab", { name: "style.css" }).click();
  await shot(page, "6-editor-light");

  step("many themes, all applied at once, and a pet that says hello");
  await page.keyboard.press("Control+,");
  await page.getByRole("button", { name: "Appearance" }).click();
  for (const [label, id] of [
    ["Midnight", "midnight"],
    ["Ember", "ember"],
    ["Plum", "plum"],
    ["Paper", "paper"],
    ["High contrast", "contrast"],
  ]) {
    await page.getByText(label, { exact: true }).click();
    await page.waitForFunction((t) => document.documentElement.dataset.theme === t, id);
    if (shots) await page.screenshot({ path: path.join(shots, `theme-${id}.png`) });
  }
  await page.getByRole("combobox", { name: "Pet" }).selectOption("robot");
  await page.getByText("Light", { exact: true }).click();
  await page.getByRole("button", { name: "Back to app" }).click();
  const pet = page.getByRole("button", { name: /^Your pet: / });
  await pet.click();
  await page.getByRole("button", { name: /^Your pet: Purr/ }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, "pet-robot.png") });

  step("half-written tasks are kept");
  await page.keyboard.press("Control+n");
  await composer.fill("A half-written idea");

  step("maximise, restore and the project menu");
  await page.getByRole("button", { name: "Maximise" }).click();
  await page.getByRole("button", { name: "Restore" }).click();
  await page.getByRole("button", { name: "Maximise" }).waitFor();
  await page.getByRole("banner").getByRole("button", { name: "Sample project" }).click();
  await page.getByRole("menuitem", { name: "No folder, only chats" }).click();
  await page.getByRole("heading", { name: /What's up\?$/ }).waitFor();
  await shot(page, "7-start-recent");
  await page.getByRole("banner").getByRole("button", { name: "No folder" }).click();
  await page.getByRole("menuitem", { name: /^Sample project/ }).click();
  await page.getByRole("tab", { name: "style.css", selected: true }).waitFor();

  step("closing with unsaved text asks first");
  await page.getByRole("textbox", { name: "Contents of style.css" }).press("Control+End");
  await page.keyboard.type("/* end */");
  const styles = page.getByRole("textbox", { name: "Contents of style.css" });
  await page.keyboard.press("Control+z");
  assert.ok(!(await styles.textContent()).includes("/* end */"));
  // Caps Lock and Shift together make a small letter. It must still redo.
  await styles.evaluate((el) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "z",
        code: "KeyZ",
        keyCode: 90,
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  assert.ok((await styles.textContent()).includes("/* end */"), "Caps Lock turned redo into undo");
  await page.getByRole("button", { name: "Close window" }).click();
  const closing = page.getByRole("dialog", { name: "Save changes to style.css?" });
  await closing.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Save");
  await page.keyboard.press("Escape");
  await closing.waitFor({ state: "detached" });
  assert.ok(app.child.running(), "cancel must keep the app open");
  await page.getByRole("button", { name: "Close window" }).click();
  await closing.getByRole("button", { name: "Save", exact: true }).click();
  await app.exited;
  assert.ok(onDisk("style.css").endsWith("/* end */"));

  step("restart restores settings, projects and open files");
  app = await launch();
  page = app.page;
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
  await page.getByRole("button", { name: /^Sample project/ }).click();
  await page.getByRole("tab", { name: "style.css", selected: true }).waitFor();
  await page.getByRole("tab", { name: "app.js" }).waitFor();
  await page.locator(".cm-line", { hasText: "/* end */" }).waitFor();

  await tasksAgain()
    .getByRole("button", { name: /^Zero people/ })
    .click();
  await page.getByText("Ollama reported a problem: no model here").waitFor();
  await page.keyboard.press("Control+n");
  await page.waitForFunction(
    () => document.querySelector("textarea")?.value === "A half-written idea",
  );

  step("unsaved text survives a crash");
  await page.getByRole("tab", { name: "style.css" }).click();
  await page.getByRole("textbox", { name: "Contents of style.css" }).press("Control+Home");
  await page.keyboard.type("/* never saved */");
  await page.waitForTimeout(2500);
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  assert.ok(!onDisk("style.css").includes("never saved"));
  app = await launch();
  page = app.page;
  await page.getByRole("button", { name: /^Sample project/ }).click();
  await page.locator(".cm-line", { hasText: "/* never saved */" }).waitFor();
  await page.getByText("Unsaved", { exact: true }).waitFor();
  await page.keyboard.press("Control+s");
  await page.getByText("Saved", { exact: true }).waitFor();
  assert.ok(onDisk("style.css").startsWith("/* never saved */"));

  step("switching tasks stays fast");
  const slowest = await page.evaluate(async () => {
    const rows = [
      ...document.querySelectorAll(
        "[data-tasks] button[aria-current], [data-tasks] li > button:first-child",
      ),
    ];
    let worst = 0;
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      rows[i % rows.length].click();
      await new Promise((r) => setTimeout(r));
      worst = Math.max(worst, performance.now() - start);
      await new Promise((r) => setTimeout(r, 30));
    }
    return Math.round(worst);
  });
  console.log(`  slowest of 20 switches: ${slowest} ms`);
  assert.ok(slowest < 100);

  step("closes cleanly when everything is saved");
  await page.getByRole("button", { name: "Close window" }).click();
  await app.exited;

  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll end-to-end checks passed.");
} catch (e) {
  await shot(app.page, "failure").catch(() => {});
  console.error("console problems:", problems);
  app.child.kill();
  throw e;
} finally {
  await app.browser.close().catch(() => {});
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
process.exit(0);
