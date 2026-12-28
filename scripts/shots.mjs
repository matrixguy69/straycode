// Takes the pictures of the starters that the app shows before one is opened.
//   node scripts/shots.mjs            all of them, into src/assets/starters
//   node scripts/shots.mjs snake      only this one
//
// Nothing is drawn for it: each starter runs in a headless browser and plays by
// itself, as it does behind its first card. The clock and the dice are ours, so
// the same starter always gives the same pictures.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const FROM = "crates/core/starters";
const TO = "src/assets/starters";
const ADDRESS = "http://starters.test";

/** Pictures of a second, and how many of them one film has. */
const RATE = 12;
const FRAMES = 36;
/** The small one in a list, twice as large as it is shown. */
const SMALL = { w: 208, h: 130 };
/** A page as it is seen, and how much finer it is kept. */
const PAGE = { w: 1120, h: 700, fine: 1.2 };
/** A Thursday, so a week has days behind it and days to come. */
const TODAY = Date.UTC(2026, 0, 15, 12);

/**
 * w, h: a game in its own pixels. Each is as large as its needs allow, so one
 * pixel of the game is one of the picture.
 * wait: seconds until it is worth a look. still: the best moment, for a list and
 * for people who want less movement. at: where the picture must not be cut, from
 * 0 (left, top) to 1. zoom, on: the part that the small picture shows.
 */
const ALL = {
  "rooftop-cat": {
    w: 304,
    h: 190,
    seed: 5,
    wait: 4,
    still: 35,
    at: [0.2, 0.8],
    zoom: 1.9,
    on: [0.1, 0.95],
  },
  "night-drive": {
    w: 304,
    h: 190,
    seed: 3,
    wait: 6,
    still: 4,
    at: [0.5, 0.8],
    zoom: 1.3,
    on: [0.6, 0.8],
  },
  "taco-shop": {
    w: 224,
    h: 140,
    seed: 4,
    wait: 6,
    still: 4,
    at: [0.7, 1],
    zoom: 1.6,
    on: [0.9, 1],
  },
  snake: {
    w: 320,
    h: 200,
    seed: 27,
    wait: 14,
    still: 8,
    at: [0.5, 0.5],
    zoom: 1.9,
    on: [0.5, 0.5],
  },
  "pet-cat": {
    w: 200,
    h: 125,
    seed: 1,
    wait: 3,
    still: 2,
    at: [0.6, 0.9],
    zoom: 1.5,
    on: [0.6, 1],
  },
  "stream-overlay": {
    w: 304,
    h: 190,
    seed: 1,
    wait: 3,
    still: 0,
    at: [0, 0.6],
    zoom: 1,
    on: [0, 0],
  },
  "flag-quiz": { page: async (p) => p.click("#play"), seed: 6, wait: 2, zoom: 1.5, on: [0.5, 0.3] },
  "school-quiz": {
    page: async (p) => p.click("#play"),
    seed: 2,
    wait: 2,
    zoom: 1.5,
    on: [0.5, 0.3],
  },
  "grade-calculator": { page: async () => {}, seed: 1, wait: 2, zoom: 1.15, on: [0.5, 0] },
  flashcards: { page: async () => {}, seed: 1, wait: 2, zoom: 1.4, on: [0.5, 0.1] },
  "about-me": { page: async () => {}, seed: 4, wait: 2, zoom: 1.4, on: [0.5, 0] },
  "habit-tracker": {
    // A week in which somebody really pressed something.
    page: async (p) => {
      for (const [habit, days] of [
        [0, [0, 1, 2, 3]],
        [1, [0, 2]],
        [2, [1, 2, 3]],
      ])
        for (const day of days)
          await p.click(`#habits > :nth-child(${habit + 1}) .days > :nth-child(${day + 1})`);
      await p.evaluate(() => document.activeElement.blur());
    },
    seed: 1,
    wait: 3,
    zoom: 1.4,
    on: [0.5, 0],
  },
  "chat-bot": {
    page: async (p) => {
      for (const said of ["!joke", "!dice"]) {
        await p.fill("input", said);
        await p.click("form button");
        await p.waitForTimeout(500);
      }
      await p.evaluate(() => document.activeElement.blur());
    },
    seed: 3,
    wait: 0,
    zoom: 1.4,
    on: [0.5, 0],
  },
};

/** Runs in the page before anything else of it. */
function ours({ seed, today }) {
  let state = seed * 7919;
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const Real = Date;
  window.Date = class extends Real {
    constructor(...all) {
      super(...(all.length ? all : [today]));
    }
    static now() {
      return today;
    }
  };
  let time = 0;
  let waiting = [];
  performance.now = () => time;
  window.requestAnimationFrame = (call) => waiting.push(call);
  window.go = (steps) => {
    for (let i = 0; i < steps; i++) {
      time += 1000 / 60;
      const all = waiting;
      waiting = [];
      for (const call of all) call(time);
    }
  };
}

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

