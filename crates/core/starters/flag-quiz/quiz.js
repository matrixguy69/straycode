// The quiz. What the knobs change is in knobs.js, the flags are in flags.js.

let round = []; // the questions of this round
let at = 0;
let right = 0;
let row = 0; // how many right answers one after the other
let missed = [];
let from = 0; // when this question was asked
let done = 0; // when it was answered
let correct = false;
let playing = false;
let mood = "idle";
let demo = FLAGS[0]; // behind the card
let sky;

const shuffle = (list) => {
  const mixed = [...list];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
};
const now_ = () => round[at];
/** Your own questions, without the empty lines. */
const own = () =>
  knob("own", [])
    .map(([question = "", answer = ""]) => ({ question: question.trim(), answer: answer.trim() }))
    .filter((q) => q.question && q.answer);

/* ---------- Rules ---------- */

function start() {
  const mine = shuffle(own());
  const many = Math.max(mine.length ? 1 : 3, knob("count", 10));
  const flags = shuffle(FLAGS).slice(0, Math.max(0, many - mine.length));
  round = shuffle([...mine.slice(0, many), ...flags.map((flag) => ({ flag, answer: flag.name }))]);
  [at, right, row, missed, playing] = [0, 0, 0, [], true];
  hideCard();
  $("#ask").hidden = false;
  tell("playing", 0, "%");
  ask();
  sound([392, 523]);
}

function ask() {
  const { flag, question, answer } = now_();
  const byName = knob("way", "name") === "flag";
  [from, done, mood] = [now, 0, "idle"];
  $("#count").textContent = `Question ${at + 1} of ${round.length}`;
  $("#score").textContent = right;
  $("#question").textContent = question ?? (byName ? `Find the flag: ${answer}` : "Whose flag is this?");
  // The wrong answers: of flags that look alike, or of any others.
  const level = knob("level", "normal");
  let others;
  if (flag) {
    const rest = shuffle(FLAGS.filter((f) => f !== flag));
    if (level === "hard") rest.sort((a, b) => (b.like === flag.like) - (a.like === flag.like));
    others = rest.map((f) => f.name);
  } else {
    const mine = own().map((q) => q.answer).filter((a) => a.toLowerCase() !== answer.toLowerCase());
    others = [...new Set([...shuffle(mine), ...shuffle(FLAGS.map((f) => f.name))])].filter((a) => a !== answer);
  }
  const all = shuffle([answer, ...others.slice(0, level === "easy" ? 1 : 3)]);
  $("#answers").replaceChildren(
    ...all.map((text) => {
      const button = document.createElement("button");
      const picture = byName && flag && FLAGS.find((f) => f.name === text)?.picture;
      if (picture) {
        button.setAttribute("aria-label", "A flag");
        button.append(sheet(60, 40, (to) => to.drawImage(picture, 0, 0)));
      } else button.textContent = text;
      button.dataset.answer = text;
      button.addEventListener("click", () => choose(text));
      return button;
    }),
  );
}

/** How much of the round is right. Rounds of any length can be compared that way. */
const percent = () => Math.round((right / round.length) * 100);

