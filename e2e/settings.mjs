// The beginner's settings in the real Windows app: each row does what it says,
// also after a restart, and sound, volume, mood, keys, calm and name reach the
// game. Two buttons are only checked for being there, because in a test they
// would open a window on the user's desktop or a dialog. No model.
// Usage: node e2e/settings.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { invoke, saved, until } from "./common.mjs";
import { clear, flaws, launch, picture } from "./driver.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-settings-"));
const data = path.join(work, "data");
const made = path.join(data, "projects");
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);

let app;
let page;
let port = 9421;
/** Starts the app, closing it properly first if it runs. Each start has a port of its own. */
async function start() {
  if (app) {
    await page.waitForTimeout(800);
    await page.getByRole("button", { name: "Close window" }).click();
    await app.exited;
    await app.browser.close().catch(() => {});
  }
  app = await launch({
    exe,
    work,
    data,
    port: port++,
    problems,
    coder: false,
    env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11516" },
  });
  page = app.page;
}

const button = (name, exact = true) => page.getByRole("button", { name, exact });
const nav = () => page.getByRole("navigation", { name: "Settings" });
const open = async (label) => {
  // The gear, not Ctrl and comma: a game that has the keyboard keeps the keys.
  if (!(await nav().count())) await button("Settings").click();
  await nav().getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("region", { name: label, exact: true }).waitFor();
};
const back = () => button("Back to app").click();
const group = (name) => page.getByRole("radiogroup", { name, exact: true });
/** The choices are radios drawn as words. */
const choose = (name, word) => group(name).getByText(word, { exact: true }).click();
const chosen = (name, word) => group(name).getByRole("radio", { name: word, exact: true });
const select = (name, value) =>
  page.getByLabel(name, { exact: true }).selectOption({ label: value });
const toggle = (name) => page.getByRole("switch", { name, exact: true });
const set = async (name, on) => {
  if ((await toggle(name).isChecked()) !== on) await toggle(name).click();
};

const frame = () => page.frameLocator("main iframe");
/** What the running game was told and does with it. These are the starters' own tools. */
const game = () =>
  frame()
    .locator("body")
    .evaluate(() => ({
      volume: prefs.volume,
      name: prefs.name,
      calm,
      sound: window.KNOBS.sound.value,
      w: wayOf({ key: "w" }),
      up: wayOf({ key: "ArrowUp" }),
      speed: window.KNOBS.speed.value,
    }));
const play = async (starter = "Snake") => {
  await button(/^Straycode/, false).click();
  await button("Games").click();
  await page
    .getByRole("dialog", { name: "Games" })
    .getByRole("option", { name: new RegExp(`^${starter}`) })
    .dblclick();
  await frame().locator("canvas").first().waitFor({ timeout: 20_000 });
};
const told = async (wanted, what) =>
  until(
    async () => {
      const now = await game().catch(() => null);
      return !!now && Object.entries(wanted).every(([k, v]) => now[k] === v);
    },
    `${what}: ${JSON.stringify(await game().catch(String))}`,
  );

