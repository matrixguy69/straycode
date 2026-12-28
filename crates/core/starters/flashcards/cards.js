// Flashcards. Cards you know leave the pile; the others come back. The drawing tools are in tools.js.

/* What was pasted on the page. It is used until the cards beside the page are changed. */
const beside = () => JSON.stringify(knob("cards", []));
function pasted() {
  const kept = load("cards-mine", null);
  return kept && kept.beside === beside() ? kept.cards : null;
}
/** Every card is [front, back]. */
const deck = () => (pasted() ?? knob("cards", [])).filter(([front, back]) => front?.trim() && back?.trim());

/** Cuts each line in two. The first sign that fits wins: tab, "=", a dash with spaces, a colon. */
function read(text) {
  return text.split("\n").flatMap((line) => {
    const sign = line.match(/\t|=| [-–—] |: /);
    if (!sign) return [];
    const front = line.slice(0, sign.index).replace(/^\s*[-*•]\s+/, "").trim();
    const back = line.slice(sign.index + sign[0].length).trim();
    return front && back ? [[front.slice(0, 500), back.slice(0, 500)]] : [];
  });
}

const name = (card) => card.join("\n");
const shuffled = (list) =>
  list
    .map((item) => [Math.random(), item])
    .sort((a, b) => a[0] - b[0])
    .map(([, item]) => item);

let known = new Set(load("cards-known", [])); // the cards you know, also after closing
let missed = new Set(); // turned "Again" this time
let pile = []; // still to do, the first one is shown
let turned = false;
let backFirst = false;
let jumpAt = -9;
let sky;

/** Makes a new pile of the cards you don't know yet. */
function deal() {
  pile = deck().filter((card) => !known.has(name(card)));
  if (knob("shuffle", true)) pile = shuffled(pile);
  missed = new Set();
  nextCard();
}

function nextCard() {
  turned = false;
  const side = knob("side", "front");
  backFirst = side === "mixed" ? Math.random() < 0.5 : side === "back";
  draw();
}

function draw() {
  const all = deck();
  const have = all.filter((card) => known.has(name(card))).length;
  const studying = $("#paste").hidden;
  document.documentElement.style.setProperty("--colour", knob("colour", "#79aef5"));
  $("#title").textContent = knob("title", "").trim() || "Flashcards";
  $("#count").textContent = `${have} of ${all.length} known`;
  $("#study").hidden = !studying || !pile.length;
  $("#done").hidden = !studying || pile.length > 0;
  $("footer").hidden = !studying;
  // The end of the pile has its own button for this.
  $("#reset").hidden = !pile.length;
  if (!pile.length) {
    $("#done-title").textContent = !all.length ? "No cards yet" : have === all.length ? "You know them all" : "End of the pile";
    $("#done-words").textContent = !all.length
      ? "Paste your notes to make some."
      : have === all.length
        ? "Come back tomorrow and see if that is still true."
        : `${all.length - have} you did not know yet.`;
    $("#restart").textContent = have === all.length ? "Start over" : "Go through the missed ones";
    $("#restart").hidden = !all.length;
    return;
  }
  const [front, back] = pile[0];
  const showBack = turned !== backFirst;
  $("#side").textContent = turned ? "Answer" : backFirst ? "What goes with this?" : "Question";
  $("#text").textContent = showBack ? back : front;
  $("#text").classList.toggle("long", $("#text").textContent.length > 80);
  $("#flip").classList.toggle("turned", turned);
  $("#judge").classList.toggle("waiting", !turned);
  for (const button of $("#judge").children) button.disabled = !turned;
}

function flip() {
  if (!pile.length) return;
  turned = !turned;
  // A short squeeze, so that it looks like a card turning.
  if (!calm) $("#flip").animate([{ transform: "scaleX(0.04)" }, { transform: "scaleX(1)" }], 180);
  draw();
  sound([440], 0.05);
}

function judge(good) {
  if (!turned || !pile.length) return;
  const card = pile.shift();
  if (good) {
    known.add(name(card));
    save("cards-known", [...known]);
    jumpAt = now;
    sound([523, 784]);
    burst(W * 0.7, H - 20, knob("colour", "#79aef5"), 12, 20);
  } else {
    missed.add(name(card));
    // It comes back after three others.
    if (knob("repeat", true)) pile.splice(3, 0, card);
    sound([220], 0.12);
  }
  if (!pile.length) {
    sound([523, 659, 784, 1047]);
    burst(W / 2, H / 2, "#ffc774", 50, 30);
  }
  nextCard();
  if (pile.length) $("#flip").focus({ preventScroll: true });
}