function choose(text) {
  if (done || !playing) return;
  done = now;
  const { answer } = now_();
  correct = text === answer;
  for (const button of $("#answers").children) {
    button.disabled = true;
    if (button.dataset.answer === answer) button.className = "good";
    else if (button.dataset.answer === text) button.className = "bad";
  }
  if (correct) {
    right += 1;
    row += 1;
    mood = "happy";
    burst(W / 2, middle(), "#ffe6a0", 26, 20);
    burst(W / 2, middle(), "#63c176", 14, 20);
    if (row > 2) rise(`${row} in a row!`, Math.max(38, W * 0.2), floor_() - 38);
    sound([523, 659, 784].map((n) => n * (1 + Math.min(row, 8) * 0.03)));
  } else {
    row = 0;
    mood = "sad";
    missed.push(answer);
    shake(0.25);
    $("#question").textContent = `${text ? "Not quite" : "Time is up"}: it is ${answer}.`;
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
  $("#count").textContent = "Flags";
  const all = right === round.length;
  mood = right * 2 >= round.length ? "happy" : "idle";
  if (all) burst(W / 2, H / 3, "#ffc774", 60, 40);
  const again = [...new Set(missed)];
  const look = again.length > 5 ? `${again.slice(0, 5).join(", ")} and more` : again.join(", ");
  showCard(`${right} of ${round.length}`, all ? "Every single one. The cat is proud of you." : `Have another look at ${look}.`, "Again");
  if (all) sound([523, 659, 784, 1047, 1319]);
}

/* ---------- Drawing ---------- */

const bar = () => inPixels(48);
/** What of the picture is free: between the bar at the top and the answers below. */
const floor_ = () => H - (cardOpen() ? inPixels($("#card").offsetHeight + 44) : inPixels($("#ask").offsetHeight + 5));
const middle = () => Math.round(bar() + (floor_() - bar()) / 2);

function drawSky() {
  const ink = knob("sky", "#3c6fb5");
  sky = sheet(W, H, (to) => {
    for (let y = 0; y < H; y++) box(0, y, W, 1, mix("#0b0b18", mix(ink, "#0b0b18", 0.45), Math.round((y / H) * 8) / 8), to);
    for (let i = 0; i < (W * H) / 220; i++) box(random(0, W), random(0, H), 1, 1, pick(["#efeae2", "#8f8bb8", mix(ink, "#ffffff", 0.4)]), to);
  });
}

function cloud(x, y, w) {
  const ink = mix(knob("sky", "#3c6fb5"), "#14142a", 0.45);
  box(x, y, w, 4, ink);
  box(x + w * 0.2, y - 3, w * 0.5, 3, ink);
  box(x + w * 0.35, y - 5, w * 0.25, 2, ink);
}

/** The flag column by column: each a little higher or lower, that is the wind. */
function drawFlag(picture, x, y, big) {
  const wind = calm ? 0 : knob("wind", 4);
  const wide = Math.round(60 * big);
  for (let i = 0; i < wide; i++) {
    const free = i / wide; // at the pole it can't move
    const wave = Math.sin(i / (9 * big) - now * (1.5 + wind * 0.55));
    const off = Math.round(wave * free * wind * 0.55 * big);
    ctx.drawImage(picture, Math.floor(i / big), 0, 1, 40, x + i, y + off, 1, Math.round(40 * big));
    const shade = wave * free * Math.min(1, wind / 4);
    if (shade > 0.25) box(x + i, y + off, 1, 40 * big, "#00000026");
    else if (shade < -0.25) box(x + i, y + off, 1, 40 * big, "#ffffff22");
  }
}

function frame() {
  if (playing && done && now - done > (correct ? 0.9 : 2.2)) next();
  const time = knob("time", 12);
  if (playing) {
    const left = time && !done ? clamp(1 - (now - from) / time, 0, 1) : 1;
    if (!done) $("#time i").style.width = `${left * 100}%`;
    $("#time").className = left < 0.3 ? "late" : "";
    $("#time").style.visibility = time ? "visible" : "hidden";
    if (left === 0) choose("");
  } else demo = FLAGS[Math.floor(now / 2.5) % FLAGS.length];

  ctx.drawImage(sky, 0, 0);
  for (const [a, b, w, v] of [[10, 0.18, 30, 3], [90, 0.4, 22, 2], [150, 0.62, 36, 4]]) {
    cloud(((a + (calm ? 0 : now * v)) % (W + 60)) - 50, bar() + (H - bar()) * b, w);
  }
  const ground = floor_();
  box(0, ground - 5, W, H - ground + 6, "#1d3a2a");
  box(0, ground - 5, W, 1, "#3f8f55");
  for (let x = 3; x < W; x += 9) box(x, ground - 7, 1, 2, "#3f8f55");
  const coat = knob("coat", "ginger");
  const free = ground - 5 - bar();
  const hidden = playing && (!now_().flag || (knob("way") === "flag" && !done));
  if (hidden) {
    // Nothing to give away: only the cat, thinking.
    drawCat(W / 2 - 10, ground - 21, mood, coat);
    write(done ? (correct ? "!" : "...") : "?", W / 2, ground - 40 - Math.sin(now * 3) * 2, "#ffc774", 16);
    return;
  }
  // As large as fits: in steps of a half, so that the shapes stay clean.
  const big = clamp(Math.floor(Math.min((W - 44) / 60, (free - 12) / 46) * 2) / 2, 0.5, 2);
  const [w, h] = [60 * big, 40 * big];
  const x = Math.round((W - w - 24) / 2 + 24);
  const y = Math.round(bar() + 5 + Math.max(0, (free - h - 16) * 0.4));
  box(x - 4, y - 4, 3, ground - y - 1, "#cfcbd6");
  box(x - 2, y - 4, 1, ground - y - 1, "#8d849b");
  box(x - 5, y - 6, 5, 3, "#ffc774");
  drawFlag((playing ? now_().flag : demo).picture, x - 1, y, big);
  drawCat(x - 29, ground - 21 - (mood === "happy" && !calm ? Math.abs(Math.round(Math.sin(now * 9) * 3)) : 0), mood, coat, 0);
}

/* ---------- Keys and knobs ---------- */

addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    if (!cardReady()) return;
    event.preventDefault();
    return start();
  }
  const button = $("#answers").children[Number(event.key) - 1];
  if (playing && button) button.click();
});
$("#play").addEventListener("click", start);

addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "sky") drawSky();
  if (id === "coat") burst(W / 2, middle(), "#ffc774", 14);
  if (id === "sound") sound([523, 659, 784]);
  if (!playing || done) return;
  if (id === "level" || id === "way") ask();
  if (id === "time") from = now;
  if (id === "count" || id === "own") {
    // Already answered stays; what comes after is filled up again.
    const wanted = Math.max(at + 1, knob("count", 10));
    const mine = own().map((q) => ({ ...q }));
    const known = round.slice(0, at + 1);
    const fresh = [
      ...mine.filter((q) => !known.some((k) => k.question === q.question)),
      ...shuffle(FLAGS.filter((f) => !known.some((k) => k.flag === f))).map((flag) => ({ flag, answer: flag.name })),
    ].slice(0, wanted - known.length);
    round = [...known, ...shuffle(fresh)];
    $("#count").textContent = `Question ${at + 1} of ${round.length}`;
  }
});

fitScreen(() => [120, 96], drawSky);
showCard("Flag quiz", "24 flags. How many do you know? Click, or press 1 to 4.", "Start");
run(frame);
