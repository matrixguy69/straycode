// Measures the real app: start, memory, a huge project, a very long task, fast
// answers and typing in a large file. Runs on the invisible desktop.
// Usage: node e2e/measure.mjs [path to straycode.exe]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { launch } from "./driver.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-measure-"));
const data = path.join(work, "data");
const root = path.join(data, "Sample project");
const open = (fold = true) =>
  launch({ exe, work, data, port: 9341, fold, env: { OLLAMA_HOST: "127.0.0.1:11504" } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const show = (name, value) => console.log(`${name.padEnd(58)} ${value}`);
const powershell = (script) =>
  execFileSync("powershell", ["-NoProfile", "-Command", script], { windowsHide: true })
    .toString()
    .trim();

/** Private memory of the app and everything it started, in MB. */
function memory(pid) {
  const all = JSON.parse(
    powershell(
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,PrivatePageCount | ConvertTo-Json -Compress",
    ),
  );
  const family = [pid];
  for (const id of family) {
    for (const p of all) {
      if (p.ParentProcessId === id && !family.includes(p.ProcessId)) family.push(p.ProcessId);
    }
  }
  const of = (id) => all.find((p) => p.ProcessId === id)?.PrivatePageCount / 1048576;
  const sum = family.reduce((n, id) => n + of(id), 0);
  return `${Math.round(sum)} MB in ${family.length} processes, ${Math.round(of(pid))} MB of it ours`;
}

/** From the start of the process to the first picture on screen. */
async function startTime(app) {
  const painted = await app.page.evaluate(async () => {
    const paint = () => performance.getEntriesByName("first-contentful-paint")[0];
    for (let i = 0; i < 100 && !paint(); i++) await new Promise((r) => setTimeout(r, 20));
    return performance.timeOrigin + (paint()?.startTime ?? Number.NaN);
  });
  const born = Number(
    powershell(
      `[DateTimeOffset]::new((Get-Process -Id ${app.child.pid}).StartTime).ToUnixTimeMilliseconds()`,
    ),
  );
  return Math.round(painted - born);
}

/**
 * With PROFILE=1, records where the page spent its time during `work` and
 * prints the functions that took longest. Build without minifying to read it.
 */
async function profiled(page, name, work) {
  if (!process.env.PROFILE) return work();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  const result = await work();
  const { profile } = await cdp.send("Profiler.stop");
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  profile.samples.forEach((id, i) => {
    const f = byId.get(id).callFrame;
    const where = `${f.functionName || "(anonymous)"} ${f.url.split("/").pop()}:${f.lineNumber + 1}`;
    self.set(where, (self.get(where) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
  });
  const top = [...self.entries()]
    .filter(([w]) => !/^\((idle|program|garbage collector)\)/.test(w))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14);
  console.log(`  profile of "${name}":`);
  for (const [where, ms] of top) console.log(`    ${ms.toFixed(1).padStart(8)} ms  ${where}`);
  await cdp.detach();
  return result;
}

/**
 * Waits for text without the test tool's own search, which reads the whole page
 * many times a second and would itself make a long task stutter.
 */
const waitText = (page, text) =>
  page.waitForFunction((t) => document.body.textContent.includes(t), text, { polling: 100 });
const waitSend = (page) =>
  page.waitForFunction(() => !!document.querySelector('button[aria-label="Send"]'), null, {
    polling: 100,
  });

/**
 * Runs `work` and reports the longest time the page could not react, and the
 * frames the browser itself counted as slow (over 50 ms).
 */
async function stall(page, work) {
  await page.evaluate(() => {
    window.gap = 0;
    window.slow = [];
    let last = performance.now();
    window.gapTimer = setInterval(() => {
      const now = performance.now();
      window.gap = Math.max(window.gap, now - last - 10);
      last = now;
    }, 10);
    try {
      window.frames50 = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          const script = e.scripts.reduce((n, s) => n + s.duration, 0);
          const layout = e.styleAndLayoutStart
            ? e.startTime + e.duration - e.styleAndLayoutStart
            : 0;
          window.slow.push({
            ms: e.duration,
            script,
            layout,
            by: e.scripts.map((s) => s.invoker).join(", "),
          });
        }
      });
      window.frames50.observe({ type: "long-animation-frame" });
    } catch {}
  });
  await work();
  return page.evaluate(() => {
    clearInterval(window.gapTimer);
    window.frames50?.disconnect();
    const slow = window.slow;
    const worst = slow.reduce((a, b) => (b.ms > (a?.ms ?? 0) ? b : a), null);
    const of = worst
      ? ` (scripts ${Math.round(worst.script)}, style and layout ${Math.round(worst.layout)}${worst.by ? `, by ${worst.by.slice(0, 80)}` : ""})`
      : "";
    return `${Math.round(window.gap)} ms; ${slow.length} slow frames, worst ${Math.round(worst?.ms ?? 0)} ms${of}`;
  });
}

