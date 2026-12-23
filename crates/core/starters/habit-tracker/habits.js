// Your habits. They stay in this browser. The drawing tools are in tools.js.

const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const FISH = ["..ff...f", ".ffff.ff", "fkffffff", "ffffffff", ".fsss.ff", "..ss...f"];
const ROCKET = both(["...r", "..rr", "..ww", ".www", ".wbb", ".wbb", ".www", ".www", "rwww", "rrww", "r.oo"]);

/** A day as text, like "2026-01-05". */
const text = (day) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
const daysAgo = (n) => {
  const day = new Date();
  day.setDate(day.getDate() - n);
  return day;
};
/** The seven days of this week, Monday first. */
function week() {
  const since = (new Date().getDay() + 6) % 7;
  return NAMES.map((_, i) => daysAgo(since - i));
}

let habits = load("habits", null) ?? ["Drink water", "Go outside", "Read ten pages"].map((name) => ({ name, days: [] }));
let share = 0; // how much of the week is done
let grown = 0; // what the picture shows: it follows slowly
let jumpAt = -9;
let sky;

const goal = () => knob("goal", 5);
/** How much of this week is done, from 0 to 1. More than the goal doesn't count twice. */
function part() {
  const days = week().map(text);
  const done = habits.map((h) => Math.min(goal(), days.filter((day) => h.days.includes(day)).length));
  return done.reduce((sum, n) => sum + n, 0) / Math.max(1, habits.length * goal());
}
/** Days in a row until today. Today itself may still be open. */
function streak(habit) {
  const today = habit.days.includes(text(new Date())) ? 1 : 0;
  let n = 0;
  while (habit.days.includes(text(daysAgo(n + 1)))) n++;
  return n + today;
}

function keep() {
  save("habits", habits);
  show();
}

function show() {
  const days = week();
  share = part();
  document.documentElement.style.setProperty("--colour", knob("colour", "#ffc774"));
  $("#title").textContent = knob("title", "My week").trim() || "My week";
  const full = habits.length > 0 && part() >= 1;
  $("#sum").textContent = full ? "All done. Wow!" : `${Math.round(part() * 100)}% of your goal`;
  $("#habits").replaceChildren(
    ...habits.map((habit) => {
      const [item, line, name, more, remove, row] = ["li", "div", "b", "span", "button", "div"].map((n) => document.createElement(n));
      line.className = "line";
      row.className = "days";
      name.textContent = habit.name;
      const count = days.filter((day) => habit.days.includes(text(day))).length;
      const inRow = streak(habit);
      more.textContent = `${count >= goal() ? "Goal reached" : `${count} of ${goal()}`}${inRow > 1 ? ` · ${inRow} days in a row` : ""}`;
      remove.className = "remove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${habit.name}`);
      remove.addEventListener("click", () => {
        habits = habits.filter((h) => h !== habit);
        keep();
      });
      line.append(name, more, remove);
      row.append(...days.map((day) => dayButton(habit, day)));
      item.append(line, row);
      return item;
    }),
  );
}

function dayButton(habit, day) {
  const button = document.createElement("button");
  const [key, today] = [text(day), text(new Date())];
  const on = habit.days.includes(key);
  button.textContent = NAMES[day.getDay()];
  button.setAttribute("aria-pressed", on);
  button.setAttribute("aria-label", `${habit.name}, ${NAMES[day.getDay()]}`);
  button.className = key === today ? "today" : "";
  button.disabled = key > today; // that day has not come yet
  button.addEventListener("click", () => {
    const place = [...$("#habits").querySelectorAll(".days button")].indexOf(button);
    habit.days = on ? habit.days.filter((d) => d !== key) : [...habit.days, key];
    keep();
    // The buttons were made again: the keyboard stays where it was.
    $("#habits").querySelectorAll(".days button")[place]?.focus({ preventScroll: true });
    if (on) return;
    jumpAt = now;
    sound(part() >= 1 ? [523, 659, 784, 1047] : [523, 784]);
    if (knob("party", true)) burst(W / 2, H * 0.55, knob("colour", "#ffc774"), part() >= 1 ? 60 : 14, 26);
  });
  return button;
}

$("#add").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("#name").value.trim();
  if (!name) return;
  habits.push({ name, days: [] });
  $("#name").value = "";
  keep();
});

/* ---------- The picture at the top ---------- */

