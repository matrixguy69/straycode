// A stream overlay for OBS: camera frame and goal bar, "starting soon", "be right back", the end.
// The words and numbers are in knobs.js, the drawing tools are in tools.js.
//
// Keys (in OBS: right-click the source, "Interact"): 1 to 4 change the screen,
// arrow up and down change the goal count. In a browser, B hides the practice picture.

/** OBS tells the page that it is OBS. Everywhere else a practice picture stands in for your game. */
const inObs = Boolean(window.obsstudio) || /\bOBS\//.test(navigator.userAgent);
let practice = !inObs;

const SCREENS = ["live", "soon", "brb", "end"];
/** A link ending in #soon, #brb, #end or #live shows that screen, whatever the knob says. */
const fromLink = () => (SCREENS.includes(location.hash.slice(1)) ? location.hash.slice(1) : null);
let screen = fromLink() ?? knob("screen", "live");

/* The goal count can change during a stream. It is kept until the knob changes. */
const kept = load("overlay-have", null);
let have = kept && kept.beside === knob("have", 0) ? kept.have : knob("have", 0);
function count(by) {
  have = clamp(have + by, 0, 9999);
  save("overlay-have", { beside: knob("have", 0), have });
  if (by > 0) cheer();
}

let since = 0; // when the countdown started
let bar = null; // where the goal bar is, for clicks
let shown = 0; // the bar fills up smoothly
let stars = [];

function cheer() {
  if (!bar) return;
  const full = have >= knob("goal", 50);
  burst(bar.x + bar.w / 2, bar.y + 4, knob("colour", "#b58cff"), full ? 60 : 14, full ? 30 : 10);
}

/** Words that never get wider than `room`: first smaller, then cut off. */
function fitted(text, x, y, colour, size, room) {
  while (size > 8 && letters(text, size, colour).width > room) size--;
  while (text.length > 3 && letters(text, size, colour).width > room) text = `${text.slice(0, -4)}...`;
  write(text, x, y, colour, size);
}

/** A box with stepped corners and a dark edge. */
function plate(x, y, w, h, colour) {
  box(x + 1, y, w - 2, h, colour);
  box(x, y + 1, w, h - 2, colour);
}

/* ---------- Instead of the game, while you set things up ---------- */

function drawPractice() {
  box(0, 0, W, H, "#27364a");
  for (let x = 0; x < W; x += 24) box(x, 0, 12, H, "#2a3a4f");
  for (let x = 0; x < W; x++) {
    const hill = Math.round(H * 0.72 + Math.sin(x / 31) * 8 + Math.sin(x / 11) * 3);
    box(x, hill, 1, H - hill, "#2c4a42");
  }
  fitted("Practice picture: your game goes here", W / 2, Math.round(H * 0.44), "#8ea3bd", 8, W - 8);
}

/* ---------- While you play ---------- */

function drawCamera(colour) {
  const corner = knob("camera", "bl");
  if (corner === "off") return;
  const w = Math.round(W > H ? W * 0.27 : W * 0.6);
  const h = Math.round((w * 9) / 16);
  const x = corner.endsWith("l") ? 8 : W - w - 8;
  const top = corner.startsWith("t");
  // Room for the name plate and the cat.
  const y = top ? 22 : H - h - 22;

  const dark = "#0b0b18";
  plate(x - 4, y - 4, w + 8, 4, dark);
  plate(x - 4, y + h, w + 8, 4, dark);
  box(x - 4, y, 4, h, dark);
  box(x + w, y, 4, h, dark);
  for (const [a, b, c, d] of [[x - 3, y - 3, w + 6, 2], [x - 3, y + h + 1, w + 6, 2], [x - 3, y - 1, 2, h + 2], [x + w + 1, y - 1, 2, h + 2]]) box(a, b, c, d, colour);
  // Small marks in the corners.
  for (const [a, b] of [[0, 0], [w - 6, 0], [0, h - 1], [w - 6, h - 1]]) box(x + a, y + b, 6, 1, mix(colour, "#ffffff", 0.6));
  if (practice) {
    box(x, y + 1, w, h - 2, "#1b2233");
    write("Your camera", x + w / 2, y + h / 2 - 6, "#8ea3bd", 8);
  }

  const name = knob("name", "").trim();
  if (name) {
    const wide = clamp(letters(name, 9, "#ffffff").width + 12, 30, w - 26);
    plate(x - 4, y + h + 3, wide, 15, dark);
    box(x - 3, y + h + 4, 2, 13, colour);
    fitted(name, x - 4 + wide / 2 + 1, y + h + 4, "#ffffff", 9, wide - 8);
  }
  // The cat sits on the frame.
  drawCat(x + w - 26, y - 20, "idle", "night");
}

