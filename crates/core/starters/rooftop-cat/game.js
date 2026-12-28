// The game. What the knobs change is in knobs.js, the drawing tools are in tools.js.
// The cat stands still on the screen and the roofs come towards it.

const HEROES = {
  ginger: { rows: "cat", o: "#f4a254", d: "#cf7430", c: "#ffe6c4" },
  night: { rows: "cat", o: "#5b5474", d: "#3d3754", c: "#a9a2c4" },
  cream: { rows: "cat", o: "#f3e7d3", d: "#c9a97f", c: "#ffffff" },
  dog: { rows: "dog", o: "#b98a5e", d: "#7c5636", c: "#f0dcc0" },
  frog: { rows: "frog", o: "#63c176", d: "#3f8f55", c: "#c9f2c4" },
};
const SHAPES = {
  cat: ["o........o.....o", "oo.......oo...oo", "o........ooooooo", "o........okoooko", ".ooodoodoooopooo", ".ooooooooocccoo.", ".ooooooooooooo..", "..ooccccoooo...."],
  dog: ["................", ".........oooooo.", "oo.......ddoooo.", ".o.......ddkook.", ".oooooooooddoopp", ".oooodddoooccccc", ".oooodddooooooo.", "..ooccccoooo...."],
  frog: ["..........oo..oo", ".........okoooko", ".........ooooooo", "....ooooooooooo.", "..oodooooooppoo.", ".oooodoooocccco.", ".oodoooooooooo..", "..ooccccoooo...."],
};
const LEGS = [
  ["..oo......oo....", ".oo........oo..."],
  ["...oo....oo.....", "....oo..oo......"],
  ["ooo........ooo..", "................"], // in the air
];
const FISH = ["..ff...f", ".ffff.ff", "fkffffff", "ffffffff", ".fsss.ff", "..ss...f"];
const HEART = ["rr.rr", "rwrrr", "rrrrr", ".rrr.", "..r.."];
const INK = { k: "#1c1420", p: "#f28ba5", f: "#79aef5", s: "#c9e0ff", r: "#f0637c", w: "#ffc2cd" };
const FALL = 360; // how strongly it is pulled down
const WIDE = 16; // of the cat

let roofs = [];
let way = 0; // how far it has run, in big pixels
let height = 0; // where its feet are on the screen
let up = 0; // how fast it moves down; less than 0 is up
let flying = false;
let jumps = 0;
let wanted = -9; // when jump was pressed a little too early
let left_ = -9; // when it last stood on a roof
let safeUntil = 0; // after an accident nothing can happen to it
let lives = 3;
let fish = 0;
let playing = false;
let over = 0;
let squash = 0;
let shown = 0;
let best = load("roof-best", 0);
let sky;
let far = [];

const heroX = () => Math.round(W * 0.2);
const floorY = () => Math.round(H * 0.74);
const pace = () => (40 + knob("speed", 4) * 11) * (1 + Math.min(way, 9000) / 24000);
const strength = () => 92 + knob("jump", 5) * 9;
const metres = () => Math.floor(way / 12);

/* ---------- The roofs ---------- */

/** New roofs beyond the edge of the screen. A gap is never wider than it can jump. */
function build() {
  while (roofs.at(-1).x + roofs.at(-1).w < way + W + 160) {
    const last = roofs.at(-1);
    const flight = ((2 * strength()) / FALL) * pace();
    const gap = clamp(10 + knob("gaps", 4) * 7, 10, flight * 0.72);
    const lift = Math.min(12, (strength() ** 2 / (2 * FALL)) * 0.4);
    const y = clamp(last.y + pick([-lift, 0, 0, lift]), floorY() - 14, floorY() + 12);
    const w = Math.round(random(70, 130) + pace() * 0.35);
    const roof = { x: Math.round(last.x + last.w + gap * random(0.75, 1)), y: Math.round(y), w, look: Math.random(), fish: [], things: [] };
    if (Math.random() * 10 < knob("things", 3) + 0.5 && knob("things", 3)) {
      const kind = pick(["chimney", "pot", "box"]);
      roof.things.push({ x: Math.round(w * random(0.45, 0.62)), kind });
      if (w > 170 && Math.random() * 14 < knob("things", 3)) roof.things.push({ x: w - 24, kind: "pot" });
    }
    // Fish: in a bow over the gap, or in a row on the roof.
    if (Math.random() < 0.45) for (const i of [0, 1, 2]) roof.fish.push({ x: -gap / 2 - 14 + i * 11, y: i === 1 ? -31 : -26 });
    else if (Math.random() < 0.7) for (const i of [0, 1, 2]) roof.fish.push({ x: Math.round(w * 0.2) + i * 12, y: -14 });
    roofs.push(roof);
  }
  roofs = roofs.filter((roof) => roof.x + roof.w > way - 40);
}

