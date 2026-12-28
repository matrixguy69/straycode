// Tools for small pixel games: a sharp canvas, drawings, sparks, sound and the card in the middle.
// The game itself is in the other file. You rarely need to change anything here.

const $ = (name) => document.querySelector(name);
/** What a knob says right now. `other` is used when there is no such knob. */
const knob = (id, other) => window.KNOBS?.[id]?.value ?? other;
const random = (from, to) => from + Math.random() * (to - from);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
/** Some people get dizzy: their PC says so, and then nothing shakes or flies. */
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
let calm = still;

/* ---------- Remembering, like the best score. Not every page may, so it can fail. ---------- */

function load(name, other) {
  try {
    return JSON.parse(localStorage.getItem(name)) ?? other;
  } catch {
    return other;
  }
}
function save(name, value) {
  try {
    localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Then it is forgotten when the page closes.
  }
}

/* ---------- What you like in every game. The app says it, nobody else does. ---------- */

let prefs = {}; // sound, volume, mood, keys, calm, name: what is not said is not there
addEventListener("prefs", ({ detail }) => {
  const before = prefs;
  prefs = detail ?? {};
  calm = still || prefs.calm === true;
  // Nothing in the page around the picture moves then either.
  $("#calm")?.remove();
  if (calm) {
    const style = document.createElement("style");
    style.id = "calm";
    style.textContent = "* { animation: none !important; transition: none !important; }";
    document.head.append(style);
  }
  const sound = window.KNOBS?.sound;
  if (sound && prefs.sound !== undefined && prefs.sound !== before.sound) sound.value = prefs.sound;
  // A mood is a set of values in knobs.js. Only a new one counts, so that what you change after it stays.
  const mood = prefs.mood === before.mood ? {} : (window.MOODS?.[prefs.mood] ?? {});
  for (const [id, value] of Object.entries(mood)) {
    if (!window.KNOBS?.[id] || window.KNOBS[id].value === value) continue;
    window.KNOBS[id].value = value;
    dispatchEvent(new CustomEvent("knob", { detail: { id, value } }));
  }
  if (typeof says === "function" && cardOpen()) $("#message").textContent = says();
});

const WAYS = {
  arrows: { arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right" },
  wasd: { w: "up", s: "down", a: "left", d: "right" },
};
/** Which way a key leads: "up", "down", "left" or "right". Both kinds of keys do, until you choose one. */
function wayOf(event) {
  const key = event.key.toLowerCase();
  const [arrows, wasd] = [prefs.keys !== "wasd", prefs.keys !== "arrows"];
  return (arrows && WAYS.arrows[key]) || (wasd && WAYS.wasd[key]) || null;
}
/** Tells the app how the game stands: "playing" or "over". `key` is where the best score is saved. */
function tell(state, score, unit = "points", key = undefined) {
  dispatchEvent(new CustomEvent("straycode-game", { detail: { state, score, unit, key } }));
}

/* ---------- The screen: big square pixels, always whole ones ---------- */

const canvas = $("#screen");
const ctx = canvas.getContext("2d");
let W = 160; // how many big pixels it is wide
let H = 100; // and high
let unit = 4; // how many real pixels one big pixel is

/** Fills the window. `needs()` says how many big pixels must fit at least: [wide, high]. */
function fitScreen(needs, after = () => {}) {
  const fit = () => {
    const sharp = window.devicePixelRatio || 1;
    const [wide, high] = [Math.max(1, innerWidth * sharp), Math.max(1, innerHeight * sharp)];
    const [w, h] = needs();
    unit = Math.max(1, Math.floor(Math.min(wide / w, high / h)));
    [W, H] = [Math.ceil(wide / unit), Math.ceil(high / unit)];
    [canvas.width, canvas.height] = [W, H];
    ctx.imageSmoothingEnabled = false;
    canvas.style.width = `${(W * unit) / sharp}px`;
    canvas.style.height = `${(H * unit) / sharp}px`;
    after();
  };
  addEventListener("resize", fit);
  fit();
  return fit;
}
/** How many big pixels something in points is, like the bar at the top. */
const inPixels = (points) => Math.ceil((points * (window.devicePixelRatio || 1)) / unit);

function box(x, y, w, h, colour, to = ctx) {
  to.fillStyle = colour;
  to.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
function oval(x, y, rx, ry, colour, to = ctx) {
  for (let row = -ry; row <= ry; row++) {
    const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (row / (ry + 0.4)) ** 2)));
    box(x - half, y + row, half * 2 + 1, 1, colour, to);
  }
}
/** A colour between two others. part: 0 is the first, 1 the second. */
const mixed = new Map();
function mix(a, b, part) {
  const step = Math.round(part * 64);
  const name = a + b + step;
  if (!mixed.has(name)) {
    if (mixed.size > 4000) mixed.clear();
    const at = (colour, i) => Number.parseInt(colour.slice(i, i + 2), 16);
    const two = (i) => Math.round(at(a, i) + ((at(b, i) - at(a, i)) * step) / 64);
    mixed.set(name, `#${[1, 3, 5].map((i) => two(i).toString(16).padStart(2, "0")).join("")}`);
  }
  return mixed.get(name);
}