function fit() {
  const sharp = window.devicePixelRatio || 1;
  const [wide, high] = [$("#scene").clientWidth * sharp, $("#scene").clientHeight * sharp];
  unit = Math.max(1, Math.floor(high / 52));
  [W, H] = [Math.ceil(wide / unit), Math.ceil(high / unit)];
  [canvas.width, canvas.height] = [W, H];
  canvas.style.width = `${(W * unit) / sharp}px`;
  canvas.style.height = `${(H * unit) / sharp}px`;
  sky = sheet(W, H, (to) => {
    ["#0b0b18", "#14142d", "#1e1b3e", "#2b2350"].forEach((c, i) => box(0, (H * i) / 4, W, H, c, to));
    for (let i = 0; i < W / 2.5; i++) box(random(0, W), random(0, H * 0.75), 1, 1, pick(["#efeae2", "#8f8bb8"]), to);
    for (let x = 0; x < W; x++) box(x, H - 7 - Math.sin(x / 15) * 2 - Math.sin(x / 5.3), 1, 12, "#1b3327", to);
  });
}

function drawPlant(x) {
  const ground = H - 6;
  const tall = Math.round(5 + grown * (H - 27));
  const sway = (i) => Math.round(calm ? 0 : Math.sin(now * 1.3 + i / 9) * (i / 22));
  for (let i = 0; i < tall; i++) box(x + sway(i), ground - 8 - i, 2, 1, "#3f8f55");
  for (let i = 5, n = 0; i < tall - 2; i += 5, n++) {
    const side = n % 2 ? 1 : -1;
    const at = x + sway(i) + (side > 0 ? 2 : -5);
    box(at, ground - 9 - i, 5, 2, "#63c176");
    box(at + (side > 0 ? 2 : 0), ground - 10 - i, 3, 1, "#8fe0a0");
  }
  const [hx, hy] = [x + sway(tall), ground - 9 - tall];
  if (grown > 0.12) {
    // The flower opens in steps.
    const size = grown >= 0.99 ? 4 : grown > 0.5 ? 3 : 2;
    for (const [a, b] of [[-size, 0], [size, 0], [0, -size], [0, size]]) oval(hx + 1 + a, hy + b, size - 1, size - 1, knob("colour", "#ffc774"));
    oval(hx + 1, hy, size - 1, size - 1, "#8a4f1c");
  }
  box(x - 5, ground - 8, 12, 2, "#e08d55");
  box(x - 4, ground - 6, 10, 7, "#c9713f");
}
function drawStairs() {
  const steps = 8;
  const wide = clamp(Math.floor((W - 34) / steps), 3, 13);
  const from = Math.round(W / 2 - (steps * wide) / 2 - 8);
  const high = (H - 42) / steps;
  for (let i = 0; i <= steps; i++) {
    const y = Math.round(H - 7 - i * high);
    box(from + i * wide, y, i === steps ? 26 : wide, H, i / steps <= grown + 0.01 ? "#6a5b8f" : "#3a3458");
    box(from + i * wide, y, i === steps ? 26 : wide, 1, i / steps <= grown + 0.01 ? knob("colour", "#ffc774") : "#5a5180");
  }
  const at = grown * steps;
  const hop = Math.sin((at % 1) * 3.14) * 5 + (now - jumpAt < 0.35 ? Math.sin(((now - jumpAt) / 0.35) * 3.14) * 5 : 0);
  if (grown < 0.99) art(FISH, from + steps * wide + 9, H - 15 - steps * high, { f: "#79aef5", k: "#0b0b18", s: "#c9e0ff" });
  drawCat(from + at * wide - 4, H - 24 - Math.floor(at + 0.02) * high - hop, now - jumpAt < 1.5 || grown >= 0.99 ? "happy" : "idle");
}
function drawRocket(x) {
  oval(x + W * 0.16, 9, 6, 6, "#efe6cb");
  oval(x + W * 0.16 - 2, 8, 1, 1, "#d8cda8");
  const y = H - 18 - grown * (H - 24) + (calm ? 0 : Math.sin(now * 3) * grown * 1.5);
  if (grown > 0.02) for (let i = 0; i < 4; i++) box(x + random(1, 5), y + 11 + i * 2, 2, 2, pick(["#ffc774", "#f0817c", "#ffffff"]));
  art(ROCKET, x, y, { r: knob("colour", "#ffc774"), w: "#efeae2", b: "#79aef5", o: "#8d849b" });
}

run((step) => {
  grown += (Math.min(1, share) - grown) * Math.min(1, step * 4);
  if (Math.abs(share - grown) < 0.004) grown = share;
  ctx.drawImage(sky, 0, 0);
  const kind = knob("helper", "plant");
  if (kind === "cat") drawStairs();
  else if (kind === "rocket") drawRocket(Math.round(W / 2 - 4));
  else drawPlant(Math.round(W / 2));
});

addEventListener("knob", (event) => {
  show();
  if (event.detail?.id === "helper") {
    grown = 0;
    burst(W / 2, H / 2, knob("colour", "#ffc774"), 18, 20);
  }
  if (event.detail?.id === "party" && knob("party", true)) burst(W / 2, H / 2, knob("colour", "#ffc774"), 40, 30);
  if (event.detail?.id === "sound") sound([523, 784]);
});
addEventListener("resize", fit);
fit();
show();