function drawGoal(colour) {
  const goal = knob("goal", 50);
  bar = null;
  if (!goal) return;
  const w = Math.min(130, W - 16);
  // At the other end from the camera, so they never meet.
  const corner = knob("camera", "bl");
  const y = corner.startsWith("t") ? H - 34 : 6;
  const x = corner === "br" || corner === "tr" ? 8 : W - w - 8;
  bar = { x, y, w, h: 28 };
  shown += (Math.min(1, have / goal) - shown) * 0.12;

  plate(x, y, w, 28, "#0b0b18ee");
  const full = have >= goal;
  const numbers = `${have}/${goal}`;
  const room = letters(numbers, 8, "#ffffff").width;
  const what = full ? "Goal reached" : knob("what", "").trim() || "Goal";
  // Words on the left, numbers on the right.
  let size = 9;
  while (size > 8 && letters(what, size, "#ffffff").width > w - room - 14) size--;
  let text = what;
  while (text.length > 3 && letters(text, size, "#ffffff").width > w - room - 14) text = `${text.slice(0, -4)}...`;
  write(text, x + 6 + letters(text, size, "#ffffff").width / 2, y + 2, full ? "#ffe08a" : "#ffffff", size);
  write(numbers, x + w - 5 - room / 2, y + 3, mix(colour, "#ffffff", 0.45), 8);

  const inner = w - 12;
  box(x + 6, y + 18, inner, 6, "#34344a");
  const filled = Math.round(inner * shown);
  box(x + 6, y + 18, filled, 6, colour);
  box(x + 6, y + 18, filled, 2, mix(colour, "#ffffff", 0.4));
  for (let i = 1; i < 10; i++) box(x + 6 + Math.round((inner * i) / 10), y + 18, 1, 6, "#0b0b18");
}

/* ---------- The full screens: a roof at night ---------- */

function drawNight(colour) {
  for (let i = 0; i < 6; i++) box(0, (H * i) / 6, W, H / 6 + 1, mix("#0b0b18", mix(colour, "#14122a", 0.72), i / 5));
  for (const star of stars) {
    const twinkle = calm || Math.sin(now * star.v + star.x * 40) > -0.6;
    if (twinkle) box(star.x * W, star.y * H * 0.62, 1, 1, "#efeae2");
  }
  oval(Math.round(W * 0.84), Math.round(H * 0.17), 8, 8, "#efe6cb");
  oval(Math.round(W * 0.84) - 3, Math.round(H * 0.17) - 2, 2, 2, "#d8cda8");
  // Houses with lit windows.
  for (let i = 0, x = 0; x < W; i++) {
    const wide = 18 + ((i * 13) % 17);
    const high = Math.round(H * (0.14 + ((i * 7) % 5) * 0.028));
    box(x, H - high, wide - 1, high, "#15132a");
    for (let a = 3; a < wide - 5; a += 6) {
      for (let b = 4; b < high - 4; b += 8) {
        if ((i + a * 3 + b) % 5 < 2) box(x + a, H - high + b, 2, 3, "#ffd98a");
      }
    }
    x += wide;
  }
}

function drawFull(colour) {
  drawNight(colour);
  const name = knob("name", "").trim();
  const size = W > H ? 26 : 18;
  const middle = Math.round(H * 0.2);
  const head = { soon: "Starting soon", brb: "Be right back", end: "That's it for today" }[screen];
  fitted(head, W / 2, middle, "#ffffff", size, W - 16);

  let under = middle + Math.round(size * 1.3);
  if (screen !== "end") {
    const left = Math.max(0, Math.ceil(knob("minutes", 5) * 60 - (now - since)));
    if (left) {
      const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      write(time, W / 2, under, mix(colour, "#ffffff", 0.35), size);
      under += Math.round(size * 1.3);
    } else if (knob("minutes", 5) && screen === "soon") {
      write("Any second now", W / 2, under, mix(colour, "#ffffff", 0.35), 12);
      under += 22;
    }
  }
  if (name) fitted(screen === "end" ? `Thanks for watching ${name}` : name, W / 2, under, "#b5b0c0", 10, W - 16);

  // The cat waits on a roof. It sleeps during a break.
  const roof = H - Math.round(H * 0.2);
  const x = Math.round(W / 2 - 11);
  box(x - 16, roof, 56, H - roof, "#221f3a");
  box(x - 18, roof, 60, 3, colour);
  drawCat(x, roof - 17, screen === "brb" ? "sleep" : screen === "end" ? "happy" : "idle", "ginger");
  if (screen === "brb" && !calm) write("z", x + 26 + Math.sin(now) * 2, roof - 26 - ((now * 5) % 10), "#b5b0c0", 9);
}

/* ---------- Drawing, keys and knobs ---------- */

function frame() {
  const colour = knob("colour", "#b58cff");
  ctx.clearRect(-4, -4, W + 8, H + 8);
  if (screen !== "live") {
    bar = null;
    return drawFull(colour);
  }
  if (practice) drawPractice();
  drawCamera(colour);
  drawGoal(colour);
}

function change(to) {
  screen = to;
  since = now;
}

addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const wanted = SCREENS[Number(event.key) - 1];
  if (wanted) change(wanted);
  if (event.key === "ArrowUp" || event.key === "+") count(1);
  if (event.key === "ArrowDown" || event.key === "-") count(-1);
  if (event.key.toLowerCase() === "b" && !inObs) practice = !practice;
});
// A click on the goal bar counts one up.
addEventListener("click", (event) => {
  const sharp = window.devicePixelRatio || 1;
  const [x, y] = [(event.clientX * sharp) / unit, (event.clientY * sharp) / unit];
  if (bar && x >= bar.x && x <= bar.x + bar.w && y >= bar.y && y <= bar.y + bar.h) count(1);
});

addEventListener("hashchange", () => change(fromLink() ?? knob("screen", "live")));
addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "screen") change(knob("screen", "live"));
  if (id === "minutes") since = now;
  if (id === "have" || id === "goal") {
    if (id === "have") have = knob("have", 0);
    cheer();
  }
});

stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: random(0.5, 2) }));
// Big pixels: 320 by 180 of them fill a 1920 by 1080 stream. A tall window needs other numbers.
fitScreen(() => (innerWidth > innerHeight ? [320, 180] : [160, 200]));
run(frame);