let failed = true;
try {
  await start();
  const ratio = await page.evaluate(() => devicePixelRatio);

  step("every page stands and has nothing cut off, also small");
  for (const label of ["You", "Look", "Games", "AI", "My stuff", "Keys", "Notices", "About"]) {
    await open(label);
    await page.waitForTimeout(200);
    assert.deepEqual(await flaws(page), [], label);
    await shot(page, `settings-1-${label.replace(" ", "-").toLowerCase()}`);
    await page.setViewportSize({ width: 720, height: 480 });
    await page.waitForTimeout(200);
    assert.deepEqual(await flaws(page), [], `${label}, small`);
    await page.setViewportSize({ width: 1200, height: 780 });
  }

  step("how you use it, your name and what opens");
  await open("You");
  await button(/^Coder.*Folders, a terminal/, false).click();
  await back();
  await page.getByRole("navigation", { name: "Tasks" }).waitFor();
  await button("Beginner").click();
  await button("Games").waitFor();
  await open("You");
  await page.getByLabel("What games call you").fill("Ada");

  step("sound, volume, mood, keys and calm are chosen, and reach the game");
  await open("Games");
  await choose("Sound in games", "On");
  await choose("How loud", "25 %");
  await choose("Mood", "Insane");
  await choose("Move with", "Arrow keys");
  await choose("Shaking and flashing", "Less");
  await back();
  await play();
  await told(
    { volume: 0.25, name: "Ada", calm: true, sound: true, w: null, up: "up", speed: 9 },
    "the first game",
  );
  await open("Games");
  await choose("Move with", "W A S D");
  await choose("Shaking and flashing", "All of it");
  await choose("Sound in games", "Off");
  assert.equal(await group("How loud").count(), 0, "no volume without sound");
  await back();
  await told({ w: "up", up: null, calm: false, sound: false }, "back in the game");

  step("the sound button above a running game is the same switch");
  await button("Turn the sound on").click();
  await told({ sound: true }, "switched on in the game");
  assert.equal((await saved(page)).gameSound, "on");

  step("a mood never touches what somebody changed");
  const speed = page.getByRole("main").getByRole("slider", { name: "Speed" });
  await speed.focus();
  await page.keyboard.press("ArrowLeft");
  await told({ speed: 8 }, "turned by hand");
  await page.waitForTimeout(800);
  await open("Games");
  await choose("Mood", "Chill");
  await back();
  await play();
  await told({ speed: 8 }, "it stayed");

  step("Movement under Look makes games calm, unless Games says otherwise");
  await open("Games");
  await choose("Shaking and flashing", "Like the app");
  await open("Look");
  await select("Movement", "As little as possible");
  await back();
  await told({ calm: true }, "calm as the app is");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), "less");

  step("a game can start in full screen, and stand alone or not");
  await open("Games");
  await set("Start in full screen", true);
  await set("Only the game", false);
  await back();
  await play("Rooftop cat");
  await button("Full screen").waitFor({ state: "detached" });
  await shot(page, "settings-2-full");
  // The button, not Esc: a key sent by a test doesn't end a real full screen.
  await button("Leave full screen").click();
  await button("Full screen").waitFor();
  await frame().locator("canvas").first().click();
  await page.waitForTimeout(800);
  assert.equal(await page.locator("main[data-alone=true]").count(), 0, "the panel stays");

  step("best scores start from zero after one yes");
  await frame()
    .locator("body")
    .evaluate(() => {
      save("best Test", 7);
      tell("over", 7, "points", "best Test");
    });
  await page.waitForTimeout(2500);
  await open("Games");
  // Off again, so that the steps after this one have their buttons.
  await set("Start in full screen", false);
  await button("Clear all").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await button("Clear all").click();
  await dialog.getByRole("button", { name: "Clear them" }).click();
  await page.getByText("Cleared in 1 game").waitFor();

  step("colours, sizes, the street and the pet");
  await open("Look");
  await group("Theme").getByText("Midnight", { exact: true }).click();
  await group("Colour").locator('label[data-tip="Green"]').click();
  // The test's own window size hides the zoom, so it is seen after the restart.
  await select("Size of everything", "125 %");
  await select("Text size in talks", "Large");
  await select("Width of talks", "Wide");
  await choose("Time of day", "Night");
  await choose("Weather", "Rain");
  await choose("Who sits on the message box", "Bunny");
  assert.equal(await group("Its coat").count(), 0, "only a cat has a coat");
  await choose("Who sits on the message box", "Cat");
  await choose("Its coat", "Smoke");
  await set("Let it talk", false);
  const dataset = () => page.evaluate(() => ({ ...document.documentElement.dataset }));
  assert.equal((await dataset()).theme, "midnight");
  assert.equal((await dataset()).accent, "green");
  await shot(page, "settings-3-look");

  step("what leaves this PC: the switch, and every other service one press away");
  await open("AI");
  await set("Only think on this PC", true);
  await page.getByText("Only thinking on this PC is allowed.", { exact: false }).first().waitFor();
  await button("Show all").click();
  assert.ok(await button("Connect ChatGPT").isDisabled());
  await button("Only the simple ways").click();

  step("my stuff: where it is, a badge on what is sent, and old versions");
  await open("My stuff");
  await page.getByText(made, { exact: false }).waitFor();
  await button("Open their folder").click();
  // In a test this one would open a window on the user's desktop, so it is only seen.
  await button("Open the folder").waitFor();
  assert.ok(await button("Delete all").isDisabled(), "there are no older versions yet");
  await set("Say it was made with Straycode", false);
  await button("See them").click();
  await page.getByRole("heading", { name: "My things" }).waitFor();
  await play();
  const send = async () => {
    await button("Send to a friend").click();
    await page.getByRole("dialog").getByRole("button", { name: /^Save/ }).first().click();
    await page.getByRole("dialog").getByText("Saved").first().waitFor();
    await page.keyboard.press("Escape");
    const out = path.join(data, "saved");
    const newest = fs
      .readdirSync(out)
      .map((n) => path.join(out, n))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    return fs.readFileSync(newest, "utf8");
  };
  assert.doesNotMatch(await send(), /made with Straycode/);
  await open("My stuff");
  await set("Say it was made with Straycode", true);
  await back();
  assert.match(await send(), /made with Straycode/);

  step("keys: the list, and what sends a message");
  await open("Keys");
  await page.getByText("Leave full screen").waitFor();
  await choose("Send with", "Ctrl + Enter");

  step("notices");
  await open("Notices");
  await set("When it needs me", false);
  await set("When it is done", false);
  await set("With a short sound", true);
  await set("Keep the PC awake", false);
  await open("You");
  await choose("When the app opens", "Open what I had open last");

  step("after a restart everything is as it was chosen");
  const wanted = {
    playerName: "Ada",
    startup: "last",
    gameSound: "on",
    gameVolume: 25,
    gameMood: "chill",
    gameKeys: "wasd",
    gameCalm: "app",
    gameFull: false,
    panelAway: false,
    theme: "midnight",
    accent: "green",
    zoom: 125,
    chatSize: 16,
    chatWidth: "wide",
    motion: "less",
    streetTime: "night",
    streetWeather: "rain",
    pet: "cat",
    petCoat: "smoke",
    petTalks: false,
    sendKey: "mod",
    alertWaiting: false,
    alertDone: false,
    sound: true,
    keepAwake: false,
  };
  await start();
  const kept = await saved(page);
  for (const [name, value] of Object.entries(wanted)) assert.equal(kept[name], value, name);
  await until(
    async () => (await page.evaluate(() => devicePixelRatio)) > ratio * 1.2,
    "everything is bigger",
  );
  // The game that was open last is open again.
  await frame().locator("canvas").first().waitFor({ timeout: 20_000 });
  await told({ volume: 0.25, name: "Ada", calm: true, sound: true, w: "up", up: null }, "restart");
  await until(async () => (await dataset()).theme === "midnight", "the theme");
  assert.equal((await dataset()).motion, "less");
  assert.equal((await dataset()).accent, "green");
  await open("Games");
  assert.ok(await chosen("Move with", "W A S D").isChecked());
  assert.ok(await chosen("Mood", "Chill").isChecked());
  assert.ok(!(await toggle("Only the game").isChecked()));
  await open("AI");
  assert.ok(await toggle("Only think on this PC").isChecked(), "the core kept its rule");
  await set("Only think on this PC", false);
  await open("My stuff");
  assert.ok(await toggle("Say it was made with Straycode").isChecked());
  await shot(page, "settings-4-after");

  step("Enter no longer sends, Ctrl and Enter does");
  await back();
  await button(/^Straycode/, false).click();
  await button("Games").waitFor();
  const box = page.locator("[data-composer]").last();
  await box.fill("a game about a frog");
  await box.press("Enter");
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole("dialog").count(), 0, "Enter only starts a new line");
  await box.press("Control+Enter");
  // There is nothing to think with, so it asks.
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

  step("reset puts every page back, and what was made stays");
  await open("You");
  await choose("When the app opens", "Show the street");
  await start();
  await button("Games").waitFor();
  const things = fs.readdirSync(made).sort();
  await open("My stuff");
  await button("Reset all").click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset" }).click();
  await until(async () => (await saved(page)).theme === "dark", "back to the beginning");
  const reset = await saved(page);
  assert.equal(reset.gameSound, "game");
  assert.equal(reset.sendKey, "enter");
  assert.equal(reset.coder, false, "how the app is used stays");
  assert.deepEqual(fs.readdirSync(made).sort(), things);
  assert.ok((await invoke(page, "list_projects")).length >= 2);

  assert.deepEqual(problems, [], "errors in the console");
  console.log("\nAll checks of the beginner's settings passed.");
  failed = false;
} catch (e) {
  console.error(e);
  if (page) await shot(page, "settings-failure").catch(() => {});
  console.error("console:", problems.slice(0, 8));
} finally {
  if (app) {
    app.child.kill();
    await app.exited;
    await app.browser.close().catch(() => {});
  }
  if (!failed) clear(work);
}
process.exit(failed ? 1 : 0);
