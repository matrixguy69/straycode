
/* ====================================================================
   What game.js uses. It calls game({ title, help, scene, start, update, draw })
   and the rest is here: screen, keys, fingers, lives, points, the card.
   x and y are always the middle of a thing, and sizes are big pixels.
   ==================================================================== */

const BAR = 48; // points the bar at the top takes
const NAME = document.title;
const INK = { k: "#1c1420", e: "#1c1420", w: "#ffffff", p: "#f28ba5", r: "#e8584f", o: "#ff9d3b", y: "#ffe27a", g: "#63c176", u: "#79c7f5", s: "#8a879a", n: "#6b4630", f: "#f3c79f" };

let game_ = null; // what game.js handed over
let playing = false;
let shown_ = false; // the game was played at least once
let endAt = 0; // when it ended; the card comes a moment later
let ending = null;
let broken = false;
let clock = 0; // seconds in this game
let step = 0; // seconds since the last picture
let menuHigh = 0;
let safeUntil = 0;
let fullLives = 0;
let lastScore = 0;
let scored = false;
let best = 0;
const bestKey = `best ${NAME}`;

/** A setting of the game: a value, or what makes one. */
const ask = (what, other) => {
  const value = typeof what === "function" ? what() : what;
  return value === undefined || value === null ? other : value;
};
const number = (value, other = 0) => (Number.isFinite(Number(value)) ? Number(value) : other);

/* The points and lives are plain variables named score and lives. game.js may even
   declare its own: these four lines see whichever there is. */
window.score = 0;
window.lives = 0;
const readScore = () => { try { return number(score); } catch { return 0; } };
const setScore = (n) => { try { score = n; } catch { /* It is a constant there. */ } };
const readLives = () => { try { return number(lives); } catch { return 0; } };
const setLives = (n) => { try { lives = n; } catch { /* The same. */ } };

/* Every game has sound, also one whose knobs forgot it. */
window.KNOBS ??= {};
window.KNOBS.sound ??= { name: "Sound", kind: "switch", value: false };

/* ---------- When game.js has a mistake: say it, instead of showing nothing ---------- */

function fail(text, title = "This game has a mistake") {
  if (broken) return;
  broken = true;
  playing = false;
  showCard(title, text, "");
  $("#play").hidden = true;
  $("#menu").hidden = true;
}
/** Runs a part of the game. A mistake in it ends the game and is told to the browser too. */
function part(name, ...given) {
  if (broken || typeof game_?.[name] !== "function") return;
  try {
    return game_[name](...given);
  } catch (error) {
    const line = /game\.js:(\d+)/.exec(error?.stack ?? "")?.[1];
    fail(`${error?.message ?? error} (game.js${line ? `, line ${line}` : ""})`);
    reportError(error);
  }
}
addEventListener("error", (event) => {
  if (event.target?.tagName === "SCRIPT") {
    if (/game\.js/.test(event.target.src)) fail("It is still being made.", NAME);
    return;
  }
  if (broken || !event.message) return;
  const at = event.lineno ? `, line ${event.lineno}` : "";
  const file = event.filename?.split("/").pop() || "the game";
  // Opened as a file, a browser does not say more than this.
  if (/^Script error/.test(event.message)) fail("Something in game.js or knobs.js is written wrong.");
  else fail(`${event.message.replace(/^Uncaught (\w*Error: )?/, "")} (${file}${at})`);
}, true);
addEventListener("load", () => {
  // A moment later: some games wait for the page themselves.
  setTimeout(() => {
    if (game_ || broken) return;
    fail("game.js never calls game({ ... }), so nothing begins.");
    throw new Error("game.js never calls game({ start, update, draw }), so nothing begins.");
  }, 100);
});

/* ---------- Screen ---------- */

/** How many big pixels have to fit. A board decides it by its squares. */
function needs() {
  const wanted = ask(game_?.board);
  if (Array.isArray(wanted)) {
    const most = Math.max(...wanted);
    const cell = most <= 8 ? 20 : most <= 12 ? 18 : 10;
    return [wanted[0] * cell + 8, wanted[1] * cell + 8];
  }
  if (wanted) return [number(wanted, 11) * 16, number(wanted, 11) * 16];
  return [170, 116];
}
/** Fills the window between the bar and the buttons. During a game only the size changes. */
function fit() {
  const sharp = window.devicePixelRatio || 1;
  const wide = Math.max(1, innerWidth * sharp);
  const high = Math.max(1, (innerHeight - BAR - menuHigh) * sharp);
  let size;
  if (playing) size = Math.min(wide / W, high / H);
  else {
    const [w, h] = needs();
    size = unit = Math.max(1, Math.floor(Math.min(wide / w, high / h)));
    [W, H] = [Math.ceil(wide / unit), Math.ceil(high / unit)];
    [canvas.width, canvas.height] = [W, H];
  }
  ctx.imageSmoothingEnabled = false;
  canvas.style.width = `${(W * size) / sharp}px`;
  canvas.style.height = `${(H * size) / sharp}px`;
  canvas.style.top = `${BAR}px`;
  canvas.style.left = playing ? `${Math.max(0, (wide - W * size) / 2 / sharp)}px` : "0";
  if (!playing) layBoard();
}
addEventListener("resize", () => {
  const [w, h] = [W, H];
  fit();
  if (game_ && !playing && !endAt && !broken && (w !== W || h !== H)) begin();
});

/* ---------- Pictures ---------- */

const OTHER_NAMES = { kitty: "cat", kitten: "cat", puppy: "dog", rabbit: "bunny", hare: "bunny", asteroid: "rock", meteor: "rock", meteorite: "rock", stone: "rock", boulder: "rock", spaceship: "rocket", ship: "rocket", diamond: "gem", jewel: "gem", crystal: "gem", box: "crate", bullet: "laser", shot: "laser", spikes: "spike", monster: "slime", blob: "slime", person: "kid", boy: "kid", girl: "kid", player: "kid", hero: "kid", life: "heart", gold: "coin", money: "coin", enemy: "alien" };
const EMOJI = { apple: "🍎", banana: "🍌", bear: "🐻", bee: "🐝", bomb: "💣", bone: "🦴", book: "📕", burger: "🍔", butterfly: "🦋", cactus: "🌵", cake: "🍰", candy: "🍬", carrot: "🥕", cheese: "🧀", cherry: "🍒", chicken: "🐔", cookie: "🍪", cow: "🐮", crab: "🦀", crown: "👑", cup: "🏆", cupcake: "🧁", donut: "🍩", dragon: "🐉", duck: "🦆", egg: "🥚", explosion: "💥", fire: "🔥", fish: "🐟", flower: "🌸", football: "⚽", fox: "🦊", fries: "🍟", gift: "🎁", house: "🏠", icecream: "🍦", key: "🔑", lightning: "⚡", lion: "🦁", moon: "🌙", mouse: "🐭", mushroom: "🍄", octopus: "🐙", owl: "🦉", panda: "🐼", penguin: "🐧", pig: "🐷", pizza: "🍕", pumpkin: "🎃", shark: "🦈", skull: "💀", snail: "🐌", snake: "🐍", snowman: "⛄", spider: "🕷️", strawberry: "🍓", sun: "🌞", sushi: "🍣", taco: "🌮", tiger: "🐯", trophy: "🏆", turtle: "🐢", ufo: "🛸", unicorn: "🦄", watermelon: "🍉", whale: "🐳", witch: "🧙", zombie: "🧟" };
const unknown = new Set();

/* A game may ask for make(KNOBS.hero.value, ...) once, at its start. Then its picture still
   changes with the knob: what the knob said at the start stands for what it says now. */
let atStart = {};
const byName = new Set(); // knobs the game names itself: they need no help
const choices = () => Object.entries(window.KNOBS).filter(([, k]) => k?.kind === "choice");
function meant(name) {
  const word = String(name ?? "");
  const chosen = window.KNOBS[word]?.value;
  if (typeof chosen === "string") {
    byName.add(word);
    return chosen;
  }
  const knob = choices().find(([id, k]) => !byName.has(id) && atStart[id] === word && k.value !== word);
  return knob ? String(knob[1].value) : word;
}

