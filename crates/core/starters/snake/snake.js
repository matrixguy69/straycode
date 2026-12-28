// The game. What the knobs change is in knobs.js, the drawing tools are in tools.js.

const CELL = 10; // big pixels on each side of a square
const PLACES = {
  garden: { a: "#12291c", b: "#17331f", tuft: "#2f6a42", edge: "#3f8f55", around: "#0c1a13" },
  space: { a: "#13122b", b: "#191838", tuft: "#6f6bb0", edge: "#6a62c4", around: "#0b0b18" },
  beach: { a: "#5a4630", b: "#644f37", tuft: "#8d7350", edge: "#d6a765", around: "#17344f" },
};
const SNACKS = {
  apple: { colour: "#f0817c", rows: ["....bg..", "....b...", "..rrrrr.", ".rwrrrrr", ".rwrrrrr", ".rrrrrrr", "..rrrrr.", "...r.r.."] },
  fish: { colour: "#79aef5", rows: ["........", "..ff...f", ".ffff.ff", "fkffffff", "ffffffff", ".fsss.ff", "..ss...f", "........"] },
  donut: { colour: "#f28ba5", rows: ["........", "..pppp..", ".pypppp.", "ppp..ppy", "pyp..ppp", ".ppppyp.", "..oooo..", "........"] },
};
const SNACK_INK = { r: "#f0817c", w: "#ffc9c4", b: "#8a5a3c", g: "#63c176", f: "#79aef5", k: "#0b0b18", s: "#c9e0ff", p: "#f28ba5", y: "#ffe6a0", o: "#c98f45" };
const STAR = ["...yy...", "...yy...", "yyyyyyyy", ".yyyyyy.", "..yyyy..", ".yyyyyy.", ".yy..yy.", ".y....y."];

let cols = 16;
let rows = 10;
let left = 0; // where the board begins on the screen
let top_ = 0;
let ground; // the board, drawn once

let body = []; // the squares of the snake, its head first
let was = []; // where they were one step ago: it glides from there
let way = [1, 0];
let turns = []; // keys pressed since the last step
let snack = [0, 0];
let star = null; // comes after every fifth snack, and goes again
let stones = [];
let score = 0;
let eaten = -9;
let deadAt = 0;
let stepAt = 0;
let playing = false; // otherwise it plays by itself, behind the card
let best = load("snake-best", 0);

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const pace = () => 2.5 + knob("speed", 4) * 1.15 + Math.min(score, 40) * 0.04;
// The cat and the train have a colour of their own until you choose one.
const colour = () => {
  const chosen = knob("colour", "#63c176");
  if (chosen !== "#63c176") return chosen;
  return { cat: "#f4a254", train: "#e2574f" }[knob("hero", "snake")] ?? chosen;
};

/* ---------- Rules ---------- */

function freeSquare(far = 0) {
  for (let i = 0; i < 400; i++) {
    const p = [Math.floor(Math.random() * cols), Math.floor(Math.random() * rows)];
    const near = Math.abs(p[0] - body[0][0]) + Math.abs(p[1] - body[0][1]) < far;
    if (near || same(p, snack) || (star && same(p, star.at))) continue;
    if (![...body, ...stones].some((other) => same(other, p))) return p;
  }
  return [0, 0];
}

function placeStones() {
  const wanted = Math.min(knob("stones", 0), Math.floor((cols * rows) / 8));
  stones = stones.slice(0, wanted);
  while (stones.length < wanted) stones.push(freeSquare(4));
}

function reset() {
  const y = Math.floor(rows / 2);
  body = [4, 3, 2, 1].map((x) => [x, y]);
  was = body.map((p) => [...p]);
  way = [1, 0];
  turns = [];
  score = 0;
  deadAt = 0;
  stones = [];
  star = null;
  snack = freeSquare(3);
  placeStones();
  stepAt = now + 0.25;
  showScore();
}

function start() {
  playing = true;
  hideCard();
  reset();
  tell("playing", 0);
  sound([392, 523]);
}

/** Where a square lies after going through an open wall, or null when it hurts. */
function step(from, [dx, dy]) {
  let [x, y] = [from[0] + dx, from[1] + dy];
  if (x < 0 || y < 0 || x >= cols || y >= rows) {
    if (knob("walls", true)) return null;
    [x, y] = [(x + cols) % cols, (y + rows) % rows];
  }
  return [...body.slice(0, -1), ...stones].some((p) => same(p, [x, y])) ? null : [x, y];
}

