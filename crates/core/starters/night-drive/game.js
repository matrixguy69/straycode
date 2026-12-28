// The game. What the knobs change is in knobs.js, the drawing tools are in tools.js.
// Everything lies on the road at a distance: 1 is right in front of you, FAR is at the horizon.
// What is twice as far away is drawn half as big. That is the whole trick.

const FAR = 46;
const LANES = [-0.62, 0, 0.62];
const PLACES = {
  city: { sky: ["#0b0b18", "#17143a", "#33235a", "#5b2f6e"], land: ["#14142a", "#191933"], line: "#c25a8c", hill: "#16152f" },
  forest: { sky: ["#081018", "#0d1c2b", "#15303d", "#24484a"], land: ["#0f2118", "#14291d"], line: "#4f9468", hill: "#0c1b1c" },
  desert: { sky: ["#120d20", "#2b1738", "#56264a", "#97444e"], land: ["#3a2530", "#432b34"], line: "#e0935a", hill: "#2a1830" },
};
// Seen from behind. b is the colour of the car, l and d its light and dark side, g glass, r lights.
const CARS = {
  sporty: both(["........bbbbbbb", ".......bbbbbbbb", "......bgggggggg", ".....bggggggggg", ".....bgsggggggg", "....bbggggggggg", "..bbbbbbbbbbbbb", ".bbllllllllllll", "bbbbbbbbbbbbbbb", "brrrrrbbbbbbbbb", "brRRrrbbddddddd", "brrrrrbbdwwwwww", "bbbbbbbbdwwwwww", "ddddddddddddddd", ".ddddddddeddddd", ".tttt..........", ".tttt.........."]),
  van: both(["...wwwwwwwwwwww", "..wwwwwwwwwwwww", "..wwwwwwwwwwwww", "..wwggggggggggg", "..wwggsgggggggg", "..wwggggggggggg", "..wwwwwwwwwwwww", "..wwwwwwwwwwwww", ".bbbbbbbbbbbbbb", ".blllllllllllll", ".bbbbbbbbbbbbbb", ".brrbbbbbbbbbbb", ".bRrbbbbbdddddd", ".brrbbbbbdwwwww", ".bbbbbbbbdwwwww", ".dddddddddddddd", "..ddddddddddddd", "..tttt.........", "..tttt........."]),
  bed: both(["...oo..........", "..ooooooooooooo", "..owwwwwwwwwwww", "..owwwwwwwwwwww", "..owwwwwwwwwwww", "..obbbbbbbbbbbb", ".obllllllllllll", ".obbbbbbbbbbbbb", ".obbbbyybbbbbbb", ".obbbbyybbbbbbb", ".obbbbbbbbbbbbb", ".oddddddddddddd", ".oooooooooooooo", ".oo............", "..o............"]),
};
const OTHER = both(["......bbbbbbbbb", ".....bggggggggg", "....bgggggggggg", "....bgggggggggg", "..bbbbbbbbbbbbb", ".bbllllllllllll", ".bbbbbbbbbbbbbb", ".brrrbbbbbbbbbb", ".brRrbbbddddddd", ".brrrbbbdwwwwww", ".bbbbbbbbbbbbbb", ".dddddddddddddd", "..tttt.........", "..tttt........."]);
const CONE = [".....o.....", "....ooo....", "....ooo....", "...wwwww...", "...ooooo...", "..ooooooo..", "..wwwwwww..", ".ooooooooo.", "ddddddddddd"];
const STAR = ["....yy....", "....yy....", "...yyyy...", "yyyywwyyyy", ".yyywwyyy.", "..yyyyyy..", "..yyyyyy..", ".yyy..yyy.", ".yy....yy."];
const TREE = both(["......g", ".....gg", "....ggg", "...gggg", ".....gg", "....ggg", "..ggggg", ".gggggg", "....ggg", "..ggggg", "ggggggg", "......o", "......o"]);
const CACTUS = ["....gg....", "....gg....", "gg..gg....", "gg..gg..gg", "gg..gg..gg", "gggggg..gg", "....gggggg", "....gg....", "....gg....", "....gg...."];
const LAMP = ["yyyy....", "wwwwoooo", "yyyy...o", ".......o", ".......o", ".......o", ".......o", ".......o", ".......o", ".......o", ".......o", ".......o", ".......o", ".......o", ".......o", ".......o"];
const HOUSE = ["hhhhhhhhhhhh", "hyyhhyyhhyyh", "hhhhhhhhhhhh", "hyyhhkkhhyyh", "hhhhhhhhhhhh", "hkkhhyyhhkkh", "hhhhhhhhhhhh", "hyyhhyyhhyyh", "hhhhhhhhhhhh", "hyyhhkkhhkkh", "hhhhhhhhhhhh", "hkkhhyyhhyyh", "hhhhhhhhhhhh"];
const HEART = ["rr.rr", "rwrrr", "rrrrr", ".rrr.", "..r.."];
const SIGNS = { g: "#2c5a48", o: "#6d6a7c", y: "#ffc774", w: "#ffffff", h: "#2a2850", k: "#1e1c3e", r: "#f0637c" };

