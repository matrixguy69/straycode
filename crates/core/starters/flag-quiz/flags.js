// The flags, drawn with simple shapes: 60 pixels wide and 40 high.
// `like` says which flags are easy to mix up: "Look-alikes" asks those together.

const RED = "#d8323c";
const [WHITE, BLACK, BLUE, GREEN, GOLD] = ["#f7f4ee", "#1c1420", "#1f4fa8", "#1f8a4c", "#ffcd3c"];

const rowsOf = (...inks) => (to) => inks.forEach((ink, i) => box(0, (40 / inks.length) * i, 60, 40 / inks.length + 1, ink, to));
const columnsOf = (...inks) => (to) => inks.forEach((ink, i) => box((60 / inks.length) * i, 0, 60 / inks.length + 1, 40, ink, to));
const crossOf = (ground, cross, inner) => (to) => {
  box(0, 0, 60, 40, ground, to);
  box(17, 0, 8, 40, cross, to);
  box(0, 16, 60, 8, cross, to);
  if (!inner) return;
  box(19, 0, 4, 40, inner, to);
  box(0, 18, 60, 4, inner, to);
};
/** A slanted line from corner to corner. */
const slant = (to, wide, ink, up, from = 0, till = 60) => {
  for (let x = from; x < till; x++) box(x, (up ? 40 - (x * 40) / 60 : (x * 40) / 60) - wide / 2, 1, wide, ink, to);
};

const LEAF = both([".......r", "......rr", "......rr", "...r.rrr", "...rrrrr", "r..rrrrr", "rr.rrrrr", ".rrrrrrr", ".rrrrrrr", "..rrrrrr", "...rrrrr", "..rrrrrr", "..rrrrrr", ".......r", ".......r", ".......r"]);

const FLAGS = [
  { name: "France", like: "columns", draw: columnsOf(BLUE, WHITE, RED) },
  { name: "Italy", like: "columns", draw: columnsOf(GREEN, WHITE, RED) },
  { name: "Ireland", like: "columns", draw: columnsOf(GREEN, WHITE, "#f28a2e") },
  { name: "Belgium", like: "columns", draw: columnsOf(BLACK, GOLD, RED) },
  { name: "Nigeria", like: "columns", draw: columnsOf(GREEN, WHITE, GREEN) },
  { name: "Germany", like: "rows", draw: rowsOf(BLACK, RED, GOLD) },
  { name: "Netherlands", like: "rows", draw: rowsOf("#b8283a", WHITE, BLUE) },
  { name: "Poland", like: "rows", draw: rowsOf(WHITE, RED) },
  { name: "Ukraine", like: "rows", draw: rowsOf("#2f6fd0", GOLD) },
  { name: "Colombia", like: "rows", draw: rowsOf(GOLD, GOLD, BLUE, RED) },
  { name: "Sweden", like: "cross", draw: crossOf("#2563ae", GOLD) },
  { name: "Finland", like: "cross", draw: crossOf(WHITE, "#24428f") },
  { name: "Denmark", like: "cross", draw: crossOf(RED, WHITE) },
  { name: "Norway", like: "cross", draw: crossOf(RED, WHITE, "#24428f") },
  {
    name: "Switzerland",
    like: "cross",
    draw(to) {
      box(0, 0, 60, 40, RED, to);
      box(26, 8, 8, 24, WHITE, to);
      box(18, 16, 24, 8, WHITE, to);
    },
  },
  {
    name: "Greece",
    like: "stripes",
    draw(to) {
      for (let i = 0; i < 9; i++) box(0, i * 4.45, 60, 5, i % 2 ? WHITE : "#2f6fc4", to);
      box(0, 0, 22, 22, "#2f6fc4", to);
      box(9, 0, 4, 22, WHITE, to);
      box(0, 9, 22, 4, WHITE, to);
    },
  },
  {
    name: "United States",
    like: "stripes",
    draw(to) {
      for (let i = 0; i < 13; i++) box(0, i * 3.08, 60, 4, i % 2 ? WHITE : RED, to);
      box(0, 0, 26, 22, "#24428f", to);
      for (let y = 0; y < 6; y++) for (let x = 0; x < 6 - (y % 2); x++) box(2 + x * 4 + (y % 2) * 2, 2 + y * 3.4, 1, 1, WHITE, to);
    },
  },
  {
    name: "United Kingdom",
    like: "stripes",
    draw(to) {
      box(0, 0, 60, 40, "#24428f", to);
      for (const up of [false, true]) slant(to, 9, WHITE, up);
      for (const up of [false, true]) slant(to, 3, RED, up);
      box(24, 0, 12, 40, WHITE, to);
      box(0, 14, 60, 12, WHITE, to);
      box(27, 0, 6, 40, RED, to);
      box(0, 17, 60, 6, RED, to);
    },
  },
  {
    name: "Czechia",
    like: "shapes",
    draw(to) {
      rowsOf(WHITE, RED)(to);
      for (let x = 0; x < 30; x++) box(x, (x * 20) / 30, 1, 40 - (x * 40) / 30, "#24528f", to);
    },
  },
  {
    name: "Jamaica",
    like: "shapes",
    draw(to) {
      for (let x = 0; x < 60; x++) {
        const side = (Math.min(x, 59 - x) * 40) / 60;
        box(x, 0, 1, 40, BLACK, to);
        box(x, 0, 1, side, "#14934a", to);
        box(x, 40 - side, 1, side + 1, "#14934a", to);
      }
      for (const up of [false, true]) slant(to, 7, GOLD, up);
    },
  },
  {
    name: "Japan",
    like: "round",
    draw(to) {
      box(0, 0, 60, 40, WHITE, to);
      oval(30, 20, 12, 12, "#c8283c", to);
    },
  },
  {
    name: "Turkey",
    like: "round",
    draw(to) {
      box(0, 0, 60, 40, RED, to);
      oval(22, 20, 10, 10, WHITE, to);
      oval(25, 20, 8, 8, RED, to);
      art(["...w...", "...w...", "wwwwwww", ".wwwww.", "..www..", ".ww.ww.", ".w...w."], 34, 16, { w: WHITE }, to);
    },
  },
  {
    name: "Brazil",
    like: "round",
    draw(to) {
      box(0, 0, 60, 40, GREEN, to);
      for (let x = 5; x < 55; x++) {
        const high = 16 - (Math.abs(x - 29.5) * 16) / 25;
        box(x, 20 - high, 1, high * 2, GOLD, to);
      }
      oval(30, 20, 8, 8, "#24428f", to);
      for (const [x, y] of [[-6, -2], [-3, -2], [0, -1], [3, 0], [6, 2]]) box(30 + x, 19 + y, 3, 2, WHITE, to);
      for (const [x, y] of [[-3, 4], [1, 5], [3, 3]]) box(30 + x, 20 + y, 1, 1, WHITE, to);
    },
  },
  {
    name: "Canada",
    like: "round",
    draw(to) {
      box(0, 0, 60, 40, WHITE, to);
      box(0, 0, 15, 40, RED, to);
      box(45, 0, 15, 40, RED, to);
      art(LEAF, 22, 12, { r: RED }, to);
    },
  },
];
for (const flag of FLAGS) flag.picture = sheet(60, 40, flag.draw);
