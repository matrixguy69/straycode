// The quiz. The questions are in knobs.js, the drawing tools are in tools.js.
// With every right answer the cat hops to the next stone. At the end there is a fish.

const FISH = ["....ff......", "..ffffff...f", ".ffffffff.ff", "fkffffffffff", "ffffffffffff", ".ffffffff.ff", "..ssssff...f", "....ss......"];
const STONE = 34; // from one stone to the next

let notes = load("quiz-notes", ""); // pasted on the page
let round = [];
let at = 0;
let many = 0; // how many different questions there are
let right = 0;
let missed = [];
let from = 0;
let done = 0;
let correct = false;
let playing = false;
let mood = "idle";
let stone = 0; // where the cat sits
let hopAt = -9;
let camera = 0;
let sky;

const shuffle = (list) =>
  list
    .map((item) => [Math.random(), item])
    .sort((a, b) => a[0] - b[0])
    .map(([, item]) => item);

/** Each line is "question = answer". Other lines are left out. */
function read(text) {
  return text.split("\n").flatMap((line) => {
    const cut = line.lastIndexOf("=");
    const [question, answer] = [line.slice(0, cut).trim(), line.slice(cut + 1).trim()];
    return cut > 0 && question && answer ? [{ question, answer }] : [];
  });
}
/** What was pasted on the page, or else what the knob says. */
function questions() {
  const mine = read(notes);
  if (mine.length) return mine;
  return knob("cards", [])
    .map(([question = "", answer = "", wrong = ""]) => ({
      question: question.trim(),
      answer: answer.trim(),
      wrong: wrong.split(",").map((w) => w.trim()).filter(Boolean),
    }))
    .filter((q) => q.question && q.answer);
}
/** Three wrong answers that could be true: a number for a number, a name for a name. */
function wrongOnes({ answer, wrong = [] }) {
  const own = shuffle(wrong.filter((w) => w !== answer));
  if (own.length >= 3) return own.slice(0, 3);
  const number = /^-?\d+$/.test(answer);
  const kind = (a) => `${/\d/.test(a)}${/^\p{Lu}/u.test(a)}`;
  // How different two answers look: another kind counts most, then the length.
  const far = (a) => (kind(a) === kind(answer) ? 0 : 100) + Math.abs(a.length - answer.length);
  const others = shuffle(questions().map((q) => q.answer)).filter((a) => a !== answer);
  const near = number ? shuffle([-10, -2, -1, 1, 2, 10]).map((n) => String(Number(answer) + n)) : [];
  return [...new Set([...own, ...near, ...others.sort((a, b) => far(a) - far(b))])].slice(0, 3);
}
/** Capitals, dots and accents don't count when you type. */
const plain = (text) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "");

/* ---------- Rules ---------- */

function start() {
  if (!$("#notes").hidden) {
    // Only what you really changed takes the place of the questions in knobs.js.
    if (notes || $("#notes").value !== asText()) notes = $("#notes").value;
    save("quiz-notes", notes);
    if (notes.trim() && !read(notes).length) {
      $("#message").textContent = "One line for each question: the question, then = and the answer.";
      return;
    }
  }
  round = shuffle(questions());
  if (!round.length) {
    $("#message").textContent = "There are no questions yet. Paste some here first.";
    paste();
    return;
  }
  [at, right, many, stone, missed, playing] = [0, 0, round.length, 0, [], true];
  hideCard();
  $("#notes").hidden = true;
  $("#ask").hidden = false;
  tell("playing", 0, "%");
  ask();
  sound([392, 523]);
}

function element(name, text, does) {
  const made = document.createElement(name);
  made.textContent = text;
  if (does) made.addEventListener("click", does);
  return made;
}

