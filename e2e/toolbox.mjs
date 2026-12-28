// The toolbox in the real Windows app: a wish finds a program of this PC, one
// yes connects it, a missing one comes with its way to install, a tool that runs
// code is asked for every time, a key never shows up anywhere, and a program
// that dies is noticed. The "PC" is a test folder (PATCHBAY_TEST_PC), the
// engine a copy of Node called GDevelop.exe (the app asks only a program of that
// name), and the model is scripted. Nothing is installed: "Install it" is never
// pressed. Port 52520 must be free, so GDevelop must be closed.
// Usage: node e2e/toolbox.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { holding, until, writes } from "./common.mjs";
import { clear, flaws, launch, picture } from "./driver.mjs";
import { call, say, scripted } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-toolbox-"));
const data = path.join(work, "data");
const made = path.join(data, "projects");
/** Stands for this whole PC: only what a step puts there is installed. */
const pc = path.join(work, "pc");
const engineExe = path.join(pc, "AppData", "Local", "Programs", "GDevelop", "GDevelop.exe");
const engineScript = fileURLToPath(new URL("./mcp-engine.mjs", import.meta.url));
const PORT = 52520;
const KEY = "gd-test-hunter2hunter2";
const TOKEN = "bot-token-hunter2hunter2";
fs.mkdirSync(path.join(pc, "AppData", "Local"), { recursive: true });
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);

await new Promise((resolve) => {
  const probe = net.createServer();
  probe.once("error", () => {
    console.error(`Port ${PORT} is in use. Close GDevelop first: this test needs the port.`);
    process.exit(2);
  });
  probe.listen(PORT, "127.0.0.1", () => probe.close(resolve));
});
const model = scripted(11517);
await model.on();

/** Runs the stand-in engine as this program. Under another name the app must not ask it. */
async function engine(program) {
  const child = spawn(program, [engineScript, String(PORT), KEY], {
    stdio: ["ignore", "pipe", "inherit"],
    windowsHide: true,
  });
  const asks = [];
  let rest = "";
  child.stdout.on("data", (d) => {
    const lines = (rest + d).split("\n");
    rest = lines.pop();
    for (const l of lines) asks.push(JSON.parse(l));
  });
  await until(() => asks.some((a) => a.listening), "the stand-in engine listens");
  asks.length = 0;
  const stop = () =>
    new Promise((r) => {
      if (child.exitCode !== null || child.signalCode) return r();
      child.once("exit", r);
      child.kill();
    });
  process.once("exit", () => child.kill());
  return { asks, stop };
}

const app = await launch({
  exe,
  work,
  data,
  port: 9425,
  problems,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11517", PATCHBAY_TEST_PC: pc },
});
const { page } = app;
let server;
let failed = true;

