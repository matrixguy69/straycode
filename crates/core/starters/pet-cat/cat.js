// The cat and its room. What the knobs change is in knobs.js, the drawing tools are in tools.js.

const HATS = {
  party: { up: 7, rows: ["......yy......", "......yy......", ".....bppb.....", ".....pbbp.....", "....pbbppb....", "....bbppbb....", "...bppbbppb..."] },
  crown: { up: 4, rows: ["...y..yy..y...", "...yy.yy.yy...", "...yryyyyry...", "...yyyyyyyy...", "...oooooooo..."] },
  bow: { up: 2, rows: [".rr..rr.......", ".rrrrrr.......", ".rrwwrr.......", ".rr..rr......."] },
  wizard: { up: 9, rows: [".......vv.....", "......vvvv....", "......vvv.....", ".....vyvv.....", ".....vvvv.....", "....vvvvyv....", "....vvvvvv....", "...vvyvvvvv...", "..oooooooooo..", ".vvvvvvvvvvvv."] },
  plant: { up: 7, rows: ["....g...g.....", "...ggg.ggg....", "....gg.gg.....", ".....ggg......", "......g.......", "....tttttt....", "....tttttt....", ".....tttt....."] },
};
const TOYS = {
  mouse: ["........", ".pp.....", ".mmmmm..", "mkmmmmm.", "pmmmmmmt", ".mmmmm.t", "......t."],
  yarn: [".rrrr...", "rwrrwr..", "rrwrrr..", "rrrwrr..", "rwrrwr..", ".rrrr...", "....rrrr"],
  light: ["........", "........", "..rr....", ".rrrr...", ".rrrr...", "..rr....", "........"],
};
const HEART = [".rr.rr.", "rwrrrrr", "rrrrrrr", ".rrrrr.", "..rrr..", "...r..."];
const INK = { y: "#ffcf6b", o: "#c98f45", p: "#f28ba5", b: "#79aef5", r: "#f0637c", w: "#ffffff", v: "#6a5fc4", g: "#63c176", t: "#c9713f", m: "#b9b4c8", k: "#1c1420" };
const LEVELS = [[0, "New friends"], [10, "Friends"], [30, "Good friends"], [70, "Best friends"], [150, "Family"]];

const pet = { food: 70, fun: 60, sleep: 80, hearts: 0, seen: Date.now(), ...load("pet", {}) };

let x = 60; // where the cat is
let goal = 60; // where it wants to go
let doing = "idle"; // "idle", "eat", "play" or "nap"
let until = 0;
let moodEnd = 0;
let purrAt = -9;
let jumpAt = -9;
let caught = 0;
let toy = { x: 0, y: 0, vx: 40, vy: 0 };
let pointer = null; // where the mouse or the finger is
let hearts = []; // the ones that rise from it
let room;
let quiet = 0; // until when a sentence stays
let savedAt = 0;

let panel = 130; // how high the part with the buttons is
const floor_ = () => H - inPixels(panel) - Math.round(H * 0.06) - 4;
const catY = () => floor_() - 17;
const bowlX = () => Math.max(14, Math.round(W * 0.2));

/** How much of a need goes in an hour. Each step of the knob is about three times as fast. */
const speed = () => (knob("hunger", 4) ? 0.4 * 3 ** knob("hunger", 4) : 0);
function getHungry(hours) {
  for (const [need, much] of [["food", 1], ["fun", 1.2], ["sleep", 0.7]]) {
    pet[need] = clamp(pet[need] - hours * speed() * much, 4, 100);
  }
}
// While you were away, time went on for the cat too.
getHungry((Date.now() - pet.seen) / 3_600_000);

function say(text, seconds = 3) {
  $("#says").textContent = text;
  quiet = now + seconds;
}
const name = () => knob("name", "Mochi").trim() || "The cat";

