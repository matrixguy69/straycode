// Draws the Straycode scene: the street cat on its own name, on a roof at night.
// Everything is made of pixels from the lists below, so it stays small and sharp.
//   node scripts/art.mjs      writes website/art/scene.svg and icon.svg
import fs from "node:fs";

const CAT = [
  ".b..............",
  ".bb.....b.b.....",
  ".bbb...bbbb.....",
  "bbbbbbbbbbbb....",
  "bdbbbbbbbbdb....",
  "bb.bbbbbb.bb....",
  "bb.bbbbbb.bb....",
  "bbbbbppbbbbbbbb.",
  ".bbbbllbbbdbdbb.",
  ".bbbbllbbbdbdbb.",
  ".bbbbbbbbbbbbbb.",
  ".bb.bb...bb.bb..",
];
const TAIL = [
  [
    [14, 2],
    [14, 3],
    [15, 3],
    [15, 4],
    [15, 5],
    [14, 6],
    [15, 6],
  ],
  [
    [15, 1],
    [15, 2],
    [15, 3],
    [15, 4],
    [15, 5],
    [14, 6],
    [15, 6],
  ],
];
const EYES = [
  [2, 5],
  [9, 5],
  [2, 6],
  [9, 6],
];
const INK = { b: "#f2a65a", d: "#c8752f", l: "#ffe3bf", p: "#ef7f8e" };
/** The letters, five to nine pixels high, on lines 10 to 18. */
const WORD =
  "M1 12h4v1h-4zM0 13h1v1h-1zM1 14h3v1h-3zM4 15h1v1h-1zM0 16h4v1h-4zM7 10h1v1h-1zM7 11h1v1h-1zM6 12h4v1h-4zM7 13h1v1h-1zM7 14h1v1h-1zM7 15h1v1h-1zM8 16h2v1h-2zM11 12h1v1h-1zM13 12h2v1h-2zM11 13h2v1h-2zM11 14h1v1h-1zM11 15h1v1h-1zM11 16h1v1h-1zM17 12h3v1h-3zM20 13h1v1h-1zM17 14h4v1h-4zM16 15h1v1h-1zM20 15h1v1h-1zM17 16h4v1h-4zM22 12h1v1h-1zM26 12h1v1h-1zM22 13h1v1h-1zM26 13h1v1h-1zM22 14h1v1h-1zM26 14h1v1h-1zM22 15h1v1h-1zM26 15h1v1h-1zM23 16h4v1h-4zM26 17h1v1h-1zM23 18h3v1h-3zM29 12h4v1h-4zM28 13h1v1h-1zM28 14h1v1h-1zM28 15h1v1h-1zM29 16h4v1h-4zM35 12h3v1h-3zM34 13h1v1h-1zM38 13h1v1h-1zM34 14h1v1h-1zM38 14h1v1h-1zM34 15h1v1h-1zM38 15h1v1h-1zM35 16h3v1h-3zM44 10h1v1h-1zM44 11h1v1h-1zM41 12h4v1h-4zM40 13h1v1h-1zM44 13h1v1h-1zM40 14h1v1h-1zM44 14h1v1h-1zM40 15h1v1h-1zM44 15h1v1h-1zM41 16h4v1h-4zM47 12h3v1h-3zM46 13h1v1h-1zM50 13h1v1h-1zM46 14h5v1h-5zM46 15h1v1h-1zM47 16h4v1h-4z";