let way = 0; // how far it has gone
let lane = 1; // where it wants to be
let x = 0; // where it is: -1 is the left edge of the road, 1 the right
let bend = 0;
let things = []; // stars, cars and cones on the road
let sides = []; // trees and lamps beside it
let nextRow = 0;
let score = 0;
let stars = 0;
let lives = 3;
let turbo = 0; // until when
let safe = 0;
let lean = 0;
let playing = false;
let over = 0;
let best = load("drive-best", 0);
let sky;
let skyline;

const place = () => PLACES[knob("place", "city")] ?? PLACES.city;
const horizon = () => Math.round(H * (H > W ? 0.4 : 0.44));
const pace = () => (6 + knob("speed", 4) * 2 + Math.min(way / 400, 5)) * (now < turbo ? 1.7 : 1);

/** Where a point of the road is on the screen, and how big things are there. */
function spot(side, distance) {
  const size = 1 / distance;
  const middle = W / 2 + bend * (1 - size) ** 2 * W * 0.5 - x * W * 0.12 * size;
  return { x: middle + side * W * 0.46 * size, y: horizon() + (H - horizon()) * size, size };
}

/* ---------- Rules ---------- */

function reset() {
  [way, nextRow, score, stars, turbo, safe, over] = [0, 14, 0, 0, 0, 0, 0];
  lives = knob("bumps", 3);
  lane = 1;
  things = [];
  sides = [];
  for (let d = 2; d < FAR; d += 3) plant(d);
  showBar();
}

function start() {
  playing = true;
  hideCard();
  reset();
  tell("playing", 0);
  sound([196, 262, 330, 392], 0.07);
}

let planted = 0;
function plant(distance) {
  planted += 1;
  for (const side of [-1, 1]) {
    const inTown = knob("place", "city") === "city";
    const kind = planted % 3 === 0 ? "lamp" : Math.random() < 0.75 ? (inTown ? "house" : "tree") : null;
    if (kind) sides.push({ d: distance, side: side * (kind === "lamp" ? 1.2 : random(1.6, 3)), kind });
  }
}

/** One row of things. At least one lane always stays free. */
function fillRow(distance) {
  const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);
  const busy = knob("traffic", 4);
  const cars = Math.random() * 10 < busy ? (Math.random() * 14 < busy - 2 ? 2 : 1) : 0;
  for (const l of lanes.slice(0, cars)) {
    const kind = Math.random() < 0.25 ? "cone" : "car";
    const colour = pick(["#79aef5", "#63c176", "#dcd3c3", "#a98be8", "#f4a254"]);
    things.push({ d: distance, lane: l, kind, colour, own: kind === "car" ? random(0.25, 0.4) : 0 });
  }
  if (Math.random() < 0.5) {
    for (let i = 0; i < 3; i++) things.push({ d: distance + i * 1.6, lane: lanes[2], kind: "star", own: 0 });
  }
}

