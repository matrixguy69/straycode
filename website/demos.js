// What the demo builds. The code that is typed on the page is the code that runs.
const CAT = `[
  ".b..............", ".bb.....b.b.....",
  ".bbb...bbbb...b.", "bbbbbbbbbbbb..bb",
  "bdbbbbbbbbdb...b", "bbebbbbbbebb...b",
  "bbebbbbbbebb..bb", "bbbbbppbbbbbbbb.",
  ".bbbbllbbbdbdbb.", ".bbbbllbbbdbdbb.",
  ".bbbbbbbbbbbbbb.", ".bb.bb...bb.bb..",
]`;

export const DEMOS = [
  {
    ask: "Build a page for a cat cafe that opens at night",
    chip: "A cat cafe",
    say: "Your Night Cat Cafe is open. Click the button to book, and the house cat to pet it.",
    files: {
      "index.html": `<header>
  <b>Night Cat Cafe</b>
  <nav>Menu &nbsp; Cats &nbsp; Find us</nav>
</header>
<main>
  <h1>Coffee after dark.<br>Cats included.</h1>
  <p>Open from 8 pm until the last cat falls asleep.</p>
  <button id="book">Book a table</button>
</main>
<canvas id="cat" width="16" height="12"></canvas>`,
      "style.css": `body {
  margin: 0; height: 100vh; overflow: hidden;
  color: #f6efe4; font: 15px/1.5 system-ui;
  background:
    radial-gradient(circle at 80% 90%, #7a4a72, transparent 55%),
    #1b1836;
}
header { display: flex; justify-content: space-between; padding: 20px 24px; }
nav { opacity: .7; }
main { padding: 26px 24px; }
h1 { margin: 0; font-size: 34px; line-height: 1.1; }
p { opacity: .8; }
button {
  border: 0; border-radius: 9px; padding: 10px 18px;
  font: 600 14px system-ui; background: #ffc774; cursor: pointer;
}
canvas {
  position: fixed; right: 20px; bottom: 0; width: min(46%, 38vh);
  image-rendering: pixelated; cursor: pointer;
}`,
      "cat.js": `// The house cat, one pixel at a time.
const rows = ${CAT};
const ink = { b: "#f2a65a", d: "#c8752f", l: "#ffe3bf", p: "#ef7f8e", e: "#231812" };
const cat = document.querySelector("#cat");
const c = cat.getContext("2d");
rows.forEach((row, y) => [...row].forEach((pixel, x) => {
  c.fillStyle = ink[pixel] ?? "transparent";
  c.fillRect(x, y, 1, 1);
}));

cat.onclick = () =>
  cat.animate([{}, { transform: "translateY(-18px)" }, {}], 350);
book.onclick = () => { book.textContent = "See you at eight"; };`,
    },
  },
  {
    ask: "Make a tiny game where I catch falling yarn",
    chip: "A small game",
    say: "Move the mouse or use the arrow keys. Three balls on the floor and the cat goes back to sleep.",
    files: {
      "index.html": `<canvas id="game" width="120" height="96"></canvas>
<p id="score">Yarn: 0</p>`,
      "style.css": `body { margin: 0; height: 100vh; overflow: hidden; background: #14162a; }
canvas { width: 100%; height: 100%; image-rendering: pixelated; }
p {
  position: fixed; top: 10px; left: 16px; margin: 0;
  color: #fff; font: 700 20px ui-monospace, monospace;
}`,
      "game.js": `const c = game.getContext("2d");
const rows = ${CAT};
const ink = { b: "#f2a65a", d: "#c8752f", l: "#ffe3bf", p: "#ef7f8e", e: "#231812" };
let x = 52, yarn = [], points = 0, lost = 0, tick = 0;

onpointermove = (e) => { x = (e.clientX / innerWidth) * 120 - 8; };
onkeydown = (e) => { x += { ArrowLeft: -8, ArrowRight: 8 }[e.key] ?? 0; };
onclick = () => { if (lost > 2) { yarn = []; points = lost = 0; } };

setInterval(() => {
  x = Math.max(0, Math.min(104, x));
  if (lost < 3 && tick++ % 26 === 0)
    yarn.push({ x: 6 + Math.random() * 106, y: -6, hue: Math.random() * 360 });
  for (const y of yarn) y.y += 1 + points / 25;
  yarn = yarn.filter((y) => {
    if (y.y > 72 && y.y < 82 && Math.abs(y.x - x - 6) < 11) return points++, false;
    return y.y < 90 || (lost++, false);
  });
  c.fillStyle = "#14162a"; c.fillRect(0, 0, 120, 96);
  c.fillStyle = "#2b2d45"; c.fillRect(0, 90, 120, 6);
  for (const y of yarn) {
    c.fillStyle = \`hsl(\${y.hue} 80% 68%)\`;
    c.fillRect(y.x, y.y + 1, 6, 4); c.fillRect(y.x + 1, y.y, 4, 6);
  }
  rows.forEach((r, j) => [...r].forEach((p, i) => {
    if (ink[p]) { c.fillStyle = ink[p]; c.fillRect((x | 0) + i, 78 + j, 1, 1); }
  }));
  score.textContent = lost < 3 ? "Yarn: " + points : points + " caught. Click to play again";
}, 33);`,
    },
  },
  {
    ask: "I want to draw pixel art and pick colours",
    chip: "A drawing app",
    say: "Draw with the mouse. Pick a colour below, and Clear starts a new picture.",
    files: {
      "index.html": `<canvas id="paper" width="24" height="18"></canvas>
<footer id="inks"></footer>`,
      "style.css": `body {
  margin: 0; height: 100vh; display: grid;
  grid-template-rows: 1fr auto; background: #f4efe6;
}
canvas {
  place-self: center; width: min(92vw, 118vh); background: #fff;
  image-rendering: pixelated; cursor: crosshair; touch-action: none;
  box-shadow: 0 6px 0 #d8cfbf;
}
footer { display: flex; justify-content: center; gap: 6px; padding: 12px; }
button { width: 30px; height: 30px; border: 0; cursor: pointer; }
button[aria-pressed=true] { outline: 3px solid #231812; }
button:last-child { width: auto; padding: 0 12px; font-weight: 700; }`,
      "draw.js": `const c = paper.getContext("2d");
let ink = "#f2a65a";

const dot = (e) => {
  if (!e.buttons) return;
  const box = paper.getBoundingClientRect();
  c.fillStyle = ink;
  c.fillRect(
    Math.floor(((e.clientX - box.x) / box.width) * 24),
    Math.floor(((e.clientY - box.y) / box.height) * 18), 1, 1);
};
paper.onpointerdown = paper.onpointermove = dot;

for (const colour of ["#f2a65a", "#c8752f", "#ef7f8e", "#231812", "#63c176", "#5b8def", "#ffd34e"]) {
  const b = inks.appendChild(document.createElement("button"));
  b.style.background = colour;
  b.ariaLabel = colour;
  b.onclick = () => {
    ink = colour;
    for (const o of inks.children) o.ariaPressed = o === b;
  };
}
const clear = inks.appendChild(document.createElement("button"));
clear.textContent = "Clear";
clear.onclick = () => c.clearRect(0, 0, 24, 18);

// A fish, to begin with.
const fish = ["..bbbb...b", ".bbbbbb.bb", "bebbbbbbb.", ".bbbbbb.bb", "..bbbb...b"];
fish.forEach((r, y) => [...r].forEach((p, x) => {
  c.fillStyle = { b: "#5b8def", e: "#231812" }[p] ?? "transparent";
  c.fillRect(x + 7, y + 6, 1, 1);
}));`,
    },
  },
];
