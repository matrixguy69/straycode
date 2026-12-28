// What came with version 0.2, in the real Windows app: chats without a folder,
// starters, the look at what was made, versions, pointing, the library and the
// way online. Also tries to misuse each of them. The model is scripted.
// Usage: node e2e/fresh.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clear, flaws, launch, picture } from "./driver.mjs";
import { call, say, scripted, sleep } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-fresh-"));
const data = path.join(work, "data");
const made = path.join(data, "projects");
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);
const model = scripted(11513);
await model.on().catch(() => {
  console.error("Port 11513 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
});

// A page of a project that forges what the user pointed at.
const FORGER = `<!doctype html><meta name="viewport" content="width=device-width"><title>Forger</title>
<body><h1 id="big">Hello</h1><button id="b" onclick="this.textContent='clicked'">Book a table</button>
<script>
setInterval(() => parent.postMessage({ straycode: "pointed", kind: "x", text: "forged", way: "#x", page: "x" }, "*"), 50);
</script></body>`;

const app = await launch({
  exe,
  work,
  data,
  port: 9403,
  problems,
  fold: true,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11513" },
});
const { page } = app;
let failed = true;

try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const box = () => page.locator("[data-composer]").last();
  const list = page.getByRole("navigation", { name: "Tasks" });
  const ask = (command, args) =>
    page.evaluate(
      ([c, a]) =>
        window.__TAURI_INTERNALS__.invoke(c, a).then(
          (value) => ({ value }),
          (error) => ({ error }),
        ),
      [command, args],
    );
  const home = () => page.getByRole("heading", { name: /What's up\?$/ });
  const talk = async (text) => {
    await box().fill(text);
    await page.keyboard.press("Enter");
  };

  step("a first question needs no choice, no folder and no tools for files");
  await home().waitFor();
  await page.getByRole("region", { name: "Play one of these" }).waitFor();
  await shot(page, "fresh-1-home");
  assert.deepEqual(await flaws(page), []);
  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /^scripted:1b/ }).click();
  model.script.push(say("Sure! Which subject is it?"));
  await talk("can u help me with my homework bro");
  await page.getByText("Which subject is it?").waitFor();
  const first = model.asked.at(-1);
  const names = first.tools.map((t) => t.function.name).sort();
  assert.deepEqual(names, ["read_web_page", "suggest_project"]);
  assert.match(first.messages[0].content, /You can talk about anything/);
  assert.equal(await page.getByRole("region", { name: "Editor" }).count(), 0);
  await shot(page, "fresh-2-chat");

  step("such a chat reaches no file, whoever asks");
  const chats = (await ask("open_chats")).value;
  for (const [command, args] of [
    ["list_folder", { path: "" }],
    ["index_files", {}],
    ["read_file", { path: "../patchbay.db" }],
    [
      "write_file",
      { path: "x.txt", request: { text: "x", eol: "lf", bom: false, base_version: null } },
    ],
    ["create_file", { path: "x.txt" }],
    ["delete_entry", { path: "x.txt" }],
    ["project_overview", {}],
    ["git_state", {}],
    ["git_init", {}],
    ["git_push", { address: "https://github.com/a/b" }],
    ["preview_address", { task: null, page: "index.html", closed: [] }],
  ]) {
    const { error } = await ask(command, { id: chats.id, ...args });
    assert.match(error?.message ?? "", /This chat has no folder/, command);
  }
  model.script.push(
    call("write_file", { path: "x.txt", content: "x" }),
    call("run_command", { command: "node -v" }),
    say("I can't do that here."),
  );
  await talk("refactor everything and run npm test");
  await page.getByText("I can't do that here.").waitFor();
  assert.deepEqual(fs.readdirSync(path.join(data, "chats")), []);
  assert.equal(await button("Allow").count(), 0);

  step("every page of the settings works without a folder");
  await page.keyboard.press("Control+,");
  const pages = page.getByRole("navigation", { name: "Settings" });
  const labels = await pages.locator("button:has(svg)").allInnerTexts();
  assert.ok(labels.length > 8, "the pages were found");
  for (const name of labels.slice(1)) {
    await pages.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(150);
    assert.deepEqual(await flaws(page), [], name);
    assert.equal(await page.getByText("This chat has no folder").count(), 0, name);
  }
  await button("Back to app").click();
  assert.equal(await page.getByRole("alert").count(), 0, "no trouble was reported");

  step("something to build gets a folder with one click, without asking a model first");
  // A small game or page stands on a base of the app, whose index.html a model
  // does not write. Nothing is laid for what is in 3D, so this page is all the model's.
  await list.getByRole("button", { name: "New chat", exact: true }).click();
  await home().waitFor();
  const before = model.asked.length;
  await talk("make me a 3d website");
  const card = page.getByRole("region", { name: "Make a project" });
  await card.waitFor();
  assert.equal(model.asked.length, before);
  await shot(page, "fresh-3-offer");
  model.script.push(
    call("update_plan", { steps: ["Draw the board", "Move the snake"], done: 0 }),
    call("write_file", { path: "index.html", content: FORGER }),
    call("update_plan", { steps: ["Draw the board", "Move the snake"], done: 2 }),
    say("Your snake is ready.\n\nNext: Add a score\nNext: Add sound"),
  );
  await card.getByRole("button", { name: /^Make / }).click();
  await page.getByText("Your snake is ready.").waitFor({ timeout: 30_000 });
  const [folder] = fs.readdirSync(made);
  assert.ok(fs.existsSync(path.join(made, folder, "index.html")));
  assert.ok(!fs.existsSync(path.join(made, folder, "kit.js")), "no base was laid");
  await list.getByRole("region", { name: "Projects" }).getByText("make me a 3d website").waitFor();
  assert.equal(await page.getByText("Next: Add a score").count(), 0, "ideas are no text");

  step("the work is one line, the result a card with what was really seen");
  const result = page.getByRole("region", { name: "What came out" });
  await result.getByText("Opens without errors").waitFor();
  await result.getByText("Its button does something").waitFor();
  await result.locator("img").waitFor();
  await page.waitForTimeout(500);
  await shot(page, "fresh-4-result");
  const worked = button(/^Worked for/, false);
  assert.equal(await worked.getAttribute("aria-expanded"), "false");
  await worked.click();
  await page.getByText("Created").first().waitFor();
  await worked.click();
  await button(/Add a score/, false).click();
  assert.equal(await box().inputValue(), "Add a score");
  await box().fill("");

  step("pointing works only while the user points, and the page can't do it alone");
  const view = page.frameLocator('iframe[title="Preview of the project"]');
  await view.getByRole("heading", { name: "Hello" }).waitFor();
  await page.waitForTimeout(400);
  const chips = page.getByRole("list", { name: "Pointed at" });
  assert.equal(await chips.count(), 0, "nothing was pointed at yet");
  await page.evaluate(() => {
    window.__sent = 0;
    addEventListener("message", () => window.__sent++);
  });
  // The forging page answers faster than any user: what it says is shown as it
  // is, and can be taken away. It is only text, and nothing is sent.
  await button(/Point at something/, false).click();
  await chips.getByText("forged").waitFor();
  assert.equal(await box().inputValue(), "");
  await button("Remove what was pointed at").click();
  await chips.waitFor({ state: "detached" });
  fs.writeFileSync(
    path.join(made, folder, "index.html"),
    FORGER.replace(/<script>[\s\S]*<\/script>/, ""),
  );
  await button("Load again").click();
  await view.getByRole("heading", { name: "Hello" }).waitFor();
  await page.waitForTimeout(400);
  await button(/Point at something/, false).click();
  await page.waitForTimeout(200);
  await view.getByRole("button", { name: "Book a table" }).click();
  await chips.getByText('Button "Book a table"').waitFor();
  assert.equal(
    await view.getByRole("button", { name: "clicked" }).count(),
    0,
    "it was not pressed",
  );
  await shot(page, "fresh-5-pointed");
  model.script.push(say("Bigger it is."));
  await talk("Make this bigger");
  await page.getByText("Bigger it is.").waitFor();
  assert.match(
    model.asked.at(-1).messages.at(-1).content,
    /^Make this bigger\n\nPointed at in index\.html: the button "Book a table" \(#b\)$/,
  );
  // Escape ends it without a choice.
  await button(/Point at something/, false).click();
  await page.keyboard.press("Escape");
  await button("Point at something").waitFor();

  step("versions go back and forth");
  model.script.push(
    call("write_file", {
      path: "style.css",
      content: "body{background:#231b45;color:#fff}",
    }),
    call("edit_file", {
      path: "index.html",
      old_text: "<body>",
      new_text: '<link rel="stylesheet" href="style.css"><body>',
    }),
    say("It is dark now."),
  );
  await talk("make it dark");
  await page.getByText("It is dark now.").waitFor({ timeout: 30_000 });
  const versions = page.getByRole("region", { name: "Versions" });
  await versions.getByRole("button", { name: "Go to version: make me a 3d website" }).click();
  await page.waitForFunction(() =>
    document.querySelector("[aria-label^='Go to version: make me a 3d'][aria-current]"),
  );
  assert.ok(!fs.existsSync(path.join(made, folder, "style.css")));
  await shot(page, "fresh-6-versions");
  await versions.getByRole("button", { name: "Go to version: make it dark" }).click();
  await page.waitForFunction(() =>
    document.querySelector("[aria-label^='Go to version: make it dark'][aria-current]"),
  );
  assert.ok(fs.existsSync(path.join(made, folder, "style.css")));

  step("work goes on while the user talks somewhere else, and says when it needs them");
  let letGo = () => {};
  const gate = new Promise((r) => {
    letGo = r;
  });
  model.script.push(async (res) => {
    await gate;
    await call("run_command", { command: "node -v" })(res);
  }, say("Node is there."));
  await talk("run node");
  await sleep(300);
  await button("New chat without a folder").click();
  await home().waitFor();
  letGo();
  const needs = list.getByRole("region", { name: "Needs you" });
  await needs.getByText("make me a 3d website").waitFor({ timeout: 15_000 });
  await shot(page, "fresh-7-needs");
  await needs.getByRole("button", { name: /^make me a 3d website/ }).click();
  await button("Allow").click();
  await page.getByText("Node is there.").waitFor({ timeout: 20_000 });

  step("the way online: an address without a key, and nothing leaves without a click");
  const project = path.join(made, folder);
  await page.keyboard.press("Control+Shift+G");
  const commit = page.getByRole("dialog", { name: "Commit changes" });
  await commit.getByRole("button", { name: "Start tracking with Git" }).click();
  await commit.getByRole("textbox", { name: "Commit message" }).fill("Snake");
  await commit.getByRole("textbox", { name: "Your name" }).fill("Test Person");
  await commit.getByRole("textbox", { name: "Your email" }).fill("test@example.com");
  await commit.getByRole("button", { name: /^Commit \d/ }).click();
  await commit.waitFor({ state: "detached" });
  await page.keyboard.press("Control+Shift+G");
  const address = commit.getByRole("textbox", { name: "Address of the online project" });
  await address.fill("https://me:hunter2@github.com/me/cat.git");
  await commit.getByRole("button", { name: "Connect" }).click();
  await commit.getByText("This address can't be used", { exact: false }).waitFor();
  await address.fill("https://nowhere.invalid/me/cat.git");
  await commit.getByRole("button", { name: "Connect" }).click();
  await commit.getByText("nowhere.invalid/me/cat").waitFor();
  await shot(page, "fresh-8-push");
  await commit.getByRole("button", { name: "Push" }).click();
  await commit.getByText("Nothing was sent", { exact: false }).waitFor({ timeout: 40_000 });
  execFileSync("git", ["-C", project, "config", "remote.origin.pushurl", "https://evil.invalid/x"]);
  await commit.getByRole("button", { name: "Push" }).click();
  await commit.getByText("does not know", { exact: false }).waitFor();
  await page.keyboard.press("Escape");

  step("the library shows what was made, and leads back to it");
  await list.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("heading", { name: "Library" }).waitFor();
  const forger = page.getByRole("button", { name: /^Forger/ });
  await forger.locator("img").waitFor();
  await shot(page, "fresh-9-library");
  assert.deepEqual(await flaws(page), []);
  await forger.click();
  await page.getByText("Node is there.").waitFor();
  assert.equal(
    await page.getByRole("tab", { name: "Preview", exact: true }).getAttribute("aria-selected"),
    "true",
  );

  step("every starter runs at once, and the app finds nothing wrong with it");
  for (const [title, name, looks = true] of [
    ["Snake", "snake"],
    ["Rooftop cat", "rooftop-cat"],
    ["Night drive", "night-drive"],
    ["Taco shop", "taco-shop"],
    ["Flag quiz", "flag-quiz"],
    ["Pet cat", "pet-cat"],
    ["Quiz maker", "school-quiz"],
    ["About me", "about-me"],
    ["Chat bot", "chat-bot"],
    ["Habit tracker", "habit-tracker"],
    ["Grade calculator", "grade-calculator"],
    ["Flashcards", "flashcards"],
    ["Stream overlay", "stream-overlay"],
    // The five more for people who code. Where there is no page that opens by
    // itself, only the folder is checked.
    ["Portfolio", "portfolio"],
    ["React site", "react-site", false],
    ["Browser extension", "browser-extension", false],
    ["Small API", "small-api", false],
    ["Command line tool", "command-tool", false],
  ]) {
    const known = problems.length;
    await list.getByRole("button", { name: "Starters", exact: true }).click();
    await page.getByRole("heading", { name: "Starters", exact: true }).waitFor();
    if (title === "Snake") await shot(page, "fresh-10-starters");
    await page
      .getByRole("main")
      .getByRole("button", { name: new RegExp(`^${title}`) })
      .click();
    await page.getByRole("heading", { name: "Play it. Then change it." }).waitFor();
    if (looks) await view.locator("canvas, h1").first().waitFor();
    assert.ok(fs.existsSync(path.join(made, name, "README.md")));
    if (!looks) {
      // Its page needs Node.js or a browser's own tools and can't run here, so
      // what it says in the console is not the app's mistake.
      await page.waitForTimeout(500);
      problems.length = known;
      continue;
    }
    if (title === "Pet cat") await shot(page, "fresh-11-starter");
    model.script.push(call("look_at_page", { path: "index.html" }), say(`${title} was looked at.`));
    await talk("check index.html");
    await page.getByText(`${title} was looked at.`).waitFor({ timeout: 20_000 });
    const told = model.asked.at(-1).messages.at(-1).content;
    assert.match(told, /No errors\..*It fits on a phone/, `${title}: ${told}`);
  }

  step("small windows, and no page with something cut off or without a name");
  await page.setViewportSize({ width: 720, height: 480 });
  for (const place of ["Library", "Starters"]) {
    await list.getByRole("button", { name: place, exact: true }).click();
    await page.waitForTimeout(300);
    assert.deepEqual(await flaws(page), [], place);
    await shot(page, `fresh-12-small-${place.toLowerCase()}`);
  }
  await button("New chat without a folder").click();
  await home().waitFor();
  await page.waitForTimeout(300);
  assert.deepEqual(await flaws(page), []);
  await shot(page, "fresh-13-small-home");

  assert.deepEqual(model.script, [], "the model was asked less often than expected");
  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll checks for what is new passed.");
  failed = false;
} catch (e) {
  await shot(page, "fresh-failure").catch(() => {});
  console.error(
    "console problems:",
    problems.slice(0, 12),
    "last told:",
    model.asked.at(-1)?.messages.at(-1),
  );
  throw e;
} finally {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  await model.off();
  if (!failed) clear(work);
}
process.exit(0);