const under = () => roofs.find((roof) => way + WIDE - 3 > roof.x && way + 3 < roof.x + roof.w);

function reset() {
  way = 0;
  up = 0;
  flying = false;
  over = 0;
  fish = 0;
  shown = 0;
  lives = knob("lives", 3);
  height = floorY();
  safeUntil = 0;
  roofs = [{ x: -heroX() - 20, y: floorY(), w: W + 30, look: 0.4, fish: [], things: [] }];
  build();
  showBar();
}

function start() {
  playing = true;
  hideCard();
  reset();
  tell("playing", 0, "m");
  jump();
}

function jump() {
  if (over) return;
  const again = flying && now - left_ > 0.09; // just off the edge still counts as standing
  if (again && !(knob("twice", true) && jumps < 2)) {
    wanted = now;
    return;
  }
  jumps = again ? 2 : 1;
  up = -strength() * (again ? 0.85 : 1);
  flying = true;
  squash = now;
  burst(heroX() + 7, height, again ? "#ffe6a0" : "#a9a5b8", again ? 8 : 5, 6);
  sound(again ? [523, 698] : [392, 523], 0.05);
}
/** Letting go early makes a small jump. */
function letGo() {
  if (flying && up < -50 && playing) up *= 0.5;
}

function ouch(fell) {
  lives -= 1;
  shake();
  burst(heroX() + 8, Math.min(height - 6, H - 8), "#ffffff", 16, fell ? 40 : 10);
  sound([233, 175], 0.1, "sawtooth");
  safeUntil = now + 2.2;
  showBar();
  if (lives <= 0) {
    over = now;
    return;
  }
  if (!fell) return;
  // It comes back from above, over the next roof.
  const next = roofs.find((roof) => roof.x + roof.w > way + 40) ?? roofs.at(-1);
  way = Math.max(way, next.x + 4);
  height = next.y - 46;
  up = 0;
  jumps = 0;
  build();
}

function move(step) {
  const before = metres();
  way += pace() * step;
  build();
  const roof = under();
  if (!flying) {
    left_ = now;
    if (!roof) {
      flying = true;
      up = 0;
      jumps = 1;
    } else height = roof.y;
  }
  if (flying) {
    const was = height;
    up += FALL * step;
    height += up * step;
    if (roof && up > 0 && was <= roof.y + 5 && height >= roof.y) {
      if (up > 60) burst(heroX() + 8, roof.y, "#a9a5b8", 4, 8);
      height = roof.y;
      flying = false;
      jumps = 0;
      squash = now;
      if (now - wanted < 0.14) jump();
    }
  }
  for (const r of roofs) {
    r.fish = r.fish.filter((f) => {
      const [x, y] = [r.x + f.x - way + 4, r.y + f.y + 3];
      if (Math.abs(x - 8) > 11 || Math.abs(y - (height - 6)) > 11) return true;
      burst(heroX() + x, y, "#79aef5", 8);
      sound([784, 1047], 0.05);
      fish += 1;
      if (playing && fish % 10 === 0 && lives < 9) {
        lives += 1;
        rise("+1 life", heroX() + 10, height - 34, "#ffc2cd");
        sound([523, 659, 784, 1047]);
      }
      showBar();
      return false;
    });
    for (const thing of r.things) {
      const x = r.x + thing.x - way;
      if (thing.hit || x > WIDE - 3 || x < -6 || height <= r.y - 8 || now < safeUntil) continue;
      thing.hit = now;
      if (playing) ouch(false);
    }
  }
  if (height > H + 14) {
    if (playing) ouch(true);
    else reset();
  }
  if (playing && metres() !== before) {
    $("#score").textContent = metres();
    tell("playing", metres(), "m");
    if (Math.floor(metres() / 100) > shown) {
      shown = Math.floor(metres() / 100);
      rise(`${shown * 100} m!`, W / 2, H * 0.3);
      sound([659, 784, 988]);
    }
  }
}

/** Behind the card it runs by itself. */
function think() {
  const roof = under();
  if (flying || !roof) {
    if (flying && jumps < 2 && up > 60 && !roof && height > floorY() - 4) jump();
    return;
  }
  const soon = way + WIDE + pace() * 0.12;
  const edge = roof.x + roof.w < soon - 4;
  if (edge || roof.things.some((t) => roof.x + t.x > way && roof.x + t.x < soon + 8)) jump();
}

function showBar() {
  $("#score").textContent = playing ? metres() : 0;
  $("#best").textContent = Math.max(best, playing ? metres() : 0);
  const heart = drawing(HEART, INK);
  const many = Math.max(0, lives);
  $("#lives").replaceChildren(
    ...Array.from({ length: many }, () => sheet(5, 5, (to) => to.drawImage(heart, 0, 0))),
  );
}

