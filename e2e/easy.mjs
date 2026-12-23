// The app as everybody meets it (version 0.3): the street, a game to play at
// once, knobs, a wish that becomes a game, a friend, and the one question about
// how the cat thinks. In the real Windows app; the model is scripted.
// Usage: node e2e/easy.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { flaws, launch, picture } from "./driver.mjs";
import { call, say, scripted, sleep } from "./scripted.mjs";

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
  env: { GIT_CONFIG_GLOBAL: "NUL", OLLAMA_HOST: "127.0.0.1:11514" },
});
const { page } = app;
let failed = true;

/** Words a beginner should never have to read. */
const HARD =
  /\b(models?|folders?|projects?|agents?|tokens?|context|API|connectors?|Git|commit|terminal|index\.html|Ollama|npm)\b/i;
const GAME = `<!doctype html><meta name="viewport" content="width=device-width"><title>Snake cat</title>
<style>body{margin:0;background:#10241b;color:#fff;font:20px sans-serif}canvas{display:block;width:100%}</style>
<body><canvas id="c" width="320" height="200"></canvas><button id="go">Start</button>
<script src="knobs.js"></script><script>
const x = document.getElementById("c").getContext("2d");
let n = 0;
setInterval(() => { n++; x.fillStyle = "#10241b"; x.fillRect(0,0,320,200); x.fillStyle = KNOBS.colour.value; x.fillRect((n * KNOBS.speed.value) % 300, 90, 20, 20); }, 33);
document.getElementById("go").onclick = (e) => { e.target.textContent = "Go!"; };
</script></body>`;
const KNOBS = `// What can be changed.
window.KNOBS = {
  "speed": { "name": "Speed", "kind": "range", "min": 1, "max": 10, "step": 1, "value": 4 },
  "colour": { "name": "Colour", "kind": "colour", "value": "#f4a254" }
};
`;

try {
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const box = () => page.locator("[data-composer]").last();
  const frame = () => page.frameLocator("main iframe");
  const plain = async (where) => {
    const text = await page.locator("body").innerText();
    assert.equal(text.match(HARD)?.[0], undefined, `a hard word on ${where}`);
  };
  const until = async (is, what) => {
    for (let i = 0; i < 80; i++) {
      if (await is()) return;
      await sleep(100);
    }
    assert.fail(what);
  };

  step("it opens on the street, with little to click and no hard words");
  await button("Games").waitFor();
  await button("Pages").waitFor();
  await button("Yours").waitFor();
  await page.waitForTimeout(700);
  await shot(page, "easy-1-street");
  const doors = await page.locator("button:visible:not(.w-11), textarea:visible").count();
  assert.ok(doors <= 12, `${doors} things to click on the first screen`);
  await plain("the street");
  assert.deepEqual(await flaws(page), []);

  step("a wish without anything to think with is kept, and asked about once");
  await box().fill("a snake game where the snake is a cat");
  await page.keyboard.press("Enter");
  const way = page.getByRole("dialog");
  await way.getByText("Pick a brain for the cat").waitFor();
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
  await arcade
    .getByRole("button", { name: /Play.*Snake|Snake.*Play|^Snake/ })
    .first()
    .click();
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

  step("a wish becomes a game: the cat builds it, and it is there to play");
  await model.on();
  await button(/^Straycode/, false).click();
  await button("Yours").waitFor();
  let go;
  const wait = new Promise((r) => {
    go = r;
  });
  model.script.push(
    async (res) => {
      await wait;
      return call("write_file", { path: "index.html", content: GAME })(res);
    },
    call("write_file", { path: "knobs.js", content: KNOBS }),
    say("Your snake is a cat now. Press Start.\n\nNext: Add a score\nNext: Add more fish"),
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
  go();
  await page.getByText("Your game is ready").first().waitFor({ timeout: 40_000 });
  await page.waitForTimeout(600);
  await shot(page, "easy-7-ready");
  await plain("the finished game");
  const mine = fs.readdirSync(made).find((n) => /snake/i.test(n) && n !== "snake");
  assert.ok(mine, "it has a place of its own");
  assert.ok(fs.existsSync(path.join(made, mine, "index.html")));
  await button("Play").click();
  await frame().locator("#go").click();
  await frame().getByText("Go!").waitFor();
  await knobs.getByRole("slider", { name: "Speed" }).waitFor();
  await shot(page, "easy-8-play");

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

  step("it lights a window at home, and is found again");
  await button(/^Straycode/, false).click();
  await button("Yours").waitFor();
  await page.waitForTimeout(2600);
  await shot(page, "easy-10-window");
  await button("My things").click();
  await page.getByRole("heading", { name: "My things" }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, "easy-11-things");
  await plain("My things");
  await page
    .getByRole("main")
    .getByRole("button", { name: /Snake cat/ })
    .first()
    .click();
  await frame().locator("#go").waitFor({ timeout: 20_000 });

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
  await page.getByRole("region", { name: "Talks" }).getByText("why is the sky blue?").waitFor();

  step("the settings are few, and one switch brings everything back");
  await button("Settings").click();
  const pages = page.getByRole("navigation", { name: "Settings" });
  assert.ok((await pages.getByRole("button").count()) <= 8);
  await shot(page, "easy-13-settings");
  await page.getByRole("switch", { name: "I can code" }).click();
  await button("Back to app").click();
  await page.getByRole("navigation", { name: "Tasks" }).waitFor();
  await page.keyboard.press("Control+,");
  await page.getByRole("switch", { name: "I can code" }).click();
  await button("Settings").click();
  await button(/^Straycode/, false).click();
  await button("Games").waitFor();

  step("it also works in a small window");
  await page.setViewportSize({ width: 720, height: 480 });
  await page.waitForTimeout(500);
  await shot(page, "easy-14-small-street");
  assert.deepEqual(await flaws(page), []);
  await button("My things").click();
  await page
    .getByRole("main")
    .getByRole("button", { name: /Snake cat/ })
    .first()
    .click();
  await frame().locator("#go").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(600);
  await shot(page, "easy-15-small-game");
  assert.deepEqual(await flaws(page), []);

  assert.deepEqual(problems, [], "errors in the console");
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