function love(many = 1) {
  const before = LEVELS.findLast(([n]) => pet.hearts >= n);
  pet.hearts += many;
  const level = LEVELS.findLast(([n]) => pet.hearts >= n);
  hearts.push({ x: x + random(-4, 18), y: catY() - 2, end: now + 1.1 });
  if (level !== before) {
    say(`${level[1]}! ${name()} likes you.`, 4);
    burst(x + 10, catY(), "#ffc774", 40, 40);
    sound([523, 659, 784, 1047]);
  }
  show();
}

/* ---------- What you can do ---------- */

function feed() {
  if (pet.food > 94) return no("No thanks, not hungry.");
  doing = "eat";
  goal = bowlX() + 8;
  until = now + 60; // it starts to count when the cat is there
  say("Dinner!");
  sound([392, 494]);
}
function play() {
  if (pet.sleep < 12) return no("Too tired to play. A nap first?");
  doing = "play";
  until = now + 14;
  caught = 0;
  toy = { x: W * 0.75, y: floor_() - 6, vx: 50, vy: -60 };
  pointer = null;
  say("Move the toy: mouse, finger or arrows.", 4);
  sound([523, 659]);
}
function nap() {
  if (pet.sleep > 94) return no("Not tired at all.");
  doing = "nap";
  goal = W / 2 - 8;
  until = now + 7;
  say("Shh.");
  sound([392, 330, 262], 0.18);
}
function no(text) {
  say(text);
  jumpAt = now;
  sound([200], 0.1);
}
/** Stroking: move over the cat. */
function stroke() {
  if (now - purrAt < 0.35) return;
  purrAt = now;
  moodEnd = now + 1;
  pet.fun = Math.min(100, pet.fun + 1.5);
  if (doing === "nap") return;
  love();
  if (now > quiet) say(pick(["Purr.", "Purr, purr.", "Behind the ear, please.", "Just like that."]), 1.5);
  sound([98, 104], 0.12, "sine");
}

const over = (px, py) => px > x - 2 && px < x + 20 && py > catY() - 4 && py < floor_() + 2;

/* ---------- What the cat does ---------- */

function live(step) {
  getHungry(step / 3600);
  const far = goal - x;
  const walking = Math.abs(far) > 1;
  const fast = doing === "play" ? 62 : doing === "eat" ? 46 : 20;
  if (walking) x += Math.sign(far) * Math.min(Math.abs(far), fast * step);
  if (doing === "idle" && !walking && Math.random() < step * 0.12 && now > moodEnd) goal = random(W * 0.15, W * 0.75);
  if (doing === "eat" && !walking) {
    if (until > now + 10) until = now + 2.6;
    pet.food = Math.min(100, pet.food + step * 14);
    if (Math.random() < step * 9) burst(bowlX(), floor_() - 5, "#c98f45", 2, 12);
    if (Math.floor(now * 4) !== Math.floor((now - step) * 4)) sound([150], 0.04, "square");
  }
  if (doing === "nap") pet.sleep = Math.min(100, pet.sleep + step * 7);
  if (doing === "play") playing(step);
  if (doing !== "idle" && now > until) {
    if (doing === "play") say(`Caught it ${caught} ${caught === 1 ? "time" : "times"}!`, 3);
    if (doing === "eat") {
      say("That was good.");
      love(2);
    }
    if (doing === "nap") say("Good morning!");
    moodEnd = now + 1.6;
    doing = "idle";
    goal = x;
  }
}