function ask() {
  const { question, answer } = round[at];
  [from, done, mood] = [now, 0, "idle"];
  $("#count").textContent = at < many ? `Question ${at + 1} of ${many}` : "Once more";
  $("#score").textContent = right;
  $("#question").textContent = question;
  const others = wrongOnes(round[at]);
  const way = others.length || knob("way") !== "choose" ? knob("way", "choose") : "flip";
  const answers = $("#answers");
  answers.className = way === "choose" ? "" : "one";
  if (way === "type") {
    const form = document.createElement("form");
    const field = document.createElement("input");
    field.setAttribute("aria-label", "Your answer");
    field.placeholder = "Your answer";
    field.autocomplete = "off";
    form.append(field, element("button", "Check"));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (field.value.trim()) answered(plain(field.value) === plain(answer));
    });
    answers.replaceChildren(form);
    field.focus({ preventScroll: true });
  } else if (way === "flip") {
    answers.replaceChildren(
      element("button", "Show the answer", () => {
        $("#question").textContent = answer;
        answers.className = "";
        answers.replaceChildren(
          element("button", "I knew it", () => answered(true)),
          element("button", "Not yet", () => answered(false)),
        );
      }),
    );
  } else {
    answers.replaceChildren(
      ...shuffle([answer, ...others]).map((text) => {
        const button = element("button", text, () => {
          if (!done && text !== answer) button.className = "bad";
          answered(text === answer);
        });
        return button;
      }),
    );
  }
}

/** How much was right at the first try, of all questions. */
const percent = () => Math.round((Math.max(0, Math.min(at + 1, many) - missed.length) / many) * 100);

function answered(good) {
  if (done || !playing) return;
  const { answer } = round[at];
  [done, correct] = [now, good];
  for (const button of $("#answers").querySelectorAll("button")) {
    button.disabled = true;
    if (button.textContent === answer) button.className = "good";
  }
  if (good) {
    right += 1;
    stone += 1;
    [mood, hopAt] = ["happy", now];
    sound([523, 659, 784]);
  } else {
    mood = "sad";
    if (!missed.includes(answer)) missed.push(answer);
    $("#question").textContent = `It is: ${answer}`;
    if (knob("again", true)) round.push(round[at]);
    shake(0.2);
    sound([220, 175], 0.13);
  }
  $("#score").textContent = right;
  tell("playing", percent(), "%");
}

function next() {
  at += 1;
  if (at < round.length) return ask();
  playing = false;
  tell("over", percent(), "%");
  $("#ask").hidden = true;
  $("#count").textContent = knob("title", "School quiz");
  mood = "happy";
  burst(W / 2, H / 3, "#ffc774", 50, 40);
  sound([523, 659, 784, 1047]);
  const first = many - missed.length;
  showCard(`${first} of ${many}`, missed.length ? `At the first try. Have another look at: ${missed.slice(0, 4).join(", ")}.` : "All at the first try. The fish is yours.", "Once more");
}

const asText = () => questions().map((q) => `${q.question} = ${q.answer}`).join("\n");
function paste() {
  $("#notes").hidden = false;
  $("#notes").value = notes || asText();
  $("#message").textContent = "One line for each question: the question, then = and the answer.";
  $("#paste").hidden = true;
  $("#notes").focus({ preventScroll: true });
}

/* ---------- Drawing ---------- */

const bottom = () => H - (cardOpen() ? inPixels($("#card").offsetHeight + 34) : inPixels($("#ask").offsetHeight + 5));

function drawSky() {
  const ink = knob("colour", "#4a8f8c");
  sky = sheet(W * 2, H, (to) => {
    for (let y = 0; y < H; y++) {
      box(0, y, W * 2, 1, mix("#0b0b18", mix(ink, "#12101f", 0.5), Math.round((y / H) * 9) / 9), to);
    }
    for (let i = 0; i < (W * H) / 130; i++) box(random(0, W * 2), random(0, H), 1, 1, pick(["#efeae2", "#8f8bb8", mix(ink, "#ffffff", 0.4)]), to);
  });
}

function drawHills(y, tall, ink, speed) {
  for (let x = 0; x < W; x++) {
    const a = x + camera * speed;
    const h = tall * (0.62 + 0.24 * Math.sin(a / 23) + 0.14 * Math.sin(a / 9.1 + 2));
    box(x, y - h, 1, h + 2, ink);
  }
}