/** How it plays by itself: towards the snack, but not into a corner. */
function think() {
  const all = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const cost = (dir) => {
    const to = step(body[0], dir);
    if (!to) return 9999;
    const exits = all.filter((next) => step(to, next)).length;
    const far = Math.abs(to[0] - snack[0]) + Math.abs(to[1] - snack[1]);
    return far + [99, 6, 0, 0, 0][exits] - (same(dir, way) ? 0.5 : 0);
  };
  way = all.sort((a, b) => cost(a) - cost(b))[0];
}

function move() {
  stepAt = now;
  if (playing) way = turns.shift() ?? way;
  else think();
  was = body.map((p) => [...p]);
  const to = step(body[0], way);
  if (!to) return lose();
  body.unshift(to);
  was.unshift(was[0]);
  const [x, y] = [left + to[0] * CELL + 5, top_ + to[1] * CELL + 5];
  let grows = false;
  if (same(to, snack)) {
    grows = true;
    eaten = now;
    score += 1;
    burst(x, y, SNACKS[knob("snack", "apple")]?.colour ?? "#f0817c", 10);
    sound([523 + (score % 8) * 40, 784 + (score % 8) * 40], 0.06);
    if (score % 5 === 0) star = { at: freeSquare(4), end: now + 7 };
    snack = freeSquare();
  }
  if (star && same(to, star.at)) {
    grows = true;
    eaten = now;
    score += 5;
    burst(x, y, "#ffe6a0", 26);
    if (playing) rise("+5", x, y - 12);
    sound([784, 988, 1175, 1568], 0.06);
    star = null;
  }
  if (grows) showScore(true);
  else {
    body.pop();
    was.pop();
  }
}

function lose() {
  deadAt = now;
  const [x, y] = [left + body[0][0] * CELL + 5 + way[0] * 5, top_ + body[0][1] * CELL + 5 + way[1] * 5];
  burst(x, y, "#ffffff", 14);
  if (!playing) return;
  shake();
  sound([220, 165, 110], 0.12, "sawtooth");
}

/** After losing: first the snake falls apart, then the card comes. */
function afterwards() {
  if (now - deadAt < 0.7) return;
  if (!playing) return reset();
  playing = false;
  tell("over", score, "points", "snake-best");
  const record = score > best;
  if (record) {
    best = score;
    save("snake-best", best);
    burst(W / 2, H / 3, "#ffc774", 40, 30);
  }
  showCard(record ? "New record!" : `${score} points`, record ? `${score} points. ${prefs.name ? `Nobody was better, ${prefs.name}.` : "Nobody was better."}` : comfort(), "Again");
  deadAt = now + 1e9; // it stays as it is until the next game
}

/** Something kind to say, that fits the points. */
function comfort() {
  if (score === 0) return "That was quick! Go for the snack first.";
  if (score < 8) return pick(["A good start. Once more?", "Tails are not food.", "Every snake was small once."]);
  return pick([`Long snake! Your best is ${best}.`, `Well played. Only ${best - score + 1} more for a record.`]);
}

function showScore(up) {
  $("#score").textContent = playing ? score : 0;
  $("#best").textContent = Math.max(best, playing ? score : 0);
  if (!up || !playing) return;
  tell("playing", score);
  $("#score").classList.remove("up");
  void $("#score").offsetWidth; // so that the little jump starts again
  $("#score").classList.add("up");
}

/* ---------- Drawing ---------- */

function drawGround() {
  const place = PLACES[knob("place", "garden")] ?? PLACES.garden;
  ground = sheet(W, H, (to) => {
    box(0, 0, W, H, place.around, to);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const [px, py] = [left + x * CELL, top_ + y * CELL];
        box(px, py, CELL, CELL, (x + y) % 2 ? place.a : place.b, to);
        const kind = (x * 7 + y * 13 + x * y * 3) % 11;
        if (knob("place") === "space") {
          if (kind < 3) box(px + 2 + kind * 2, py + 7 - kind * 2, 1, 1, kind ? place.tuft : "#efe6cb", to);
        } else if (kind === 1) {
          box(px + 3, py + 6, 1, 2, place.tuft, to);
          box(px + 5, py + 5, 1, 3, place.tuft, to);
          box(px + 7, py + 6, 1, 2, place.tuft, to);
        } else if (kind === 6) box(px + 6, py + 3, 1, 1, place.tuft, to);
      }
    }
  });
}

