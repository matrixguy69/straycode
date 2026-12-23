// What moves on the page and what can be tried. The sky is in night.js.
import { DEMOS } from "./demos.js";
import { cheer, pose, still, whole } from "./night.js";
import { drawLever, drawWarning, SCENES } from "./rooms.js";

const $ = (s) => document.querySelector(s);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// The large letters are made of pixels too: 28 parts of their size are 3 pixels.
const root = document.documentElement.style;
const letters = () => {
  for (const n of [3, 4, 5, 6, 8, 10, 12, 16]) root.setProperty(`--j${n}`, `${(whole(n) * 28) / 3}px`);
};
letters();
addEventListener("resize", letters);

// ---------- Behind the windows ----------

const rooms = [...document.querySelectorAll("[data-scene]")].map((canvas) => ({
  canvas,
  c: canvas.getContext("2d"),
  draw: SCENES[canvas.dataset.scene],
  wide: canvas.width,
  high: canvas.height,
  shift: 0,
  seen: false,
}));
function show(room, time) {
  const { c, canvas } = room;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.translate(room.shift, 0);
  room.draw(c, time);
}
/** Every pixel gets the same size, and the picture shows a little more instead. */
function fit(room) {
  const width = room.canvas.parentElement.clientWidth;
  const s = Math.max(1, Math.floor((width * devicePixelRatio) / room.wide)) / devicePixelRatio;
  room.canvas.width = Math.ceil(width / s);
  room.shift = Math.floor((room.canvas.width - room.wide) / 2);
  room.canvas.style.width = `${room.canvas.width * s}px`;
  room.canvas.style.height = `${room.high * s}px`;
  show(room, 2400);
}
const sizes = new ResizeObserver((all) => {
  for (const e of all) fit(rooms.find((r) => r.canvas.parentElement === e.target));
});
const eye = new IntersectionObserver((all) => {
  for (const e of all) rooms.find((r) => r.canvas === e.target).seen = e.isIntersecting;
});
for (const r of rooms) {
  sizes.observe(r.canvas.parentElement);
  eye.observe(r.canvas);
}
drawWarning($("#warning").getContext("2d"));

// ---------- The lever ----------

const DOES = ["does", "does it"];
const ASKS = ["asks", "asks you"];
const NEVER = ["never", "leaves it"];
const STOPS = [
  ["Plan first", [NEVER, NEVER, NEVER], "It looks around and tells you what it would do. You say go, or what should be different."],
  ["Ask before edits", [ASKS, ASKS, ASKS], "You see each change before it is made, and can take only parts of it."],
  ["Edit automatically", [DOES, ASKS, ASKS], "This is how it starts. Files that hold passwords still ask."],
  ["Auto", [DOES, DOES, ASKS], "Ordinary commands run by themselves, and can’t change anything outside your project. Shells and the internet still ask."],
];
const THINGS = ["Change cat.js", "Run npm test", "Install a package"];
const lever = $("#handle");
const lc = lever.getContext("2d");
const stops = [...document.querySelectorAll('input[name="stop"]')];
const line = (i) => 17 + i * 20;
const pull = { y: line(2), from: line(2), to: line(2), began: -1e6, held: false };

const receipt = $("#receipt");
function print(at) {
  const [name, fate, why] = STOPS[at];
  $("#setting").textContent = name;
  $("#why").textContent = why;
  $("#fate").innerHTML = THINGS.map(
    (what, i) => `<li><span>${what}</span><b class="${fate[i][0]}">${fate[i][1]}</b></li>`,
  ).join("");
  if (still.matches) return;
  receipt.animate([{ transform: "translateY(-100%)" }, { transform: "none" }], { duration: 620, easing: "steps(16)" });
}
function pullTo(at) {
  Object.assign(pull, { from: pull.y, to: line(at), began: performance.now(), held: false });
  stops[at].checked = true;
  print(at);
  if (still.matches) {
    pull.y = pull.to;
    drawLever(lc, pull.y, 0);
  }
}
for (const [i, input] of stops.entries()) input.addEventListener("change", () => pullTo(i));
/** The cat hops, lands, and the lever goes down with it. */
function moveLever(time) {
  const s = time - pull.began;
  const hop = pull.held || s > 260 ? 0 : Math.round(Math.sin((s / 260) * Math.PI) * 5);
  if (!pull.held) {
    const t = clamp((s - 180) / 300);
    // A little too far, and back.
    const swing = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
    pull.y = pull.from + (pull.to - pull.from) * swing;
  }
  drawLever(lc, pull.y, time, { hop, shut: s < 700 && s > 260 });
}
const under = (e) => ((e.clientY - lever.getBoundingClientRect().top) / lever.clientHeight) * lever.height;
lever.addEventListener("pointerdown", (e) => {
  lever.setPointerCapture(e.pointerId);
  pull.held = true;
});
lever.addEventListener("pointermove", (e) => {
  if (pull.held) pull.y = clamp(under(e), line(0), line(3));
});
const letGo = (e) => {
  if (!pull.held) return;
  pull.y = clamp(under(e), line(0), line(3));
  pullTo(Math.round((pull.y - line(0)) / 20));
  // It was in the hand already: no hop.
  pull.began -= 180;
};
lever.addEventListener("pointerup", letGo);
lever.addEventListener("pointercancel", letGo);
print(2);
drawLever(lc, pull.y, 0);
let leverSeen = false;
new IntersectionObserver(([e]) => {
  leverSeen = e.isIntersecting;
}).observe(lever);

