// Several tasks at once, in the real Windows app: the second one gets its own
// copy of the project, and its changes come back only after a yes. Two models
// are scripted: one "on this PC" and one "online", both on this PC.
// Usage: node e2e/several.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { launch, picture } from "./driver.mjs";
import { call, say, scripted } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-several-"));
const data = path.join(work, "data");
const root = path.join(data, "Sample project");
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, "shared.txt"), "start\n");
const here = (name) => {
  const file = path.join(root, name);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
};
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);

const model = scripted(11508);
await model.on().catch(() => {
  console.error("Port 11508 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
});

// The online one speaks the OpenAI format, at the place of Kilo.
const online = [];
const told = [];
const sse = (parts) => (res) => {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const p of parts) res.write(`data: ${JSON.stringify(p)}\n\n`);
  res.end("data: [DONE]\n\n");
};
const usage = { choices: [], usage: { prompt_tokens: 900, completion_tokens: 20 } };
const tells = (text) =>
  sse([
    { choices: [{ delta: { content: text } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
    usage,
  ]);
const calls = (name, args) =>
  sse([
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id: "x", function: { name, arguments: JSON.stringify(args) } },
            ],
          },
        },
      ],
    },
    { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
    usage,
  ]);
const service = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => {
    body += d;
  });
  req.on("end", () => {
    if (req.url === "/api/gateway/models") {
      const free = {
        id: "free/one:free",
        name: "free/one:free",
        context_length: 128_000,
        supported_parameters: ["tools"],
        pricing: { prompt: "0", completion: "0", request: "0" },
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ data: [free] }));
    }
    if (req.url !== "/api/gateway/chat/completions") {
      res.statusCode = 404;
      return res.end("{}");
    }
    told.push(JSON.parse(body));
    const next = online.shift();
    if (!next) {
      res.statusCode = 500;
      return res.end('{"error":{"message":"the script is over"}}');
    }
    next(res);
  });
});
await new Promise((r) => service.listen(0, "127.0.0.1", r));

/** An answer that waits until the test lets it go. */
const held = (answer) => {
  let open;
  const gate = new Promise((r) => {
    open = r;
  });
  const wait = async (res) => {
    await gate;
    await answer(res);
  };
  return { wait, open };
};