function move(step) {
  const gone = pace() * step;
  way += gone;
  const strong = knob("bends", 5) / 10;
  bend = (Math.sin(way / 47) + Math.sin(way / 23 + 2) * 0.6) * strong;
  const to = LANES[lane];
  const slide = (to - x) * Math.min(1, step * 11);
  x += slide;
  lean = Math.abs(to - x) < 0.06 ? 0 : Math.sign(to - x);
  nextRow -= gone;
  if (nextRow <= 0) {
    fillRow(FAR);
    nextRow = clamp(11 - knob("traffic", 4) * 0.35, 7, 12);
  }
  const before = way - gone;
  if (Math.floor(way / 3) > Math.floor(before / 3)) plant(FAR);
  for (const s of sides) s.d -= gone;
  sides = sides.filter((s) => s.d > 0.9);
  for (const thing of things) {
    thing.d -= gone * (1 - thing.own);
    if (thing.flies) thing.flies += step;
    if (thing.gone || thing.d > 1.5 || thing.d < 0.95) continue;
    const near = Math.abs(LANES[thing.lane] - x);
    if (near < 0.36) meet(thing);
    else if (near < 0.75 && thing.kind === "car" && !thing.seen) {
      // Close by another car: a small present for being brave.
      thing.seen = true;
      if (playing && lean) add(2, "Close! +2");
    }
  }
  things = things.filter((t) => t.d > 0.9 && !t.gone && !(t.flies > 0.8));
  if (!playing) return;
  const points = score + Math.floor(way / 10);
  if ($("#score").textContent === String(points)) return;
  $("#score").textContent = points;
  tell("playing", points);
}

function add(points, text) {
  score += points;
  if (text) rise(text, W / 2, H * 0.55);
}

function meet(thing) {
  const at = spot(x, 1.35);
  if (thing.kind === "star") {
    thing.gone = true;
    burst(at.x, at.y - 10, "#ffe6a0", 9, 20);
    if (!playing) return;
    stars += 1;
    add(5);
    sound([784 + (stars % 10) * 45], 0.09);
    if (stars % 10 === 0) {
      turbo = now + 3;
      rise("Turbo!", W / 2, H * 0.5, "#ffc774");
      sound([392, 523, 659, 784, 1047], 0.06);
    }
    return;
  }
  if (thing.flies) return;
  if (now < turbo) {
    // With turbo everything hops out of the way.
    thing.flies = 0.01;
    burst(at.x, at.y - 12, thing.colour ?? "#f4a254", 12, 30);
    if (playing) add(5, "+5");
    return;
  }
  if (now < safe) return;
  thing.flies = 0.01;
  burst(at.x, at.y - 10, "#ffffff", 18, 20);
  safe = now + 1.8;
  if (!playing) return;
  lives -= 1;
  shake(0.35);
  sound([160, 120], 0.12, "sawtooth");
  showBar();
  if (lives <= 0) over = now;
}

/** Behind the card it drives by itself: into the lane with the most room. */
function think() {
  const room = (l) => {
    const first = things.filter((t) => t.lane === l && t.kind !== "star" && t.d > 1).sort((a, b) => a.d - b.d)[0];
    const star = things.some((t) => t.lane === l && t.kind === "star" && t.d < 8);
    return Math.min(first?.d ?? 20, 12) + (star ? 3 : 0) - Math.abs(l - lane) * 0.5;
  };
  const to = [0, 1, 2].sort((a, b) => room(b) - room(a))[0];
  if (room(to) > room(lane) + 1) lane += Math.sign(to - lane);
}

function showBar() {
  $("#score").textContent = playing ? score + Math.floor(way / 10) : 0;
  $("#best").textContent = best;
  const heart = drawing(HEART, SIGNS);
  $("#lives").replaceChildren(
    ...Array.from({ length: Math.max(0, lives) }, () => sheet(5, 5, (to) => to.drawImage(heart, 0, 0))),
  );
}