async function open(browser, id, { w, h, seed, page: isPage }) {
  const size = isPage ? { width: PAGE.w, height: PAGE.h } : { width: w, height: h };
  const page = await browser.newPage({
    viewport: size,
    deviceScaleFactor: isPage ? PAGE.fine : 1,
    colorScheme: "dark",
    reducedMotion: "no-preference",
  });
  page.on("pageerror", (e) => {
    throw new Error(`${id}: ${e}`);
  });
  await page.route("**/*", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || "index.html";
    const file = path.join(FROM, id, path.basename(name));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    let body = fs.readFileSync(file, "utf8");
    // The bar above a game is not in its picture, so no room is left for it.
    if (!isPage && name === "tools.js") {
      const old = "const inPixels = (points) => Math.ceil(";
      if (!body.includes(old)) throw new Error(`${id}: inPixels in tools.js has changed`);
      body = body.replace(old, "const inPixels = (points) => points === 48 ? 0 : Math.ceil(");
    }
    return route.fulfill({ body, contentType: types[path.extname(file)] ?? "text/plain" });
  });
  await page.addInitScript(ours, { seed, today: TODAY });
  if (!isPage)
    // Only the picture itself: what stands around it would take its room.
    await page.addInitScript(() => {
      const hide = () => {
        const style = document.createElement("style");
        style.textContent = "body > :not(canvas) { display: none !important; }";
        document.documentElement.append(style);
      };
      if (document.documentElement) return hide();
      new MutationObserver((_, me) => {
        if (!document.documentElement) return;
        me.disconnect();
        hide();
      }).observe(document, { childList: true });
    });
  await page.goto(`${ADDRESS}/`);
  return page;
}

const bytes = (address) => Buffer.from(address.slice(address.indexOf(",") + 1), "base64");

/** All moments of a game below each other, without loss, and one of them small. */
async function film(page, id, { w, h, wait, still, zoom, on }) {
  const got = await page.evaluate(
    ({ w, h, wait, still, zoom, on, RATE, FRAMES, SMALL }) => {
      const from = document.querySelector("#screen");
      window.go(Math.round(wait * 60));
      if (from.width !== w || from.height !== h) return { wrong: `${from.width} x ${from.height}` };
      const sheet = Object.assign(document.createElement("canvas"), {
        width: w,
        height: h * FRAMES,
      });
      const to = sheet.getContext("2d");
      for (let i = 0; i < FRAMES; i++) {
        to.drawImage(from, 0, i * h);
        window.go(60 / RATE);
      }
      const small = Object.assign(document.createElement("canvas"), {
        width: SMALL.w,
        height: SMALL.h,
      });
      const tiny = small.getContext("2d");
      tiny.imageSmoothingQuality = "high";
      const [pw, ph] = [w / zoom, h / zoom];
      tiny.drawImage(
        sheet,
        (w - pw) * on[0],
        still * h + (h - ph) * on[1],
        pw,
        ph,
        0,
        0,
        SMALL.w,
        SMALL.h,
      );
      return {
        large: sheet.toDataURL("image/webp", 1),
        small: small.toDataURL("image/webp", 0.86),
      };
    },
    { w, h, wait, still, zoom, on, RATE, FRAMES, SMALL },
  );
  if (got.wrong) throw new Error(`${id}: its picture is ${got.wrong}, not ${w} x ${h}`);
  return { ...got, facts: { w, h, frames: FRAMES } };
}

/** One picture of a page, and its middle small. */
async function photo(page, { page: prepare, wait, zoom, on }) {
  await page.evaluate(() => window.go(60));
  await prepare(page);
  await page.evaluate((steps) => window.go(steps), Math.round(wait * 60));
  const png = (await page.screenshot({ type: "png", animations: "disabled" })).toString("base64");
  const got = await page.evaluate(
    async ({ png, zoom, on, SMALL }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const [w, h] = [img.width, img.height];
      const draw = (cw, ch, ...part) => {
        const c = Object.assign(document.createElement("canvas"), { width: cw, height: ch });
        const to = c.getContext("2d");
        to.imageSmoothingQuality = "high";
        to.drawImage(img, ...part, 0, 0, cw, ch);
        return c;
      };
      const [pw, ph] = [w / zoom, h / zoom];
      return {
        w,
        h,
        large: draw(w, h, 0, 0, w, h).toDataURL("image/webp", 0.82),
        small: draw(SMALL.w, SMALL.h, (w - pw) * on[0], (h - ph) * on[1], pw, ph).toDataURL(
          "image/webp",
          0.86,
        ),
      };
    },
    { png, zoom, on, SMALL },
  );
  return { ...got, facts: { w: got.w, h: got.h, frames: 1 } };
}

const asked = process.argv.slice(2);
const unknown = asked.filter((id) => !ALL[id]);
if (unknown.length) throw new Error(`There is no starter ${unknown.join(", ")}`);
fs.mkdirSync(TO, { recursive: true });
const list = path.join(TO, "shots.json");
const facts = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, "utf8")) : {};

// Edge is on every Windows PC, so nothing has to be fetched for it.
const browser = await chromium.launch({ channel: "msedge", headless: true });
let sum = 0;
try {
  for (const id of asked.length ? asked : Object.keys(ALL)) {
    const how = ALL[id];
    const page = await open(browser, id, how);
    const got = how.page ? await photo(page, how) : await film(page, id, how);
    await page.close();
    const [large, small] = [bytes(got.large), bytes(got.small)];
    fs.writeFileSync(path.join(TO, `${id}.webp`), large);
    fs.writeFileSync(path.join(TO, `${id}-small.webp`), small);
    facts[id] = { ...got.facts, still: how.still ?? 0, at: how.at ?? [0.5, 0] };
    sum += large.length + small.length;
    console.log(`${id}: ${large.length} and ${small.length} bytes`);
  }
} finally {
  await browser.close();
}
const sorted = Object.fromEntries(
  Object.keys(ALL).flatMap((id) => (facts[id] ? [[id, facts[id]]] : [])),
);
// As the formatter wants it: short lists on one line.
const text = JSON.stringify(sorted, null, 2).replace(/\[\s+(\S+)\s+(\S+)\s+\]/g, "[$1 $2]");
fs.writeFileSync(list, `${text}\n`);
console.log(`together ${sum} bytes`);