const app = await launch({
  exe,
  work,
  data,
  port: 9361,
  problems,
  env: {
    GIT_CONFIG_GLOBAL: "NUL",
    OLLAMA_HOST: "127.0.0.1:11508",
    PATCHBAY_TEST_ORIGIN: `http://127.0.0.1:${service.address().port}`,
  },
});
const { page } = app;
let failed = true;
try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const tasks = page.getByRole("navigation", { name: "Tasks" });
  const pick = async (name) => {
    await button(/^Model:/, false).click();
    await page.getByRole("menuitem", { name }).first().click();
  };
  const describe = page.getByRole("textbox", { name: "Describe the task" });
  const copy = page.getByRole("region", { name: "Own copy" });
  const comes = page.getByRole("list", { name: "What comes into the project" });
  const until = async (what, why) => {
    for (let i = 0; i < 100; i++) {
      if (await what()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.fail(why);
  };

  step("a second service, so two models can work at once");
  await button(/Try the sample project/, false).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  await describe.waitFor();
  await page.keyboard.press("Control+,");
  await button("Services").click();
  await page
    .getByRole("textbox", { name: /search/i })
    .last()
    .fill("kilo");
  await button("Connect Kilo Gateway").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: /18 or older/ }).check();
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await button("Back to app").click();

  step("one task works in the project itself");
  const first = held(call("write_file", { path: "shared.txt", content: "first task\n" }));
  // A file that is there has to be read before it is written.
  model.script.push(call("read_file", { path: "shared.txt" }), first.wait);
  await describe.fill("Write the first task");
  await pick(/^scripted:1b/);
  await button("Send").click();
  await until(() => model.asked.length === 2, "the first task did not get to its second answer");

  step("another one on this PC's model is refused, online it goes on in its own copy");
  await page.keyboard.press("Control+N");
  await describe.fill("Write the second task");
  await page.getByText("this one gets its own copy", { exact: false }).waitFor();
  await shot(page, "several-1-hint");
  await button("Send").click();
  await page.getByText("Two at once could freeze it", { exact: false }).waitFor();
  await pick(/free\/one:free/);
  online.push(
    calls("read_file", { path: "shared.txt" }),
    calls("write_file", { path: "shared.txt", content: "second task\n" }),
    calls("write_file", { path: "folder/new.txt", content: "new\n" }),
    tells("The second task is done."),
    tells("I looked again: the second task is done."),
  );
  await button("Start").click();
  await page.getByText("got its own copy of the project", { exact: false }).waitFor();
  await page.getByText("I looked again: the second task is done.").waitFor();
  assert.equal(here("shared.txt"), "start\n");
  assert.equal(here("folder/new.txt"), null);
  assert.ok(
    told.at(-1).messages.some((m) => String(m.content).includes("You work in a copy")),
    "the model was not told that it works in a copy",
  );
  await copy.getByText("This task has its own copy").waitFor();
  await tasks.getByText(/own copy/).waitFor();

  step("nothing comes in while the project is being changed");
  await copy.getByRole("button", { name: "Bring into project" }).click();
  await comes.getByText("folder/new.txt").waitFor();
  await copy
    .getByText("Another task is changing the project right now", { exact: false })
    .waitFor();
  assert.ok(await copy.getByRole("button", { name: "Bring 2 files in" }).isDisabled());
  await shot(page, "several-2-both-running");

  step("the first task goes on by itself, and what both changed is shown");
  model.script.push(say("The first task is done."), say("The first task is really done."));
  first.open();
  await until(() => here("shared.txt") === "first task\n", "the first task did not write");
  await tasks
    .getByText(/^Done.*1 file/)
    .first()
    .waitFor();
  await copy.getByText("The copy is removed afterwards", { exact: false }).waitFor();
  // The list is from before the first task wrote: refused, and shown anew.
  await copy.getByRole("button", { name: "Bring 2 files in" }).click();
  await copy.getByText("Changed in both").waitFor();
  assert.equal(here("folder/new.txt"), null);
  await shot(page, "several-3-both-changed");
  await page.setViewportSize({ width: 720, height: 480 });
  await shot(page, "several-3b-small");
  await page.setViewportSize({ width: 1200, height: 780 });
  await copy.getByRole("button", { name: "Keep mine for those" }).click();
  await copy.waitFor({ state: "detached" });
  assert.equal(here("shared.txt"), "first task\n");
  assert.equal(here("folder/new.txt"), "new\n");
  await until(
    () =>
      !fs.existsSync(path.join(data, "copies")) ||
      !fs.readdirSync(path.join(data, "copies")).length,
    "the copy is still on the disk",
  );
  await button("Undo changes").last().click();
  await until(() => here("folder/new.txt") === null, "the changes did not go back");
  assert.equal(here("shared.txt"), "first task\n");

  step("a copy can be thrown away");
  await tasks
    .getByRole("button", { name: /Write the first task/ })
    .first()
    .click();
  const third = held(say("Nothing more to do."));
  model.script.push(third.wait);
  await page.getByRole("textbox", { name: "Message the agent" }).fill("Anything else?");
  await button("Send").click();
  await until(() => model.asked.length === 5, "the first task did not go on");
  await page.keyboard.press("Control+N");
  await describe.fill("Write the third task");
  await pick(/free\/one:free/);
  online.push(
    calls("write_file", { path: "wrong.txt", content: "wrong\n" }),
    tells("The third task is done."),
    tells("Yes, the third task is done."),
  );
  await button("Send").click();
  await page.getByText("Yes, the third task is done.").waitFor();
  await copy.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard copy" }).click();
  await copy.waitFor({ state: "detached" });
  assert.equal(here("wrong.txt"), null);
  third.open();
  await until(async () => !(await tasks.getByText(/Working/).count()), "it is still working");

  assert.deepEqual(online, [], "the online model was asked less often than expected");
  assert.deepEqual(model.script, [], "the model on this PC was asked less often than expected");
  assert.deepEqual(problems, [], "errors in the console");
  failed = false;
} catch (e) {
  await shot(page, "several-failure").catch(() => {});
  console.error("console problems:", problems);
  throw e;
} finally {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  await model.off();
  service.close();
  service.closeAllConnections();
  if (!failed) fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log("\nAll checks for several tasks passed.");