function finish() {
  playing = false;
  const m = metres();
  tell("over", m, "m", "roof-best");
  const record = m > best;
  if (record) {
    best = m;
    save("roof-best", best);
    burst(W / 2, H / 3, "#ffc774", 40, 30);
  }
  showCard(record ? "New record!" : `${m} metres`, `${record && prefs.name ? `Well run, ${prefs.name}. ` : ""}${record ? `${m} metres and ` : ""}${fish} fish. ${pick(["Cats land on their feet. Somewhere.", "Down is also a direction.", "That was not a roof."])}`, "Again");
  $("#best").textContent = best;
}

/* ---------- Drawing ---------- */

/** The sky and two rows of houses are drawn once; the houses then only move. */
function drawFar() {
  sky = sheet(W, H, (to) => {
    ["#0b0b18", "#10102a", "#19173b", "#241f4c", "#31285c"].forEach((c, i) => {
      box(0, (H * i) / 6, W, H, c, to);
    });
    for (let i = 0; i < (W * H) / 260; i++) {
      box(random(0, W), random(0, H * 0.6), 1, 1, pick(["#79aef5", "#efeae2", "#6b6790"]), to);
    }
    const [x, y, r] = [Math.round(W * 0.8), Math.round(H * 0.3), Math.round(Math.min(W, H) * 0.095)];
    oval(x, y, r + 2, r + 2, "#38324f", to);
    oval(x, y, r, r, "#d6cfba", to);
    for (const [a, b, c] of [[-0.4, -0.2, 0.2], [0.3, 0.35, 0.24], [0.1, -0.55, 0.12]]) {
      oval(x + r * a, y + r * b, Math.round(r * c), Math.round(r * c), "#bfb79f", to);
    }
  });
  far = [["#1b1a40", 0.5, 0.2], ["#131230", 0.3, 0.38]].map(([ink, tall, speed]) => ({
    speed,
    picture: sheet(W * 2, H, (to) => {
      for (let x = 0; x < W * 2; ) {
        const w = Math.min(Math.round(random(13, 27)), W * 2 - x);
        const y = Math.round(H - H * tall * random(0.65, 1));
        box(x, y, w, H, ink, to);
        box(x, y, w, 1, mix(ink, "#8d86c8", 0.25), to);
        for (let b = y + 4; b < H; b += 5) {
          for (let a = x + 3; a < x + w - 3; a += 5) {
            if (Math.random() > 0.78) box(a, b, 2, 2, mix(ink, "#ffc774", tall > 0.4 ? 0.35 : 0.6), to);
          }
        }
        x += w;
      }
    }),
  }));
}

function drawRoof(roof) {
  const x = roof.x - way + heroX();
  if (x > W || x + roof.w < -60) return;
  const ink = knob("roofs", "#7a5cc4");
  const [wall, dark] = [mix(ink, "#12101f", 0.74), mix(ink, "#12101f", 0.86)];
  box(x + 2, roof.y, roof.w - 4, H - roof.y, wall);
  for (let row = 0, y = roof.y + 11; y < H; y += 12, row++) {
    for (let a = 8, i = 0; a < roof.w - 12; a += 14, i++) {
      const lit = (i * 7 + row * 5 + Math.floor(roof.look * 50)) % 4 === 0;
      box(x + a, y, 6, 7, lit ? "#ffc774" : dark);
      box(x + a + (lit ? 0 : 1), y + 3, lit ? 6 : 5, 1, lit ? "#c98f45" : wall);
    }
  }
  box(x + 2, roof.y + 5, roof.w - 4, 1, "#00000055");
  box(x, roof.y, roof.w, 5, mix(ink, "#12101f", 0.25));
  for (let a = 0; a < roof.w - 6; a += 6) box(x + a + 5, roof.y + 2, 1, 3, mix(ink, "#12101f", 0.5));
  box(x, roof.y, roof.w, 1, knob("weather") === "snow" ? "#ffffff" : mix(ink, "#ffffff", 0.35));
  for (const thing of roof.things) {
    const [tx, ty] = [x + thing.x, roof.y];
    if (thing.hit) continue;
    if (thing.kind === "chimney") {
      box(tx, ty - 10, 7, 10, "#a8504c");
      box(tx, ty - 6, 7, 1, "#7d3a3c");
      box(tx - 1, ty - 12, 9, 3, "#d6766d");
      if (!calm && Math.random() < 0.05) burst(tx + 3, ty - 13, "#77738a", 1, 18);
    } else if (thing.kind === "pot") {
      box(tx + 1, ty - 5, 6, 5, "#c9713f");
      box(tx, ty - 6, 8, 2, "#e08d55");
      for (const [a, b] of [[1, 9], [3, 11], [5, 10]]) box(tx + a, ty - b, 2, b - 6, "#63c176");
      box(tx + 3, ty - 12, 2, 2, "#f28ba5");
    } else {
      box(tx, ty - 9, 9, 9, "#b88a55");
      box(tx, ty - 9, 9, 2, "#dcb07a");
      box(tx + 4, ty - 7, 1, 7, "#8d6438");
    }
  }
  for (const f of roof.fish) {
    const hop = calm ? 0 : Math.sin(now * 5 + f.x / 6);
    art(FISH, x + f.x, roof.y + f.y + hop, INK);
  }
}

