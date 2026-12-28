// What do you need in the last test? The maths is here, the drawing tools are in tools.js.
//
//   grade = (1 - f) * average so far  +  f * last test          f: how much the last test counts
//   so:   last test = (wanted - (1 - f) * average so far) / f

/* Each way of grading. `best` and `worst` are the ends; in "low" the small number is the good one.
   `goals`: top, one below, two below, pass. `slack`: how far below a grade still rounds to it. */
const SCALES = {
  letters: { worst: 0, best: 100, step: 0.1, unit: "%", slack: 0.5, goals: [["A", 90], ["B", 80], ["C", 70], ["D", 60]] },
  percent: { worst: 0, best: 100, step: 0.1, unit: "%", slack: 0.5, goals: [["90%", 90], ["75%", 75], ["60%", 60], ["50%", 50]] },
  low: { worst: 6, best: 1, step: 0.1, unit: "", slack: 0.49, goals: [["1", 1], ["2", 2], ["3", 3], ["4", 4]] },
  high: { worst: 1, best: 6, step: 0.1, unit: "", slack: 0.25, goals: [["6", 6], ["5.5", 5.5], ["5", 5], ["4", 4]] },
  points: { worst: 0, best: 15, step: 1, unit: " points", slack: 0.5, goals: [["13 points", 13], ["10 points", 10], ["7 points", 7], ["5 points", 5]] },
};
const AIMS = ["top", "second", "third", "pass"];
/* The example marks, one set for each way of grading. */
const EXAMPLES = {
  letters: ["78", "85", "92"],
  percent: ["78", "85", "92"],
  low: ["3", "2", "2"],
  high: ["4.5", "5", "5.5"],
  points: ["9", "11", "13"],
};

const scale = () => SCALES[knob("scale", "letters")] ?? SCALES.letters;
/** "4,5" and "4.5" are the same number. Anything else is NaN. */
const number = (text) => (String(text).trim() ? Number(String(text).trim().replace(",", ".")) : Number.NaN);
/** 1 when more is better, -1 when less is better. */
const way = () => Math.sign(scale().best - scale().worst);
const inside = (n) => n >= Math.min(scale().worst, scale().best) && n <= Math.max(scale().worst, scale().best);

/* ---------- What was typed on the page. It stays until the same thing is changed beside it. ---------- */

const beside = (id) => JSON.stringify(knob(id));
function mine(id) {
  const kept = load(`grades-${id}`, null);
  return kept && kept.beside === beside(id) ? kept.value : undefined;
}
const keep = (id, value) => save(`grades-${id}`, { beside: beside(id), value });

/** The rows of the table: [what, weight, mark]. */
function startRows() {
  const rows = mine("marks") ?? knob("marks", []);
  // The untouched example fits itself to the way of grading.
  const example = !mine("marks") && rows.map((r) => r.join()).join() === "Test 1,2,78,Test 2,2,85,Homework,1,92";
  const marks = EXAMPLES[knob("scale", "letters")];
  return rows.map(([what = "", weight = "", mark = ""], i) => [what, weight, example ? marks[i] : mark]);
}
let rows = startRows();
let lastWeight = number(mine("last") ?? knob("last", 30));
let aim = mine("aim") ?? AIMS.indexOf(knob("aim", "second"));
let own = mine("own") ?? ""; // an exact goal typed by hand

/* ---------- The maths ---------- */

/** The average of the marks so far, or null when there are none. */
function average() {
  let sum = 0;
  let weights = 0;
  for (const [, weight, mark] of rows) {
    const w = weight.trim() ? number(weight) : 1;
    const m = number(mark);
    if (w > 0 && inside(m)) {
      sum += w * m;
      weights += w;
    }
  }
  return weights ? sum / weights : null;
}
/** How much the last test counts, from 0 to 1. With no marks yet it is everything. */
const share = () => (average() === null ? 1 : clamp(lastWeight || 0, 1, 100) / 100);
/** The grade at the end, if the last test gets `mark`. */
const end = (mark) => (1 - share()) * (average() ?? 0) + share() * mark;
/** The lowest average that still counts as this grade. */
const limit = (grade) => grade - way() * (knob("round", true) ? scale().slack : 0);
/** Is `value` at least as good as `target`? The tiny extra is for rounding errors of the computer. */
const reaches = (value, target) => (value - target) * way() >= -1e-9;

/** What the last test must be for this grade: safe, impossible or a number. */
function need(grade) {
  const { worst, best, step } = scale();
  const target = limit(grade);
  if (reaches(end(worst), target)) return { safe: true };
  if (!reaches(end(best), target)) return { never: true };
  const exact = (target - (1 - share()) * (average() ?? 0)) / share();
  // Rounded to the safe side: up when more is better, down when less is better.
  const steps = way() > 0 ? Math.ceil(exact / step - 1e-7) : Math.floor(exact / step + 1e-7);
  return { mark: Math.round(steps * step * 100) / 100 };
}

