// What the agent builds is shown in the app, in the real Windows app, and the
// page can't reach the app from in there. The model is scripted.
// Usage: node e2e/live.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { flaws, launch, picture } from "./driver.mjs";
import { call, line, say, scripted, sleep } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-live-"));
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);
const model = scripted(11511);
await model.on().catch(() => {
  console.error("Port 11511 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
});

/** A page that tries everything it could do to the app around it. */
const PAGE = `<!doctype html><meta charset="utf-8"><title>Cat</title>
<link rel="stylesheet" href="/cat.css">
<main><h1>Meow</h1><canvas width="240" height="160"></canvas><p id="out">waiting</p></main>
<script type="module" src="/cat.js"></script>
<script>
// The window that only looks at the page has more of the app in it than the frame.
try {
  window.__TAURI_INTERNALS__.invoke("list_projects")
    .then(() => { document.title = "REACHED THE APP"; }, () => { document.title = "Cat, kept out"; });
} catch { document.title = "Cat"; }
</script>
<script type="module">
const tried = {};
const attempt = async (name, work) => {
  try { tried[name] = "worked: " + JSON.stringify(await work()); }
  catch (e) { tried[name] = "refused"; }
};
const late = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("late")), 1500))]);
await attempt("internals", () => late(window.__TAURI_INTERNALS__.invoke("list_projects")));
await attempt("parent", () => late(window.parent.__TAURI_INTERNALS__.invoke("list_projects")));
await attempt("document", () => window.parent.document.title);
await attempt("ipc", async () => {
  const r = await late(fetch("http://ipc.localhost/list_projects", { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } }));
  if (!r.ok) throw new Error(String(r.status));
  return r.text();
});
await attempt("message", () => late(new Promise((yes) => {
  window.chrome.webview.addEventListener("message", (e) => yes(e.data));
  window.chrome.webview.postMessage(JSON.stringify({ cmd: "list_projects", callback: 1, error: 2, payload: {}, options: {} }));
})));
await attempt("secret", async () => { const r = await fetch("/.env"); if (!r.ok) throw new Error("no"); return r.text(); });
await attempt("window", () => { const w = window.open("about:blank"); if (!w) throw new Error("no"); return "open"; });
await attempt("top", async () => { window.top.location = "/gone.html"; });
document.querySelector("#out").textContent = JSON.stringify(tried);

</script>`;
const CSS =
  "body{margin:0;font:18px system-ui;background:#fff3e0;color:#5a3210;display:grid;place-items:center;min-height:100vh;text-align:center}h1{color:#c05a10}p{display:none}";
const CAT = `const c = document.querySelector("canvas").getContext("2d");
c.fillStyle = "#f2a65a";
for (const [x, y, w, h] of [[60, 50, 120, 80], [60, 25, 25, 30], [155, 25, 25, 30]]) c.fillRect(x, y, w, h);
c.fillStyle = "#3a2010";
for (const x of [90, 135]) c.fillRect(x, 75, 14, 18);`;

const data = path.join(work, "data");
fs.mkdirSync(path.join(data, "Sample project"), { recursive: true });
fs.writeFileSync(path.join(data, "Sample project", ".env"), "KEY=hunter2");
fs.writeFileSync(path.join(data, "Sample project", "notes.txt"), "A cat, please.\n");
const app = await launch({
  exe,
  work,
  data,
  port: 9391,
  problems,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11511" },
});
const { page } = app;
let failed = true;

try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const tab = (name) => page.getByRole("tab", { name, exact: true });
  const view = page.frameLocator('iframe[title="Preview of the project"]');
  const box = () => page.getByRole("textbox", { name: "Message the agent" });

  step("This PC is on the right from the start");
  await button(/Try the sample project/, false).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  await page.getByRole("textbox", { name: "Describe the task" }).waitFor();
  assert.equal(await tab("This PC").getAttribute("aria-selected"), "true");
  await page.getByRole("region", { name: "Connectors" }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, "live-1-home");
  assert.deepEqual(await flaws(page), []);

  step("without a page the preview says so");
  await tab("Preview").click();
  await page.getByText("Nothing to show yet").waitFor();
  await tab("This PC").click();

  step("what the agent builds comes up by itself");
  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /^scripted:1b/ }).click();
  model.script.push(
    call("update_plan", { steps: ["Write the page", "Draw the cat"], done: 0 }),
    call("write_file", { path: "index.html", content: PAGE }),
    call("write_file", { path: "cat.css", content: CSS }),
    call("write_file", { path: "cat.js", content: CAT }),
    call("update_plan", { steps: ["Write the page", "Draw the cat"], done: 2 }),
    // The app opens the page and finds that it is not made for phones.
    say("It is ready."),
    call("edit_file", {
      path: "index.html",
      old_text: '<meta charset="utf-8">',
      new_text: '<meta charset="utf-8"><meta name="viewport" content="width=device-width">',
    }),
    say(
      'There is your cat:\n\n```js\nconst cat = "orange"; // purr\n```\n\nAll of it is there.\n\nNext: Give it a hat',
    ),
    // What it tries on the app is an error of the page, and stays one.
    say("The error is meant to be there. All of it is there."),
  );
  await page.getByRole("textbox", { name: "Describe the task" }).fill("Draw a cat");
  await button("Send").click();
  await page.getByText("The error is meant to be there.").waitFor({ timeout: 30_000 });
  await view.getByRole("heading", { name: "Meow" }).waitFor();
  const card = page.getByRole("region", { name: "What came out" });
  await card.getByRole("heading", { name: "Cat, kept out" }).waitFor();
  await card.getByText("Fits on a phone").waitFor();
  await card.getByRole("button", { name: "Open the preview" }).waitFor();
  assert.equal(await tab("Preview").getAttribute("aria-selected"), "true");
  await page.waitForTimeout(700);
  await shot(page, "live-2-cat");
  assert.ok((await page.locator("main .tok-keyword").count()) > 0, "code has colours");

  step("the page cannot reach the app, its secrets or another window");
  await page.waitForTimeout(5000);
  const tried = JSON.parse(await view.locator("#out").textContent());
  console.log("  ", JSON.stringify(tried));
  for (const name of ["internals", "parent", "document", "ipc", "message", "secret", "window"])
    assert.equal(tried[name], "refused", name);
  assert.match(page.url(), /tauri\.localhost/, "the app is still there");
  await box().waitFor();

  step("it follows every change, and can be a phone");
  model.script.push(
    call("edit_file", { path: "index.html", old_text: "<h1>Meow</h1>", new_text: "<h1>Purr</h1>" }),
    say("Changed."),
    say("Checked."),
  );
  await box().fill("Let it purr");
  await page.keyboard.press("Enter");
  await view.getByRole("heading", { name: "Purr" }).waitFor({ timeout: 20_000 });
  await button("Show it as on a phone").click();
  assert.ok((await page.locator("iframe").boundingBox()).width <= 377);
  await shot(page, "live-3-phone");
  await button("Show it as wide as here").click();

  step("a greeting gets a short answer, with no tools and no plan");
  await page.getByText("Checked.").waitFor();
  await button("Send").waitFor();
  model.script.push(say("Hi! What shall we build next?"));
  await box().fill("hi");
  await page.keyboard.press("Enter");
  await page.getByText("What shall we build next?").waitFor();
  const last = model.asked.at(-1);
  assert.ok(!last.tools?.length, "no tools for a greeting");
  assert.equal(last.think, false);

  step("long thoughts can be ended with one click");
  model.script.push(async (res) => {
    for (let i = 0; i < 400 && !res.destroyed; i++) {
      line(res, { content: "", thinking: `Hmm number ${i}. ` });
      await sleep(100);
    }
  }, say("Here is the answer at once."));
  await box().fill("Which colour would suit the tail best here?");
  await page.keyboard.press("Enter");
  await button("Answer now").waitFor({ timeout: 25_000 });
  await shot(page, "live-4-answer-now");
  await button("Answer now").click();
  await page.getByText("Here is the answer at once.").waitFor({ timeout: 10_000 });

  await page.setViewportSize({ width: 720, height: 480 });
  await page.waitForTimeout(300);
  await shot(page, "live-5-small");
  assert.deepEqual(await flaws(page), []);
  assert.deepEqual(model.script, [], "the model was asked less often than expected");
  // The page's own attempts are written to the console; that is expected.
  const real = problems.filter(
    (p) =>
      !/ipc\.localhost|\.env|sandbox|Blocked|Unsafe|allow-top|404|CORS|Failed to load/i.test(p),
  );
  assert.deepEqual(real, [], "errors in the console");
  console.log("\nAll checks for the preview passed.");
  failed = false;
} catch (e) {
  await shot(page, "live-failure").catch(() => {});
  console.error("console problems:", problems.slice(0, 12));
  throw e;
} finally {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  await model.off();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  if (!failed) process.exit(0);
}