function drawHero() {
  if (now < safeUntil && blink(12) && !over) return;
  const hero = HEROES[knob("hero", "ginger")] ?? HEROES.ginger;
  const ink = { ...INK, ...hero };
  const beat = flying ? 0 : Math.floor(way / 9) % 2;
  const [x, y] = [heroX(), Math.round(height)];
  const flat = now - squash < 0.09 && !flying ? 1 : 0;
  if (!flying) box(x + 1, y, 14, 1, "#00000066");
  art(SHAPES[hero.rows], x, y - 10 - beat + flat, ink);
  art(LEGS[flying ? 2 : beat], x, y - 2, ink);
}

const drops = Array.from({ length: 60 }, () => [Math.random(), Math.random(), random(0.7, 1.3)]);
function drawWeather() {
  const kind = knob("weather", "clear");
  if (kind === "clear") return;
  const wind = way * 0.6;
  for (const [a, b, v] of drops) {
    if (kind === "rain") {
      const y = (b * H + now * 190 * v) % (H + 6);
      box((((a * W - wind - now * 30) % W) + W) % W, y - 5, 1, 5, v > 1 ? "#a9cbff99" : "#79aef566");
    } else if (kind === "snow") {
      const x = a * W - wind * v + Math.sin(now * v + b * 9) * 6;
      box(((x % W) + W) % W, (b * H + now * 22 * v) % H, v > 1 ? 2 : 1, v > 1 ? 2 : 1, "#ffffff");
    } else if (b < 0.4) {
      const x = a * W * 3 - wind - now * 70 * v;
      const y = b * 2.5 * H * 0.8 + Math.sin(now * 3 * v + a * 9) * 7;
      const flip = Math.floor(now * 6 * v + a * 9) % 2;
      box(((x % W) + W) % W, y, flip ? 3 : 2, flip ? 1 : 2, pick2(a));
    }
  }
}
const pick2 = (part) => ["#f4a254", "#d9643f", "#ffc774"][Math.floor(part * 3)];

function frame(step) {
  if (!over) {
    if (!playing) think();
    move(step);
  } else {
    // It falls out of the picture, then the card comes.
    up += FALL * step;
    height += up * step;
    if (playing && now - over > 0.6) finish();
  }
  ctx.drawImage(sky, 0, 0);
  for (const { speed, picture } of far) {
    const x = Math.round((way * speed) % picture.width);
    ctx.drawImage(picture, -x, 0);
    if (picture.width - x < W) ctx.drawImage(picture, picture.width - x, 0);
  }
  for (const roof of roofs) drawRoof(roof);
  drawHero();
  drawWeather();
}

/* ---------- Keys, finger and knobs ---------- */

const jumps_ = (event) => event.key === " " || event.key === "Enter" || wayOf(event) === "up";
addEventListener("keydown", (event) => {
  if (!jumps_(event)) return;
  event.preventDefault();
  if (event.repeat) return;
  if (cardReady()) start();
  else if (playing) jump();
});
addEventListener("keyup", (event) => {
  if (jumps_(event)) letGo();
});
canvas.addEventListener("pointerdown", () => {
  if (cardReady()) start();
  else if (playing) jump();
});
addEventListener("pointerup", letGo);
$("#play").addEventListener("click", start);

addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (["speed", "gaps", "jump", "things"].includes(id)) {
    // Roofs that can't be seen yet are built again.
    roofs = roofs.filter((roof) => roof.x < way + W - heroX());
    build();
  }
  if (id === "jump" && !flying && !over) {
    jump();
  }
  if (id === "lives" && playing && !over) {
    lives = knob("lives", 3);
    showBar();
  }
  if (id === "hero") burst(heroX() + 8, height - 6, "#ffe6a0", 14);
  if (id === "sound") sound([523, 659, 784]);
});

fitScreen(
  () => [120, 96],
  () => {
    playing = false;
    drawFar();
    reset();
    if (!cardOpen()) hello();
  },
);
function hello() {
  showCard("Rooftop cat", "Space or a tap jumps, hold it to jump higher. Ten fish are one more life.", "Run");
}
hello();
run(frame);
