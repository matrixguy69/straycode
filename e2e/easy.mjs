// The app as everybody meets it: the question of the first start, the street, the
// shelf, a game to play at once, knobs, a wish that becomes a game, a friend, and the one question about
// how the cat thinks. In the real Windows app; the model is scripted.
// Usage: node e2e/easy.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { example, until, writes } from "./common.mjs";
import { flaws, launch, picture } from "./driver.mjs";
import { call, say, scripted } from "./scripted.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-easy-"));
const data = path.join(work, "data");
const made = path.join(data, "projects");
const problems = [];
const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);
// Switched on later: at first there is nothing to think with.
const model = scripted(11514);

const app = await launch({
  exe,
  work,
  data,
  port: 9410,
  problems,
  coder: false,
  welcome: true,
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11514" },
});
const { page } = app;
let failed = true;

/** Words a beginner should never have to read. */
const HARD =
  /\b(models?|folders?|projects?|agents?|tokens?|context|API|connectors?|Git|commit|terminal|index\.html|Ollama|npm)\b/i;
// What a model writes now: only the knobs and the game, on the base the app lays.
const MADE = example("board");

try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const box = () => page.locator("[data-composer]").last();
  const frame = () => page.frameLocator("main iframe");
  const plain = async (where) => {
    const text = await page.locator("body").innerText();
    assert.equal(text.match(HARD)?.[0], undefined, `a hard word on ${where}`);
  };
  /** Buttons of the title bar that leave the window or lie over each other. */
  const crowded = () =>
    page.evaluate(() => {
      const all = [...document.querySelector("header").querySelectorAll("button")]
        .filter((b) => b.checkVisibility())
        .map((b) => [b.ariaLabel || b.textContent, b.getBoundingClientRect()]);
      return all.flatMap(([name, a], i) => [
        ...(a.left < 0 || a.right > innerWidth + 1 ? [`${name} leaves the window`] : []),
        ...all
          .slice(i + 1)
          .filter(([, b]) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1)
          .map(([other]) => `${name} lies over ${other}`),
      ]);
    });
  const shelf = page.getByRole("region", { name: "Ideas and games" });
  const small = async (is) => {
    await page.setViewportSize(is ? { width: 720, height: 480 } : { width: 1200, height: 780 });
    await page.waitForTimeout(500);
  };

  step("the first start asks one question, and nothing opens behind it");
  await small(false);
  const question = page.getByRole("heading", { name: "Hi! How do you want to start?" });
  await question.waitFor();
  const beginner = button(/^I'm new to this/, false);
  await button(/^I can code/, false).waitFor();
  assert.equal((await beginner.innerText()).match(HARD)?.[0], undefined, "a hard word");
  assert.equal(await page.getByRole("group", { name: "How you use Straycode" }).count(), 0);
  await page.waitForTimeout(400);
  await shot(page, "easy-0-question");
  assert.deepEqual(await flaws(page), []);
  await page.keyboard.press("Control+,");
  await page.waitForTimeout(200);
  assert.ok(await question.isVisible(), "a shortcut left the question");
  await small(true);
  await shot(page, "easy-0-question-small");
  assert.deepEqual(await flaws(page), []);
  await small(false);
  await beginner.click();
  await button("Games").waitFor();

  step("it is asked once");
  await page.reload();
  await button("Games").waitFor({ timeout: 30_000 });
  assert.equal(await question.count(), 0);

  step("it opens on the street, with little to click and no hard words");
  await button("Games").waitFor();
  await button("Tools").waitFor();
  await button("Yours").waitFor();
  await page.waitForTimeout(700);
  await shot(page, "easy-1-street");
  // The shelf has pictures of its own to press, and is counted by itself.
  const doors = await page
    .locator("button:visible:not(.w-11), textarea:visible")
    .evaluateAll((all) => all.filter((e) => !e.closest('[aria-label="Ideas and games"]')).length);
  assert.ok(doors <= 14, `${doors} things to click on the first screen`);
  await plain("the street");
  assert.deepEqual(await flaws(page), []);

  step("the shelf has games to open at once, and ideas that only fill the box");
  await shelf.getByRole("button", { name: "Play Rooftop cat", exact: true }).waitFor();
  assert.equal(await shelf.getByRole("button", { name: /^Go on/ }).count(), 0, "nothing yet");
  const ideas = shelf.getByRole("list", { name: "Ideas to ask for" });
  const idea = ideas.getByRole("button").first();
  const words = await idea.innerText();
  await idea.click();
  assert.equal(await box().inputValue(), words);
  assert.equal(await page.getByRole("dialog").count(), 0, "an idea sent itself");
  await box().fill("something of my own");
  await ideas.waitFor({ state: "hidden" });
  await box().fill("");
  await ideas.waitFor();
  await shot(page, "easy-1-shelf");
  assert.deepEqual(await crowded(), []);

  step("a wish without anything to think with is kept, and asked about once");
  await box().fill("a snake game where the snake is a cat");
  await page.keyboard.press("Enter");
  const way = page.getByRole("dialog");
  await way.getByText("Want to try the AI now?").waitFor();
  await way.getByText("18 or older").first().waitFor();
  await shot(page, "easy-2-way-in");
  await way.getByRole("button", { name: "Not now" }).click();
  await way.waitFor({ state: "detached" });
  assert.equal(await box().inputValue(), "a snake game where the snake is a cat");
  await box().fill("");

  step("a game is played one door further, without anything else");
  await button("Games").click();
  const arcade = page.getByRole("dialog", { name: "Games" });
  await arcade.waitFor();
  await shot(page, "easy-3-arcade");
  // Once chooses it for the big screen, again opens it.
  await arcade.getByRole("option", { name: /^Snake/ }).dblclick();
  await frame().locator("canvas").first().waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1200);
  await shot(page, "easy-4-snake");
  await plain("an opened game");
  assert.deepEqual(await flaws(page), []);

  step("a knob changes the running game at once, and is kept");
  const knobs = page.getByRole("main");
  const file = path.join(made, "snake", "knobs.js");
  const kept = () =>
    JSON.parse(
      fs
        .readFileSync(file, "utf8")
        .replace(/^[\s\S]*?window\.KNOBS\s*=/, "")
        .replace(/;\s*$/, ""),
    );
  const before = kept().speed.value;
  const speed = knobs.getByRole("slider", { name: "Speed" });
  await speed.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  const running = () =>
    frame()
      .locator("body")
      .evaluate(() => window.KNOBS.speed.value);
  await until(async () => (await running()) > before, "the running game got the new speed");
  await until(() => kept().speed.value > before, "the new speed was written");
  await shot(page, "easy-5-knob");
  await button("Back to how it was").click();
  await until(() => kept().speed.value === before, "it went back");

  step("how it came stands first, and a mood changes the running game");
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.getByText("How it came.", { exact: true }).waitFor();
  const moods = page.getByRole("group", { name: "Mood" });
  await moods.getByRole("button", { name: "Insane" }).click();
  await until(async () => (await running()) === 9, "the running game is at its hardest");
  await until(() => kept().speed.value === 9, "the mood was written");
  await shot(page, "easy-5-mood");
  await moods.getByRole("button", { name: "Normal" }).click();
  await until(() => kept().speed.value === before, "normal is how it came");
  await small(false);

  step("a wish becomes a game: the cat builds it, and it is there to play");
  await model.on();
  await button(/^Straycode/, false).click();
  await button("Yours").waitFor();
  const gate = () => {
    let open;
    const shut = new Promise((r) => {
      open = r;
    });
    return { shut, open };
  };
  const first = gate();
  const second = gate();
  const [writeKnobs, writeGame] = writes("board");
  const asked = model.asked.length;
  model.script.push(
    async (res) => {
      await first.shut;
      return writeKnobs(res);
    },
    async (res) => {
      await second.shut;
      return writeGame(res);
    },
    say("Your snake is here. Press Play.\n\nNext: Add a score\nNext: Add more carrots"),
  );
  // The app looks for something to think with by itself, or when asked again.
  await until(async () => {
    await box().fill("a snake game where the snake is a cat");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(700);
    const asks = page.getByRole("dialog");
    if (!(await asks.count())) return true;
    await page.waitForTimeout(1500);
    if (!(await asks.count())) return true;
    await asks.getByRole("button", { name: "Not now" }).click();
    return false;
  }, "the wish was sent");
  await page.getByRole("img", { name: "The cat is building" }).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1200);
  await shot(page, "easy-6-making");
  await plain("the making");

  step("half a game is never shown as ready");
  first.open();
  await until(() => model.asked.length === asked + 2, "the model was asked for the game itself");
  const unfinished = fs.readdirSync(made).find((n) => /snake/i.test(n) && n !== "snake");
  assert.ok(fs.existsSync(path.join(made, unfinished, "index.html")), "the base is there");
  assert.ok(fs.existsSync(path.join(made, unfinished, "knobs.js")));
  assert.ok(!fs.existsSync(path.join(made, unfinished, "game.js")));
  // Long enough for the app to have looked, had it wanted to.
  await page.waitForTimeout(1500);
  assert.equal(await page.getByText("Your game is ready").count(), 0);
  assert.equal(await button("Play").count(), 0);
  if (await page.locator("main iframe").count()) {
    await frame().getByText("It is still being made.").waitFor();
    assert.equal(await frame().getByRole("button", { name: "Play" }).count(), 0);
  }
  await shot(page, "easy-6-half");
  second.open();
  await page.getByText("Your game is ready").first().waitFor({ timeout: 40_000 });
  await page.waitForTimeout(600);
  await shot(page, "easy-7-ready");
  await plain("the finished game");
  const mine = fs.readdirSync(made).find((n) => /snake/i.test(n) && n !== "snake");
  assert.ok(mine, "it has a place of its own");
  const own = path.join(made, mine);
  for (const f of ["index.html", "kit.js", "knobs.js"])
    assert.ok(fs.existsSync(path.join(own, f)), f);
  assert.equal(fs.readFileSync(path.join(own, "game.js"), "utf8"), MADE.game);
  await button("Play").click();

  step("it plays: one press, the card goes away and the snake moves");
  await frame().locator("#card").waitFor({ state: "hidden" });
  const screen = frame().locator("#screen");
  const drawn = () => screen.evaluate((c) => c.toDataURL());
  const still = await drawn();
  await page.keyboard.press("ArrowDown");
  await until(async () => (await drawn()) !== still, "the picture moves");
  // Only the game is there while it is played, and one button brings the rest back.
  await page.waitForTimeout(500);
  await shot(page, "easy-8-play");
  await button("Change the game").click();
  // Into the game again: it stands alone again.
  await button("Send to a friend").waitFor();
  await screen.click();
  await page.locator("main[data-alone=true]").waitFor();
  await button("Change the game").click();
  await knobs.getByRole("slider", { name: "Speed" }).waitFor();

  step("a friend gets one file that needs nothing else");
  await button("Send to a friend").click();
  const send = page.getByRole("dialog");
  await send.getByText("Works on any PC.", { exact: false }).waitFor();
  await send.getByRole("button", { name: /^Save/ }).first().click();
  await send.getByText("Saved").first().waitFor();
  const saved = path.join(data, "saved");
  const one = fs.readFileSync(
    path.join(
      saved,
      fs.readdirSync(saved).find((n) => n.endsWith(".html")),
    ),
    "utf8",
  );
  assert.match(one, /KNOBS/);
  assert.doesNotMatch(one, /src="knobs\.js"/);
  await shot(page, "easy-9-friend");
  await page.keyboard.press("Escape");

  step("a change keeps a picture of how it was, and both ways are one press");
  const knobsOf = () => fs.readFileSync(path.join(own, "knobs.js"), "utf8");
  model.script.push(
    call("edit_file", { path: "knobs.js", old_text: "#b98cf0", new_text: "#e8584f" }),
    say("The snake is red now."),
  );
  await box().fill("make the snake red");
  await page.keyboard.press("Enter");
  await page.getByText("The snake is red now.").waitFor({ timeout: 40_000 });
  assert.match(knobsOf(), /#e8584f/);
  const before2 = page.getByRole("list", { name: "How it looked before" });
  const old = before2.getByRole("button", { name: /a snake game where the snake is a cat/ });
  await old.locator("img").waitFor();
  await page.getByRole("img", { name: "Your game after this change" }).waitFor();
  await shot(page, "easy-9-changed");
  await old.click();
  await until(() => /#b98cf0/.test(knobsOf()), "it is as it was before the change");
  await page.getByText("Taken back.", { exact: false }).waitFor();
  await shot(page, "easy-9-back");
  await button("Bring it back").click();
  await until(() => /#e8584f/.test(knobsOf()), "the change is back");

  step("it lights a window at home, and is found again");
  await button(/^Straycode/, false).click();
  await button("Yours").waitFor();
  await page.waitForTimeout(2600);
  await shot(page, "easy-10-window");
  await shelf.getByRole("button", { name: "Go on with Bunny snake" }).click();
  await frame().locator("#screen").waitFor({ timeout: 20_000 });
  await button(/^Straycode/, false).click();
  await button("Yours").waitFor();
  await button("My things").click();
  await page.getByRole("heading", { name: "My things" }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, "easy-11-things");
  await plain("My things");
  await page
    .getByRole("main")
    .getByRole("option", { name: /Bunny snake/ })
    .dblclick();
  await frame().locator("#screen").waitFor({ timeout: 20_000 });

  step("only talking makes nothing, and is found under Talks");
  await button(/^Straycode/, false).click();
  await button("Yours").waitFor();
  model.script.push(say("Because the air scatters blue light the most."));
  await box().fill("why is the sky blue?");
  await page.keyboard.press("Enter");
  await page.getByText("scatters blue light").waitFor({ timeout: 20_000 });
  await shot(page, "easy-12-talk");
  await plain("a talk");
  await button("My things").click();
  await page.getByRole("region", { name: "Chats" }).getByText("why is the sky blue?").waitFor();

  step("the settings are few, and one switch brings everything back");
  await button("Settings").click();
  const pages = page.getByRole("navigation", { name: "Settings" });
  // The way back and eight pages.
  assert.ok((await pages.getByRole("button").count()) <= 9);
  await shot(page, "easy-13-settings");
  await page.getByRole("button", { name: /^Coder.*Folders, a terminal/ }).click();
  await button("Back to app").click();
  await page.getByRole("navigation", { name: "Tasks" }).waitFor();
  await page.keyboard.press("Control+,");
  await page.getByRole("switch", { name: "I can code" }).click();
  await button("Settings").click();
  await button(/^Straycode/, false).click();
  await button("Games").waitFor();

  step("the switch at the top does the same, also in a small window");
  await small(true);
  await button("Coder").click();
  await page.getByRole("navigation", { name: "Tasks" }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, "easy-14-small-coder");
  assert.deepEqual(await crowded(), []);
  assert.deepEqual(await flaws(page), []);
  await button("Beginner").click();
  await button("Games").waitFor();

  step("it also works in a small window");
  await page.waitForTimeout(500);
  await shot(page, "easy-14-small-street");
  // The street needs the height for itself there.
  assert.equal(await shelf.count(), 0);
  assert.deepEqual(await crowded(), []);
  assert.deepEqual(await flaws(page), []);
  await button("My things").click();
  await page
    .getByRole("main")
    .getByRole("option", { name: /Bunny snake/ })
    .dblclick();
  await frame().locator("#screen").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(600);
  await shot(page, "easy-15-small-game");
  assert.deepEqual(await flaws(page), []);

  assert.deepEqual(model.script, [], "the model was asked less often than expected");
  // The page of a new game stands before its game.js is written, and asks for it.
  const early = (p) =>
    /game\.js' because its MIME type/.test(p) || /status of 404 \(Not Found\)/.test(p);
  assert.deepEqual(
    problems.filter((p) => !early(p)),
    [],
    "errors in the console",
  );
  console.log("\nAll checks of the easy app passed.");
  failed = false;
} catch (e) {
  console.error(e);
  await shot(page, "easy-failure").catch(() => {});
  console.error("console:", problems.slice(0, 8));
} finally {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  await model.off().catch(() => {});
}
process.exit(failed ? 1 : 0);