/** The best of the four grades that `value` reaches, or a word for none. */
function gradeOf(value) {
  const found = scale().goals.find(([, grade]) => reaches(value, limit(grade)));
  return found ? found[0] : "not passed";
}
/** A number with at most two places, cut off towards the bad side so it never promises too much. */
function show(value) {
  const cut = way() > 0 ? Math.floor(value * 100 + 1e-7) : Math.ceil(value * 100 - 1e-7);
  return String(cut / 100);
}
const marked = (value) => `${show(value)}${scale().unit}`;

/** The goal in use: the typed one, or one of the four. */
function goal() {
  const typed = number(own);
  if (inside(typed)) return { name: `${typed}${scale().unit} overall`, grade: typed };
  const [name, grade] = scale().goals[clamp(aim, 0, 3)];
  return { name, grade };
}
const article = (name) => (/^(A|8|11|18)(\b|\.)/.test(name) ? "an" : "a");

/* ---------- The page ---------- */

function answer() {
  const { name, grade } = goal();
  const got = need(grade);
  const { worst, best } = scale();
  const better = way() > 0 ? "or more" : "or better";
  let big = `${got.mark}${scale().unit}`;
  let words = `${better} in the last test gets you ${article(name)} ${name}.`;
  if (got.safe) {
    big = "Safe";
    words = `You have ${article(name)} ${name} even with ${marked(worst)} in the last test.`;
  } else if (got.never) {
    big = "Not possible";
    words = `Even ${marked(best)} in the last test ends at ${marked(end(best))} (${gradeOf(end(best))}), not enough for ${article(name)} ${name}.`;
  }
  $("#big").textContent = big;
  $("#words").textContent = words;
  $("#answer").className = got.safe ? "safe" : got.never ? "never" : "";

  const now_ = average();
  $("#so-far").textContent = now_ === null ? "No marks yet: the last test is everything." : `So far: ${marked(now_)} (${gradeOf(now_)})`;

  // The four grades, each with what it takes.
  [...$("#goals").children].forEach((button, i) => {
    const [label, value] = scale().goals[i];
    const takes = need(value);
    button.children[0].textContent = label;
    button.children[1].textContent = takes.safe ? "already safe" : takes.never ? "not possible" : `${takes.mark}${scale().unit}`;
    button.setAttribute("aria-pressed", i === aim && !inside(number(own)));
  });
  whatIf();
}

function whatIf() {
  const mark = number($("#guess").value);
  $("#guess-mark").textContent = marked(mark);
  $("#guess-result").textContent = `You end at ${marked(end(mark))} (${gradeOf(end(mark))}).`;
}

function input(value, label, changed, numbers = true) {
  const made = document.createElement("input");
  made.value = value;
  made.setAttribute("aria-label", label);
  if (numbers) made.inputMode = "decimal";
  made.maxLength = numbers ? 6 : 30;
  made.addEventListener("input", () => changed(made.value));
  return made;
}
/** A mark that does not exist on this scale gets a red edge and is not counted. */
function check(field) {
  const wrong = field.value.trim() !== "" && !inside(number(field.value));
  field.classList.toggle("wrong", wrong);
  field.title = wrong ? `A mark from ${scale().worst} to ${scale().best}` : "";
}

function table() {
  $("#marks").replaceChildren(
    ...rows.map((row, i) => {
      const item = document.createElement("li");
      item.className = "row";
      const change = (column) => (value) => {
        row[column] = value;
        keep("marks", rows);
        check(item.children[2]);
        answer();
      };
      const remove = document.createElement("button");
      remove.textContent = "×";
      remove.className = "remove";
      remove.setAttribute("aria-label", `Remove ${row[0] || "this mark"}`);
      remove.addEventListener("click", () => {
        rows.splice(i, 1);
        keep("marks", rows);
        table();
        answer();
      });
      item.append(input(row[0], "What", change(0), false), input(row[1], "Weight", change(1)), input(row[2], "Mark", change(2)), remove);
      check(item.children[2]);
      return item;
    }),
  );
}

/** Everything that depends on the knobs. */
function setUp() {
  const { worst, best, step } = scale();
  document.documentElement.style.setProperty("--colour", knob("colour", "#ffc774"));
  $("#title").textContent = knob("title", "").trim() || "Grade calculator";
  $("#last").value = lastWeight;
  $("#own").value = own;
  const guess = $("#guess");
  [guess.min, guess.max, guess.step] = [Math.min(worst, best), Math.max(worst, best), step];
  // Low is bad on most scales; where 1 is best the slider is turned round, so right is always good.
  guess.style.direction = way() > 0 ? "ltr" : "rtl";
  guess.value = Math.round((worst + (best - worst) * 0.7) / step) * step;
  table();
  answer();
}