function startOver() {
  // When some are left, only those come again. When all are known, everything does.
  if (deck().every((card) => known.has(name(card))) || pile.length) {
    for (const card of deck()) known.delete(name(card));
    save("cards-known", [...known]);
  }
  deal();
}

/* ---------- Pasting notes ---------- */

function openPaste() {
  $("#notes").value = deck().map(([front, back]) => `${front} = ${back}`).join("\n");
  $("#paste").hidden = false;
  countFound();
  draw();
  $("#notes").focus();
  $("#notes").select();
}
function countFound() {
  const n = read($("#notes").value).length;
  $("#found").textContent = `${n} ${n === 1 ? "card" : "cards"} found`;
  $("#use").disabled = !n;
}
function closePaste() {
  $("#paste").hidden = true;
  draw();
}

$("#flip").addEventListener("click", flip);
$("#again").addEventListener("click", () => judge(false));
$("#got").addEventListener("click", () => judge(true));
$("#restart").addEventListener("click", startOver);
$("#reset").addEventListener("click", () => {
  for (const card of deck()) known.delete(name(card));
  save("cards-known", [...known]);
  deal();
});
$("#open-paste").addEventListener("click", openPaste);
$("#cancel").addEventListener("click", closePaste);
$("#notes").addEventListener("input", countFound);
$("#use").addEventListener("click", () => {
  save("cards-mine", { beside: beside(), cards: read($("#notes").value) });
  $("#paste").hidden = true;
  deal();
});

addEventListener("keydown", (event) => {
  if (event.target.matches("textarea") || !$("#paste").hidden || event.ctrlKey) return;
  // Space and Enter on a button press that button already.
  if ((event.key === " " || event.key === "Enter") && !event.target.matches("button")) {
    event.preventDefault();
    flip();
  }
  if (event.key === "1" || event.key === "ArrowLeft") judge(false);
  if (event.key === "2" || event.key === "ArrowRight") judge(true);
});

/* ---------- The picture at the top: the pile to do, and the pile the cat sits on ---------- */

function fit() {
  const sharp = window.devicePixelRatio || 1;
  const [wide, high] = [$("#scene").clientWidth * sharp, $("#scene").clientHeight * sharp];
  unit = Math.max(1, Math.floor(high / 52));
  [W, H] = [Math.ceil(wide / unit), Math.ceil(high / unit)];
  [canvas.width, canvas.height] = [W, H];
  canvas.style.width = `${(W * unit) / sharp}px`;
  canvas.style.height = `${(H * unit) / sharp}px`;
  sky = sheet(W, H, (to) => {
    ["#0b0b18", "#14142d", "#1e1b3e"].forEach((c, i) => box(0, (H * i) / 3, W, H, c, to));
    for (let i = 0; i < W / 3; i++) box(random(0, W), random(0, H * 0.7), 1, 1, pick(["#efeae2", "#8f8bb8"]), to);
    box(0, H - 6, W, 6, "#2b2a3d", to);
  });
}

/** A pile of cards, one stripe per card. `room` is the highest it may get. */
function stack(x, count, colour, room) {
  const each = Math.min(3, Math.max(1, Math.floor(room / Math.max(1, count))));
  const high = Math.min(room, count * each);
  for (let i = 0; i < high; i++) {
    const card = Math.floor(i / each);
    box(x + (card % 3) - 1, H - 7 - i, 24, 1, each > 1 && i % each === 0 ? mix(colour, "#000000", 0.45) : colour);
  }
  return high;
}

run(() => {
  const all = deck();
  const have = all.filter((card) => known.has(name(card))).length;
  ctx.drawImage(sky, 0, 0);
  const [left, right] = [Math.round(W * 0.28 - 12), Math.round(W * 0.72 - 12)];
  const room = H - 30;
  const toDo = stack(left, all.length - have, "#efeae2", room);
  const done = stack(right, have, knob("colour", "#79aef5"), room);
  write(`${all.length - have} to go`, left + 12, H - 22 - toDo, "#efeae2", 9);
  const hop = now - jumpAt < 0.35 ? Math.sin(((now - jumpAt) / 0.35) * 3.14) * 6 : 0;
  drawCat(right + 1, H - 23 - done - hop, all.length && have === all.length ? "sleep" : now - jumpAt < 1.2 ? "happy" : "idle", knob("coat", "ginger"));
  write(`${have} known`, right + 48, H - 18, knob("colour", "#79aef5"), 9);
});

addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "cards" || id === "shuffle") return deal();
  if (id === "side") return nextCard();
  if (id === "sound") sound([523, 784]);
  if (id === "coat" || id === "colour") jumpAt = now;
  if (id === "repeat" && !knob("repeat", true)) pile = [...new Set(pile)];
  draw();
});
addEventListener("resize", fit);
fit();
deal();