try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const box = () => page.locator("[data-composer]").last();
  const list = page.getByRole("navigation", { name: "Tasks" });
  const form = (name) => page.getByRole("form", { name, exact: true });
  const asks = () => page.getByRole("group", { name: "The agent asks for permission" });
  const talk = async (text) => {
    await box().fill(text);
    await page.keyboard.press("Enter");
  };
  const system = () => model.asked.at(-1).messages[0].content;
  /** A new chat, a wish, and the one press that gives it a folder. */
  const wish = async (text) => {
    // Only one task at a time may use a model of this PC.
    await button("Stop", false).waitFor({ state: "detached", timeout: 30_000 });
    if (await list.getByRole("button", { name: "New chat", exact: true }).count())
      await list.getByRole("button", { name: "New chat", exact: true }).click();
    const without = button("New chat without a folder");
    if (await without.isVisible()) await without.click();
    await page.getByRole("heading", { name: /What's up\?$/ }).waitFor();
    await talk(text);
    await page
      .getByRole("region", { name: "Make a project" })
      .getByRole("button", { name: /^Make / })
      .click();
  };
  const folders = () => (fs.existsSync(made) ? fs.readdirSync(made) : []);
  const newest = () =>
    folders()
      .map((n) => path.join(made, n))
      .sort((a, b) => fs.statSync(b).birthtimeMs - fs.statSync(a).birthtimeMs)[0];

  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /^scripted:1b/ }).click();

  step("a missing program comes with its way to install, and nothing without a yes");
  await wish("make a platformer in gdevelop where a frog jumps");
  const install = form("Install GDevelop?");
  await install.waitFor({ timeout: 30_000 });
  await install
    .getByText("winget install --id GDevelop.GDevelop --exact", { exact: false })
    .waitFor();
  await install.getByText("A yes covers exactly this", { exact: false }).waitFor();
  for (const name of [
    "Install it",
    "Official page",

    "Make it for the browser",
    "No",
  ])
    await install.getByRole("button", { name, exact: true }).waitFor();
  // Only for a program the person has to fetch themselves.
  assert.equal(await install.getByRole("button", { name: "I have it: show where" }).count(), 0);
  assert.equal(await install.getByRole("button", { name: /always/i }).count(), 0);
  assert.equal(model.asked.length, 0, "asked before the model was");
  await shot(page, "toolbox-1-install");
  assert.deepEqual(await flaws(page), []);
  // In a test this opens no browser.
  await install.getByRole("button", { name: "Official page" }).click();
  assert.equal(await page.getByRole("alert").count(), 0);
  model.script.push(say("Then here is what to click, step by step."));
  await install.getByRole("button", { name: "No", exact: true }).click();
  await page.getByText("Then here is what to click").waitFor({ timeout: 30_000 });
  assert.match(system(), /GDevelop is NOT on this PC/);
  model.script.push(say("Still by hand."));
  await talk("add a second frog");
  await page.getByText("Still by hand.").waitFor({ timeout: 30_000 });
  assert.equal(await install.count(), 0, "a no counts for the whole task");

  step("or the same game is made for the browser, on the base");
  await wish("make a platformer in gdevelop where a cat jumps");
  await install.waitFor({ timeout: 30_000 });
  model.script.push(...writes("jump"), say("It is ready to play."));
  await install.getByRole("button", { name: "Make it for the browser" }).click();
  await page.getByText("It is ready to play.").waitFor({ timeout: 40_000 });
  for (const f of ["index.html", "kit.js", "knobs.js", "game.js"])
    assert.ok(fs.existsSync(path.join(newest(), f)), f);

  step("a wish finds the program that is in the test folder, and asks once");
  fs.mkdirSync(path.dirname(engineExe), { recursive: true });
  fs.copyFileSync(process.execPath, engineExe);
  // First another program answers at the engine's address.
  server = await engine(process.execPath);
  await wish("make a game in gdevelop where a dog runs");
  const connect = form("Use GDevelop for this?");
  await connect.waitFor({ timeout: 30_000 });
  await connect.getByText("It can change, test and save the project", { exact: false }).waitFor();
  await connect.getByText("Let AI agents connect", { exact: false }).waitFor();
  await connect.getByText("http://127.0.0.1:52520/mcp").waitFor();
  const yes = connect.getByRole("button", { name: "Yes, use it" });
  assert.ok(await yes.isDisabled(), "not without the key");
  assert.equal(await connect.getByRole("button", { name: /always/i }).count(), 0);
  assert.equal(server.asks.length, 0, "nothing is sent before the yes");
  await shot(page, "toolbox-2-connect");
  await connect.getByRole("textbox", { name: "Access key for GDevelop" }).fill(KEY);
  await yes.click();

  step("the key goes only to the program it was made for");
  const waiting = form("Waiting for GDevelop");
  await waiting.getByText("another program answers in its place", { exact: false }).waitFor({
    timeout: 20_000,
  });
  assert.equal(server.asks.length, 0, "nothing was sent to the other program");
  await shot(page, "toolbox-3-other-program");
  await server.stop();

  step("when the real one is there it goes on by itself");
  const asked = model.asked.length;
  /** Calls the engine's tool, however the app offers it this time. */
  const run = (before) => async (res) => {
    await before?.();
    const names = model.asked.at(-1).tools.map((t) => t.function.name);
    const input = { code: "1 + 1" };
    const next = names.includes("c_gdevelop_run_script")
      ? call("c_gdevelop_run_script", input)
      : call("use_connector_tool", { tool: "c_gdevelop_run_script", input });
    return next(res);
  };
  model.script.push(run(), say("The dog runs."));
  server = await engine(engineExe);

  step("a tool that runs code is asked for every time, with no 'always'");
  await asks().waitFor({ timeout: 30_000 });
  await asks().getByText("can run code", { exact: false }).waitFor();
  assert.equal(
    await asks()
      .getByRole("button", { name: /^Always/ })
      .count(),
    0,
  );
  assert.ok(!server.asks.some((a) => a.method === "tools/call"), "not before the yes");
  await shot(page, "toolbox-4-run");
  await asks().getByRole("button", { name: "Allow", exact: true }).click();
  await page.getByText("The dog runs.").waitFor({ timeout: 30_000 });
  assert.ok(model.asked.length >= asked + 2);
  assert.ok(
    server.asks.every((a) => a.auth === `Bearer ${KEY}`),
    "the key is in the header",
  );
  assert.ok(
    server.asks.every((a) => !a.body.includes(KEY)),
    "and nowhere else",
  );
  assert.match(model.lastTold(), /ran with \[key\]/, "its own key never comes back");

  step("the same tool asks again, and the yes to the program is not asked twice");
  model.script.push(run(), say("Again done."));
  await talk("run it once more");
  await asks().waitFor({ timeout: 30_000 });
  assert.equal(await connect.count(), 0);
  await asks().getByRole("button", { name: "Allow", exact: true }).click();
  await page.getByText("Again done.").waitFor({ timeout: 30_000 });

  step("a program that dies in the middle is noticed, and the model is told");
  model.script.push(
    run(() => server.stop()),
    say("GDevelop is gone, so I stop here."),
  );
  await talk("run it a third time");
  await asks().waitFor({ timeout: 30_000 });
  await asks().getByRole("button", { name: "Allow", exact: true }).click();
  await page.getByText("GDevelop is gone, so I stop here.").waitFor({ timeout: 30_000 });
  assert.match(model.lastTold(), /could not be reached/);

  step("the next time it waits and says why, and one can go on without it");
  await talk("make the dog bigger");
  await waiting.getByText("could not be reached", { exact: false }).waitFor({ timeout: 20_000 });
  await shot(page, "toolbox-5-waiting");
  model.script.push(say("Then I explain it."));
  await waiting.getByRole("button", { name: "Go on without it" }).click();
  await page.getByText("Then I explain it.").waitFor({ timeout: 30_000 });

  step("the settings show that it has its key, not the key");
  await page.keyboard.press("Control+,");
  await button("Connectors").click();
  await page.getByText("Has its key").first().waitFor();
  assert.ok(!(await page.locator("body").innerText()).includes(KEY));
  await button("Back to app").click();

  step("a key for the project goes into a field, never into the chat");
  await wish("make me a discord bot");
  model.script.push(
    call("ask_for_key", { name: "DISCORD_TOKEN", reason: "The bot signs in with it" }),
    say("I have what I need."),
  );
  const keyCard = form("The agent asks for a key");
  await keyCard.waitFor({ timeout: 40_000 });
  await keyCard.getByRole("textbox").fill(TOKEN);
  await shot(page, "toolbox-6-key");
  await keyCard.getByRole("button", { name: "Save the key" }).click();
  await page.getByText("I have what I need.").waitFor({ timeout: 30_000 });
  assert.ok(fs.readFileSync(path.join(newest(), ".env"), "utf8").includes(TOKEN));

  assert.deepEqual(model.script, [], "the model was asked less often than expected");
  assert.deepEqual(problems, [], "errors in the console");

  step("no key is in the chat, in what the model got, in the database or in a log");
  const env = (f) => path.basename(f) === ".env" || f === engineExe;
  for (const secret of [KEY, TOKEN]) {
    assert.ok(!(await page.locator("body").innerText()).includes(secret));
    assert.ok(!JSON.stringify(model.asked).includes(secret));
    assert.deepEqual(holding(work, secret, env), []);
  }

  app.child.kill();
  await app.exited;
  // What the web view still held is free now.
  for (const secret of [KEY, TOKEN]) assert.deepEqual(holding(work, secret, env), []);
  console.log("\nAll checks of the toolbox passed.");
  failed = false;
} catch (e) {
  console.error(e);
  await shot(page, "toolbox-failure").catch(() => {});
  console.error(
    "console:",
    problems.slice(0, 8),
    "last told:",
    model.asked.at(-1)?.messages.at(-1),
  );
} finally {
  await server?.stop();
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  await model.off().catch(() => {});
  if (!failed) clear(work);
}
process.exit(failed ? 1 : 0);
