// How much of each need is gone after an hour. 100 is everything.
const HUNGER = { food: 9, fun: 12, sleep: 7 };

// One letter is one pixel. Change them and the cat changes.
const awake = [
  ".b..............",
  ".bb.....b.b.....",
  ".bbb...bbbb...b.",
  "bbbbbbbbbbbb..bb",
  "bdbbbbbbbbdb...b",
  "bbebbbbbbebb...b",
  "bbebbbbbbebb..bb",
  "bbbbbppbbbbbbbb.",
  ".bbbbllbbbdbdbb.",
  ".bbbbllbbbdbdbb.",
  ".bbbbbbbbbbbbbb.",
  ".bb.bb...bb.bb..",
];
const ink = { b: "#f2a65a", d: "#c8752f", l: "#ffe3bf", p: "#ef7f8e", e: "#231812" };

const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");

const fresh = { name: "Mochi", food: 80, fun: 70, sleep: 90, seen: Date.now() };
const pet = { ...fresh, ...JSON.parse(localStorage.getItem("pet") ?? "{}") };

// While you were away, time went on for the cat too.
const hours = (Date.now() - pet.seen) / 3_600_000;
for (const need of Object.keys(HUNGER)) {
  pet[need] = Math.max(5, pet[need] - hours * HUNGER[need]);
}

let says = "";
let quietAt = 0;
let hop = 0;
let blink = false;

function say(text) {
  says = text;
  quietAt = Date.now() + 2500;
  show();
}

function mood() {
  if (Date.now() < quietAt) return says;
  if (pet.food < 30) return "It is hungry";
  if (pet.sleep < 30) return "It can hardly keep its eyes open";
  if (pet.fun < 30) return "It is bored";
  return "It is happy";
}

function show() {
  document.querySelector("#name").textContent = pet.name;
  document.querySelector("#mood").textContent = mood();
  for (const need of Object.keys(HUNGER)) {
    const bar = document.querySelector(`#${need}`);
    bar.style.width = `${pet[need]}%`;
    bar.className = pet[need] < 30 ? "low" : "";
  }
  draw();
}

function draw() {
  const closed = blink || pet.sleep < 30;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  awake.forEach((row, y) => {
    [...row].forEach((letter, x) => {
      if (letter === ".") return;
      // A closed eye is one line instead of two.
      const eye = letter === "e" && closed && y === 5 ? "b" : letter;
      ctx.fillStyle = ink[eye];
      ctx.fillRect(x + 1, y + 2 - hop, 1, 1);
    });
  });
}

function jump() {
  hop = 2;
  draw();
  setTimeout(() => {
    hop = 0;
    draw();
  }, 160);
}

function save() {
  pet.seen = Date.now();
  localStorage.setItem("pet", JSON.stringify(pet));
}

const thanks = { food: "Crunch crunch", fun: "It chases a feather", sleep: "Zzz" };
for (const button of document.querySelectorAll("[data-gives]")) {
  button.addEventListener("click", () => {
    const need = button.dataset.gives;
    if (pet[need] > 95) return say("No thanks, it has had enough");
    pet[need] = Math.min(100, pet[need] + 25);
    if (need === "fun") pet.food = Math.max(5, pet.food - 5);
    jump();
    say(thanks[need]);
    save();
  });
}

document.querySelector("#cat").addEventListener("click", () => {
  pet.fun = Math.min(100, pet.fun + 3);
  jump();
  say("Purr");
  save();
});

document.querySelector("#rename").addEventListener("click", () => {
  const name = prompt("What is it called?", pet.name)?.trim();
  if (!name) return;
  pet.name = name.slice(0, 20);
  save();
  show();
});

setInterval(() => {
  blink = true;
  draw();
  setTimeout(() => {
    blink = false;
    show();
  }, 180);
}, 3800);

save();
show();
