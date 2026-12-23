// The night behind the page. Everything is drawn once. After that the browser
// only moves and fades finished pictures, tied to the scroll position itself, so
// it keeps up with every frame and never waits for a script.
import { drawCat, INK } from "./cat.js";

const $ = (s) => document.querySelector(s);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const rgb = (h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const css = (c) => `rgb(${c.map(Math.round).join(" ")})`;
const random = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
export const still = matchMedia("(prefers-reduced-motion: reduce)");

/** From dusk to sunrise: where on the page, and the colours from top to bottom. */
const PHASES = [
  [0, ["#1a1738", "#33234f", "#5f2f5a", "#a84f57", "#f2955c"]],
  [0.14, ["#0c0d1c", "#121430", "#1a1b41", "#2a2454", "#4a2f62"]],
  [0.4, ["#08091a", "#0b0d20", "#10132b", "#161a39", "#1e244c"]],
  [0.82, ["#08091a", "#0b0d22", "#11152f", "#1a1f44", "#2b2b5c"]],
  [1, ["#28336a", "#514a86", "#93608f", "#e08474", "#ffc981"]],
].map(([at, all]) => [at, all.map(rgb)]);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
const ROOF = 9;

const box = $("#night");
const roof = $("#roof");
let cell = 5;
let W = 0;
let H = 0;

/** A whole number of real pixels on the screen, also when Windows enlarges. */
export const whole = (n) => Math.max(1, Math.round(n * devicePixelRatio)) / devicePixelRatio;

function sheet(parent, width, height, draw, name = "") {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.className = name;
  canvas.style.width = `${width * cell}px`;
  canvas.style.height = `${height * cell}px`;
  draw(canvas.getContext("2d"));
  parent.append(canvas);
  return canvas;
}

function paintSky(c, colours) {
  const image = c.createImageData(W, H);
  const reach = H * 0.86;
  for (let y = 0; y < H; y++) {
    const t = Math.min(3.999, (y / reach) * 4) * 2;
    for (let x = 0; x < W; x++) {
      // Half steps between the colours, sprinkled into each other.
      const step = Math.floor(t) + (t % 1 > BAYER[(y % 4) * 4 + (x % 4)] ? 1 : 0);
      const a = colours[Math.min(4, Math.floor(step / 2))];
      const colour = step % 2 ? blend(a, colours[Math.min(4, (step + 1) / 2)], 0.5) : a;
      image.data.set([...colour, 255], (y * W + x) * 4);
    }
  }
  c.putImageData(image, 0, 0);
}

const disc = (c, cx, cy, radius) => {
  for (let y = -radius; y <= radius; y++) {
    const half = Math.floor(Math.sqrt(radius * radius + 2 - y * y));
    c.fillRect(cx - half, cy + y, half * 2 + 1, 1);
  }
};

function plan(layer, dice) {
  const houses = [];
  for (let x = -6; x < W * 1.25; ) {
    const w = Math.round((layer ? 13 : 9) + dice() * (layer ? 17 : 12));
    const h = Math.round(H * (layer ? 0.24 : 0.34) * (0.45 + dice() * 0.62));
    const windows = [];
    for (let y = 4; y < h - 3; y += 5)
      for (let i = 2; i < w - 3; i += 4) windows.push({ i, y, late: dice(), tint: dice() });
    houses.push({ x, w, h, windows, tank: dice() > 0.66, mast: dice() > 0.74, pitch: dice() > 0.72 });
    x += w + (dice() > 0.8 ? 2 : 0);
  }
  return houses;
}

function walls(c, houses, colour) {
  c.fillStyle = colour;
  for (const h of houses) {
    const top = H - h.h;
    c.fillRect(h.x, top, h.w, h.h);
    if (h.pitch) for (let i = 1; i <= h.w / 2; i++) c.fillRect(h.x + i, top - i, h.w - i * 2, 1);
    else {
      if (h.tank) {
        c.fillRect(h.x + 3, top - 5, 5, 4);
        c.fillRect(h.x + 3, top - 1, 1, 1);
        c.fillRect(h.x + 7, top - 1, 1, 1);
      }
      if (h.mast) {
        c.fillRect(h.x + h.w - 3, top - 7, 1, 7);
        c.fillRect(h.x + h.w - 5, top - 6, 5, 1);
      }
    }
  }
}

function lights(c, houses, from, to, strong) {
  c.globalAlpha = strong ? 1 : 0.65;
  for (const h of houses)
    for (const w of h.windows) {
      if (w.late < from || w.late >= to) continue;
      c.fillStyle = w.tint > 0.86 ? "#8fd0ff" : w.tint > 0.45 ? "#ffc26b" : "#e08c3e";
      c.fillRect(h.x + w.i, H - h.h + w.y, 2, 2);
    }
}

function starry(c, width, height, amount, dice, allowed = () => true) {
  for (let i = 0; i < amount; i++) {
    const [x, y] = [Math.floor(dice() * width), Math.floor(dice() * height)];
    c.globalAlpha = 0.35 + dice() * 0.65;
    c.fillStyle = dice() > 0.8 ? "#ffe3bf" : "#cdd6f5";
    if (allowed(x)) c.fillRect(x, y, 1, 1);
  }
}

// ---------- Tied to the scroll position ----------

let tied = [];
const native = "ScrollTimeline" in window;
/** `frames`: what it looks like at which share of the page. */
function tie(el, frames) {
  const animation = el.animate(
    frames.map(([offset, look]) => ({ offset: clamp(offset), ...look })),
    native
      ? { fill: "both", timeline: new ScrollTimeline({ source: document.documentElement }) }
      : { fill: "both", duration: 1000 },
  );
  if (!native) animation.pause();
  tied.push(animation);
}
const fade = (el, ...frames) => tie(el, frames.map(([at, opacity]) => [at, { opacity }]));
const far = () => Math.max(1, document.documentElement.scrollHeight - document.documentElement.clientHeight);

/** For browsers that can't tie it themselves. */
function follow() {
  const at = clamp(scrollY / far()) * 1000;
  for (const a of tied) a.currentTime = at;
}

let layers = null;
function build() {
  const base = innerWidth < 700 ? 4 : innerWidth > 1900 ? 6 : 5;
  cell = whole(base);
  W = Math.ceil(box.clientWidth / cell);
  H = Math.ceil(box.clientHeight / cell);
  box.textContent = "";
  roof.textContent = "";
  const dice = random(11);
  const group = (name) => box.appendChild(Object.assign(document.createElement("div"), { className: name }));

  const skies = PHASES.map(([, colours]) => sheet(box, W, H, (c) => paintSky(c, colours)));
  // Stars only beside what is written. The gaps between the parts have their own.
  const stars = group("stars");
  const edge = Math.max(0, (innerWidth - 1216) / 2 - 12) / cell;
  const beside = (x) => x < edge || x > W - edge;
  for (const name of ["", "twinkle", "twinkle late"])
    sheet(stars, W, H, (c) => starry(c, W, H * 0.72, (W * H) / 520, dice, beside), name);

  const big = Math.round(clamp(W / 17, 7, 15));
  const moon = sheet(box, big * 2 + 1, big * 2 + 1, (c) => {
    c.fillStyle = "#efe6cf";
    disc(c, big, big, big);
    c.fillStyle = "#d9ccac";
    for (const [x, y, s] of [[-0.4, -0.3, 0.24], [0.3, 0.25, 0.32], [-0.25, 0.5, 0.15], [0.48, -0.45, 0.14]])
      disc(c, Math.round(big + x * big), Math.round(big + y * big), Math.max(1, Math.round(s * big)));
  });
  const large = Math.round(big * 1.7);
  const sun = sheet(box, large * 2 + 1, large * 2 + 1, (c) => {
    c.fillStyle = "#fff0c2";
    disc(c, large, large, large);
  });
  // They stand in the sky, behind the houses, but scroll along with the page.
  const between = group("between");
  const wide = Math.ceil(W * 1.25);
  const low = PHASES[0][1][4];
  const city = [0, 1].map((layer) => {
    const houses = plan(layer, dice);
    const street = group("city");
    const dark = layer ? "#0d0f20" : "#171a35";
    const draw = (paint, name) => sheet(street, wide, H, paint, name);
    draw((c) => walls(c, houses, dark));
    const warm = draw((c) => walls(c, houses, css(blend(rgb(dark), low, layer ? 0.07 : 0.2))));
    draw((c) => lights(c, houses, 0, 0.11, layer));
    draw((c) => lights(c, houses, 0.11, 0.14, layer), "restless");
    const evening = draw((c) => lights(c, houses, 0.14, 0.62, layer));
    const morning = draw((c) => lights(c, houses, 0.62, 0.78, layer));
    return { street, warm, evening, morning, move: layer ? 0.18 : 0.08 };
  });
  const tiles = (c, body, line, brick) => {
    c.fillStyle = body;
    c.fillRect(0, 0, W, ROOF);
    c.fillStyle = line;
    c.fillRect(0, 0, W, 1);
    c.fillStyle = brick;
    for (let y = 2; y < ROOF; y += 3)
      for (let x = -((y % 2) * 5); x < W; x += 10) c.fillRect(x, y, 9, 2);
  };
  sheet(roof, W, ROOF, (c) => tiles(c, "#0a0b18", "#4a5196", "#1a1d3a"));
  const roofWarm = sheet(roof, W, ROOF, (c) => tiles(c, "#110f1b", "#8a6a84", "#2e2838"));
  roof.style.height = `${ROOF * cell}px`;
  layers = { skies, stars, moon, big, sun, large, city, roofWarm, between };
}

// ---------- The cat walks through the night ----------

const cat = $("#cat");
const face = cat.firstElementChild;
const cc = face.getContext("2d");
const word = $("#word");
const mood = { flip: false, walking: 0, love: 0, y: 0 };

/** Where the cat is when the page is scrolled by `y`. */
function place(y, seat) {
  const view = document.documentElement.clientHeight;
  const sit = { x: seat.x + 16 * seat.s, y: seat.y - y - 14 * seat.s, s: seat.s };
  if (still.matches) return sit;
  const fall = clamp(y / (view * 0.55));
  const goal = mix(0.06, 0.9, clamp((y - view * 0.4) / Math.max(1, far() - view * 0.4)));
  const ground = { x: goal * (document.documentElement.clientWidth - 20 * cell), y: view - (ROOF + 16) * cell, s: cell };
  const t = fall * fall * (3 - 2 * fall);
  return {
    x: mix(sit.x, ground.x, t),
    // Its seat scrolls away while it is still jumping.
    y: mix(Math.max(sit.y, -200), ground.y, t) - Math.sin(t * Math.PI) * view * 0.16,
    s: mix(sit.s, ground.s, t),
  };
}

function arrange() {
  for (const a of tied) a.cancel();
  tied = [];
  const { skies, stars, moon, big, sun, large, city, roofWarm, between } = layers;
  skies.forEach((el, i) => i && fade(el, [0, 0], [PHASES[i - 1][0], 0], [PHASES[i][0], 1], [1, 1]));
  for (const el of [stars, between]) fade(el, [0, 0], [0.03, 0], [0.15, 1], [0.84, 1], [0.97, 0], [1, 0]);
  // On a phone it could only be behind the text.
  const top = innerWidth < 1100 ? 0 : 1;
  const put = (x, y) => ({ transform: `translate(${x * cell}px, ${y * cell}px)` });
  const steps = Array.from({ length: 25 }, (_, i) => i / 24);
  tie(moon, steps.map((p) => {
    const way = clamp((p - 0.02) / 0.86);
    return [p, put(mix(W * 0.86, W * 0.91, way) - big, H * (0.66 - Math.sin(way * Math.PI) * 0.5) - big)];
  }));
  fade(moon, [0, 1], [0.05, top], [0.87, top], [0.93, 0], [1, 0]);
  const rise = (y) => put(W / 2 - large, H * y - large);
  tie(sun, [[0, rise(1.2)], [0.86, rise(1.2)], [1, rise(0.75)]]);
  for (const c of city) {
    const width = still.matches ? 0 : -W * c.move * cell;
    tie(c.street, [[0, { transform: "translateX(0px)" }], [1, { transform: `translateX(${width}px)` }]]);
    fade(c.warm, [0, 1], [0.14, 0], [0.82, 0], [1, 1]);
    fade(c.evening, [0, 1], [0.32, 0], [1, 0]);
    fade(c.morning, [0, 0], [0.86, 0], [1, 1]);
  }
  fade(roofWarm, [0, 1], [0.14, 0], [0.82, 0], [1, 1]);

  between.textContent = "";
  const dice = random(5);
  for (const gap of document.querySelectorAll(".gap")) {
    const place = gap.getBoundingClientRect();
    const h = Math.ceil(place.height / cell);
    const el = sheet(between, W, h, (c) => starry(c, W, h, (W * h) / 230, dice));
    el.style.top = `${place.top + scrollY}px`;
  }
  tie(between, [[0, { transform: "translateY(0px)" }], [1, { transform: `translateY(${-far()}px)` }]]);

  const at = word.getBoundingClientRect();
  const seat = { x: at.left, y: at.top + scrollY, s: at.width / 51 };
  const end = far();
  const view = document.documentElement.clientHeight;
  const until = Math.min(end, view * 0.56);
  const where = Array.from({ length: 33 }, (_, i) => (until * i) / 32);
  if (still.matches) where.push(view * 1.5);
  where.push(end);
  tie(cat, where.map((y) => {
    const p = place(y, seat);
    return [y / end, { transform: `translate(${p.x}px, ${p.y}px) scale(${p.s})` }];
  }));
  cat.classList.add("ready");
  if (!native) follow();
}

let drawn = "";
function pose(time) {
  const y = scrollY;
  const down = y / (document.documentElement.clientHeight * 0.55);
  if (Math.abs(y - mood.y) > 1) {
    mood.flip = y > mood.y;
    mood.walking = time + 200;
  }
  mood.y = y;
  const walking = time < mood.walking && down > 0.02;
  const happy = time < mood.love;
  const look = {
    legs: walking ? Math.floor(time / 110) % 2 : 0,
    tail: Math.floor(time / (walking ? 200 : 900)) % 2,
    shut: happy || time % 5200 < 170,
    // The drawing looks to the left.
    flip: mood.flip && down >= 1,
  };
  const up = happy ? Math.round((1 - (mood.love - time) / 1300) * 3) : -1;
  const name = JSON.stringify([look, up]);
  if (name === drawn) return;
  drawn = name;
  cc.clearRect(0, 0, 20, 18);
  drawCat(cc, 0, 16, look);
  cc.fillStyle = INK.p;
  if (happy)
    for (const [i, j, w] of [[14, 4, 1], [16, 4, 1], [13, 5, 5], [14, 6, 3], [15, 7, 1]]) cc.fillRect(i, j - up, w, 1);
}
/** Petted, or something is finished. */
export function cheer() {
  mood.love = performance.now() + 1300;
  if (still.matches) return pose(performance.now());
  face.animate([{}, { transform: "translateY(-5px)" }, {}], { duration: 420, easing: "ease-out" });
}
cat.addEventListener("click", cheer);

// ---------- The clock in the menu ----------

const clock = $("#clock");
const hours = () => {
  const passed = Math.round((clamp(scrollY / far()) * 600) / 10) * 10 + 20 * 60;
  const [h, m] = [Math.floor(passed / 60) % 24, passed % 60];
  const text = `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
  if (clock.textContent !== text) clock.textContent = text;
};

// ---------- Sizes ----------

let size = [0, 0, 0];
function measure() {
  const now = [document.documentElement.clientWidth, box.clientHeight, devicePixelRatio];
  if (now.some((v, i) => v !== size[i])) {
    size = now;
    build();
  }
  arrange();
  hours();
  pose(performance.now());
}
let soon = 0;
new ResizeObserver(() => {
  cancelAnimationFrame(soon);
  soon = requestAnimationFrame(measure);
}).observe(document.body);
still.addEventListener("change", measure);
addEventListener(
  "scroll",
  () => {
    hours();
    if (!native) follow();
  },
  { passive: true },
);
new IntersectionObserver(([e]) => $("nav").classList.toggle("stuck", !e.isIntersecting)).observe(word);

export { pose };