function sheet(w, h, draw) {
  const made = document.createElement("canvas");
  [made.width, made.height] = [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
  draw(made.getContext("2d", { willReadFrequently: true }), made);
  return made;
}
/** A drawing made of letters: each letter is one pixel, `colours` says which colour it has. */
const drawings = new Map();
function drawing(rows, colours) {
  const name = rows.join() + Object.values(colours).join();
  if (!drawings.has(name)) {
    if (drawings.size > 400) drawings.clear();
    const paint = (to) =>
      rows.forEach((row, y) => {
        [...row].forEach((letter, x) => {
          if (colours[letter]) box(x, y, 1, 1, colours[letter], to);
        });
      });
    drawings.set(name, sheet(rows[0].length, rows.length, paint));
  }
  return drawings.get(name);
}
function art(rows, x, y, colours, to = ctx) {
  to.drawImage(drawing(rows, colours), Math.round(x), Math.round(y));
}
/** Drawings that are the same on both sides only need their left half. */
const both = (half) => half.map((row) => row + [...row].reverse().join(""));

/** Words made of pixels. */
const words = new Map();
function letters(text, size, colour) {
  const name = `${size}${colour}${text}`;
  if (!words.has(name)) {
    if (words.size > 300) words.clear();
    const font = `bold ${size}px Verdana, "DejaVu Sans", sans-serif`;
    ctx.font = font;
    const wide = Math.ceil(ctx.measureText(text).width) + 2;
    const paint = (to, made) => {
      to.font = font;
      to.fillStyle = colour;
      to.textBaseline = "top";
      to.fillText(text, 1, 1);
      // No soft edges: a pixel is there or it is not.
      const image = to.getImageData(0, 0, made.width, made.height);
      for (let i = 3; i < image.data.length; i += 4) image.data[i] = image.data[i] > 150 ? 255 : 0;
      to.putImageData(image, 0, 0);
    };
    words.set(name, sheet(wide, size * 1.35 + 1, paint));
  }
  return words.get(name);
}
function write(text, x, y, colour = "#ffffff", size = 10) {
  const left = Math.round(x - letters(text, size, colour).width / 2);
  // A dark edge all around, so that it can be read on everything.
  for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [1, -1], [-1, 1], [1, 2], [0, 2]]) {
    ctx.drawImage(letters(text, size, "#0b0b18"), left + a, Math.round(y) + b);
  }
  ctx.drawImage(letters(text, size, colour), left, Math.round(y));
}

/* ---------- What makes it feel alive: sparks, words that rise, shaking, sound ---------- */

let now = 0; // seconds since the page was opened
let sparks = [];
let rising = [];
let shaking = 0;

function burst(x, y, colour, count = 10, up = 0) {
  if (calm || sparks.length > 300) return;
  for (let i = 0; i < count; i++) {
    const [way, speed] = [random(0, 7), random(12, 48)];
    const [vx, vy] = [Math.cos(way) * speed, Math.sin(way) * speed - up];
    sparks.push({ x, y, vx, vy, colour, end: now + random(0.3, 0.7) });
  }
}
function rise(text, x, y, colour = "#ffe6a0") {
  rising.push({ text, x, y, colour, end: now + 0.8 });
}
function shake(seconds = 0.3) {
  if (!calm) shaking = now + seconds;
}

let speaker;
/** Plays notes one after the other, but only when the knob "sound" is on. */
function sound(notes, long = 0.08, kind = "triangle") {
  const volume = prefs.volume ?? 1;
  if (!knob("sound", false) || !volume || navigator.userActivation?.hasBeenActive === false) return;
  try {
    speaker ??= new AudioContext();
    speaker.resume();
    notes.forEach((note, i) => {
      const [tone, loud] = [speaker.createOscillator(), speaker.createGain()];
      const from = speaker.currentTime + i * long;
      tone.type = kind;
      tone.frequency.value = note;
      loud.gain.setValueAtTime(0.07 * volume, from);
      loud.gain.exponentialRampToValueAtTime(0.0005 * volume, from + long * 1.7);
      tone.connect(loud).connect(speaker.destination);
      tone.start(from);
      tone.stop(from + long * 1.8);
    });
  } catch {
    // No sound on this device.
  }
}

/** On and off, so many times. Slowly for those whom flashing hurts. */
const blink = (times) => Math.floor(now * (calm ? 2 : times)) % 2 === 1;

/** Calls `frame` for every picture, with the seconds since the last one. */
function run(frame) {
  let last = performance.now();
  requestAnimationFrame(function next(time) {
    requestAnimationFrame(next);
    const step = clamp((time - last) / 1000, 0, 0.05);
    last = time;
    now += step;
    const off = () => (now < shaking ? Math.round(random(-2, 2)) : 0);
    ctx.setTransform(1, 0, 0, 1, off(), off());
    frame(step);
    sparks = sparks.filter((s) => s.end > now);
    for (const s of sparks) {
      s.vy += 90 * step;
      s.x += s.vx * step;
      s.y += s.vy * step;
      box(s.x, s.y, s.end - now > 0.25 ? 2 : 1, s.end - now > 0.25 ? 2 : 1, s.colour);
    }
    rising = rising.filter((r) => r.end > now);
    for (const r of rising) write(r.text, r.x, r.y - (0.8 - (r.end - now)) * 16, r.colour);
  });
}