const close = async (app) => {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
};

let app;
let server;
try {
  const starts = [];
  for (let i = 0; i < 6; i++) {
    app = await open();
    starts.push(await startTime(app));
    if (i === 5) {
      await sleep(5000);
      show("Idle memory, no project", memory(app.child.pid));
    }
    await close(app);
  }
  show("Start to first picture, first time", `${starts[0]} ms`);
  show("Start to first picture, later", `${starts.slice(1).join(", ")} ms`);

  // A huge project, a file just under the limit, and a task with a long history.
  fs.mkdirSync(root, { recursive: true });
  for (let i = 0; i < 20_000; i++) {
    const dir = path.join(root, `src/folder${i % 100}`);
    if (i < 100) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `file${i}.ts`), `export const value${i} = ${i};\n`);
  }
  const lines = Array.from({ length: 80_000 }, (_, i) => `const a${i} = ${i * 7};`);
  fs.writeFileSync(path.join(root, "big.js"), `${lines.join("\n")}\n`);

  app = await open();
  let { page } = app;
  let started = Date.now();
  await page.getByRole("button", { name: /Try the sample project/ }).click();
  await page.getByRole("tab", { name: "Files" }).click();
  await page.getByRole("treeitem", { name: "big.js" }).waitFor();
  show("Open a project with 20,000 files", `${Date.now() - started} ms`);
  await sleep(3000);
  show("Memory with it open", memory(app.child.pid));
  started = Date.now();
  await page.getByRole("treeitem", { name: "big.js" }).click();
  await page.getByRole("textbox", { name: "Contents of big.js" }).waitFor();
  await page.locator(".cm-line", { hasText: "const a5 = 35;" }).waitFor();
  show(
    `Open a file of ${(fs.statSync(path.join(root, "big.js")).size / 1048576).toFixed(1)} MB`,
    `${Date.now() - started} ms`,
  );
  await page.getByRole("textbox", { name: "Contents of big.js" }).press("Control+Home");
  const keys = await page.evaluate(async () => {
    const box = document.querySelector(".cm-content");
    box.focus();
    const times = [];
    for (let i = 0; i < 40; i++) {
      const start = performance.now();
      document.execCommand("insertText", false, "x");
      await new Promise((r) => setTimeout(r));
      times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b);
  });
  show(
    "One key in that file",
    `${keys[20].toFixed(1)} ms usually, ${keys.at(-1).toFixed(1)} at worst`,
  );
  await close(app);

  const db = new DatabaseSync(path.join(data, "patchbay.db"));
  const project = db.prepare("SELECT id FROM projects").get().id;
  const now = Date.now();
  const task = db
    .prepare(
      "INSERT INTO tasks (project_id, request, files, created, updated, line, model) VALUES (?, 'A very long task', '[]', ?, ?, 0, 'scripted:1b') RETURNING id",
    )
    .get(project, now, now).id;
  const run = db
    .prepare(
      "INSERT INTO runs (task_id, state, model, mode, context, started, ended, filled) VALUES (?, 'done', 'scripted:1b', 'ask', 16384, ?, ?, 900) RETURNING id",
    )
    .get(task, now, now).id;
  const add = db.prepare("INSERT INTO steps (run_id, turn, body, created) VALUES (?, ?, ?, ?)");
  db.exec("BEGIN");
  add.run(run, 0, JSON.stringify({ kind: "user", text: "A very long task" }), now);
  for (let i = 0; i < 1500; i++) {
    const path = `src/folder${i % 100}/file${i}.ts`;
    const hunks = [
      Array.from({ length: 12 }, (_, n) => [n % 3 ? " " : "+", n + 1, `const line${n} = ${i};`]),
    ];
    const body =
      i % 3 === 0
        ? { kind: "say", text: `Step ${i}: **looking** at \`${path}\` next.`, cut: false }
        : {
            kind: "tool",
            call: { name: i % 3 === 1 ? "read_file" : "edit_file", args: { path } },
            state: "done",
            title: `File ${path}`,
            result: "text ".repeat(200),
            files:
              i % 3 === 1
                ? []
                : [{ path, does: "edit", diff: { added: 4, removed: 0, hunks, cut: false } }],
          };
    add.run(run, i + 1, JSON.stringify(body), now);
  }
  db.exec("COMMIT");
  db.close();

  const words = 6000;
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", async () => {
      if (req.url === "/api/tags")
        return res.end(JSON.stringify({ models: [{ name: "scripted:1b", size: 1e9 }] }));
      if (req.url === "/api/show")
        return res.end(
          JSON.stringify({
            capabilities: ["tools"],
            model_info: { "x.context_length": 32768 },
          }),
        );
      if (req.url !== "/api/chat") return res.end("{}");
      for (let i = 0; i < words; i++) {
        const content = i % 40 === 39 ? "end.\n\n" : `word${i} `;
        res.write(`${JSON.stringify({ message: { content }, done: false })}\n`);
        if (i % 20 === 0) await sleep(10);
      }
      res.end(
        `${JSON.stringify({ message: { content: "" }, done: true, prompt_eval_count: 900, eval_count: words })}\n`,
      );
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(11504, "127.0.0.1", resolve);
  });

  // All steps in sight, as while it works.
  app = await open(false);
  page = app.page;
  page.setDefaultTimeout(60_000);
  await page.getByRole("button", { name: /^Sample project/ }).click();
  const row = page
    .getByRole("navigation", { name: "Tasks" })
    .getByRole("button", { name: /^A very long task/ });
  await row.waitFor();
  started = Date.now();
  const opening = await stall(page, () =>
    profiled(page, "open a long task", async () => {
      await row.click();
      await waitText(page, "Step 1497:");
    }),
  );
  show("Open a task with 1,500 steps", `${Date.now() - started} ms, not reacting for ${opening}`);
  await sleep(2000);
  show("Memory with it open", memory(app.child.pid));
  const box = page.getByRole("textbox", { name: "Message the agent" });
  await box.fill("Write a lot");
  started = Date.now();
  const streaming = await stall(page, () =>
    profiled(page, "streaming", async () => {
      await page.keyboard.press("Enter");
      await waitText(page, "word5998");
      await waitSend(page);
    }),
  );
  show(
    `${words} words streamed into that task`,
    `${Date.now() - started} ms, not reacting for ${streaming}`,
  );
  started = Date.now();
  await page.getByRole("button", { name: "Show 150 earlier steps" }).click();
  await waitText(page, "Step 1209:");
  show("Show 150 earlier steps", `${Date.now() - started} ms`);
  const typing = await stall(page, () =>
    profiled(page, "typing", async () => {
      await box.focus();
      for (const key of "hello there") await page.keyboard.press(key === " " ? "Space" : key);
    }),
  );
  show("Typing a message in it", `not reacting for ${typing}`);

  // What moves: the side panel, pages of the settings, menus. All in the long task.
  const moving = await stall(page, async () => {
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Control+e");
      await sleep(350);
    }
  });
  show("Side panel in and out, 4 times", `not reacting for ${moving}`);
  await page.keyboard.press("Control+,");
  const paging = await stall(page, async () => {
    for (const name of ["Usage", "Services", "Connectors", "Skills", "Appearance", "Agent"]) {
      await page
        .getByRole("navigation", { name: "Settings" })
        .getByRole("button", { name, exact: true })
        .click();
      await sleep(350);
    }
  });
  show("Six pages of the settings", `not reacting for ${paging}`);
} finally {
  if (app) await close(app).catch(() => {});
  server?.closeAllConnections();
  server?.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
process.exit(0);