/** The edge of the board: whole when it is hard, with gaps when you can go through. */
function drawEdge() {
  const place = PLACES[knob("place", "garden")] ?? PLACES.garden;
  const [w, h] = [cols * CELL, rows * CELL];
  const hot = !calm && deadAt && now >= deadAt && now - deadAt < 0.5;
  const ink = hot ? "#ffffff" : place.edge;
  const [part, skip] = knob("walls", true) ? [CELL, CELL] : [4, CELL];
  for (let x = 0; x < w; x += skip) {
    box(left + x, top_ - 2, part, 2, ink);
    box(left + x, top_ + h, part, 2, ink);
  }
  for (let y = 0; y < h; y += skip) {
    box(left - 2, top_ + y, 2, part, ink);
    box(left + w, top_ + y, 2, part, ink);
  }
}

/** Between the last square and this one, so that it glides. */
function glide(from, to) {
  const part = deadAt || calm ? 1 : clamp((now - stepAt) * pace(), 0, 1);
  const jump = Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]) > 1; // through a wall
  const at = (i) => (jump ? to[i] : from[i] + (to[i] - from[i]) * part) * CELL;
  return [left + Math.round(at(0)), top_ + Math.round(at(1))];
}

function drawBody() {
  const [hero, ink] = [knob("hero", "snake"), colour()];
  const [low, light] = [mix(ink, "#1c1020", 0.32), mix(ink, "#ffffff", 0.38)];
  const at = body.map((p, i) => glide(was[i] ?? p, p));
  const lost = deadAt && deadAt < now ? Math.floor((now - deadAt) * 26) : 0;
  const shown = playing || !deadAt ? at.length - (playing ? lost : 0) : at.length;
  // First everything that lies in shadow, one pixel lower, then the body on it.
  for (const under of [1, 0]) {
    for (let i = shown - 1; i > 0; i--) {
      const [x, y] = at[i];
      const [px, py] = at[i - 1];
      const edge = i === at.length - 1 ? 2 : 1;
      const wide = CELL - edge * 2;
      const paint = under ? low : hero === "train" && i % 3 === 0 ? light : ink;
      const joined = hero !== "train" && Math.abs(px - x) + Math.abs(py - y) < 22;
      if (joined) box((x + px) / 2 + edge, (y + py) / 2 + edge + under, wide, wide, paint);
      if (hero === "train" && under) box((x + px) / 2 + 3, (y + py) / 2 + 3, 4, 4, "#1c1420");
      box(x + edge, y + edge + under, wide, wide, paint);
      if (under) continue;
      if (hero === "train") box(x + 3, y + 3, 4, 3, i % 3 === 0 ? ink : "#ffe6a0");
      else if (hero === "cat" && i % 2) {
        box(x + 3, y + 1, 1, 4, low);
        box(x + 6, y + 1, 1, 4, low);
      } else if (i % 2) box(x + 3, y + 3, 3, 2, light);
    }
  }
  drawHead(at[0], hero, ink, low);
}

function drawHead([x, y], hero, ink, low) {
  const [dx, dy] = way;
  const open = now - eaten < 0.16;
  if (deadAt) y -= Math.round(Math.sin(clamp((now - deadAt) * 3, 0, 1) * 3.14) * 5);
  const eye = (ex, ey) => {
    if (deadAt) return box(ex, ey + 1, 2, 1, "#1c1420");
    box(ex, ey, 2, 3, "#ffffff");
    box(ex + (dx > 0 ? 1 : 0), ey + (dy < 0 ? 0 : 1), 1, 2, "#1c1420");
  };
  if (hero === "cat") {
    for (const ear of [0, 8]) {
      box(x + ear, y - 2, 2, 3, ink);
      box(x + (ear ? 7 : 2), y - 1, 1, 2, ink);
      box(x + (ear ? 8 : 1), y - 1, 1, 1, "#f28ba5");
    }
  }
  box(x + 1, y, 8, 10, ink);
  box(x, y + 1, 10, 8, ink);
  box(x + 1, y + 9, 8, 1, low);
  if (hero === "train") {
    box(x + 2, y + 2, 6, 3, "#bfe3ff");
    box(x + 4, y - 2, 3, 3, low);
    box(x + 4, y + 7, 2, 2, "#ffe6a0");
    if (!deadAt && !calm && Math.random() < 0.08) burst(x + 5, y - 3, "#a9a5b8", 1, 14);
    return;
  }
  if (hero === "cat") {
    box(x + 4, y, 2, 2, low);
    for (const ex of [2, 6]) {
      box(x + ex, y + (deadAt ? 5 : 3), 2, deadAt ? 1 : 3, "#1c1420");
      if (!deadAt) box(x + ex + 1, y + 3, 1, 1, "#ffffff");
    }
    box(x + 4, y + 6, 2, 1, "#f28ba5");
    box(x + 3, y + 7, 4, open ? 2 : 1, open ? "#7c2438" : "#ffe6c4");
    return;
  }
  const high = dy < 0 ? 1 : dy > 0 ? 4 : 2;
  for (const ex of dx > 0 ? [3, 7] : dx < 0 ? [1, 5] : [1, 7]) eye(x + ex, y + high);
  if (open) box(x + 3, y + 7, 4, 2, "#7c2438");
  else if (!deadAt && Math.floor(now * 2) % 3 === 0) {
    box(x + (dx > 0 ? 10 : dx < 0 ? -2 : 4), y + (dy > 0 ? 10 : dy < 0 ? -2 : 6), 2, dy ? 2 : 1, "#f0637c");
  }
}