function finish() {
  playing = false;
  const points = score + Math.floor(way / 10);
  tell("over", points, "points", "drive-best");
  const record = points > best;
  if (record) {
    best = points;
    save("drive-best", best);
    burst(W / 2, H / 3, "#ffc774", 40, 30);
  }
  showBar();
  $("#score").textContent = points;
  showCard(record ? "New record!" : `${points} points`, `${record && prefs.name ? `Well driven, ${prefs.name}. ` : ""}${record ? `${points} points and ` : ""}${stars} stars. ${pick(["The car says sorry.", "The road goes on without you.", "Nobody hurt. Only the paint."])}`, "Again");
}

/* ---------- Drawing ---------- */

function drawSky() {
  const { sky: inks, hill } = place();
  const high = horizon();
  sky = sheet(W, high + 1, (to) => {
    // Bands of colour that melt into each other with a chequered row between them.
    for (let y = 0; y <= high; y++) {
      const part = (y / high) ** 1.4 * (inks.length - 1);
      const i = Math.min(inks.length - 1, Math.round(part));
      box(0, y, W, 1, inks[i], to);
      const next = Math.min(inks.length - 1, Math.round(part + 0.14));
      if (next !== i) for (let a = y % 2; a < W; a += 2) box(a, y, 1, 1, inks[next], to);
    }
    for (let i = 0; i < (W * high) / 160; i++) {
      box(random(0, W), random(0, high * 0.75), 1, 1, pick(["#efeae2", "#8f8bb8", "#79aef5"]), to);
    }
    const r = Math.round(Math.min(W, H) * 0.09);
    oval(W * 0.77, high * 0.42, r + 2, r + 2, inks[2], to);
    oval(W * 0.77, high * 0.42, r, r, "#efe6cb", to);
    oval(W * 0.77 - r * 0.3, high * 0.42 - r * 0.2, Math.round(r * 0.25), Math.round(r * 0.25), "#d8cda8", to);
  });
  // The row at the horizon is twice as wide as the screen, because it moves in bends.
  skyline = sheet(W * 2, 30, (to) => {
    if (knob("place", "city") === "city") {
      for (let a = 0; a < W * 2; ) {
        const [w, h] = [Math.round(random(6, 14)), Math.round(random(6, 27))];
        box(a, 30 - h, w, h, hill, to);
        for (let b = 30 - h + 2; b < 29; b += 3) {
          for (let c = a + 1; c < a + w - 1; c += 3) if (Math.random() > 0.6) box(c, b, 1, 1, pick(["#ffc774", "#c98f45", "#f28ba5"]), to);
        }
        a += w;
      }
      return;
    }
    const steep = knob("place") === "forest" ? 1 : 2;
    for (let a = 0; a < W * 2; a++) {
      const h = 9 + Math.sin(a / 19) * 5 + Math.sin(a / 7.3) * 3 + (steep === 1 ? (a % 4 < 2 ? a % 4 : 4 - (a % 4)) * 2 : 0);
      box(a, 30 - h, 1, h, hill, to);
    }
  });
}

function drawRoad() {
  const { land, line } = place();
  const [high, deep] = [horizon(), H - horizon()];
  const fog = knob("weather") === "fog";
  for (let y = 1; y <= deep; y++) {
    const distance = deep / y;
    const at = spot(0, distance);
    const row = high + y;
    const stripe = Math.floor((way + distance) / 2.2) % 2;
    const half = W * 0.46 * at.size;
    const lit = clamp(1 - (distance - 1) / 9, 0, 1); // the headlights
    let ground = land[distance > 14 ? 0 : stripe];
    let road = mix("#1d1c2b", "#4a4660", lit * 0.8 + (stripe ? 0.06 : 0));
    let edge = mix(line, "#ffffff", stripe ? 0 : 0.35);
    let paint = mix("#5d5870", "#ffe6a0", lit);
    if (distance > 12) [ground, road] = [mix(ground, line, 0.12), mix(road, line, 0.12)];
    if (fog) [ground, road, edge, paint] = [ground, road, edge, paint].map((c) => mix(c, "#4b4a63", clamp(distance / 9, 0.1, 0.9)));
    box(0, row, W, 1, ground);
    const wide = Math.max(1, half * 0.05);
    box(at.x - half - wide, row, half * 2 + wide * 2, 1, edge);
    box(at.x - half, row, half * 2, 1, road);
    if (stripe) for (const l of [-0.31, 0.31]) box(at.x + l * half * 1.0 - wide / 3, row, Math.max(1, wide * 0.7), 1, paint);
  }
}

