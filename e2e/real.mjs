// A real model on a real service: nothing here is scripted except the steps a
// user takes. It needs a data folder where the owner connected OpenRouter in the
// app themselves; the key never passes through this script.
//
//   node e2e/real.mjs target/release/straycode.exe <data folder> <pictures folder>
//
// It answers every question with Allow, writes down what was asked and what the
// app recorded about each run (time, tokens, tools, the answer), and checks the
// result on disk. A model doing poorly is a finding, not a failure; the script
// fails only when the app is wrong.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { launch, picture } from "./driver.mjs";

const [exe, data, shots] = process.argv.slice(2);
if (!exe || !data) {
  console.error("Usage: node e2e/real.mjs <straycode.exe> <data folder> [pictures folder]");
  process.exit(2);
}
if (!fs.existsSync(path.join(data, "keys", "openrouter.key"))) {
  console.error("Connect OpenRouter in the app with this data folder first.");
  process.exit(2);
}

const root = path.join(data, "Sample project");
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });
const SPLIT = `function perPerson(bill, tip, people) {
  const total = bill + bill * (tip / 100);
  return total / people;
}
module.exports = { perPerson };
`;
const files = {
  "split.js": SPLIT,
  "split.test.js": `const test = require("node:test");
const assert = require("node:assert");
const { perPerson } = require("./split.js");
test("splits a bill", () => assert.equal(perPerson(100, 10, 2), 55));
test("nobody to split between", () => assert.equal(perPerson(100, 10, 0), null));
`,
  "package.json": '{\n  "name": "tips",\n  "scripts": { "test": "node --test" }\n}\n',
};
for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
const onDisk = (f) => fs.readFileSync(path.join(root, f), "utf8");
const testsPass = () => {
  try {
    execFileSync("node", ["--test"], { cwd: root, stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
};

const results = [];
const note = (what, value) => {
  console.log(`  ${what}: ${value}`);
  results.at(-1).notes.push(`${what}: ${value}`);
};
const step = (name) => {
  console.log(`- ${name}`);
  results.push({ name, notes: [] });
};

const problems = [];
const work = fs.mkdtempSync(path.join(data, "..", "real-run-"));
// Never the owner's own Ollama: no local model runs on their PC without asking.
const app = await launch({
  exe,
  work,
  data,
  port: 9361,
  problems,
  env: { OLLAMA_HOST: "127.0.0.1:11599" },
});
const { page } = app;
page.setDefaultTimeout(15_000);
const button = (name, exact = true) => page.getByRole("button", { name, exact });
const reply = () => page.getByRole("textbox", { name: "Message the agent" });
const shot = (name) => picture(page, shots, name);

/** Waits until the run is over, saying yes to every question. */
async function finish(limit = 6 * 60_000) {
  const start = Date.now();
  const asked = [];
  let quiet = 0;
  while (Date.now() - start < limit) {
    const allow = button("Allow");
    // Right after a click the old card stays a moment, its button disabled.
    if (await allow.isEnabled({ timeout: 300 }).catch(() => false)) {
      const card = await page
        .getByRole("group", { name: "The agent asks for permission" })
        .last()
        .innerText()
        .catch(() => "");
      asked.push(card.split("\n").slice(0, 2).join(" ").slice(0, 120) || "a question");
      await allow.click({ timeout: 2000 }).catch(() => {});
      quiet = 0;
      continue;
    }
    const working = await button("Stop")
      .isVisible()
      .catch(() => false);
    quiet = working ? 0 : quiet + 1;
    if (quiet >= 4) return { asked, timedOut: false };
    await page.waitForTimeout(500);
  }
  return { asked, timedOut: true };
}

/** What the app itself recorded about the latest run: counted, not guessed. */
async function lastRun() {
  return page.evaluate(async () => {
    const call = window.__TAURI_INTERNALS__.invoke;
    for (let id = 1; id < 20; id++) {
      const tasks = await call("list_tasks", { id }).catch(() => null);
      if (!tasks?.length) continue;
      const task = tasks.reduce((a, b) => (a.id > b.id ? a : b));
      const h = await call("task_history", { id, task: task.id });
      const run = h.runs.at(-1);
      const mine = h.steps.filter((s) => s.run === run.id);
      const said = mine.filter((s) => s.body.kind === "say").map((s) => s.body.text);
      const chosen = mine.find((s) => s.body.kind === "chosen")?.body;
      const tools = mine
        .filter((s) => s.body.kind === "tool")
        .map((s) => `${s.body.call.name}:${s.body.state}`);
      return {
        state: run.state,
        model: chosen ? `${chosen.model} (${chosen.why})` : run.model,
        seconds: run.ended ? ((run.ended - run.started) / 1000).toFixed(1) : null,
        tokens: `${run.tokens_read} read, ${run.tokens_written} written`,
        "tokens a second": run.write_ms
          ? (run.tokens_written / (run.write_ms / 1000)).toFixed(1)
          : null,
        tools: tools.join(", "),
        said: (said.at(-1) ?? "").replace(/\s+/g, " ").slice(0, 400),
        note: run.note,
      };
    }
    return null;
  });
}
const report = async () => {
  const r = await lastRun();
  for (const [k, v] of Object.entries(r ?? { run: "not found" })) if (v) note(k, v);
};
const ask = async (text) => {
  await reply().fill(text);
  await page.keyboard.press("Enter");
  const run = await finish();
  note("asked", run.asked.join(" | ") || "nothing");
  if (run.timedOut) note("waited", "6 minutes, gave up");
  await report();
};

try {
  step("opens the project and picks Free Auto");
  // The app may open the last project by itself; then a new task is enough.
  const sample = button(/Try the sample project/, false);
  const fresh = page.getByRole("textbox", { name: "Describe the task" });
  // The app restores the last task while it starts, which can win over a click.
  for (let i = 0; i < 10 && !(await fresh.isVisible()); i++) {
    await page.waitForTimeout(1000);
    if (await sample.isVisible()) await sample.click();
    else await page.locator("button", { hasText: "New chat" }).first().click();
  }
  await fresh.waitFor();
  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /^Free Auto/ }).click();

  step("a small real coding task: read, edit after a yes, run the tests");
  assert.equal(testsPass(), false, "the second test fails before the task");
  await page
    .getByRole("textbox", { name: "Describe the task" })
    .fill(
      "perPerson in split.js should return null when there is nobody to split between. Fix it and run the tests with npm test.",
    );
  await button("Send").click();
  const first = await finish();
  note("asked", first.asked.join(" | ") || "nothing");
  if (first.timedOut) note("waited", "6 minutes, gave up");
  await report();
  note("split.js changed", String(onDisk("split.js") !== SPLIT));
  note("tests pass now (checked by this script)", String(testsPass()));
  await shot("real-1-fix");

  step("creates a new file");
  await ask("Create NOTES.md with two sentences on what perPerson does. Don't change other files.");
  note("NOTES.md exists", String(fs.existsSync(path.join(root, "NOTES.md"))));
  await shot("real-2-create");

  step("a failing command, and what the model makes of it");
  await ask("Run `npm run lint` and tell me what happened. Don't fix anything.");
  await shot("real-3-failure");

  step("Stop while the model is writing");
  await reply().fill("Explain every line of split.test.js in detail, one paragraph per line.");
  await page.keyboard.press("Enter");
  await button("Stop").waitFor();
  await page.waitForTimeout(2500);
  const stopAt = Date.now();
  await button("Stop").click();
  await button("Stop").waitFor({ state: "hidden", timeout: 10_000 });
  note("stopped after", `${Date.now() - stopAt} ms`);
  await report();
  await shot("real-4-stopped");

  step("the key never shows up outside its encrypted file");
  // Closed first: the app keeps its database open while it runs.
  app.child.kill();
  await page.waitForTimeout(2000);
  const leaks = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "keys") walk(p);
      } else if (fs.statSync(p).size < 50e6 && fs.readFileSync(p).includes("sk-or-")) {
        leaks.push(p);
      }
    }
  };
  walk(data);
  note("files with something like a key in them", leaks.length ? leaks.join(", ") : "none");
  assert.deepEqual(leaks, []);

  note("window errors", problems.length ? problems.join(" | ") : "none");
} catch (e) {
  console.error("\nThe test stopped:", e.message.split("\n").slice(0, 4).join("\n"));
  await shot("real-failure").catch(() => {});
  process.exitCode = 1;
} finally {
  app.child.kill();
  if (shots) fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(
    path.join(shots ?? work, "real-results.json"),
    `${JSON.stringify(results, null, 2)}\n`,
  );
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
console.log("\nDone. Results above; nothing in them is scripted.");