/* ---------- The card in the middle: before a game and after it ---------- */

let cardSince = 0;
let says; // the words on the card, or what makes them
const cardOpen = () => !$("#card").hidden;
/** A key that was still held down when the game ended must not start the next one. */
const cardReady = () => cardOpen() && performance.now() - cardSince > 450;

/** The title in pixel letters, smaller in a low window. */
function drawTitle(title) {
  const heading = $("#card h1");
  const sharp = window.devicePixelRatio || 1;
  const room = Math.min(innerWidth - 90, 460) * sharp;
  const scale = Math.max(1, Math.round((innerHeight > 520 ? 3 : 2) * sharp));
  let size = 16;
  while (size > 9 && letters(title, size, "#ffc774").width * scale > room) size--;
  const picture = sheet(letters(title, size, "#ffc774").width + 1, size * 1.35 + 2, (to) => {
    to.drawImage(letters(title, size, "#8a4f1c"), 1, 1);
    to.drawImage(letters(title, size, "#ffc774"), 0, 0);
  });
  picture.style.width = `${Math.min(room, picture.width * scale) / sharp}px`;
  heading.setAttribute("aria-label", title);
  heading.replaceChildren(picture);
}
function showCard(title, message, button) {
  drawTitle(title);
  says = message;
  $("#message").textContent = typeof message === "function" ? message() : message;
  $("#play").textContent = button;
  $("#card").hidden = false;
  cardSince = performance.now();
}
addEventListener("resize", () => {
  const title = $("#card h1")?.getAttribute("aria-label");
  if (title) drawTitle(title);
});
function hideCard() {
  $("#card").hidden = true;
  $("#play").blur();
}

/* ---------- The Straycode cat ---------- */

const COATS = {
  ginger: { b: "#f4a254", d: "#cf7430", l: "#ffe6c4" },
  night: { b: "#4b4560", d: "#332e45", l: "#8d86a8", eye: "#ffe08a" },
  grey: { b: "#9fb3c8", d: "#6b829b", l: "#eef4fa" },
  cream: { b: "#f3e7d3", d: "#c9a97f", l: "#ffffff" },
};
const CAT = [
  "..b..........b..",
  ".bpb........bpb.",
  ".bppb......bppb.",
  ".bbbbbddddbbbbb.",
  "bbbbbbbddbbbbbbb",
  "bbbbbbbbbbbbbbbb",
  "bbbbbbbbbbbbbbbb",
  "bbbbbbbbbbbbbbbb",
  "bbpbbbbppbbbbpbb",
  "dbbbblleellbbbbd",
  ".bbbbllllllbbbb.",
  "..bbbbbbbbbbbb..",
];
const CAT_BODY = [
  "..dbbbbbbbbbbd..",
  ".bbbbbbbbbbbbbb.",
  ".bdbbbbbbbbbbdb.",
  ".bbbllbbbbllbbb.",
  ".bbblll..lllbbb.",
];
/** The cat as it sits, 22 wide and 17 high. mood: "idle", "happy", "sleep" or "sad". */
function drawCat(x, y, mood = "idle", coat = "ginger", look = 0) {
  [x, y] = [Math.round(x), Math.round(y)];
  const ink = { ...(COATS[coat] ?? COATS.ginger), p: "#f28ba5", e: "#1c1420" };
  const eyes = ink.eye ?? ink.e;
  const wag = Math.floor(now * (mood === "happy" ? 6 : 1.6)) % 4;
  for (const [a, b, w, h] of [[15, 14, 3, 1], [18, 13, 1, 1], [19, 11, 1, 2]]) {
    box(x + a, y + b, w, h, ink.b);
  }
  box(x + [20, 19, 18, 19][wag], y + 10, 1, 1, ink.b);
  box(x + [20, 20, 18, 20][wag], y + 9, 1, 1, ink.d);
  art(CAT_BODY, x, y + 12, ink);
  const nod = mood === "sleep" || mood === "sad" ? 1 : 0;
  art(CAT, x, y + nod, ink);
  const shut = mood === "sleep" || now % 4.2 > 4.05;
  for (const eye of [3, 11]) {
    const [ex, ey] = [x + eye + look, y + 6 + nod];
    if (mood === "happy") {
      const from = eye === 3 ? ex : ex - 1;
      box(from, ey + 2, 1, 1, eyes);
      box(from + 1, ey + 1, 1, 1, eyes);
      box(from + 2, ey + 2, 1, 1, eyes);
    } else if (shut) box(ex, ey + 2, 2, 1, eyes);
    else {
      box(ex, ey + (mood === "sad" ? 1 : 0), 2, mood === "sad" ? 2 : 3, eyes);
      box(ex + 1, ey + (mood === "sad" ? 1 : 0), 1, 1, "#ffffff");
    }
  }
}