/** A drawing on the road: `size` is how wide it is for a road of width 1. */
function stand(rows, inks, side, distance, size, lift = 0, turn = 0) {
  const at = spot(side, distance);
  const picture = drawing(rows, inks);
  const w = Math.round(W * size * at.size);
  if (w < 3) return; // too far away to be more than a dot
  const h = Math.max(1, Math.round((w * picture.height) / picture.width));
  const [px, py] = [Math.round(at.x - w / 2), Math.round(at.y - h - lift * at.size)];
  if (!turn) return ctx.drawImage(picture, px, py, w, h);
  ctx.save();
  ctx.translate(px + w / 2, py + h / 2);
  ctx.rotate(turn);
  ctx.drawImage(picture, -w / 2, -h / 2, w, h);
  ctx.restore();
}

const carInk = (colour) => ({
  b: colour, d: mix(colour, "#14101c", 0.5), l: mix(colour, "#ffffff", 0.35), g: "#1b2440", s: "#5f7fb8",
  r: "#ff3d52", R: "#ffb0a8", w: "#efeae2", t: "#0d0c14", e: "#6d6a7c", o: "#a86f42", y: "#ffe6a0",
});

function drawThing(thing) {
  const [side, flies] = [LANES[thing.lane], thing.flies ?? 0];
  const lift = flies ? Math.sin(Math.min(1, flies / 0.8) * 3.1) * H * 0.6 + flies * 60 : 0;
  const distance = Math.max(1, thing.d);
  if (thing.kind === "star") {
    const hop = calm ? 0 : Math.sin(now * 6 + thing.lane + thing.d) * 2;
    return stand(STAR, { y: "#ffc774", w: "#ffffff" }, side, distance, 0.1, 9 + hop);
  }
  if (thing.kind === "cone") return stand(CONE, { o: "#f4804a", w: "#ffffff", d: "#a8482a" }, side, distance, 0.12, lift, flies * 9);
  stand(OTHER, carInk(thing.colour), side, distance, 0.24, lift, flies * 6);
}

function drawMe() {
  if (over || (now < safe && blink(12))) {
    if (!over) return;
  }
  const kind = CARS[knob("car", "sporty")] ? knob("car", "sporty") : "sporty";
  const at = spot(x, 1.32);
  const big = Math.max(1, Math.round((Math.min(W, H * 1.9) * 0.2) / 30)); // whole steps, so that its pixels stay square
  const [w, h] = [30 * big, CARS[kind].length * big];
  const high = kind === "bed" ? 7 + (calm ? 0 : Math.round(Math.sin(now * 4) * 2)) : calm ? 0 : Math.floor(now * 14) % 2;
  const [left, top_] = [Math.round(at.x - w / 2) + lean, Math.round(at.y) - h - high];
  box(left + 1, at.y - 1, w - 2, 2, "#00000077");
  if (now < turbo && !calm) {
    for (const a of [0.2, 0.75]) box(left + w * a, top_ + h - 1, 3, random(3, 9), pick(["#ffc774", "#f4a254", "#ffffff"]));
  }
  ctx.drawImage(drawing(CARS[kind], carInk(knob("colour", "#f0637c"))), left, top_, w, h);
  if (kind === "bed") {
    // The cat at the wheel. There is no wheel.
    const cat = drawing(CAT.slice(0, 8), { ...COATS.ginger, p: "#f28ba5" });
    ctx.drawImage(cat, Math.round(at.x - 8 * big), top_ - 5 * big, 16 * big, 8 * big);
  }
  if (over && !calm && Math.random() < 0.3) burst(at.x, top_ + 3, "#77738a", 1, 24);
}