/** Which picture a name means: a knob's name, one of ours, an emoji, or a word for one. */
function lookUp(name) {
  const word = meant(name);
  if (window.PICTURES[word]) return window.PICTURES[word];
  if (/\p{Extended_Pictographic}/u.test(word)) return { emoji: word };
  const plain = word.toLowerCase().trim();
  for (const w of [plain, plain.replace(/[\s_-]/g, ""), ...plain.split(/[\s_-]+/).reverse()]) {
    for (const one of [w, w.replace(/s$/, "")]) {
      const ours = window.PICTURES[OTHER_NAMES[one] ?? one];
      if (ours) return ours;
      if (EMOJI[one]) return { emoji: EMOJI[one] };
    }
  }
  if (!unknown.has(word)) {
    unknown.add(word);
    const why = `There is no picture called "${word}". Use an emoji instead, such as "🌮".`;
    console.error(why);
    (window.KIT_TROUBLE ??= []).push(why);
  }
  return { emoji: "❓" };
}

/** A picture with a dark edge all around, ready to be put on the screen. */
const ready = new Map();
function pictureOf(name, size, colour, look, shut) {
  const known = lookUp(name);
  const id = `${known.emoji ?? meant(name)}|${size}|${colour ?? ""}|${look}|${shut}`;
  if (ready.has(id)) return ready.get(id);
  if (ready.size > 500) ready.clear();
  const bare = known.emoji ? fromEmoji(known.emoji, size) : fromLetters(known, size, colour, look, shut);
  const dark = sheet(bare.width, bare.height, (to) => {
    to.drawImage(bare, 0, 0);
    to.globalCompositeOperation = "source-in";
    box(0, 0, bare.width, bare.height, INK.k, to);
  });
  const made = sheet(bare.width + 2, bare.height + 2, (to) => {
    for (const [x, y] of [[0, 1], [2, 1], [1, 0], [1, 2]]) to.drawImage(dark, x, y);
    to.drawImage(bare, 1, 1);
  });
  ready.set(id, made);
  return made;
}
function fromEmoji(emoji, size) {
  return sheet(size, size, (to) => {
    to.font = `${size * 0.8}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    to.textAlign = "center";
    to.textBaseline = "alphabetic";
    // By its real edges: every system places them a little differently.
    const m = to.measureText(emoji);
    const x = size / 2 + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
    to.fillText(emoji, x, size / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    const image = to.getImageData(0, 0, size, size);
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = image.data[i] > 110 ? 255 : 0;
    to.putImageData(image, 0, 0);
  });
}
function fromLetters(known, size, colour, look, shut) {
  const rows = known[look] ?? known.rows ?? known.half;
  // The light falls from one side, so both eyes shine on the right.
  const whole = known.rows ? rows : both(rows).map((row) => row.replace("we", "ew"));
  const ink = { ...INK, a: known.a, b: known.b, c: known.c };
  if (/^#[0-9a-f]{6}$/i.test(colour ?? "")) {
    [ink.a, ink.b, ink.c] = [colour, mix(colour, "#1c1430", 0.35), mix(colour, "#ffffff", 0.45)];
  }
  // Eyes that are shut for a moment.
  if (shut) [ink.e, ink.w] = [ink.b, ink.b];
  const picture = drawing(whole, ink);
  // Whole steps, so that every pixel stays a square.
  const scale = size < 12 ? size / 16 : Math.max(1, Math.round(size / 16));
  if (scale === 1) return picture;
  return sheet(picture.width * scale, picture.height * scale, (to, made) => {
    to.imageSmoothingEnabled = false;
    to.drawImage(picture, 0, 0, made.width, made.height);
  });
}

/** Something in the game. `more` can set vx and vy (big pixels a second), size and colour. */
function make(picture, x, y, more = {}) {
  const size = number(more.size, 16);
  return { picture, x, y, vx: 0, vy: 0, w: size, h: size, ...more, size };
}
const seen = new WeakMap(); // which way a thing looks, from how it moved
function show(what) {
  if (Array.isArray(what)) {
    for (const one of what) show(one);
    return;
  }
  if (!what || what.gone || what.hidden) return;
  if (trying) return note_(what.x, what.y, what.size, meant(what.picture));
  if (what.gap) return showGate(what);
  if (!Number.isFinite(what.x) || !Number.isFinite(what.y)) return;
  const known = lookUp(what.picture);
  const size = Math.max(4, Math.round(number(what.size, 16)));
  const was = seen.get(what) ?? { x: what.x, y: what.y, way: 0, moved: -9, off: random(0, 9) };
  const [dx, dy] = [what.x - was.x, what.y - was.y];
  if (Math.abs(dx) > 0.02 && Math.abs(dx) < 30) was.way = Math.sign(dx);
  if (Math.hypot(dx, dy) > 0.02) was.moved = now;
  [was.x, was.y] = [what.x, what.y];
  seen.set(what, was);
  if (was.safe > now && blink(12)) return;
  const goes = now - was.moved < 0.1;
  const second = Math.floor((now + was.off) * 9) % 2 === 1;
  let look = "rows";
  if (known.air && Math.abs(dy) > 0.2) look = "air";
  else if (known.next && second && (goes || known.burns || !known.air)) look = "next";
  const shut = (now + was.off) % 3.7 > 3.58;
  const picture = pictureOf(what.picture, size, what.colour ?? what.color, look, shut);
  let lift = 0;
  if (!calm && known.hop && goes && Math.abs(dy) < Math.abs(dx) + 0.01) lift = Math.abs(Math.sin((now + was.off) * 13)) * 2;
  if (!calm && known.float) lift = Math.sin((now + was.off) * 4);
  const [x, y] = [Math.round(what.x), Math.round(what.y)];
  const low = y + Math.round(picture.height / 2);
  // A shadow for what stands on something.
  if (place_.flat || (place_.ground && Math.abs(low - 1 - groundY()) < 3)) {
    ctx.globalAlpha = 0.28;
    oval(x, low - 1, Math.round(picture.width * 0.36), 1, "#000000");
    ctx.globalAlpha = 1;
  }
  ctx.save();
  ctx.translate(x, y - Math.round(lift));
  // Ours look to the right, emoji to the left.
  if (was.way === (known.emoji ? 1 : -1)) ctx.scale(-1, 1);
  if (known.spin && !calm && goes) ctx.rotate((Math.floor((now + was.off) * 5) % 4) * (Math.PI / 2));
  if (known.turn && !calm) ctx.scale(Math.max(0.15, Math.abs(Math.cos((now + was.off) * 3))), 1);
  ctx.drawImage(picture, -Math.round(picture.width / 2), -Math.round(picture.height / 2));
  ctx.restore();
}

/* ---------- Moving and touching ---------- */

const held = new Set(); // "left", "right", "up", "down", "action"
let finger = null; // where a finger or the mouse is held down
let upIsUsed = false; // the game itself asks for the key up
const keys = {
  get left() { return held.has("left"); },
  get right() { return held.has("right"); },
  get up() { upIsUsed = true; return held.has("up"); },
  get down() { return held.has("down"); },
  get action() { return held.has("action") || !!finger; },
};

/** Moves a thing with the keys or towards the finger. only: "x" or "y" for one direction. */
function move(thing, speed = 90, only = "") {
  if (!thing) return;
  const far = speed * step;
  let dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  let dy = only === "x" ? 0 : (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  if (only === "y") dx = 0;
  if (dx && dy) [dx, dy] = [dx * 0.71, dy * 0.71];
  if (finger && !dx && !dy) {
    const [a, b] = [only === "y" ? 0 : finger.x - thing.x, only === "x" ? 0 : finger.y - thing.y];
    const way = Math.hypot(a, b);
    if (way > 1.5) [dx, dy] = [(a / way) * Math.min(1.5, way / far), (b / way) * Math.min(1.5, way / far)];
  }
  const half = number(thing.size, 16) / 2;
  thing.x = clamp(thing.x + dx * far, half, W - half);
  thing.y = clamp(thing.y + dy * far, half, H - half);
}
/** Moves everything in a list by its vx and vy and takes out what is gone. Says how many left the screen. */
function fly(list) {
  if (!Array.isArray(list)) return 0;
  let out = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const one = list[i];
    one.x += number(one.vx) * step;
    one.y += number(one.vy) * step;
    const edge = number(one.size, 16) + 8;
    const left = (one.vx < 0 && one.x < -edge) || (one.vx > 0 && one.x > W + edge) || (one.vy < 0 && one.y < -edge) || (one.vy > 0 && one.y > H + edge);
    if (left && !one.gone) out++;
    if (left || one.gone) list.splice(i, 1);
  }
  return out;
}
/** Pulls a thing down until it stands: on the ground or on one of `on`. True while it stands. */
function fall(thing, on = []) {
  const was = thing.y + thing.size / 2;
  // Who begins in the air gets a moment to find the key.
  const pull = awake ? 1 : Math.min(1, (clock * clock) / 2.5);
  thing.vy = Math.min(number(thing.vy) + 560 * pull * step, 420);
  thing.y += thing.vy * step;
  const foot = thing.y + thing.size / 2;
  let stands = null;
  if (place_.ground && foot >= groundY()) stands = groundY();
  for (const one of on) {
    const top = one.y - number(one.h, 16) / 2;
    const beside = Math.abs(one.x - thing.x) > (number(one.w, 16) + thing.size * 0.6) / 2;
    if (!beside && thing.vy >= 0 && was <= top + 4 && foot >= top) stands = Math.min(stands ?? top, top);
  }
  if (stands === null || thing.vy < 0) return false;
  thing.y = stands - thing.size / 2;
  thing.vy = 0;
  return true;
}
/**
 * Walls with a gap, for flying. Moves them, adds the next one so that its gap can be
 * reached from the one before, and says how many the thing has just passed.
 */
function gates(list, thing, { speed = 60, gap = 55, colour = "#63c176" } = {}) {
  const [low, high] = [groundY(), clamp(number(gap, 55), 40, groundY() - 24)];
  const pace = clamp(number(speed, 60), 15, W * 0.7);
  let passed = 0;
  for (const one of list) {
    one.x -= pace * step;
    [one.gap, one.colour] = [high, colour];
    if (one.passed || one.x + one.w / 2 > thing.x - number(thing.size, 16) / 2) continue;
    one.passed = true;
    passed++;
  }
  while (list.length && list[0].x < -30) list.shift();
  const last = list.at(-1);
  const far = clamp(pace * 1.9, 85, W * 0.8);
  if (last && last.x > W + 20 - far) return passed;
  // About how far one gets up or down with quiet flaps on the way there.
  const reach = 40 * ((far - 24) / pace);
  const from = last ? last.y : number(thing.y, low / 2);
  const y = clamp(random(from - reach, from + reach), high / 2 + 6, low - high / 2 - 6);
  list.push({ x: W + 20, y, w: 24, h: low, size: 24, gap: high, colour });
  return passed;
}
function showGate({ x, y, w, gap, colour }) {
  const [up, down] = [Math.round(y - gap / 2), Math.round(y + gap / 2)];
  const cap = mix(colour, "#ffffff", 0.18);
  wall(x - w / 2, -4, w, up + 4, colour);
  wall(x - w / 2, down, w, groundY() - down, colour);
  wall(x - w / 2 - 2, up - 7, w + 4, 7, cap);
  wall(x - w / 2 - 2, down, w + 4, 7, cap);
}
/** Goes towards another thing. */
function chase(thing, other, speed = 40) {
  const [a, b] = [other.x - thing.x, other.y - thing.y];
  const way = Math.hypot(a, b) || 1;
  thing.x += (a / way) * Math.min(way, speed * step);
  thing.y += (b / way) * Math.min(way, speed * step);
}
/** Whether two things touch. A little less than their pictures, which feels fair. */
function hit(a, b) {
  if (!a || !b || a.gone || b.gone) return false;
  if (a.gap) return hit(b, a);
  if (b.gap) {
    const half = number(a.size, 16) * 0.36;
    return Math.abs(a.x - b.x) < b.w / 2 + half && Math.abs(a.y - b.y) > b.gap / 2 - half;
  }
  const wide = (number(a.w ?? a.size, 16) + number(b.w ?? b.size, 16)) * 0.38;
  const high = (number(a.h ?? a.size, 16) + number(b.h ?? b.size, 16)) * 0.38;
  return Math.abs(a.x - b.x) < wide && Math.abs(a.y - b.y) < high;
}
/** True once in so many seconds. */
const every = (seconds) => seconds > 0 && Math.floor(clock / seconds) !== Math.floor((clock - step) / seconds);

/* ---------- What makes it feel good ---------- */

const SOUNDS = { jump: [[392, 523], 0.05], coin: [[784, 1047], 0.05], pop: [[523], 0.05], click: [[440], 0.04], shoot: [[880, 587], 0.035, "square"], hit: [[233, 175], 0.1, "sawtooth"], boom: [[196, 131, 98], 0.07, "sawtooth"], win: [[523, 659, 784, 1047], 0.09], lose: [[330, 262, 196], 0.14, "sawtooth"] };
function play(name) {
  if (game_ && !trying && (playing || endAt) && SOUNDS[name]) sound(...SOUNDS[name]);
}
const colourOf = (thing) => {
  // A place, such as a square of the board, has no picture and is no mistake.
  if (!thing?.picture) return thing?.colour ?? "#ffe6a0";
  const known = lookUp(thing?.picture);
  return thing?.colour ?? (known.emoji ? "#ffe6a0" : known.a);
};
/** Something good happened there: sparks, a sound and rising words. */
function good(thing, text = "") {
  burst(thing.x, thing.y, colourOf(thing), 10, 14);
  burst(thing.x, thing.y, "#fff6c2", 4, 14);
  if (text !== "") say(text, thing.x, thing.y - number(thing.size, 16) / 2 - 7);
  play("coin");
}
/** Words that rise and go. */
function say(text, x, y, colour) {
  rise(String(text), x + [0, 17, -17][rising.length % 3], y, colour);
}
/** It bursts. */
function boom(thing) {
  burst(thing.x, thing.y, colourOf(thing), 16, 10);
  burst(thing.x, thing.y, "#ff9d3b", 10, 10);
  shake(0.12);
  play("boom");
}
/** Takes a life. For a moment afterwards nothing can happen. The last one ends the game. */
function hurt(thing) {
  if (!playing || endAt || now < safeUntil) return false;
  safeUntil = now + 1.3;
  if (thing) {
    burst(thing.x, thing.y, "#ffffff", 14, 10);
    seen.set(thing, { ...(seen.get(thing) ?? { x: thing.x, y: thing.y, way: 0, moved: -9, off: 0 }), safe: safeUntil });
  }
  shake(0.3);
  play("hit");
  setLives(readLives() - 1);
  if (readLives() <= 0) gameOver();
  return true;
}

/** A wall, a tower, a floor: a box from its left top corner, with bricks when it is large. */
function wall(x, y, w, h, colour = "#8a87a0") {
  [x, y, w, h] = [x, y, w, h].map((n) => Math.round(number(n)));
  if (trying) return note_(x, y, w, h, colour);
  if (w < 1 || h < 1) return;
  if (w < 5 || h < 5 || !/^#[0-9a-f]{6}$/i.test(colour)) return box(x, y, w, h, colour);
  const [dark, light] = [mix(colour, "#140f24", 0.35), mix(colour, "#ffffff", 0.35)];
  box(x - 1, y - 1, w + 2, h + 2, INK.k);
  box(x, y, w, h, colour);
  if (w > 11 && h > 11) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    const line = mix(colour, "#140f24", 0.16);
    for (let row = 0; row * 7 < h; row++) {
      box(x, y + row * 7 + 6, w, 1, line);
      for (let a = row % 2 ? 5 : 11; a < w; a += 12) box(x + a, y + row * 7, 1, 6, line);
    }
    ctx.restore();
  }
  box(x, y, w, 1, light);
  box(x, y, 1, h, light);
  box(x + w - 2, y, 2, h, dark);
  box(x, y + h - 1, w, 1, dark);
}

/* ---------- A board of squares ---------- */

const board = {
  cols: 11, rows: 7, size: 16, left: 0, top: 0,
  /** The middle of a square. */
  at: (col, row) => ({ x: board.left + (col + 0.5) * board.size, y: board.top + (row + 0.5) * board.size }),
  /** The square at a place, or null beside the board. */
  on(x, y) {
    const [col, row] = [Math.floor((x - board.left) / board.size), Math.floor((y - board.top) / board.size)];
    return col >= 0 && row >= 0 && col < board.cols && row < board.rows ? { col, row } : null;
  },
  /** A coloured stone in a square. */
  tile(col, row, colour = "#79aef5") {
    if (trying) return note_(col, row, colour);
    const [x, y, s] = [board.left + col * board.size, board.top + row * board.size, board.size];
    const [dark, light] = [mix(colour, "#140f24", 0.4), mix(colour, "#ffffff", 0.35)];
    const round = (up, high, ink) => {
      box(x + 3, y + 1 + up, s - 6, high, ink);
      box(x + 2, y + 2 + up, s - 4, high - 2, ink);
      box(x + 1, y + 3 + up, s - 2, high - 4, ink);
    };
    if (s < 9) return box(x, y, s - 1, s - 1, colour);
    round(1, s - 2, dark);
    round(0, s - 3, colour);
    box(x + 3, y + 1, s - 6, 1, light);
    box(x + 2, y + 2, 2, 1, light);
    box(x + 1, y + 3, 1, Math.round(s / 4), light);
  },
};
function layBoard() {
  const wanted = ask(game_?.board);
  if (!wanted) return;
  if (Array.isArray(wanted)) {
    [board.cols, board.rows] = wanted;
    board.size = Math.max(4, Math.floor(Math.min((W - 6) / wanted[0], (H - 6) / wanted[1])));
  } else {
    board.size = 16;
    [board.cols, board.rows] = [Math.floor((W - 4) / 16), Math.floor((H - 4) / 16)];
  }
  board.left = Math.floor((W - board.cols * board.size) / 2);
  board.top = Math.floor((H - board.rows * board.size) / 2);
}
function drawBoard() {
  const [a, b] = place_.board ?? ["#1d1b38", "#232145"];
  const [w, h] = [board.cols * board.size, board.rows * board.size];
  box(board.left - 2, board.top - 2, w + 4, h + 4, place_.edge);
  for (let row = 0; row < board.rows; row++) {
    for (let col = 0; col < board.cols; col++) {
      box(board.left + col * board.size, board.top + row * board.size, board.size, board.size, (col + row) % 2 ? a : b);
      const kind = (col * 7 + row * 13 + col * row * 3) % 11;
      if (kind > 1 || !place_.flat || board.size < 12) continue;
      const [x, y] = [board.left + col * board.size + 4, board.top + row * board.size + board.size - 4];
      for (const [c, d] of [[0, 2], [2, 3], [4, 2]]) box(x + c, y - d, 1, d, mix(a, "#ffffff", 0.22));
    }
  }
}

/* ---------- Places. The far part is painted once, what lives in them every time ---------- */

const PLACES = {
  day: { sky: ["#4aa3e8", "#6fbdf2", "#97d4f8", "#c3e8fb"], disc: ["#fff3b8", "#ffe27a"], clouds: "#ffffff", hills: ["#7cc6a0", "#55ab74"], ground: ["#5fbf5a", "#8a5f3c"], tuft: ["#8fe07a", "#ffffff", "#ffe27a", "#f28ba5"], edge: "#3d8f55", board: ["#5cb35c", "#68c067"] },
  night: { sky: ["#0d0d22", "#15153a", "#20204f", "#312c69"], disc: ["#efe6cb", "#cfc5a5"], stars: true, hills: ["#1e2350", "#161a3d"], ground: ["#2d5a4a", "#1d2438"], tuft: ["#3f7d63", "#79aef5"], edge: "#6a5bb0", board: ["#1d1d42", "#242450"] },
  sunset: { sky: ["#4b2a63", "#8f3f78", "#dd6a6b", "#f9a86a", "#ffd58c"], disc: ["#fff0b0", "#ffd36b"], clouds: "#f7a48b", hills: ["#7a3a6b", "#54295a"], ground: ["#6b3f70", "#3a2143"], tuft: ["#a05f95", "#ffb37a"], edge: "#dd6a6b", board: ["#5d2f63", "#6b3870"] },
  city: { sky: ["#0b0b1c", "#14133a", "#241f4f", "#3b2c66"], disc: ["#d6cfba", "#bfb79f"], stars: true, houses: ["#24214d", "#191738"], ground: ["#4d4a66", "#23213a"], road: true, edge: "#6a5bb0", board: ["#1f1d40", "#27244e"] },
  forest: { sky: ["#8fd0c8", "#aee0cd", "#d3efd6"], clouds: "#f2fbf0", pines: ["#5fa58b", "#357a62"], ground: ["#4d9a4f", "#5f4329"], tuft: ["#79c763", "#e8584f", "#ffffff"], edge: "#357a62", board: ["#3f8a55", "#489660"] },
  desert: { sky: ["#f59a55", "#f9b56c", "#fbcf8b", "#fde6b3"], disc: ["#fffbe0", "#ffeaa0"], hills: ["#e39a5b", "#cc7c46"], ground: ["#edc27a", "#c98d4c"], tuft: ["#d9a55f", "#8aa05a"], edge: "#c9713f", board: ["#dba75f", "#e4b46f"] },
  snow: { sky: ["#7fb0dc", "#a4c9ea", "#c9e0f4", "#e6f1fa"], peaks: ["#8ba6c9", "#6d89b0"], ground: ["#ffffff", "#a9c4de"], tuft: ["#d6e6f5", "#bcd3ea"], falls: "#ffffff", edge: "#6d89b0", board: ["#c4d9ed", "#d3e4f3"] },
  candy: { sky: ["#ff9ec7", "#ffb5d2", "#ffd0de", "#ffe8ec"], clouds: "#ffffff", hills: ["#e58ad0", "#b77be0"], ground: ["#fff1f6", "#c46a4a"], tuft: ["#ff6fa5", "#7fd6f0", "#ffe27a"], edge: "#e0619b", board: ["#f7a8cb", "#ffb9d6"] },
  space: { sky: ["#07071a", "#0b0a24", "#110e30", "#17123b"], space: true, edge: "#6a5bb0", board: ["#15133a", "#1b1846"] },
  water: { sky: ["#2f9fd0", "#2384bd", "#1a69a3", "#144f86", "#0f3b6b"], water: true, ground: ["#e0c184", "#a88650"], tuft: ["#f28ba5", "#c9a565", "#ffffff"], edge: "#2384bd", board: ["#1c6ca5", "#2278b3"] },
  cave: { sky: ["#1b1626", "#272035", "#3a3050"], cave: true, ground: ["#6b5c7c", "#3c3249"], tuft: ["#8d7ca3"], edge: "#58779a", board: ["#2b2438", "#342b44"] },
  grass: { flat: ["#5cb35c", "#66bd64"], meadow: true, edge: "#3d8f55", board: ["#5cb35c", "#68c067"] },
  road: { flat: ["#5a5a6e", "#5a5a6e"], lanes: true, edge: "#c9c6d6", board: ["#4b4b5e", "#545469"] },
  room: { sky: ["#e9b98a", "#e9b98a"], room: true, ground: ["#b87846", "#8a5533"], edge: "#8a5533", board: ["#c98f5a", "#d39b66"] },
};
const SAME_PLACES = { sky: "day", sunny: "day", hills: "day", park: "day", garden: "grass", meadow: "grass", field: "grass", lawn: "grass", dark: "night", moon: "night", evening: "sunset", town: "city", roofs: "city", street: "road", highway: "road", woods: "forest", jungle: "forest", beach: "desert", sand: "desert", winter: "snow", ice: "snow", mountains: "snow", stars: "space", galaxy: "space", ocean: "water", sea: "water", underwater: "water", dungeon: "cave", mine: "cave", kitchen: "room", house: "room", home: "room", shop: "room", pink: "candy" };

let place_ = PLACES.night;
let placeName = "";
let far = null; // painted once for this size and place
let strips = [];
let gone = 0; // how far the picture was moved with scroll()
const alive = Array.from({ length: 60 }, () => [Math.random(), Math.random(), random(0.6, 1.4)]);
const groundHigh = () => (place_.ground ? Math.round(clamp(H * 0.17, 12, 34)) : 0);
const groundY = () => H - groundHigh();

/** The place of the game: a name, a colour, or what the knob "scene" says. */
function whichPlace() {
  const wanted = String(window.KNOBS.scene?.value ?? ask(game_?.scene, "night")).toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(wanted)) return wanted;
  const names = [wanted, ...wanted.split(/[^a-z]+/)];
  for (const n of names) if (PLACES[n] ?? PLACES[SAME_PLACES[n]]) return PLACES[n] ? n : SAME_PLACES[n];
  return "night";
}
function settle() {
  const name = whichPlace();
  if (far && name === placeName && far.width === W && far.height === H) return;
  placeName = name;
  if (name[0] === "#") {
    const [low, high] = [mix(name, "#0a0a18", 0.45), mix(name, "#ffffff", 0.25)];
    place_ = { sky: [low, mix(low, name, 0.5), name, high], hills: [mix(name, "#0a0a18", 0.3), mix(name, "#0a0a18", 0.5)], ground: [mix(name, "#0a0a18", 0.6), mix(name, "#0a0a18", 0.75)], tuft: [mix(name, "#0a0a18", 0.4)], edge: mix(name, "#ffffff", 0.2), board: [mix(name, "#0a0a18", 0.4), mix(name, "#0a0a18", 0.3)] };
  } else place_ = PLACES[name];
  document.documentElement.style.setProperty("--edge", place_.edge);
  far = sheet(W, H, paintFar);
  strips = paintStrips();
}
/** The same numbers every time, so that a place looks the same after each resize. */
function dice(seed) {
  let n = seed;
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}
/** A sky in small steps from one colour to the next, with loose pixels where two of them meet. */
function bands(colours, high, to) {
  const many = colours.length * 3 - 2;
  const at = (i) => {
    const n = (i / (many - 1)) * (colours.length - 1);
    const from = Math.min(colours.length - 2, Math.floor(n));
    return mix(colours[from], colours[from + 1], n - from);
  };
  for (let i = 0; i < many; i++) {
    const y = Math.round((i * high) / many);
    box(0, y, W, high / many + 1, at(i), to);
    if (i) for (let x = i % 2; x < W; x += 2) box(x, y - 1, 1, 1, at(i), to);
  }
}
function paintFar(to) {
  const p = place_;
  const roll = dice(7);
  if (p.flat) {
    for (let y = 0; y < H; y += 16) for (let x = 0; x < W; x += 16) box(x, y, 16, 16, p.flat[((x + y) / 16) % 2], to);
    return;
  }
  bands(p.sky, groundY(), to);
  if (p.space) {
    // Clouds of light, from many thin layers.
    to.globalAlpha = 0.07;
    for (let i = 0; i < 26; i++) {
      const [x, y] = [W * (0.1 + roll() * 0.8), H * (0.15 + roll() * 0.7)];
      oval(x, y, Math.round(W * (0.06 + roll() * 0.14)), Math.round(H * (0.04 + roll() * 0.1)), ["#5b3fc0", "#8a3fb0", "#2f5fc0"][i % 3], to);
    }
    to.globalAlpha = 1;
  }
  if (p.disc) {
    const [x, y, r] = [Math.round(W * 0.8), Math.round(H * 0.22), Math.round(clamp(Math.min(W, H) * 0.09, 6, 14))];
    ctx.globalAlpha = 1;
    to.globalAlpha = 0.25;
    oval(x, y, r + 4, r + 4, p.disc[0], to);
    to.globalAlpha = 1;
    oval(x, y, r, r, p.disc[0], to);
    oval(x + 1, y + 1, r - 2, r - 2, p.disc[0], to);
    if (p.stars) for (const [a, b, c] of [[-0.4, -0.2, 0.2], [0.3, 0.35, 0.24], [0.1, -0.55, 0.12]]) oval(x + r * a, y + r * b, Math.round(r * c), Math.round(r * c), p.disc[1], to);
  }
  if (p.water) {
    to.globalAlpha = 0.09;
    for (let i = 0; i < 5; i++) for (let y = 0; y < groundY(); y++) box(W * (0.1 + i * 0.22) + y * 0.35, y, 8 + (i % 3) * 5, 1, "#ffffff", to);
    to.globalAlpha = 1;
  }
  if (p.cave) {
    to.globalAlpha = 0.5;
    for (let i = 0; i < W / 7; i++) oval(roll() * W, roll() * H, 6 + Math.round(roll() * 10), 3 + Math.round(roll() * 5), roll() > 0.5 ? "#3a2f4b" : "#1d1727", to);
    to.globalAlpha = 1;
  }
  if (p.room) {
    for (let x = 0; x < W; x += 12) box(x, 0, 6, groundY(), "#e2ac79", to);
    const [w, h] = [Math.round(clamp(W * 0.22, 30, 54)), Math.round(clamp(H * 0.3, 24, 44))];
    const [x, y] = [Math.round(W * 0.68), Math.round(H * 0.13)];
    box(x - 3, y - 3, w + 6, h + 6, "#fff4e2", to);
    box(x, y, w, h, "#8fd0f2", to);
    oval(x + w * 0.3, y + h * 0.75, Math.round(w * 0.3), Math.round(h * 0.2), "#6cc070", to);
    box(x, y + h * 0.8, w, h * 0.2, "#6cc070", to);
    oval(x + w * 0.7, y + h * 0.25, 4, 4, "#fff3b8", to);
    box(x + w / 2 - 1, y, 2, h, "#fff4e2", to);
    box(x, y + h / 2 - 1, w, 2, "#fff4e2", to);
    const shelf = Math.round(H * 0.34);
    box(W * 0.08, shelf, W * 0.34, 3, "#8a5533", to);
    box(W * 0.08, shelf + 3, W * 0.34, 1, "#6b4026", to);
    ["#e8584f", "#79aef5", "#ffe27a", "#63c176", "#f28ba5"].forEach((c, i) => {
      const tall = [9, 6, 11, 7, 8][i];
      box(W * 0.1 + i * W * 0.062, shelf - tall, Math.max(4, W * 0.035), tall, c, to);
      box(W * 0.1 + i * W * 0.062, shelf - tall, Math.max(4, W * 0.035), 2, mix(c, "#ffffff", 0.4), to);
    });
  }
}
/** What stands far away, twice as wide as the screen, so that it can pass by. */
function paintStrips() {
  const p = place_;
  const roll = dice(11);
  const wide = W * 2;
  const low = groundY();
  const strip = (speed, paint) => ({ speed, picture: sheet(wide, H, paint) });
  const out = [];
  if (p.space) {
    // After the stars, or they would shine through it.
    out.push(strip(0, (to) => {
      const [x, y, r] = [Math.round(W * 0.8), Math.round(H * 0.24), Math.round(clamp(Math.min(W, H) * 0.11, 8, 18))];
      const ring = (front) => {
        for (let i = 0; i < 160; i++) {
          const way = (i / 160) * Math.PI * 2;
          if (Math.sin(way) > 0 === front) box(x + Math.cos(way) * r * 1.8, y + Math.sin(way) * r * 0.42 - Math.cos(way) * r * 0.3, 2, 1, i % 9 ? "#e8c98a" : "#fff0c8", to);
        }
      };
      ring(false);
      oval(x, y, r, r, "#7a56b8", to);
      oval(x - 1, y - 1, r - 2, r - 2, "#9670d2", to);
      oval(x - Math.round(r * 0.3), y - Math.round(r * 0.35), Math.round(r * 0.42), Math.round(r * 0.34), "#b591ea", to);
      ring(true);
    }));
  }
  if (p.hills || p.peaks || p.pines) {
    (p.hills ?? p.peaks ?? p.pines).forEach((colour, i) => {
      out.push(strip(0.15 + i * 0.2, (to) => {
        const tall = low * (i ? 0.2 : 0.36);
        if (p.hills) {
          // Whole waves in the width, so that the end meets the beginning.
          for (let x = 0; x < wide; x++) {
            const a = (x / wide) * Math.PI * 2;
            const y = Math.round(low - tall * (0.62 + 0.24 * Math.sin(a * (3 + i * 2) + i) + 0.14 * Math.sin(a * (7 + i * 4))));
            box(x, y, 1, H, colour, to);
            box(x, y, 1, 1, mix(colour, "#ffffff", 0.2), to);
          }
        } else {
          const each = p.peaks ? Math.round(wide / Math.max(4, Math.round(wide / 60))) : Math.round(wide / Math.round(wide / (i ? 17 : 13)));
          for (let x = 0; x < wide; x += each) {
            const top = tall * (p.peaks ? 1.25 : 1.1) * (0.7 + roll() * 0.5);
            for (let y = 0; y < top; y++) {
              const half = p.peaks ? (y / top) * each * 0.75 : ((y % (top / 3)) / (top / 3)) * 5 + (y / top) * 4;
              const cold = p.peaks && y < top * 0.3 - (Math.round(half) % 3);
              for (const over of [-wide, 0, wide]) box(x + each / 2 - half + over, low - top + y, half * 2, 1, cold ? "#ffffff" : colour, to);
            }
            if (p.pines) box(0, low - 3, wide, H, colour, to);
          }
        }
      }));
    });
  }
  if (p.houses) {
    p.houses.forEach((colour, i) => {
      out.push(strip(0.15 + i * 0.2, (to) => {
        for (let x = 0; x < wide; ) {
          const w = Math.min(Math.round(13 + roll() * 14), wide - x);
          const y = Math.round(low - low * (i ? 0.34 : 0.56) * (0.6 + roll() * 0.4));
          box(x, y, w, H, colour, to);
          box(x, y, w, 1, mix(colour, "#8d86c8", 0.35), to);
          if (roll() > 0.7) box(x + w / 2, y - 5, 1, 5, colour, to);
          for (let b = y + 4; b < low - 3; b += 5) for (let a = x + 3; a < x + w - 3; a += 5) if (roll() > 0.6) box(a, b, 2, 2, mix(colour, "#ffc774", roll() > 0.5 ? 0.75 : 0.35), to);
          x += w;
        }
      }));
    });
  }
  if (p.cave) {
    out.push(strip(0.3, (to) => {
      for (let x = 0; x < wide; x += 13) {
        const long = Math.round(6 + roll() * H * 0.16);
        for (let y = 0; y < long; y++) box(x + 6 - (1 - y / long) * 6, y, (1 - y / long) * 12, 1, "#0f0c16", to);
      }
    }));
  }
  if (p.cave) {
    // Crystals that shine on the ground.
    out.push(strip(1, (to) => {
      for (let x = 14; x < wide - 14; x += Math.round(34 + roll() * 46)) {
        const colour = roll() > 0.5 ? "#58c8f0" : "#c07bf0";
        to.globalAlpha = 0.12;
        oval(x, low - 6, 13, 11, colour, to);
        oval(x, low - 6, 9, 8, colour, to);
        to.globalAlpha = 1;
        for (const [a, tall] of [[-4, 6], [0, 12], [4, 8]]) {
          box(x + a - 1, low - tall, 3, tall, colour, to);
          box(x + a, low - tall - 1, 1, 1, colour, to);
          box(x + a - 1, low - tall + 1, 1, tall - 2, "#ffffff", to);
          box(x + a + 1, low - tall + 1, 1, tall, mix(colour, "#1b1626", 0.4), to);
        }
      }
    }));
  }
  if (p.ground) {
    out.push(strip(1, (to) => {
      const [top, under] = p.ground;
      box(0, low, wide, H, under, to);
      box(0, low, wide, 5, top, to);
      box(0, low, wide, 1, mix(top, "#ffffff", 0.35), to);
      if (p.room || p.road) {
        for (let x = 0; x < wide; x += 22) box(x, low + 8, p.room ? 1 : 10, p.room ? H : 2, p.room ? mix(under, "#000000", 0.2) : "#8d86a8", to);
        return;
      }
      for (let x = 0; x < wide; x += 3) if (roll() > 0.45) box(x, low + 5, 2 + Math.round(roll()), 1 + Math.round(roll() * 2), top, to);
      for (let i = 0; i < wide / 9; i++) box(roll() * wide, low + 9 + roll() * H * 0.1, 2, 1, mix(under, "#ffffff", 0.14), to);
      for (let i = 0; i < wide / 14; i++) {
        const [x, colour] = [Math.round(roll() * wide), p.tuft[Math.floor(roll() * p.tuft.length)]];
        if (colour === p.tuft[0]) for (const [a, b] of [[0, 2], [1, 3], [2, 2]]) box(x + a, low - b, 1, b, colour, to);
        else {
          box(x, low - 3, 1, 3, p.tuft[0], to);
          box(x - 1, low - 5, 3, 1, colour, to);
          box(x, low - 6, 1, 3, colour, to);
        }
      }
    }));
  }
  return out;
}
const round_ = (n, all) => ((n % all) + all) % all;
/** Moves the background, for games in which you run, fly or drive. */
function scroll(speed) {
  gone += number(speed) * step;
}
function drawPlace() {
  settle();
  ctx.drawImage(far, 0, 0);
  const p = place_;
  if (p.stars || p.space) {
    for (const [a, b, v] of alive) {
      const y = p.space ? round_(b * H + (calm ? 0 : now * 9 * v * v) + gone * 0.3 * v, H) : b * groundY() * 0.6;
      const bright = Math.sin(now * v * 2 + a * 20) > (p.space ? -0.6 : 0.1);
      box(a * W, y, v > 1.25 && p.space ? 2 : 1, 1, bright ? "#f4f1ff" : "#6b6790");
    }
  }
  if (p.clouds) {
    ctx.globalAlpha = 0.92;
    for (const [a, b, v] of alive.slice(0, 4 + Math.round(W / 90))) {
      const x = round_(a * (W + 50) + (calm ? 0 : now * 3 * v) - gone * 0.1, W + 50) - 25;
      const y = Math.round(5 + b * H * 0.3);
      oval(x, y, Math.round(9 * v), 2, p.clouds);
      oval(x - 2 * v, y - 2, Math.round(5 * v), 2, p.clouds);
      oval(x + 3 * v, y - 3, Math.round(3 * v), 2, p.clouds);
    }
    ctx.globalAlpha = 1;
  }
  for (const { speed, picture } of strips) {
    const x = Math.round(round_(gone * speed, picture.width));
    ctx.drawImage(picture, -x, 0);
    if (picture.width - x < W) ctx.drawImage(picture, picture.width - x, 0);
  }
  if (p.meadow) {
    for (const [a, b, v] of alive) {
      const [x, y] = [Math.round(a * W), Math.round(round_(b * H + gone, H))];
      if (v > 1.2) {
        box(x - 1, y, 3, 1, ["#ffffff", "#ffe27a", "#f28ba5"][Math.floor(a * 3)]);
        box(x, y - 1, 1, 3, ["#ffffff", "#ffe27a", "#f28ba5"][Math.floor(a * 3)]);
        box(x, y, 1, 1, "#ff9d3b");
      } else for (const [c, d] of [[0, 2], [2, 3], [4, 2]]) box(x + c, y - d, 1, d, v > 0.9 ? "#7fd673" : "#469a4b");
    }
  }
  if (p.lanes) {
    const [side, down] = [Math.max(6, Math.round(W * 0.06)), Math.round(round_(gone, 24))];
    for (const x of [0, W - side]) {
      box(x, 0, side, H, "#4f9e54");
      for (const [a, b] of alive.slice(0, 24)) box(x + a * (side - 2), round_(b * H + gone, H), 1, 2, "#7fd673");
    }
    for (const x of [side, W - side - 3]) for (let y = down - 24; y < H; y += 12) box(x, y, 3, 12, Math.round((y - down) / 12) % 2 ? "#f4f1ec" : "#e8584f");
    const lanes = Math.max(3, Math.round((W - side * 2) / 40));
    for (let i = 1; i < lanes; i++) for (let y = down - 24; y < H; y += 24) box(side + ((W - side * 2) / lanes) * i - 1, y, 2, 12, "#e9e6f2");
  }
  if (p.water && !calm) {
    for (const [a, b, v] of alive.slice(0, 24)) {
      const y = H - round_(b * H + now * 14 * v, H + 6);
      oval(a * W + Math.sin(now * v + a * 9) * 3, y, v > 1.1 ? 2 : 1, v > 1.1 ? 2 : 1, "#8fd3f2");
      box(a * W + Math.sin(now * v + a * 9) * 3 - 1, y - 1, 1, 1, "#ffffff");
    }
  }
  if (p.water) {
    for (const [a, b, v] of alive.slice(24, 34)) {
      const x = round_(a * W - gone, W);
      for (let i = 0; i < 9 * v + 4; i++) box(x + Math.sin(now * 1.6 + i / 3 + b * 9) * 2, groundY() - i * 2, 2, 2, i % 3 ? "#2f8f6b" : "#49b583");
    }
  }
}
/** Snow falls in front of everything. */
function drawNear() {
  if (!place_.falls || calm) return;
  for (const [a, b, v] of alive) box(round_(a * W - gone * 0.6 + Math.sin(now * v + b * 9) * 6, W), (b * H + now * 22 * v) % H, v > 1 ? 2 : 1, v > 1 ? 2 : 1, place_.falls);
}

/* ---------- The bar and the buttons ---------- */

const titleNow = () => String(window.KNOBS.title?.value || ask(game_?.title, NAME)).slice(0, 40);
let barSays = "";
let noted = "";
/** Words in the bar at the top, such as the time that is left or whose turn it is. */
function note(text) {
  noted = String(text ?? "");
}
function drawBar() {
  const points = Math.floor(readScore());
  if (points && playing) scored = true;
  const has = scored || best > 0;
  const left = playing || endAt ? points : 0;
  const hearts = fullLives > 1 ? Math.max(0, Math.min(10, Math.round(playing || endAt ? readLives() : fullLives))) : 0;
  const text = JSON.stringify([has ? left : titleNow(), hearts, Math.max(best, left), noted]);
  if (text === barSays) return;
  const more = has && left > lastScore;
  barSays = text;
  const word = (name, n) => {
    const b = document.createElement("b");
    b.textContent = n;
    return [`${name} `, b];
  };
  $("#left").replaceChildren(...(has ? word("Score", left) : [titleNow()]));
  $("#right").replaceChildren(...(noted ? [noted] : has ? word("Best", Math.max(best, left)) : []));
  if (more) $("#left b").classList.add("up");
  const heart = pictureOf("heart", 16, undefined, "rows", false);
  $("#lives").replaceChildren(...Array.from({ length: hearts }, () => sheet(18, 15, (to) => to.drawImage(heart, 0, 0))));
}

/**
 * Buttons under the game: [{ text, tap }]. With a price they cost points, and with
 * off: true they can't be pressed. `said` stands above them. Call it as often as you like.
 */
let menuNow = [];
let wantsMenu = null;
function menu(buttons, said = "") {
  wantsMenu = { buttons: (buttons ?? []).filter(Boolean).slice(0, 8), said: String(said ?? "") };
}
function drawMenu() {
  const { buttons, said } = wantsMenu ?? { buttons: [], said: "" };
  const spot = $("#menu");
  menuNow = buttons;
  if (spot.querySelectorAll("button").length !== buttons.length || !!spot.querySelector("p") !== !!said) {
    const above = said ? [document.createElement("p")] : [];
    if (said) above[0].setAttribute("role", "status");
    spot.replaceChildren(...above, ...buttons.map((_, i) => {
      const button = document.createElement("button");
      button.addEventListener("click", () => press(i));
      return button;
    }));
  }
  const p = spot.querySelector("p");
  if (p && p.textContent !== said) p.textContent = said;
  [...spot.querySelectorAll("button")].forEach((button, i) => {
    const { text = "", price, off, look = "" } = buttons[i];
    const words = `${text}|${price ?? ""}`;
    if (button.dataset.says !== words) {
      button.dataset.says = words;
      const cost = document.createElement("b");
      cost.textContent = price ?? "";
      button.replaceChildren(String(text), ...(price === undefined ? [] : [cost]));
    }
    button.disabled = !!off || (price !== undefined && readScore() < price);
    if (button.className !== look) button.className = look;
  });
  spot.hidden = broken || (!buttons.length && !said);
  const high = spot.hidden ? 0 : spot.offsetHeight + 5;
  if (Math.abs(high - menuHigh) < 2) return;
  menuHigh = high;
  const [w, h] = [W, H];
  // A question of two lines must not begin the game anew.
  const whole = playing;
  fit();
  if (!whole && !endAt && (w !== W || h !== H)) begin();
}
function press(i) {
  const button = menuNow[i];
  if (!button || !playing || endAt || broken) return;
  if (button.price !== undefined) {
    if (readScore() < button.price) return;
    setScore(readScore() - button.price);
  }
  play("click");
  game_.pressed = button.tap ?? button.click ?? button.onclick;
  part("pressed");
}

/* ---------- A game from its beginning to its end ---------- */

function begin() {
  [clock, endAt, safeUntil, ending, lastScore] = [0, 0, 0, null, 0];
  [gone, noted, awake] = [0, "", false];
  atStart = Object.fromEntries(choices().map(([id, k]) => [id, k.value]));
  setScore(0);
  const wanted = window.KNOBS.lives?.value ?? ask(game_.lives);
  setLives(number(wanted, game_.ownLives));
  part("start");
  fullLives = readLives();
}
function startGame() {
  if (broken || !game_) return;
  playing = false;
  fit();
  // Only while the app looks at a new game, see look.rs: never for somebody who plays.
  if (window.__straycodeLook) tryOut();
  playing = shown_ = true;
  [sparks, rising] = [[], []];
  hideCard();
  begin();
  tell("playing", 0);
  sound([392, 523]);
}
function finish(words, won) {
  if (endAt) return;
  // Behind the card nobody plays: it only begins anew.
  if (!playing) {
    ending = { again: true };
    return;
  }
  endAt = now;
  ending = { words, won };
  shake(won ? 0 : 0.35);
  play(won ? "win" : "lose");
  if (won) for (const x of [0.25, 0.5, 0.75]) burst(W * x, H / 3, pick(["#ffc774", "#79aef5", "#f28ba5"]), 26, 30);
}
const gameOver = (words) => finish(words, false);
const win = (words) => finish(words, true);

function showEnd() {
  const points = Math.floor(readScore());
  const record = scored && points > best;
  const { words, won } = ending;
  playing = false;
  if (scored) tell("over", points, "points", bestKey);
  else tell("over", won ? 1 : 0, "");
  if (record) {
    best = points;
    save(bestKey, best);
    burst(W / 2, H / 3, "#ffc774", 40, 30);
  }
  const some = `${points} ${points === 1 ? "point" : "points"}`;
  const title = won ? "You win!" : !scored ? "Game over" : record ? "New record!" : some;
  const told = [words, scored && (won || record) ? `${some}.` : "", scored && !record && best ? `Your best is ${best}.` : ""];
  showCard(title, told.filter(Boolean).join(" ") || pick(["Once more?", "That was close.", "So near."]), "Again");
  ending = { shown: true };
}

function frame(seconds) {
  step = seconds;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (game_ && !broken) {
    const runs = playing ? !endAt : !shown_;
    if (runs) {
      clock += step;
      wantsMenu = null;
      part("update", step);
      if (playing && !endAt && fullLives > 0 && readLives() <= 0) gameOver();
      if (!playing && ending?.again) begin();
    }
    if (endAt && now - endAt > 0.7 && !ending?.shown) showEnd();
  }
  const off = () => (now < shaking ? Math.round(random(-2, 2)) : 0);
  ctx.setTransform(1, 0, 0, 1, off(), off());
  drawPlace();
  if (game_?.board && !broken) drawBoard();
  if (game_) {
    ctx.save();
    part("draw");
    ctx.restore();
  }
  drawNear();
  drawMenu();
  drawBar();
  const points = Math.floor(readScore());
  if (playing && !endAt && points !== lastScore) tell("playing", points);
  lastScore = points;
}

/* ---------- Keys and fingers ---------- */

const place = (event) => {
  const at = canvas.getBoundingClientRect();
  return { x: ((event.clientX - at.left) / at.width) * W, y: ((event.clientY - at.top) / at.height) * H };
};
let awake = false; // something was pressed in this game
function pressKey(way) {
  awake = true;
  if (TURNS[way]) part("turn", ...TURNS[way]);
  if (way === "action" || (way === "up" && !upIsUsed && !game_.turn)) part("tap", W / 2, H / 2);
}
const TURNS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const ways = (event) => wayOf(event) ?? ([" ", "Enter"].includes(event.key) ? "action" : null);
addEventListener("keydown", (event) => {
  const way = ways(event);
  if (!way || event.ctrlKey || event.metaKey || event.altKey) return;
  // A button that has the keyboard is pressed by it.
  if (event.target?.tagName === "BUTTON" && way === "action") return;
  event.preventDefault();
  held.add(way);
  if (event.repeat) return;
  if (cardReady()) return startGame();
  if (playing && !endAt) pressKey(way);
});
addEventListener("keyup", (event) => held.delete(ways(event)));
addEventListener("blur", () => {
  held.clear();
  finger = null;
});
let from = null; // where a swipe began
canvas.addEventListener("pointerdown", (event) => {
  if (cardReady()) return startGame();
  if (!playing || endAt) return;
  from = [event.clientX, event.clientY];
  finger = place(event);
  awake = true;
  part("tap", finger.x, finger.y);
});
addEventListener("pointermove", (event) => {
  if (!from) return;
  finger = place(event);
  const [x, y] = [event.clientX - from[0], event.clientY - from[1]];
  if (Math.max(Math.abs(x), Math.abs(y)) < 24) return;
  if (playing && !endAt) part("turn", ...(Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)]));
  from = [event.clientX, event.clientY];
});
for (const what of ["pointerup", "pointercancel"]) addEventListener(what, () => ([from, finger] = [null, null]));
$("#play").addEventListener("click", startGame);
addEventListener("knob", (event) => {
  if (event.detail?.id === "sound") sound([523, 659, 784]);
  if (event.detail?.id === "title" && cardOpen() && !shown_) hello();
  if (event.detail?.id === "lives" && playing) fullLives = Math.max(fullLives, readLives());
});

/* ---------- The app tries a new game, faster than anybody could play ---------- */

let trying = false;
let drawn = ""; // what the game shows, as text
const note_ = (...what) => {
  drawn += `${what.map((n) => (typeof n === "number" ? Math.round(n) : n)).join()};`;
};
const LONG = 3; // seconds that somebody must be able to last

/** One short game. `chance` decides what happens in it, `way` how it is played: 0 is not at all. */
function tryOnce(chance, way) {
  const roll = dice(way * 97 + chance * 13 + 5);
  Math.random = dice(chance * 7919 + 1);
  held.clear();
  [playing, drawn] = [true, ""];
  begin();
  const beat = Math.round((0.15 + (way % 13) * 0.05) * 30);
  const tapAt = () => {
    awake = true;
    // Where something is shown, or anywhere.
    const spots = [...drawn.slice(-900).matchAll(/;(-?\d+),(-?\d+)/g)];
    const spot = roll() < 0.7 && spots.length ? spots[Math.floor(roll() * spots.length)] : null;
    part("tap", spot ? Number(spot[1]) : roll() * W, spot ? Number(spot[2]) : roll() * H);
  };
  for (let i = 0; i < LONG * 30 && !broken && !endAt; i++) {
    step = 1 / 30;
    now += step;
    clock += step;
    if (way) {
      // Every third only keeps a beat, the others press whatever comes to mind.
      if (way % 3 === 1 ? i % beat === beat - 1 : roll() < 0.12) pressKey("action");
      if (way % 3 !== 1 && roll() < 0.1) {
        held.clear();
        const key = Object.keys(TURNS)[Math.floor(roll() * 4)];
        held.add(key);
        pressKey(key);
      }
      if (way % 3 === 2 && roll() < 0.15) tapAt();
      if (menuNow.length && roll() < 0.1) press(Math.floor(roll() * menuNow.length));
    }
    if (endAt) break;
    wantsMenu = null;
    part("update", step);
    if (!endAt && fullLives > 0 && readLives() <= 0) gameOver();
    if (i % 6 === 0) part("draw");
    menuNow = wantsMenu?.buttons ?? [];
    note_(readScore(), readLives(), noted, menuNow.map((b) => b.text).join());
  }
  return { lost: !!endAt && !ending?.won, seconds: clock, drawn };
}

/** Says so when nobody can last three seconds, or when no key does anything. */
function tryOut() {
  let text = "";
  try {
    const file = new XMLHttpRequest();
    const from = [...document.scripts].find((s) => /game\.js$/.test(s.src))?.src;
    if (!from) return;
    file.open("GET", from, false);
    file.send();
    text = file.status === 200 ? file.responseText : "";
  } catch {
    return;
  }
  // What has a clock, ears or a brush of its own can't be tried like this.
  if (!text || /set(Timeout|Interval)|requestAnimationFrame|Date|performance|EventListener|\bon(click|key|pointer|mouse|touch)|Storage|\bctx\b|canvas|document|async|Promise|Math\.random\s*=/.test(text)) return;
  const kept = [Math.random, now, calm];
  const until = performance.now() + 700;
  [trying, calm] = [true, true];
  let [lasts, reacts, tries, best] = [false, false, 0, 0];
  try {
    const still = [1, 2, 3].map((chance) => tryOnce(chance, 0));
    // The same game twice must be the same, or nothing can be compared.
    if (tryOnce(1, 0).drawn !== still[0].drawn) reacts = true;
    lasts = still.some((t) => !t.lost);
    best = Math.max(...still.map((t) => t.seconds));
    for (let way = 1; way <= 90 && !broken && !(lasts && reacts) && performance.now() < until; way++) {
      const chance = 1 + (way % 3);
      const one = tryOnce(chance, way);
      lasts ||= !one.lost;
      reacts ||= one.drawn !== still[chance - 1].drawn;
      best = Math.max(best, one.seconds);
      tries++;
    }
  } finally {
    [Math.random, now, calm] = kept;
    [trying, playing, shaking, menuNow] = [false, false, 0, []];
    held.clear();
  }
  // Too slow to try it often enough: then it says nothing.
  if (broken || tries < 60) return;
  const say_ = (why) => (window.KIT_TROUBLE ??= []).push(why);
  if (!lasts) say_(`The app played it ${tries} times and always lost within ${Math.ceil(best * 10) / 10} seconds. Make its beginning possible: look at how often one can jump or flap, at the speed and at the gaps.`);
  else if (!reacts) say_("No key, click or swipe changes anything in the game. Use move(hero, 90), tap() or turn().");
}

/* ---------- The game itself ---------- */

const hello = () => showCard(titleNow(), () => String(ask(game_.help, "Arrow keys, or your finger.")), "Play");
function game(parts) {
  if (!parts || typeof parts !== "object") throw new Error("game() needs { start, update, draw } in it.");
  game_ = parts;
  game_.ownLives = readLives();
  best = number(load(bestKey, 0));
  document.title = titleNow();
  fit();
  hello();
  begin();
}

/**
 * A quiz that runs by itself. The questions are the knob "questions": in every
 * line the question, the right answer, then wrong ones.
 */
function quiz(parts = {}) {
  const mixedUp = (list) => list.map((one) => [Math.random(), one]).sort((a, b) => a[0] - b[0]).map((one) => one[1]);
  let [round, at, chosen, until, host] = [[], 0, null, 0, null];
  const all = () => (window.KNOBS.questions?.value ?? []).map((line) => line.map((t) => String(t).trim())).filter(([q, a]) => q && a);
  const next = () => {
    [chosen, until] = [null, 0];
    const now_ = round[at];
    if (!now_) return;
    // Lines with too few wrong answers borrow right ones of other questions.
    const others = [...new Set([...now_.slice(2).filter(Boolean), ...mixedUp(all().map((l) => l[1]))])].filter((t) => t !== now_[1]);
    now_.answers = mixedUp([now_[1], ...others.slice(0, 3)]);
  };
  game({
    help: "Pick the right answer.",
    scene: "room",
    ...parts,
    start() {
      round = mixedUp(all()).slice(0, number(window.KNOBS.count?.value, 10)).map((line) => [...line]);
      at = 0;
      host = make(parts.picture ?? "cat", W / 2, 0, { size: clamp(Math.floor((H * 0.5) / 16) * 16, 16, 64) });
      if (!round.length) throw new Error("There are no questions in knobs.js. The knob is called \"questions\".");
      next();
    },
    update() {
      host.x = W / 2;
      const line = round[at];
      const tap = (answer) => () => {
        chosen = answer;
        until = clock + (answer === line[1] ? 0.9 : 2.2);
        if (answer === line[1]) {
          score += 1;
          good(host, pick(["Yes!", "Right!", "+1"]));
        } else {
          play("hit");
          shake(0.15);
          say("Oh no", host.x, host.y - host.size / 2 - 7, "#ffb3b3");
        }
      };
      if (chosen !== null && clock > until) {
        at += 1;
        if (at >= round.length) {
          const right = readScore();
          at -= 1;
          return finish(`${right} of ${round.length} right.`, right >= round.length * 0.7);
        }
        next();
      }
      const now_ = round[at];
      menu(now_.answers.map((text) => ({
        text,
        off: chosen !== null,
        look: chosen === null ? "" : text === now_[1] ? "good" : text === chosen ? "bad" : "",
        tap: tap(text),
      })), `${at + 1} of ${round.length}: ${now_[0]}`);
    },
    draw() {
      const jumps = !calm && chosen !== null && chosen === round[at]?.[1];
      const low = place_.ground ? groundY() - host.size / 2 + host.size / 8 : H * 0.56;
      host.y = low - (jumps ? Math.abs(Math.sin(now * 9)) * 7 : 0);
      show(host);
      parts.draw?.();
    },
  });
}

/* ---------- What game.js can use ---------- */

const words_ = { game, quiz, make, show, move, fly, fall, gates, chase, hit, every, good, hurt, boom, play, say, menu, note, scroll, win, gameOver, board, keys, random, pick, clamp, box: wall, burst, shake, ctx, canvas };
// As plain things of the window, so that game.js may use the same names for its own.
Object.assign(window, words_, {
  circle: (x, y, r, colour) => (trying ? note_(x, y, r, colour) : oval(x, y, r, r, colour)),
  write: (text, x, y, colour, size) => (trying ? note_(x, y, text) : write(text, x, y, colour, size)),
});
for (const [name, read] of Object.entries({ W: () => W, H: () => H, ground: groundY, time: () => clock })) {
  Object.defineProperty(window, name, { configurable: true, get: read, set: (value) => Object.defineProperty(window, name, { configurable: true, writable: true, value }) });
}

fit();
run(frame);