function playing(step) {
  const ground = floor_() - 6;
  if (pointer) {
    // The toy follows the mouse, but not at once.
    toy.x += clamp(pointer.x - 4 - toy.x, -130 * step, 130 * step);
    toy.y += clamp(Math.min(ground, pointer.y - 4) - toy.y, -130 * step, 130 * step);
  } else {
    toy.vy += 190 * step;
    toy.x += toy.vx * step;
    toy.y += toy.vy * step;
    if (toy.y > ground) [toy.y, toy.vy] = [ground, -random(40, 95)];
    if (toy.x < 4 || toy.x > W - 12) toy.vx = Math.abs(toy.vx) * (toy.x < 4 ? 1 : -1);
  }
  toy.x = clamp(toy.x, 2, W - 10);
  goal = clamp(toy.x - 6, 0, W - 22);
  if (Math.abs(toy.x - x - 6) < 8 && toy.y > ground - 22 && now - jumpAt > 0.7) {
    jumpAt = now;
    moodEnd = now + 0.6;
    caught += 1;
    pet.fun = Math.min(100, pet.fun + 9);
    pet.sleep = Math.max(4, pet.sleep - 1.5);
    burst(toy.x + 4, toy.y, "#ffe6a0", 12, 20);
    rise(String(caught), toy.x + 4, toy.y - 14);
    love();
    sound([784, 988], 0.05);
    toy = { x: x < W / 2 ? W - 16 : 6, y: ground - 20, vx: random(35, 70) * pick([-1, 1]), vy: -50 };
    pointer = null;
  }
}

function show() {
  $("#name").textContent = name();
  // How many hearts until you are better friends.
  const [from] = LEVELS.findLast(([n]) => pet.hearts >= n);
  const next = LEVELS.find(([n]) => pet.hearts < n);
  $("#friends span").textContent = next ? `${next[1]}: \u2665 ${pet.hearts} of ${next[0]}` : `\u2665 ${pet.hearts} Family`;
  $("#friends u").style.width = next ? `${((pet.hearts - from) / (next[0] - from)) * 100}%` : "100%";
}
function showNeeds() {
  for (const need of ["food", "fun", "sleep"]) {
    const bar = $(`#${need}`);
    bar.style.width = `${pet[need]}%`;
    bar.className = pet[need] < 30 ? "low" : "";
  }
  if (now < quiet || doing !== "idle") return;
  const low = ["food", "sleep", "fun"].find((need) => pet[need] < 30);
  $("#says").textContent = low
    ? { food: `${name()} is hungry.`, sleep: `${name()} is sleepy.`, fun: `${name()} is bored.` }[low]
    : `${name()} is happy.`;
}

/* ---------- Drawing ---------- */

let frameOf; // the window: x, y, width, height
function drawRoom() {
  const [wall, ground] = [knob("wall", "#5a3a66"), floor_() - 9];
  const high = ground - inPixels(48);
  const size = Math.round(Math.min(W * 0.34, high * 0.55));
  frameOf = [Math.round(Math.min(W * 0.62, W - size * 1.15 - 6)), inPixels(48) + Math.round((high - size) * 0.35), Math.round(size * 1.15), size];
  room = sheet(W, H, (to) => {
    box(0, 0, W, ground, mix(wall, "#12101f", 0.25), to);
    for (let a = 4; a < W; a += 12) box(a, 0, 1, ground, mix(wall, "#12101f", 0.14), to);
    box(0, ground - 3, W, 3, mix(wall, "#ffffff", 0.2), to);
    box(0, ground, W, H, "#7a4b45", to);
    for (let y = ground + 6, i = 0; y < H; y += 7, i++) {
      box(0, y, W, 1, "#693f3d", to);
      for (let a = (i % 2) * 14 + 6; a < W; a += 28) box(a, y - 6, 1, 6, "#693f3d", to);
    }
    // A picture of a fish on the wall, and a lamp.
    const py = frameOf[1] + 4;
    box(W * 0.2, py, 22, 17, "#c98f45", to);
    box(W * 0.2 + 2, py + 2, 18, 13, "#2b4a63", to);
    art(["..ff...f", ".ffff.ff", "fkffffff", "ffffffff", ".ffff.ff", "..ff...f"], W * 0.2 + 7, py + 5, { f: "#79aef5", k: "#0b0b18" }, to);
    // What the cat likes to sit on.
    oval(W / 2, floor_() + 1, 30, 4, "#8f4a68", to);
    oval(W / 2, floor_(), 28, 3, "#b05a78", to);
  });
}