const W = 180;
const H = 72;
const WIDE = 51;
const LEFT = (W / 2 - WIDE) / 2; // in pixels of the letters, which are twice as large
let seed = 7;
const chance = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const box = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`;
const path = (d, fill, more = "") => `<path fill="${fill}" d="${d}"${more}/>`;
const dots = (all) => all.map(([x, y]) => box(x, y, 1, 1)).join("");

/** The sky gets a little lighter towards the roofs, in steps. */
const sky = ["#0d0e17", "#10111d", "#131524", "#181a2c", "#1e2035"]
  .map((c, i) => path(box(0, i * 12, W, i === 4 ? H - 48 : 12), c))
  .join("");

const moon = (() => {
  const [cx, cy, r] = [141, 20, 13];
  const disc = [];
  const dark = [];
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++) {
      if (x * x + y * y > r * r + 4) continue;
      disc.push([cx + x, cy + y]);
      const crater = [
        [-5, -4, 3],
        [4, 3, 4],
        [-3, 6, 2],
        [6, -6, 2],
      ].some(([a, b, c]) => (x - a) ** 2 + (y - b) ** 2 <= c * c);
      if (crater) dark.push([cx + x, cy + y]);
    }
  const rows = (all) => {
    const by = new Map();
    for (const [x, y] of all) by.set(y, [...(by.get(y) ?? []), x]);
    let d = "";
    for (const [y, xs] of by) {
      let from = xs[0];
      xs.forEach((x, i) => {
        if (xs[i + 1] !== x + 1) {
          d += box(from, y, x - from + 1, 1);
          from = xs[i + 1];
        }
      });
    }
    return d;
  };
  return path(rows(disc), "#efe6cf") + path(rows(dark), "#ded2b4");
})();

const stars = [0, 1, 2]
  .map((n) => {
    const all = Array.from({ length: 22 }, () => [
      Math.floor(chance() * W),
      Math.floor(chance() * 40),
    ]).filter(([x, y]) => (x - 141) ** 2 + (y - 20) ** 2 > 300);
    return path(dots(all), ["#aab4d6", "#7e88ad", "#ffe3bf"][n], ` class="star s${n}"`);
  })
  .join("");

/** Two rows of houses, the nearer one darker, with some windows lit. */
const town = (() => {
  let far = "";
  let near = "";
  const lit = [[], [], []];
  for (let x = -2; x < W; ) {
    const w = 7 + Math.floor(chance() * 9);
    const top = 40 + Math.floor(chance() * 9);
    far += box(x, top, w, H - top);
    x += w;
  }
  for (let x = -4; x < W; ) {
    const w = 10 + Math.floor(chance() * 12);
    const top = 47 + Math.floor(chance() * 9);
    near += box(x, top, w, H - top);
    if (chance() > 0.5) near += box(x + 2, top - 3, 2, 3);
    for (let y = top + 2; y < H - 10; y += 3)
      for (let a = x + 2; a < x + w - 2; a += 3)
        if (chance() > 0.7) lit[Math.floor(chance() * 3)].push([a, y]);
    x += w + (chance() > 0.7 ? 2 : 0);
  }
  return (
    path(far, "#24263d") +
    path(near, "#191a2b") +
    lit
      .map((all, i) => path(dots(all), ["#f2a65a", "#ffd9a0", "#c8752f"][i], ` class="lit l${i}"`))
      .join("")
  );
})();

/** The roof everything stands on. */
const roof = (() => {
  let tiles = "";
  for (let y = 65; y < H; y += 3)
    for (let x = ((y / 3) % 2) * 4 - 4; x < W; x += 8) tiles += box(x, y, 7, 2);
  return (
    path(box(0, 62, W, H - 62), "#0f1019") +
    path(tiles, "#1d1f31") +
    path(box(0, 62, W, 1), "#3a3d5c")
  );
})();

const cat = (() => {
  const by = {};
  CAT.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (INK[c]) by[c] = (by[c] ?? "") + box(x, y, 1, 1);
    });
  });
  // Behind the eyes is fur, so that they can close.
  by.b += dots(EYES);
  return `${Object.entries(by)
    .map(([c, d]) => path(d, INK[c]))
    .join(
      "",
    )}<g class="tail">${TAIL.map((t, i) => path(dots(t), INK.b, ` class="t${i}"`)).join("")}</g>${path(dots(EYES), "#231812", ' class="eyes"')}`;
})();

/** Another one, far away on the roofs. */
const stray = `<g class="stray"><path fill="#0f1019" d="M0 1h1v1h-1zM2 1h1v1h-1zM0 2h3v2h-3zM3 3h5v2h-5zM8 1h1v3h-1zM3 5h1v1h-1zM6 5h1v1h-1z"/></g>`;

const STYLE = `
.star{animation:star 4s steps(3) infinite alternate}.s1{animation-delay:-1.5s;animation-duration:5s}.s2{animation-delay:-3s;animation-duration:7s}
.lit{animation:lit 17s steps(1) infinite}.l1{animation-delay:-6s}.l2{animation-delay:-11s;animation-duration:23s}
.eyes{animation:blink 5.5s steps(1) infinite}
.t0{animation:flick 2.4s steps(1) infinite}.t1{animation:flick 2.4s steps(1) infinite;animation-delay:-1.2s}
.fall{animation:fall 11s linear infinite}
.stray{animation:walk 60s steps(180) infinite}
@keyframes star{to{opacity:.25}}
@keyframes lit{0%,100%{opacity:1}70%{opacity:.15}82%{opacity:1}}
@keyframes blink{0%,100%{opacity:1}94%{opacity:0}97%{opacity:1}}
@keyframes flick{0%{opacity:1}50%,100%{opacity:0}}
@keyframes fall{0%,86%{transform:translate(0,0);opacity:0}87%{opacity:1}94%,100%{transform:translate(-46px,23px);opacity:0}}
@keyframes walk{from{transform:translate(-10px,41px)}to{transform:translate(184px,41px)}}
@media (prefers-reduced-motion:reduce){.star,.lit,.eyes,.t0,.t1,.fall,.stray{animation:none}.t1,.fall,.stray{opacity:0}}`;

const scene = (attributes) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" role="img" aria-label="Straycode: a small orange street cat sits on the name, on a roof at night"${attributes}><style>${STYLE}</style>${sky}${stars}<path class="fall" fill="#fff" d="M120 6h2v1h-2zM122 5h2v1h-2zM124 4h1v1h-1z"/>${moon}${stray}${town}${roof}<g transform="translate(${LEFT * 2} 26) scale(2)"><path fill="#07080f" transform="translate(.5 .5)" d="${WORD}"/><path fill="#f3f1ec" d="${WORD}"/><g id="cat" style="transform:translateX(16px)"><g id="cat-shape">${cat}</g></g></g></svg>`;

fs.mkdirSync("website/art", { recursive: true });
fs.writeFileSync("website/art/scene.svg", scene(` width="${W * 8}" height="${H * 8}"`));
// The face alone, for the browser's tab.
fs.writeFileSync(
  "website/art/icon.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -2 16 16" shape-rendering="crispEdges">${cat.replace(/ class="[^"]*"/g, "").replace(/<g><path[^>]*d="[^"]*"\/>(<path[^>]*\/>)<\/g>/, "<g>$1</g>")}</svg>`,
);
console.log(`scene.svg: ${fs.statSync("website/art/scene.svg").size} bytes`);
