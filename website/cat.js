// The street cat, pixel by pixel, as in the app.
const BODY = [
  ".b..............",
  ".bb.....b.b.....",
  ".bbb...bbbb.....",
  "bbbbbbbbbbbb....",
  "bdbbbbbbbbdb....",
  "bbebbbbbbebb....",
  "bbebbbbbbebb....",
  "bbbbbppbbbbbbbb.",
  ".bbbbllbbbdbdbb.",
  ".bbbbllbbbdbdbb.",
  ".bbbbbbbbbbbbbb.",
];
const LEGS = [".bb.bb...bb.bb..", "..bb.bb.bb.bb..."];
const TAILS = [
  [[14, 2], [14, 3], [15, 3], [15, 4], [15, 5], [14, 6], [15, 6]],
  [[15, 1], [15, 2], [15, 3], [15, 4], [15, 5], [14, 6], [15, 6]],
];
export const INK = { b: "#f2a65a", d: "#c8752f", l: "#ffe3bf", p: "#ef7f8e", e: "#231812" };
export const COATS = {
  scout: { ...INK, b: "#9fb3c8", d: "#70879e", l: "#eef4fa" },
  pale: { ...INK, b: "#d9d2c5", d: "#8b8375", l: "#ffffff" },
};

/** Draws a cat with its feet on `y`. */
export function drawCat(c, x, y, { ink = INK, legs = 0, tail = 0, shut = false, flip = false } = {}) {
  const top = y - 12;
  const dot = (i, j, colour) => {
    c.fillStyle = colour;
    c.fillRect(Math.round(x) + (flip ? 15 - i : i), Math.round(top) + j, 1, 1);
  };
  [...BODY, LEGS[legs]].forEach((row, j) =>
    [...row].forEach((p, i) => {
      if (p === ".") return;
      dot(i, j, p === "e" && shut ? (j === 6 ? ink.d : ink.b) : ink[p]);
    }),
  );
  for (const [i, j] of TAILS[tail]) dot(i, j, ink.b);
}