$("#goals").append(
  ...AIMS.map((_, i) => {
    const button = document.createElement("button");
    button.append(document.createElement("b"), document.createElement("span"));
    button.addEventListener("click", () => {
      [aim, own] = [i, ""];
      keep("aim", aim);
      keep("own", "");
      $("#own").value = "";
      answer();
      burst(W * 0.5, H * 0.5, knob("colour", "#ffc774"), 14, 20);
    });
    return button;
  }),
);
$("#add").addEventListener("click", () => {
  rows.push(["", "1", ""]);
  keep("marks", rows);
  table();
  answer();
  $("#marks").lastElementChild.querySelector("input").focus();
});
$("#last").addEventListener("input", () => {
  const value = number($("#last").value);
  if (!(value > 0 && value <= 100)) return;
  lastWeight = value;
  keep("last", value);
  answer();
});
$("#own").addEventListener("input", () => {
  own = $("#own").value;
  keep("own", own);
  check($("#own"));
  answer();
});
$("#guess").addEventListener("input", whatIf);

/* ---------- The picture at the top: from the worst mark (left) to the best (right) ---------- */

let sky;
let seat = 0.5; // where the cat sits, from 0 to 1. It walks there.

function fit() {
  const sharp = window.devicePixelRatio || 1;
  const [wide, high] = [$("#scene").clientWidth * sharp, $("#scene").clientHeight * sharp];
  unit = Math.max(1, Math.floor(high / 54));
  [W, H] = [Math.ceil(wide / unit), Math.ceil(high / unit)];
  [canvas.width, canvas.height] = [W, H];
  canvas.style.width = `${(W * unit) / sharp}px`;
  canvas.style.height = `${(H * unit) / sharp}px`;
  sky = sheet(W, H, (to) => {
    ["#0b0b18", "#14142d", "#1e1b3e"].forEach((c, i) => box(0, (H * i) / 3, W, H, c, to));
    for (let i = 0; i < W / 3; i++) box(random(0, W), random(0, H * 0.6), 1, 1, pick(["#efeae2", "#8f8bb8"]), to);
  });
}

run((step) => {
  const { worst, best } = scale();
  const got = need(goal().grade);
  const colour = knob("colour", "#ffc774");
  const [left, right] = [16, W - 16];
  const along = (mark) => left + ((mark - worst) / (best - worst)) * (right - left);
  const target = got.safe ? 0 : got.never ? 1 : (got.mark - worst) / (best - worst);
  seat += (target - seat) * Math.min(1, step * 5);
  const x = left + seat * (right - left);
  const ground = H - 14;

  ctx.drawImage(sky, 0, 0);
  box(left, ground, right - left, 6, "#3a3458");
  // Lit: every mark in the last test that is enough.
  if (!got.never) box(x, ground, right - x, 6, colour);
  if (!got.never) box(x, ground, right - x, 1, mix(colour, "#ffffff", 0.5));
  for (let i = 0; i <= 10; i++) box(left + ((right - left) * i) / 10, ground + 6, 1, 2, "#6a5b8f");
  write(String(worst), left, ground + 5, "#b5b0c0", 8);
  write(String(best), right, ground + 5, "#b5b0c0", 8);
  const now_ = average();
  if (now_ !== null) {
    const at = along(now_);
    box(at, ground - 10, 1, 10, "#efeae2");
    box(at + 1, ground - 10, 5, 3, "#79aef5");
  }
  const mood = got.safe ? "sleep" : got.never ? "sad" : "idle";
  drawCat(clamp(x - 9, 0, W - 23), ground - 17, mood, knob("coat", "ginger"));
  const says = got.safe ? "safe" : got.never ? "no way" : `need ${got.mark}`;
  write(says, clamp(x + 2, 24, W - 24), ground - 32, got.never ? "#f0817c" : got.safe ? "#63c176" : colour, 9);
});

addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "marks" || id === "scale") rows = startRows();
  if (id === "scale") [own, aim] = ["", AIMS.indexOf(knob("aim", "second"))];
  if (id === "last") lastWeight = knob("last", 30);
  if (id === "aim") [aim, own] = [AIMS.indexOf(knob("aim", "second")), ""];
  setUp();
  if (id === "coat" || id === "colour") burst(W / 2, H / 2, knob("colour", "#ffc774"), 16, 20);
});
addEventListener("resize", fit);
fit();
setUp();
