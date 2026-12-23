// Going back in a conversation, in the real Windows app: an earlier message is
// changed and sent again, and a task is forked. Only the model is scripted.
// Usage: node e2e/branch.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { flaws, launch, picture } from "./driver.mjs";
import { call, say, scripted } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-branch-"));
const data = path.join(work, "data");
const root = path.join(data, "Sample project");
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, "README.md"), "# Notes\n");
const problems = [];
const model = scripted(11505);
const { script, asked } = model;
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);

await model.on().catch(() => {
  console.error("Port 11505 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
});
const app = await launch({
  exe,
  work,
  data,
  port: 9357,
  problems,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11505" },
});
const { page } = app;
try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const tasks = () => page.getByRole("navigation", { name: "Tasks" });
  const reply = () => page.getByRole("textbox", { name: "Message the agent" });

  step("a task to go back in");
  await button(/Try the sample project/, false).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  await page.getByRole("textbox", { name: "Describe the task" }).fill("What is in here?");
  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /^scripted:1b/ }).click();
  script.push(say("Only a README."));
  await button("Send").click();
  await page.getByText("Only a README.").waitFor();

  step("a sent message is changed where it stands, and what followed is set aside");
  const draft = path.join(root, "draft.md");
  const writes = (content) => [
    call("write_file", { path: "draft.md", content }),
    say("Written."),
    say(`The draft says ${content.trim()}.`),
  ];
  const change = page.getByRole("form", { name: "Change this message" });
  const rewrite = async (from, to) => {
    await page.getByText(from, { exact: true }).last().hover();
    await button("Edit").last().click();
    await change.getByRole("textbox", { name: "Your message" }).fill(to);
  };
  script.push(...writes("one\n"));
  await reply().fill("Write a draft");
  await page.keyboard.press("Enter");
  await page.getByText("The draft says one.").waitFor();
  await rewrite("Write a draft", "Never mind");
  await page.keyboard.press("Escape");
  await change.waitFor({ state: "detached" });
  await rewrite("Write a draft", "Write a better draft");
  await change.getByText("The agent changed files after this message.").waitFor();
  await shot(page, "branch-18-rewrite");
  await page.setViewportSize({ width: 720, height: 480 });
  await change.scrollIntoViewIfNeeded();
  await shot(page, "branch-18b-rewrite-small");
  await page.setViewportSize({ width: 1200, height: 780 });
  // Enter alone never decides what happens to the files.
  await change.getByRole("textbox").press("Enter");
  assert.equal(fs.readFileSync(draft, "utf8"), "one\n");
  let gone;
  script.push(
    async (res) => {
      gone = !fs.existsSync(draft);
      await writes("two\n")[0](res);
    },
    ...writes("two\n").slice(1),
  );
  await button("Undo changes and send").click();
  await page.getByText("The draft says two.").waitFor();
  assert.ok(gone, "the old draft was still there when the model was asked again");
  assert.ok(!asked.at(-1).messages.some((m) => m.content.includes("Write a draft")));
  const fold = button(/^Earlier version, 1 message/, false);
  await fold.waitFor();
  assert.equal(await page.getByText("The draft says one.").count(), 0);

  step("the model is told which changes stayed when they are kept");
  script.push(say("It is a short text."));
  await rewrite("Write a better draft", "What does the draft say?");
  await button("Keep changes and send").click();
  await page.getByText("It is a short text.").waitFor();
  await page.getByText("Kept what the earlier version changed: draft.md").waitFor();
  assert.equal(fs.readFileSync(draft, "utf8"), "two\n");
  const told = asked
    .at(-1)
    .messages.map((m) => m.content)
    .join("\n");
  assert.match(told, /These files still have the changes made then: draft\.md/);
  assert.ok(!told.includes("Write a better draft"));
  // Nothing changed after this message, so there is nothing to ask.
  script.push(say("Two words."));
  await rewrite("What does the draft say?", "How long is the draft?");
  await page.keyboard.press("Enter");
  await page.getByText("Two words.").waitFor();
  await button(/^Earlier version, 3 messages/, false).click();
  const old = page.getByRole("region", { name: "Earlier version" });
  await old.getByText("The draft says one.").waitFor();
  assert.equal(await old.getByRole("button", { name: "Edit", exact: true }).count(), 0);
  await old.scrollIntoViewIfNeeded();
  await shot(page, "branch-19-earlier-version");
  await old.getByRole("button", { name: "Undo changes" }).click();
  await old.getByRole("button", { name: "Redo changes" }).last().waitFor();
  assert.ok(!fs.existsSync(draft));

  step("a fork goes on in a new task and leaves the first one as it is");
  await button("More").last().click();
  await page.getByRole("menuitem", { name: "Go on from here in a new task" }).click();
  await page.getByText("Forked here. The original task stays as it is").waitFor();
  await tasks()
    .getByText(/\(fork\)$/)
    .first()
    .waitFor();
  script.push(say("I remember it."));
  await reply().fill("Do you know what we did?");
  await page.keyboard.press("Enter");
  await page.getByText("I remember it.").waitFor();
  assert.ok(asked.at(-1).messages.some((m) => m.content === "How long is the draft?"));
  await shot(page, "branch-20-fork");
  await page.getByText("Do you know what we did?", { exact: true }).last().hover();
  await button("Fork: try it differently in a new task").last().click();
  await page.waitForFunction(
    () => document.querySelector("[data-composer]")?.value === "Do you know what we did?",
  );
  assert.equal(await page.getByText("I remember it.").count(), 0);
  await reply().fill("");
  // Also the very first message can be changed, and its old version stays in sight.
  const first = page.locator("[data-step]").filter({ hasText: "What is in here?" }).first();
  await first.hover();
  await first.getByRole("button", { name: "Edit", exact: true }).click();
  await change.getByRole("textbox", { name: "Your message" }).fill("Say hi");
  script.push(say("Hi there."));
  await page.keyboard.press("Enter");
  await page.getByText("Hi there.").waitFor();
  await button(/^Earlier version, 2 messages/, false).waitFor();
  await tasks().getByText("What is in here?", { exact: true }).click();
  await page.getByText("Two words.").waitFor();
  assert.equal(await page.getByText("I remember it.").count(), 0);

  step("a helper cat goes out only after a yes, looks, and brings a report");
  script.push(
    call("send_helper", { kind: "scout", job: "Find where the notes are kept" }),
    call("read_file", { path: "README.md" }),
    say("The notes are in README.md, line 1."),
    say("They are in the README."),
  );
  await reply().fill("Where are the notes?");
  await page.keyboard.press("Enter");
  await page.getByText("Send out a scout").waitFor();
  await page.getByText(/It can take up to 8 requests/).waitFor();
  await shot(page, "branch-23-helper-ask");
  await button("Allow").click();
  await page.getByText("They are in the README.").waitFor();
  assert.ok(asked.at(-2).messages[0].content.includes("You are a scout"));
  assert.deepEqual(
    asked.at(-3).tools.map((t) => t.function.name),
    ["list_files", "find_files", "search_text", "read_file"],
  );
  await button(/^Scout Find where the notes are kept/, false).click();
  await page.getByText("The notes are in README.md, line 1.").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "branch-24-helper-report");
  await page.keyboard.press("Control+,");
  await button("Usage").click();
  const models = page.getByRole("list", { name: "Models" });
  await models.scrollIntoViewIfNeeded();
  await models
    .getByText(/^\d+ of \d+$/)
    .first()
    .waitFor();
  await shot(page, "branch-25-compare");
  await button("Back to app").click();

  step("search finds what was said, and leads to it, also in an earlier version");
  await page.keyboard.press("Control+n");
  await page.getByRole("heading", { name: /What should we do/ }).waitFor();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("better dra");
  const hit = page.getByRole("option").filter({ hasText: "Write a better draft" });
  await hit.first().waitFor();
  await shot(page, "branch-21-search");
  await hit.first().click();
  const target = page.locator("[data-step]").filter({ hasText: "Write a better draft" });
  await target.waitFor();
  await page.waitForTimeout(300);
  const seenAt = await target.boundingBox();
  assert.ok(seenAt.y > 0 && seenAt.y < 700, `not in sight: ${JSON.stringify(seenAt)}`);
  await shot(page, "branch-22-found");

  step("every button has a name and nothing runs off the side, at every size");
  const sizes = [
    [720, 480],
    [1280, 720],
    [1440, 900],
    [1920, 1080],
  ];
  const everywhere = async (where) => {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(80);
      assert.deepEqual(await flaws(page), [], `${where}, ${width} × ${height}`);
    }
    await page.setViewportSize({ width: 1200, height: 780 });
  };
  await everywhere("a task");
  await page.keyboard.press("Control+n");
  await page.getByRole("heading", { name: /What should we do/ }).waitFor();
  await everywhere("the first screen");

  step("the first screen fits small and large windows");
  await page.keyboard.press("Control+n");
  await page.getByRole("heading", { name: /What should we do/ }).waitFor();
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 720, height: 480 });
  await shot(page, "home-1d-home-small");
  await page.setViewportSize({ width: 1440, height: 900 });
  await shot(page, "home-1e-home-large");
  await page.setViewportSize({ width: 1200, height: 780 });

  step("the map shows a larger project, and can be moved and enlarged");
  const parts = {
    "src/components": ["App", "Button", "Dialog", "Editor", "Menu", "Sidebar", "Tabs", "Toast"],
    "src/lib": ["dates", "files", "format", "keys", "paths", "search"],
    "src/state": ["actions", "settings", "store", "tasks"],
    server: ["auth", "database", "mail", "router", "users"],
    docs: ["guide", "install", "faq"],
    tests: ["auth.test", "format.test", "search.test", "users.test"],
  };
  for (const [folder, names] of Object.entries(parts)) {
    fs.mkdirSync(path.join(root, folder), { recursive: true });
    for (const n of names) fs.writeFileSync(path.join(root, folder, `${n}.ts`), "export {};\n");
  }
  await tasks().getByText("What is in here?", { exact: true }).click();
  script.push(
    call("read_file", { path: "src/lib/search.ts" }),
    call("read_file", { path: "server/router.ts" }),
    call("write_file", { path: "server/session.ts", content: "export const ttl = 60;\n" }),
    say("Added."),
    say("Sessions end after a minute."),
  );
  await reply().fill("Add sessions");
  await page.keyboard.press("Enter");
  await page.getByText("Sessions end after a minute.").waitFor();
  await page.keyboard.press("Control+m");
  const map = page.getByRole("region", { name: "Live map" });
  await map.getByText(/^3\d files, 2 read, 1 changed$/).waitFor();
  await map.getByRole("list", { name: "Where it has been" }).getByText("session.ts").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "branch-26-map");
  await map.getByRole("img", { name: /^Map of the project/ }).hover();
  await page.mouse.wheel(0, -400);
  await map.getByRole("button", { name: "Show all of it" }).waitFor();
  await page.waitForTimeout(200);
  await shot(page, "branch-27-map-zoomed");
  await map.getByRole("button", { name: "Show all of it" }).click();
  await page.keyboard.press("Control+m");
  await map.waitFor({ state: "detached" });
  await button(/^Context: /, false).click();
  await page.getByRole("dialog", { name: "Context" }).getByText("Compact now").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "branch-28-context");
  await page.keyboard.press("Escape");

  // Nothing to do with going back: it is here because this suite is the shortest.
  step("every settings page opens");
  await page.keyboard.press("Control+,");
  for (const name of ["General", "Appearance", "Agent", "Models", "Editor", "Data and privacy"]) {
    await button(name).click();
    await page.getByRole("heading", { name, level: 2 }).waitFor();
    assert.deepEqual(await flaws(page), [], name);
    await shot(page, `settings-${name.split(" ")[0].toLowerCase()}`);
  }
  await button("Back to app").click();

  assert.deepEqual(script, [], "the model was asked less often than expected");
  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll branch checks passed.");
} catch (e) {
  await shot(page, "branch-failure").catch(() => {});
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