function drawWindow() {
  const [wx, wy, w, h] = frameOf;
  const kind = knob("window", "night");
  box(wx - 2, wy - 2, w + 4, h + 4, "#a88099");
  const glass = { night: "#17173a", day: "#79b8f0", rain: "#3a4a63", space: "#0b0b18" }[kind] ?? "#17173a";
  box(wx, wy, w, h, glass);
  const dots = Math.round((w * h) / 40);
  for (let i = 0; i < dots; i++) {
    const [a, b] = [(i * i * 7 + i * 5) % w, (i * i * 3 + i * 11) % h];
    if (kind === "rain") {
      const y = (b + now * 60) % h;
      box(wx + a, wy + y, 1, Math.min(3, h - y), "#a9cbff");
    } else if (kind !== "day" && i % 2) box(wx + a, wy + b, 1, 1, Math.sin(now * 2 + i) > -0.6 ? "#efeae2" : glass);
  }
  if (kind === "day") {
    oval(wx + w * 0.75, wy + h * 0.3, 4, 4, "#ffe08a");
    const c = (now * 2) % (w + 14);
    for (const [a, b, l] of [[0, 0, 12], [3, -2, 6]]) {
      const from = clamp(c - 14 + a, 0, w);
      box(wx + from, wy + h * 0.45 + b, clamp(c - 14 + a + l, 0, w) - from, 2, "#ffffff");
    }
    box(wx, wy + h - 4, w, 4, "#63a35a");
  }
  if (kind === "night") oval(wx + w * 0.7, wy + h * 0.32, 4, 4, "#efe6cb");
  if (kind === "space") {
    oval(wx + w * 0.35, wy + h * 0.5, 5, 5, "#f0817c");
    box(wx + w * 0.35 - 8, wy + h * 0.5, 17, 1, "#ffe6a0");
  }
  box(wx + w / 2, wy, 1, h, "#a88099");
  box(wx, wy + h / 2, w, 1, "#a88099");
  box(wx - 4, wy + h + 2, w + 8, 2, "#cc9ab6");
}

function drawHat(cx, cy) {
  const hat = HATS[knob("hat", "none")];
  if (hat) art(hat.rows, cx + 1, cy + 3 - hat.up, INK);
}

