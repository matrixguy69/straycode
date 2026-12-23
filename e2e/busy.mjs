// Uses the app while a task runs, in the real Windows app: nothing may be dead.
// The models are scripted: some are overloaded, one thinks until it is let go.
// Usage: node e2e/busy.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { flaws, launch, picture } from "./driver.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-busy-"));
const data = path.join(work, "data");
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);

const events = (res, parts) => {
  for (const p of parts) res.write(`data: ${JSON.stringify(p)}\n\n`);
};
const open = (res) => res.writeHead(200, { "Content-Type": "text/event-stream" });
const calls = (list) => ({
  choices: [
    {
      delta: {
        tool_calls: list.map(([name, args], index) => ({
          index,
          id: `c${index}`,
          function: { name, arguments: JSON.stringify(args) },
        })),
      },
    },
  ],
});
let letGo;
const gate = new Promise((r) => {
  letGo = r;
});
const THOUGHTS = Array.from(
  { length: 30 },
  (_, i) => `Thought number ${i + 1}: a cat has two ears, four legs and one tail.\n`,
);
const asked = [];
const script = [
  // The big ones are overloaded, as free models often are.
  (res) => busy(res),
  (res) => busy(res),
  (res) => busy(res),
  async (res) => {
    open(res);
    for (const reasoning of THOUGHTS) {
      events(res, [{ choices: [{ delta: { reasoning } }] }]);
      await new Promise((r) => setTimeout(r, 20));
    }
    await gate;
    events(res, [
      calls([
        ["write_file", { path: "package.json", content: '{ "name": "cat" }\n' }],
        ["write_file", { path: "cat.js", content: "export const cat = 1;\n" }],
      ]),
      { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
    ]);
    res.end("data: [DONE]\n\n");
  },
  (res) => say(res, "There is your cat."),
  (res) => say(res, "All is well."),
  (res) => use(res, "run_command", { command: "node cat.js" }),
  (res) => use(res, "run_command", { command: "npm install left-pad" }),
  (res) => say(res, "Then without it."),
  (res) => say(res, "Done with that."),
];
const busy = (res) => {
  res.writeHead(429, { "Content-Type": "application/json" });
  res.end('{"error":{"message":"temporarily rate-limited upstream"}}');
};
const say = (res, content) => {
  open(res);
  events(res, [
    { choices: [{ delta: { content } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
    { choices: [], usage: { prompt_tokens: 900, completion_tokens: 20 } },
  ]);
  res.end("data: [DONE]\n\n");
};
const use = (res, name, args) => {
  open(res);
  events(res, [calls([[name, args]]), { choices: [{ delta: {}, finish_reason: "tool_calls" }] }]);
  res.end("data: [DONE]\n\n");
};
const service = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => {
    body += d;
  });
  req.on("end", () => {
    if (req.url === "/api/gateway/models") {
      const free = (id) => ({
        id,
        name: id,
        context_length: 128_000,
        supported_parameters: ["tools"],
        pricing: { prompt: "0", completion: "0", request: "0" },
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({
          data: ["big/one-70b", "large/two-60b", "wide/three-50b", "small/four-8b"].map(free),
        }),
      );
    }
    if (req.url !== "/api/gateway/chat/completions") {
      res.statusCode = 404;
      return res.end("{}");
    }
    asked.push(JSON.parse(body));
    const next = script.shift();
    if (!next) return say(res, "The script is over.");
    void next(res);
  });
});
await new Promise((r) => service.listen(0, "127.0.0.1", r));

const app = await launch({
  exe,
  work,
  data,
  port: 9371,
  problems,
  env: {
    GIT_CONFIG_GLOBAL: "NUL",
    OLLAMA_HOST: "127.0.0.1:11509",
    PATCHBAY_TEST_ORIGIN: `http://127.0.0.1:${service.address().port}`,
  },
});
const { page } = app;
let failed = true;
try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  /** What is on screen, looks like a control and does nothing. */
  const dead = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("button:disabled, input:disabled, select:disabled")]
        .filter((el) => el.checkVisibility())
        .map((el) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim()),
    );
  const alive = async (where, allowed = []) => {
    const found = (await dead()).filter((name) => !allowed.some((a) => a.test(name)));
    assert.deepEqual(found, [], `dead while a task runs, ${where}`);
  };

  step("starts free, and edits need no question by default");
  await button(/Try the sample project/, false).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  await page.getByRole("textbox", { name: "Describe the task" }).waitFor();
  await button("Edit automatically").waitFor();
  await button("Settings").click();
  await button("Services").click();
  await button("Connect Kilo Gateway").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: /18 or older/ }).check();
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await button("Back to app").click();
  await page.getByRole("textbox", { name: "Describe the task" }).fill("Make a small cat");
  await button("Send").click();

  step("looking for a model is one line, and thoughts are folded until asked for");
  const thinking = button(/^Thinking/, false);
  await thinking.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(900);
  const chose = page.getByRole("button", { name: /^Free Auto chose/ });
  assert.equal(await chose.count(), 1, "one line, not one for each try");
  assert.match(await chose.innerText(), /four-8b at Kilo Gateway, after 3 others could not answer/);
  assert.equal(await page.getByText(/Thought number/).count(), 0, "raw thoughts are not shown");
  await shot(page, "busy-1-thinking");
  await thinking.click();
  await page.getByText(/Thought number 2\d/).waitFor();
  await chose.click();
  await page
    .getByText(/it gets too many requests/)
    .first()
    .waitFor();
  await shot(page, "busy-2-opened");
  await thinking.click();
  await chose.click();

  step("nothing in the conversation is dead, and the model can be changed");
  // Send waits for text, and shows Stop instead.
  await alive("in the conversation");
  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /wide\/three-50b/ }).click();
  await page.getByText(/takes over with your next message/).waitFor();
  await button("Edit automatically").click();
  await shot(page, "busy-3-modes");
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("tree").waitFor();
  await alive("with the side panel open");
  await shot(page, "busy-4-panel");
  for (const name of ["Terminal", "Changes", "Preview", "This PC"]) {
    await page.getByRole("tab", { name, exact: true }).click();
    await page.waitForTimeout(300);
    // Nothing is changed yet, so there is nothing to undo or commit.
    await alive(`in the tab ${name}`, name === "Changes" ? [/Undo|Commit/] : []);
  }
  await button("Close Terminal").click();
  await button("Close the side panel").click();

  step("every page of the settings works while it runs");
  await button("Settings").click();
  const nav = page.getByRole("navigation", { name: "Settings" });
  const pages = await nav.locator("button[aria-current], button:has(svg)").allInnerTexts();
  assert.ok(pages.length > 10, "the pages were found");
  for (const name of pages.slice(1)) {
    await nav.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(250);
    // Buttons that wait for something to be typed, or have nothing to clear.
    await alive(`on the page ${name}`, [
      /^(Save|Add|Clear|Delete|Remove|Older than 30 days$|All$)/,
    ]);
    assert.deepEqual(await flaws(page), [], name);
  }
  await nav.getByRole("button", { name: "Services", exact: true }).click();
  await shot(page, "busy-5-services");
  await button("Connect Requesty").click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await button("Disconnect").click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await page
    .getByText("A running task may be using this. Stop the task first, or wait until it is done.")
    .waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // Closing the settings with one press too many does not stop the work.
  await thinking.waitFor();

  step("the answer comes, and it writes files without a single question");
  letGo();
  await page.getByText("All is well.").waitFor({ timeout: 20_000 });
  assert.equal(await button("Allow").count(), 0);
  assert.ok(fs.existsSync(path.join(data, "Sample project", "package.json")));
  await shot(page, "busy-6-done");
  await button("More").last().click();
  await shot(page, "busy-7-more");
  await page.keyboard.press("Escape");
  step("Auto runs an ordinary command by itself, and still asks before installing");
  await button("Edit automatically").click();
  await page.getByRole("menuitem", { name: /^Auto/ }).click();
  await page.getByRole("textbox", { name: "Message the agent" }).fill("Run it");
  await button("Send").click();
  await button("Allow").waitFor({ timeout: 40_000 });
  await page.getByRole("button", { name: /^Ran node cat\.js/ }).waitFor();
  await page.getByText(/download and run software/).waitFor();
  await shot(page, "busy-9-auto");
  await button("Deny").click();
  await page.waitForTimeout(400);
  if (await button("Send").count()) await page.keyboard.press("Enter");

  await page.setViewportSize({ width: 720, height: 480 });
  await shot(page, "busy-8-small");
  assert.deepEqual(await flaws(page), []);
  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll checks during a running task passed.");
  failed = false;
} catch (e) {
  await shot(page, "busy-failure").catch(() => {});
  console.error("console problems:", problems, "asked:", asked.length);
  throw e;
} finally {
  letGo();
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  service.closeAllConnections();
  service.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  if (!failed) process.exit(0);
}
