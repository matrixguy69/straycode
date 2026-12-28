// "My things": rename (shown everywhere), copy, delete to the Recycle Bin,
// "Remove from the list" for a project elsewhere, the keyboard alone, forty
// things and a small window. In the real Windows app, without a model. The
// deleted test folder stays in this PC's Recycle Bin.
// Usage: node e2e/things.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { invoke, tabTo, until } from "./common.mjs";
import { clear, flaws, launch, picture } from "./driver.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
// The long form of the path: the Recycle Bin remembers where a folder really was.
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-things-")));
const data = path.join(work, "data");
const made = path.join(data, "projects");
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);

const app = await launch({
  exe,
  work,
  data,
  port: 9420,
  problems,
  coder: false,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11598" },
});
const { page } = app;
let failed = true;

/** Names of what lies in the Recycle Bin and came from this folder. */
const binned = (from) =>
  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      "(New-Object -ComObject Shell.Application).NameSpace(10).Items() | Where-Object { $_.ExtendedProperty('System.Recycle.DeletedFrom') -eq $env:FROM } | ForEach-Object { $_.Name }",
    ],
    { env: { ...process.env, FROM: from }, encoding: "utf8" },
  );

try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const main = page.getByRole("main");
  const row = (name) => main.getByRole("option", { name });
  const menu = page.getByRole("menu", { name: "What to do with it" });
  const item = (name) => menu.getByRole("menuitem", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const folders = () => fs.readdirSync(made).sort();
  const mine = async () => {
    await button("My things").click();
    await page.getByRole("heading", { name: "My things" }).waitFor();
  };
  const more = (name) => button(`More for ${name}`);
  const reload = async () => {
    await page.reload();
    await button("Close window").waitFor({ timeout: 30_000 });
    await mine();
  };

  step("with one thing there is one row and no search");
  await invoke(page, "open_starter", { starter: "snake", fresh: false });
  await reload();
  await row(/^Snake/)
    .first()
    .waitFor();
  assert.equal(await page.getByRole("searchbox", { name: "Find something" }).count(), 0);
  await shot(page, "things-1-one");
  assert.deepEqual(await flaws(page), []);

  step("a new name is shown everywhere, and the folder keeps its own");
  await row(/^Snake/)
    .first()
    .click({ button: "right" });
  await item("Rename").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Cat of prey");
  await dialog.getByRole("button", { name: "Rename" }).click();
  await row(/^Cat of prey/).waitFor();
  await main.getByRole("heading", { name: "Cat of prey" }).waitFor();
  assert.deepEqual(folders(), ["snake"]);
  const [first] = await invoke(page, "list_projects");
  assert.equal(first.given, "Cat of prey");
  await shot(page, "things-2-renamed");
  await row(/^Cat of prey/).dblclick();
  await page.getByRole("heading", { name: "Cat of prey", level: 1 }).waitFor({ timeout: 20_000 });
  await button(/^Straycode/, false).click();
  await page
    .getByRole("region", { name: "Ideas and games" })
    .getByRole("button", { name: "Go on with Cat of prey" })
    .waitFor();
  await button("Yours").click();
  await page
    .getByRole("dialog", { name: "Yours" })
    .getByRole("option", { name: /^Cat of prey/ })
    .waitFor();
  await shot(page, "things-3-renamed-street");
  await page.keyboard.press("Escape");

  step("a copy is a second folder with the same files, and is chosen at once");
  await mine();
  await more("Cat of prey").click();
  await item("Make a copy").click();
  await row(/^Cat of prey copy/).waitFor();
  await until(() => folders().length === 2, "a second folder");
  const copy = folders().find((n) => n !== "snake");
  for (const f of fs.readdirSync(path.join(made, "snake")))
    assert.equal(
      fs.readFileSync(path.join(made, copy, f), "utf8"),
      fs.readFileSync(path.join(made, "snake", f), "utf8"),
      f,
    );
  assert.equal(await row(/^Cat of prey copy/).getAttribute("aria-selected"), "true");
  await shot(page, "things-4-copied");

  step("delete asks first, and then the folder is in the Recycle Bin");
  await more("Cat of prey copy").click();
  await item("Delete").click();
  await dialog.getByText("Recycle Bin", { exact: false }).waitFor();
  await shot(page, "things-5-delete");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  assert.equal(folders().length, 2, "cancel deletes nothing");
  await more("Cat of prey copy").click();
  await item("Delete").click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await until(() => folders().length === 1, "the folder is gone");
  await row(/^Cat of prey copy/).waitFor({ state: "detached" });
  assert.match(binned(made), new RegExp(copy), "it went to the Recycle Bin");

  step("a project elsewhere is only taken off the list");
  await invoke(page, "open_sample");
  await reload();
  await row(/^Sample project/).click({ button: "right" });
  await item("Remove from the list").waitFor();
  assert.equal(await item("Delete").count(), 0, "nothing outside our home is deleted");
  await shot(page, "things-6-elsewhere");
  await item("Remove from the list").click();
  await dialog.getByText("stay where they are", { exact: false }).waitFor();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await row(/^Sample project/).waitFor({ state: "detached" });
  assert.ok(fs.readdirSync(path.join(data, "Sample project")).length, "its files are untouched");

  step("everything works with the keyboard alone");
  await reload();
  // The chosen row has the keyboard.
  await until(
    () => page.evaluate(() => document.activeElement?.getAttribute("role") === "option"),
    "a row has the keyboard",
  );
  await tabTo(page, /^More for Cat of prey/);
  await page.keyboard.press("Enter");
  await menu.waitFor();
  await tabTo(page, /^Rename$/, "ArrowDown");
  await page.keyboard.press("Enter");
  await dialog.getByRole("textbox", { name: "Name" }).waitFor();
  // The old name is selected, so typing replaces it.
  await page.keyboard.type("Keys only");
  await page.keyboard.press("Enter");
  await row(/^Keys only/).waitFor();
  await tabTo(page, /^More for Keys only/);
  await page.keyboard.press("Enter");
  await tabTo(page, /^Make a copy$/, "ArrowDown");
  await page.keyboard.press("Enter");
  await row(/^Keys only copy/).waitFor();
  await tabTo(page, /^More for Keys only copy/);
  await page.keyboard.press("Enter");
  // "Delete" comes a moment after the menu: the app looks where the folder is.
  await item("Delete").waitFor();
  await tabTo(page, /^Delete$/, "ArrowDown");
  await page.keyboard.press("Enter");
  await dialog.waitFor();
  // Cancel has the keyboard: Enter alone deletes nothing.
  await page.keyboard.press("Enter");
  await dialog.waitFor({ state: "detached" });
  assert.equal(folders().length, 2);
  await tabTo(page, /^More for Keys only copy/);
  await page.keyboard.press("Enter");
  await item("Delete").waitFor();
  await tabTo(page, /^Delete$/, "ArrowDown");
  await page.keyboard.press("Enter");
  await dialog.waitFor();
  await tabTo(page, /^Delete$/);
  await page.keyboard.press("Enter");
  await until(() => folders().length === 1, "deleted by keyboard");
  await until(
    () => page.evaluate(() => document.activeElement?.getAttribute("role") === "option"),
    "a row has the keyboard again",
  );

  step("forty things are found by name, and the list scrolls to the last");
  const project = (await invoke(page, "list_projects")).find((p) => p.given === "Keys only");
  for (let n = 2; n <= 40; n++)
    await invoke(page, "copy_thing", {
      id: project.id,
      name: `Thing ${String(n).padStart(2, "0")}`,
    });
  await reload();
  const rows = main.getByRole("listbox", { name: "My things" }).getByRole("option");
  await until(async () => (await rows.count()) >= 40, "forty rows");
  await shot(page, "things-7-forty");
  assert.deepEqual(await flaws(page), []);
  await rows.first().focus();
  await page.keyboard.press("End");
  assert.ok(
    await rows.last().evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1),
  );
  const find = page.getByRole("searchbox", { name: "Find something" });
  await find.fill("thing 37");
  await until(async () => (await rows.count()) === 1, "one is found");
  await find.fill("nothing is called this");
  await page.getByText("Nothing here is called that.").waitFor();
  await find.press("Escape");
  await until(async () => (await rows.count()) >= 40, "all are back");
  await find.fill("thing 37");
  await find.press("Enter");
  await page.getByRole("heading", { name: "Thing 37", level: 1 }).waitFor({ timeout: 20_000 });

  step("the same in a window of 720 x 480");
  await page.setViewportSize({ width: 720, height: 480 });
  await button(/^Straycode/, false).click();
  // The way home takes a moment, and would take "My things" with it.
  await button("Games").waitFor();
  await mine();
  await until(async () => (await rows.count()) >= 40, "forty rows");
  await page.waitForTimeout(400);
  await shot(page, "things-8-small");
  assert.deepEqual(await flaws(page), []);
  await rows.first().click({ button: "right" });
  await item("Rename").waitFor();
  const box = await menu.boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 721 && box.y + box.height <= 481);
  await shot(page, "things-9-small-menu");
  await page.keyboard.press("Escape");
  await page.getByRole("searchbox", { name: "Find something" }).fill("thing 12");
  await rows.first().click();
  await page.getByRole("heading", { name: "Thing 12", level: 1 }).waitFor({ timeout: 20_000 });
  assert.deepEqual(await flaws(page), []);

  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll checks of My things passed.");
  failed = false;
} catch (e) {
  console.error(e);
  await shot(page, "things-failure").catch(() => {});
  console.error("console:", problems.slice(0, 8));
} finally {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  if (!failed) clear(work);
}
process.exit(failed ? 1 : 0);