function frame(step) {
  live(step);
  showNeeds();
  if (now - savedAt > 4) {
    savedAt = now;
    pet.seen = Date.now();
    save("pet", pet);
  }
  ctx.drawImage(room, 0, 0);
  drawWindow();
  // The bowl.
  const [bx, ground] = [bowlX(), floor_()];
  if (doing === "eat" || pet.food > 60) {
    box(bx - 4, ground - 7, 9, 2, "#8a5a3c");
    box(bx - 2, ground - 8, 5, 1, "#c98f45");
  }
  box(bx - 7, ground - 5, 15, 2, "#79aef5");
  box(bx - 6, ground - 3, 13, 3, "#4f86d6");

  const walking = Math.abs(goal - x) > 1;
  const asleep = doing === "nap" && !walking;
  const jump = now - jumpAt < 0.35 ? Math.sin(((now - jumpAt) / 0.35) * 3.14) * 9 : 0;
  const hop = walking && !calm ? Math.abs(Math.sin(now * (doing === "play" ? 13 : 9))) * 3 : 0;
  const eats = doing === "eat" && !walking && Math.floor(now * 5) % 2;
  const tired = pet.sleep < 20 || pet.food < 12;
  const mood = asleep ? "sleep" : now < moodEnd ? "happy" : tired ? "sad" : "idle";
  const cy = catY() - Math.round(hop + jump) + (eats ? 1 : 0);
  oval(x + 8, ground, hop + jump > 2 ? 6 : 9, 0, "#00000066");
  // Its eyes follow the mouse or the toy.
  const eye = doing === "play" ? toy.x : pointer ? pointer.x : walking ? goal : x + 8;
  const look = Math.abs(eye - x - 8) < 12 ? 0 : Math.sign(eye - x - 8);
  drawCat(x, cy, mood, knob("coat", "ginger"), look);
  drawHat(Math.round(x), cy + (mood === "sleep" || mood === "sad" ? 1 : 0));
  if (doing === "play") {
    const kind = TOYS[knob("toy", "mouse")] ? knob("toy", "mouse") : "mouse";
    art(TOYS[kind], toy.x, toy.y, kind === "light" ? { r: Math.floor(now * 12) % 2 ? "#ff3d52" : "#ff8a96" } : INK);
    const left = clamp((until - now) / 14, 0, 1);
    box(W * 0.3, inPixels(48) + 4, W * 0.4, 3, "#0000005c");
    box(W * 0.3, inPixels(48) + 4, W * 0.4 * left, 3, "#ffc774");
  }
  if (asleep) {
    box(0, 0, W, H, "#0b0b1877");
    for (let i = 0; i < 2; i++) {
      const part = (now * 0.4 + i / 2) % 1;
      write("z", x + 18 + part * 10, cy - 4 - part * 18, "#c3c8ff", 7 + Math.round(part * 3));
    }
  }
  hearts = hearts.filter((h) => h.end > now);
  for (const h of hearts) {
    const part = 1 - (h.end - now) / 1.1;
    art(HEART, h.x + Math.sin(part * 9) * 2, h.y - part * 22, INK);
  }
}

/* ---------- Mouse, finger, keys and knobs ---------- */

const at = (event) => {
  const real = unit / (window.devicePixelRatio || 1);
  return { x: event.clientX / real, y: event.clientY / real };
};
canvas.addEventListener("pointermove", (event) => {
  pointer = at(event);
  if (over(pointer.x, pointer.y) && doing !== "play") stroke();
});
canvas.addEventListener("pointerdown", (event) => {
  pointer = at(event);
  if (over(pointer.x, pointer.y)) {
    if (doing !== "play") {
      if (doing !== "nap") jumpAt = now;
      stroke();
    }
  } else if (doing === "idle") goal = clamp(pointer.x - 8, 0, W - 22); // it comes when you call
});
canvas.addEventListener("pointerleave", () => {
  if (doing !== "play") pointer = null;
});
for (const button of document.querySelectorAll("[data-gives]")) {
  button.addEventListener("click", () => ({ food: feed, fun: play, sleep: nap })[button.dataset.gives]());
}
addEventListener("keydown", (event) => {
  const side = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[event.key];
  if (!side) return;
  event.preventDefault();
  if (doing !== "play") {
    goal = clamp(x + side[0] * 2, 0, W - 22);
    return;
  }
  const from = pointer ?? { x: toy.x + 4, y: toy.y + 4 };
  pointer = { x: clamp(from.x + side[0], 4, W - 4), y: clamp(from.y + side[1], 12, floor_()) };
});

addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "wall") drawRoom();
  if (id === "name") show();
  if (id === "toy" && doing !== "play") play();
  if (id === "coat" || id === "hat") {
    burst(x + 8, catY() + 2, "#ffe6a0", 16, 10);
    moodEnd = now + 1;
  }
  if (id === "sound") sound([523, 659, 784]);
});

const refit = fitScreen(
  () => [88, 80],
  () => {
    panel = $("#panel").offsetHeight;
    x = clamp(x, 0, W - 22);
    goal = x;
    drawRoom();
  },
);
x = W / 2 - 8;
goal = x;
// A long name can make the part with the buttons higher.
new ResizeObserver(() => $("#panel").offsetHeight !== panel && refit()).observe($("#panel"));
show();
quiet = 5;
run(frame);