// ---------- One clock for the small pictures ----------

let last = 0;
let running = false;
function loop(time) {
  if (still.matches || document.hidden) {
    running = false;
    return;
  }
  requestAnimationFrame(loop);
  pose(time);
  if (leverSeen) moveLever(time);
  // The rooms are flick books: a dozen pictures a second is their charm.
  if (time - last < 80) return;
  last = time;
  for (const r of rooms) if (r.seen) show(r, time);
}
const wake = () => {
  if (running || still.matches || document.hidden) return;
  running = true;
  requestAnimationFrame(loop);
};
document.addEventListener("visibilitychange", wake);
still.addEventListener("change", wake);
wake();

// ---------- The demo ----------

const escape = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const TOKENS =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`[^`]*`)|\b(const|let|for|of|if|return|new|function|else)\b|(#[0-9a-f]{3,8}\b|\b\d+(?:\.\d+)?(?:px|vh|vw|%|ms)?\b)|(<\/?[a-z][\w-]*|\/?>)/gi;
const painted_ = (code) => {
  let out = "";
  let at = 0;
  for (const m of code.matchAll(TOKENS)) {
    out += escape(code.slice(at, m.index));
    const kind = m[1] ? "c" : m[2] ? "s" : m[3] ? "k" : m[4] ? "n" : "t";
    out += `<span class="${kind}">${escape(m[0])}</span>`;
    at = m.index + m[0].length;
  }
  return out + escape(code.slice(at));
};
/** The files as one page. It runs in a frame that can't reach this one. */
const page = (files) => {
  const names = Object.keys(files);
  const all = (end) => names.filter((f) => f.endsWith(end)).map((f) => files[f]).join("\n");
  return `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}${all(".css")}</style>${all(".html")}<script>${all(".js").replaceAll("</", "<\\/")}<\/script>`;
};
const log = $("#log");
const add = (html, kind = "div", name = "") => {
  const el = document.createElement(kind);
  el.className = name;
  el.innerHTML = html;
  log.append(el);
  log.scrollTop = log.scrollHeight;
  return el;
};
let round = 0;
const pause = (ms) => new Promise((done) => setTimeout(done, still.matches ? 0 : ms));

async function play(which) {
  const mine = ++round;
  const gone = () => mine !== round;
  const demo = DEMOS[which];
  for (const group of ["#chips", "#tasks"])
    [...$(group).children].forEach((b, i) => b.setAttribute("aria-pressed", String(i === which)));
  log.textContent = "";
  $("#result").srcdoc = "";
  $("#state").textContent = "Working";
  add(escape(demo.ask), "div", "said");
  await pause(500);
  const shown = {};
  for (const [name, code] of Object.entries(demo.files)) {
    if (gone()) return;
    const lines = code.split("\n").length;
    const line = add(`Writing <b>${name}</b>`, "div", "line");
    const box = add("", "pre");
    const steps = still.matches ? 1 : 26;
    for (let i = 1; i <= steps; i++) {
      if (gone()) return;
      box.innerHTML = painted_(code.slice(0, Math.ceil((code.length * i) / steps)));
      box.scrollTop = box.scrollHeight;
      log.scrollTop = log.scrollHeight;
      await pause(48);
    }
    line.innerHTML = `Created <b>${name}</b><i>+${lines}</i>`;
    shown[name] = code;
    $("#result").srcdoc = page(shown);
    await pause(350);
  }
  if (gone()) return;
  add(escape(demo.say), "div", "answer");
  $("#state").textContent = "Done";
  cheer();
}
DEMOS.forEach((demo, i) => {
  for (const [group, text] of [["#chips", demo.chip], ["#tasks", demo.ask]]) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => play(i));
    $(group).append(b);
  }
});
// It begins when it is in sight.
const start = new IntersectionObserver(
  ([e]) => {
    if (!e.isIntersecting) return;
    start.disconnect();
    if (!round) play(0);
  },
  { threshold: 0.35 },
);
start.observe($(".app"));