const drops = Array.from({ length: 70 }, () => [Math.random(), Math.random(), random(0.7, 1.3)]);
function drawWeather() {
  const kind = knob("weather", "clear");
  if (kind !== "rain" && kind !== "snow") return;
  // It comes from the middle of the picture, because we drive into it.
  for (const [a, b, v] of drops) {
    const part = (b + now * v * (kind === "rain" ? 1.1 : 0.45)) % 1;
    const [px, py] = [W / 2 + (a - 0.5) * W * (0.6 + part * 1.4), part * part * H * 1.05];
    if (kind === "rain") box(px, py, 1, 3 + part * 4, v > 1 ? "#a9cbffaa" : "#79aef577");
    else box(px, py, part > 0.5 ? 2 : 1, part > 0.5 ? 2 : 1, "#ffffff");
  }
}

function frame(step) {
  if (over) {
    if (playing && now - over > 0.9) finish();
  } else {
    if (!playing) think();
    move(step);
  }
  ctx.drawImage(sky, 0, 0);
  const shift = Math.round((((Math.sin(way / 180) * 0.5 + 0.5 + bend * 0.06) * W) % W + W) % W);
  ctx.drawImage(skyline, -shift, horizon() - 29);
  drawRoad();
  const inks = { ...SIGNS, ...(knob("place") === "desert" ? { g: "#4c7a55" } : {}) };
  // From far to near, so that what is near covers the rest.
  const all = [...things, ...sides].sort((a, b) => b.d - a.d);
  let mine = false;
  for (const thing of all) {
    if (!mine && thing.d < 1.32) {
      drawMe();
      mine = true;
    }
    if (thing.side === undefined) drawThing(thing);
    else {
      const flip = thing.side > 0 ? 1 : -1;
      const tree = knob("place") === "desert" ? CACTUS : TREE;
      if (thing.kind === "lamp") stand(flip > 0 ? LAMP : LAMP.map((row) => [...row].reverse().join("")), inks, thing.side - flip * 0.12, thing.d, 0.24);
      else if (thing.kind === "house" && knob("place", "city") === "city") stand(HOUSE, inks, thing.side + flip * 0.5, thing.d, 0.7);
      else stand(tree, inks, thing.side, thing.d, knob("place") === "desert" ? 0.22 : 0.42);
    }
  }
  if (!mine) drawMe();
  if (now < turbo && !calm) {
    for (let i = 0; i < 10; i++) box(random(0, W), random(horizon() * 0.3, H), random(4, 14), 1, "#ffffff55");
  }
  drawWeather();
}

/* ---------- Keys, finger and knobs ---------- */

function steer(side) {
  if (!playing || over) return;
  const to = clamp(lane + side, 0, 2);
  if (to !== lane) sound([330], 0.04);
  lane = to;
}
addEventListener("keydown", (event) => {
  const side = { left: -1, right: 1 }[wayOf(event)];
  if (!side && event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  if (event.repeat) return;
  if (cardReady()) start();
  if (side) steer(side);
});
canvas.addEventListener("pointerdown", (event) => {
  if (cardReady()) start();
  else steer(event.clientX < innerWidth / 2 ? -1 : 1);
});
$("#play").addEventListener("click", start);

addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "place") {
    drawSky();
    sides = [];
    for (let d = 2; d < FAR; d += 3) plant(d);
  }
  if (id === "traffic") {
    things = things.filter((t) => t.kind === "star" || t.d < 16);
    for (let d = 18; d < FAR; d += 10) fillRow(d);
  }
  if (id === "bumps" && playing && !over) {
    lives = knob("bumps", 3);
    showBar();
  }
  const at = spot(x, 1.3);
  if (id === "car" || id === "colour") burst(at.x, at.y - 10, knob("colour", "#f0637c"), 14, 20);
  if (id === "sound") sound([392, 523, 659]);
});

const hello = () => showCard("Night drive", () => `${{ wasd: "A and D", arrows: "Arrow left and right" }[prefs.keys] ?? "Left and right"}, or tap a side. Catch ten stars for turbo.`, "Drive");
fitScreen(
  () => [120, 96],
  () => {
    drawSky();
    if (playing && over) finish();
  },
);
reset();
hello();
run(frame);