function frame() {
  if (deadAt) {
    if (now > deadAt) afterwards();
  } else if (now - stepAt > 1 / pace()) move();
  if (star && now > star.end) star = null;

  ctx.drawImage(ground, 0, 0);
  drawEdge();
  for (const [x, y] of stones) {
    const [px, py] = [left + x * CELL, top_ + y * CELL];
    box(px + 1, py + 2, 8, 7, "#6d6a7c");
    box(px + 2, py + 1, 6, 8, "#6d6a7c");
    box(px + 2, py + 2, 4, 2, "#96939f");
    box(px + 1, py + 8, 8, 1, "#46434f");
  }
  const hop = calm ? 0 : Math.round(Math.sin(now * 5) * 0.5 + 0.5);
  const [sx, sy] = [left + snack[0] * CELL, top_ + snack[1] * CELL];
  box(sx + 2, sy + 9, 6, 1, "#00000055");
  art((SNACKS[knob("snack", "apple")] ?? SNACKS.apple).rows, sx + 1, sy + 1 - hop, SNACK_INK);
  // The star blinks before it goes.
  if (star && (star.end - now > 2 || blink(8))) {
    art(STAR, left + star.at[0] * CELL + 1, top_ + star.at[1] * CELL + 1 - hop, { y: hop ? "#ffe6a0" : "#ffc774" });
  }
  drawBody();
}

/* ---------- Keys, finger and knobs ---------- */

function turn(dir) {
  if (!playing || deadAt) return;
  const last = turns.at(-1) ?? way;
  const sameLine = (last[0] !== 0) === (dir[0] !== 0); // it can't turn around on the spot
  if (!sameLine && turns.length < 3) turns.push(dir);
}

const TURNS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
addEventListener("keydown", (event) => {
  const dir = TURNS[wayOf(event)];
  if (!dir && event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  if (cardReady()) start();
  if (dir) turn(dir);
});

let finger = null;
addEventListener("pointerdown", (event) => {
  finger = [event.clientX, event.clientY];
});
addEventListener("pointermove", (event) => {
  if (!finger || !event.buttons) return;
  const [x, y] = [event.clientX - finger[0], event.clientY - finger[1]];
  if (Math.max(Math.abs(x), Math.abs(y)) < 22) return;
  turn(Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)]);
  finger = [event.clientX, event.clientY];
});
$("#play").addEventListener("click", start);

const hello = () => showCard("Snake", () => `Eat and grow, but don't bite yourself. ${prefs.keys === "wasd" ? "W, A, S and D" : "Arrow keys"}, or swipe.`, "Play");

/** The board fills the window with whole squares. When that changes, a new round begins. */
function layOut() {
  const bar = inPixels(48);
  const [c, r] = [Math.floor((W - 6) / CELL), Math.floor((H - bar - 6) / CELL)];
  const changed = c !== cols || r !== rows || !body.length;
  [cols, rows] = [c, r];
  left = Math.floor((W - cols * CELL) / 2);
  top_ = bar + Math.floor((H - bar - rows * CELL) / 2);
  drawGround();
  if (changed) {
    if (cardOpen() || !playing) playing = false;
    reset();
  }
}
const refit = fitScreen(() => {
  const small = Number(knob("size", "11")) * CELL + 6;
  const sharp = window.devicePixelRatio || 1;
  // The bar at the top takes 48 points of the height.
  return [small, (small * innerHeight * sharp) / Math.max(1, (innerHeight - 48) * sharp)];
}, layOut);

addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "size") refit();
  if (id === "place") drawGround();
  if (id === "stones") placeStones();
  // What changed gets a little sparkle, so you see where it happened.
  const [x, y] = [left + body[0][0] * CELL + 5, top_ + body[0][1] * CELL + 5];
  if (id === "hero" || id === "colour") burst(x, y, colour(), 12);
  if (id === "snack") burst(left + snack[0] * CELL + 5, top_ + snack[1] * CELL + 5, "#ffe6a0", 10);
  if (id === "sound") sound([523, 659, 784]);
});

hello();
run(frame);