function frame(step) {
  if (playing && done && now - done > (correct ? 0.85 : 2.4)) next();
  const time = knob("time", 0);
  if (playing) {
    const left = time ? clamp(1 - (now - from) / time, 0, 1) : 1;
    if (!done) $("#time i").style.width = `${left * 100}%`;
    $("#time").hidden = !time;
    $("#time").className = left < 0.3 ? "late" : "";
    if (left === 0 && !done) answered(false);
  }
  const ink = knob("colour", "#4a8f8c");
  const low = bottom();
  const water = low - 10;
  // The way there: one stone for each question, then the fish.
  const all = playing ? Math.max(many, 1) : Math.max(questions().length, 1);
  const hop = clamp((now - hopAt) / 0.4, 0, 1);
  const place = stone - (1 - hop);
  const catAt = (hop < 1 ? place : stone) * STONE;
  camera += (catAt - W * 0.36 - camera) * Math.min(1, step * 5);
  ctx.drawImage(sky, -Math.round(clamp(camera * 0.06 + 12, 0, W)), 0);
  oval(W * 0.8, inPixels(48) + (low - inPixels(48)) * 0.3, Math.round(low * 0.09) + 2, Math.round(low * 0.09) + 2, "#efe6cb");
  drawHills(water, (low - inPixels(48)) * 0.5, mix(ink, "#0d0d1c", 0.72), 0.15);
  drawHills(water, (low - inPixels(48)) * 0.3, mix(ink, "#0d0d1c", 0.55), 0.35);
  box(0, water, W, H, mix(ink, "#10131f", 0.35));
  for (let i = 0; i < 26; i++) {
    const x = (((i * 37 - camera + Math.sin(now + i) * 2) % (W + 20)) + W + 20) % (W + 20);
    box(x - 10, water + 1 + ((i * i * 7) % 13), 5 + (i % 4), 1, mix(ink, "#ffffff", 0.28));
  }
  for (let i = 0; i <= all; i++) {
    const x = Math.round(i * STONE - camera);
    if (x < -40 || x > W + 40) continue;
    const sink = i === stone && hop >= 1 && !calm ? Math.round(Math.sin(now * 2) * 0.6) : 0;
    box(x - 12, water - 2 + sink, 24, 6, i <= stone ? "#8f8aa0" : "#6b6880");
    box(x - 10, water - 3 + sink, 20, 1, i <= stone ? "#b7b2c6" : "#8a869e");
    box(x - 12, water + 3 + sink, 24, 1, "#4b485c");
    if (i === all && stone < all) art(FISH, x - 6, water - 14 - Math.round(calm ? 0 : Math.sin(now * 3) * 2), { f: "#79aef5", k: "#1c1420", s: "#c9e0ff" });
    else if (i > stone) write(String(i), x, water - 16, "#efeae2");
  }
  const jump = hop < 1 ? Math.sin(hop * Math.PI) * 18 : 0;
  if (hop >= 1 && hopAt > 0 && now - hopAt < 0.4 + step * 1.5) burst(W * 0.36, water, "#c9f0ee", 12, 25);
  drawCat(catAt - camera - 9, water - 19 - jump, mood, knob("coat", "ginger"));
}

/* ---------- Keys and knobs ---------- */

addEventListener("keydown", (event) => {
  if (event.target.matches("input, textarea")) return;
  if (event.key === "Enter" || event.key === " ") {
    if (!cardReady() || event.target.id === "paste") return;
    event.preventDefault();
    return start();
  }
  const button = $("#answers").querySelectorAll("button")[Number(event.key) - 1];
  if (playing && button && !done) button.click();
});
$("#play").addEventListener("click", start);
$("#paste").addEventListener("click", paste);

const hello = () => {
  const n = questions().length;
  $("#count").textContent = knob("title", "School quiz");
  showCard(knob("title", "School quiz") || "Quiz", `${n} ${n === 1 ? "question" : "questions"}. Every right answer brings the cat closer to the fish.`, "Start");
};

addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "colour") drawSky();
  if (id === "coat") burst(W * 0.36, bottom() - 20, "#ffc774", 14);
  if (id === "sound") sound([523, 659, 784]);
  if (id === "cards") {
    // What was changed last counts, so the pasted ones go.
    notes = "";
    save("quiz-notes", "");
    if (playing) {
      const now_ = round[at];
      const fresh = questions().filter((q) => !round.slice(0, at + 1).some((r) => r.question === q.question));
      round = [...round.slice(0, at), now_, ...shuffle(fresh)];
      many = round.length;
      $("#count").textContent = `Question ${at + 1} of ${many}`;
    }
  }
  if (id === "way" && playing && !done) ask();
  if (id === "time") from = now;
  if ((id === "title" || id === "cards") && cardOpen()) hello();
});

fitScreen(() => [120, 96], drawSky);
hello();
run(frame);
