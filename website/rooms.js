// What happens behind the windows, in the shops and at the lever.
import { COATS, drawCat, INK } from "./cat.js";

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const room = (c, wall, floor) => {
  c.fillStyle = wall;
  // Wider than the picture, because the window is.
  c.fillRect(-40, 0, 152, 48);
  c.fillStyle = floor;
  c.fillRect(-40, 40, 152, 8);
};
export const rect = (c, colour, ...all) => {
  c.fillStyle = colour;
  for (const [x, y, w, h] of all) c.fillRect(Math.round(x), Math.round(y), w, h);
};
const desk = (c, x, glow) => {
  rect(c, "#5a3b2a", [x - 2, 35, 20, 2], [x, 37, 2, 7], [x + 14, 37, 2, 7]);
  rect(c, "#aab4be", [x + 4, 29, 10, 6]);
  rect(c, glow, [x + 5, 30, 8, 4]);
};
const vase = (c, x, y) => {
  rect(c, "#5b8def", [x + 1, y, 4, 1], [x, y + 2, 6, 5], [x + 1, y + 1, 4, 7]);
  rect(c, "#63c176", [x + 2, y - 4, 1, 4]);
  rect(c, "#ef7f8e", [x + 1, y - 6, 3, 2]);
};

export const SCENES = {
  // The vase falls, breaks, and time runs back.
  undo(c, t) {
    room(c, "#4a3148", "#2c1d30");
    rect(c, "#6b4a63", [6, 4, 14, 12]);
    rect(c, "#161a39", [7, 5, 12, 10]);
    rect(c, "#8a5a3c", [24, 24, 30, 2], [27, 26, 2, 14], [49, 26, 2, 14]);
    const s = (t / 1000) % 7;
    const back = s > 3.4;
    const k = back ? clamp(1 - (s - 3.4) / 0.9) : clamp((s - 1.2) / 0.55);
    drawCat(c, 27 + (s > 0.8 && s < 1.6 ? 3 : 0), 24, { flip: true, tail: Math.floor(t / 500) % 2, shut: back });
    if (k < 0.98) vase(c, 47 + k * 11, 16 + k * k * 17);
    else {
      rect(c, "#5b8def", [54, 38, 3, 2], [59, 39, 2, 1], [62, 37, 3, 3], [57, 36, 2, 2]);
      rect(c, "#63c176", [55, 36, 5, 1]);
      rect(c, "#ef7f8e", [60, 35, 3, 2]);
    }
    if (back && s < 5.4) {
      // The arrow everybody knows.
      rect(c, "#ffd34e", [60, 8, 6, 2], [66, 10, 2, 4], [60, 14, 6, 2], [58, 8, 2, 2], [60, 6, 1, 6], [59, 7, 1, 4]);
    }
  },
  three(c, t) {
    room(c, "#2e3a55", "#1b2338");
    rect(c, "#3d4c6e", [-40, 0, 152, 3]);
    [
      [2, INK, "#86b6ff"],
      [27, COATS.scout, "#63c176"],
      [52, COATS.pale, "#ffd34e"],
    ].forEach(([x, ink, glow], i) => {
      const beat = Math.floor(t / 150 + i * 2) % 2;
      drawCat(c, x, 34 - beat, { ink, tail: Math.floor(t / 600 + i) % 2 });
      desk(c, x + 1, glow);
      rect(c, ink.l, [x + 3 + beat * 8, 34, 2, 1]);
      const width = 4 + ((Math.floor(t / 300) + i * 5) % 12);
      rect(c, "#0b0c18", [x, 7, 17, 8]);
      rect(c, glow, [x + 1, 9, Math.min(width, 15), 1], [x + 1, 12, Math.min(15, width / 2), 1]);
    });
  },
  // Red, back to work, green.
  check(c, t) {
    room(c, "#3a3550", "#241f36");
    const s = (t / 1000) % 9;
    const good = s > 6.4;
    const away = s > 2.4 && s < 6;
    rect(c, "#221d33", [44, 8, 22, 32]);
    rect(c, good ? "#ffe3bf" : "#5a3b2a", [46, 10, 18, 30]);
    rect(c, "#0b0c18", [49, 1, 12, 6]);
    if (good) rect(c, "#7fd890", [51, 4, 2, 2], [53, 5, 1, 1], [54, 3, 2, 2], [56, 2, 3, 1]);
    else if (!away) rect(c, "#ef5a5a", [52, 2, 1, 1], [57, 2, 1, 1], [53, 3, 1, 1], [56, 3, 1, 1], [54, 4, 2, 1], [53, 5, 1, 1], [56, 5, 1, 1]);
    const x = away ? mix(27, 4, clamp((s - 2.4) / 0.9)) + (s > 5 ? mix(0, 23, clamp(s - 5)) : 0) : good ? mix(27, 47, clamp((s - 7) / 1.4)) : 27;
    const moving = (s > 2.4 && s < 3.3) || (s > 5 && s < 6) || (s > 7 && s < 8.4);
    desk(c, 4, away ? "#86b6ff" : "#28324e");
    drawCat(c, x, 40, { legs: moving ? Math.floor(t / 120) % 2 : 0, flip: s > 5 || s < 2.4, tail: Math.floor(t / 500) % 2 });
  },
  // A torch in the dark, and files that light up.
  scout(c, t) {
    room(c, "#10132b", "#0a0c1c");
    const x = 8 + (Math.sin(t / 2600) * 0.5 + 0.5) * 34;
    const right = Math.cos(t / 2600) > 0;
    const from = right ? x + 14 : x + 1;
    c.fillStyle = "#ffe08a";
    for (let i = 0; i < 26; i++) {
      c.globalAlpha = 0.34 * (1 - i / 30);
      c.fillRect(Math.round(from + (right ? i : -i)), Math.round(28 - i * 0.55), 1, Math.round(4 + i * 0.95));
    }
    c.globalAlpha = 1;
    for (const [fx, fy, bug] of [[5, 12], [19, 22], [33, 10], [47, 20], [61, 12, true]]) {
      const lit = right ? fx > from - 2 && fx < from + 24 : fx < from + 2 && fx > from - 26;
      rect(c, lit ? (bug ? "#ef7f8e" : "#f6f1e7") : "#1d2143", [fx, fy, 7, 9]);
      rect(c, lit ? "#8b8375" : "#282d57", [fx + 1, fy + 2, 5, 1], [fx + 1, fy + 4, 4, 1], [fx + 1, fy + 6, 5, 1]);
    }
    drawCat(c, x, 42, { ink: COATS.scout, flip: right, legs: Math.floor(t / 150) % 2, tail: Math.floor(t / 400) % 2 });
    rect(c, "#d94f4f", [right ? x + 13 : x - 1, 29, 4, 2]);
  },
  // One plug, and one lamp after the other goes on.
  plug(c, t) {
    room(c, "#2c4447", "#1a2c2f");
    const s = (t / 1000) % 7;
    const on = s > 1.2;
    const colours = ["#86b6ff", "#63c176", "#ffd34e", "#ef7f8e", "#c9a9f5"];
    rect(c, "#0f1c1f", [10, 9, 54, 1]);
    colours.forEach((colour, i) => {
      const lit = on && s > 1.4 + i * 0.35;
      rect(c, "#0f1c1f", [13 + i * 11, 10, 1, 2]);
      rect(c, lit ? colour : "#3b5457", [11 + i * 11, 12, 5, 5], [12 + i * 11, 17, 3, 1]);
      if (lit) {
        c.globalAlpha = 0.16;
        rect(c, colour, [8 + i * 11, 10, 11, 12]);
        c.globalAlpha = 1;
      }
    });
    const push = clamp((s - 0.7) / 0.5) * 5;
    rect(c, "#f6f1e7", [58, 27, 7, 9]);
    rect(c, "#3b3b3b", [60, 29, 1, 2], [60, 32, 1, 2]);
    drawCat(c, 26 + push, 40, { flip: true, tail: Math.floor(t / 500) % 2, legs: s < 1.2 && s > 0.7 ? 1 : 0, shut: s > 3.6 && s < 4.6 });
    rect(c, "#d94f4f", [43 + push, 30, 7, 4]);
    rect(c, "#f6f1e7", [50 + push, 31, 3, 1], [50 + push, 33, 3, 1]);
    rect(c, "#d94f4f", [-40, 45, 84, 1], [43, 34, 1, 12]);
  },
  // Rain outside, a warm computer inside.
  home(c, t) {
    room(c, "#3b2a3e", "#241826");
    rect(c, "#6b4a63", [5, 5, 26, 22]);
    rect(c, "#131735", [6, 6, 24, 20]);
    c.fillStyle = "#5c74b8";
    for (let i = 0; i < 16; i++) c.fillRect(6 + ((i * 7) % 24), 6 + ((Math.floor(t / 55) + i * 9) % 18), 1, 2);
    rect(c, "#6b4a63", [17, 6, 1, 20]);
    rect(c, "#2b2d38", [40, 25, 26, 15]);
    rect(c, "#3a3d4c", [41, 26, 24, 1]);
    rect(c, "#7fd890", [43, 36, 2, 1]);
    rect(c, Math.floor(t / 240) % 3 ? "#ffb14e" : "#7a5426", [47, 36, 2, 1]);
    for (let i = 0; i < 5; i++) rect(c, "#1d1f28", [44 + i * 4, 29, 2, 4]);
    const breath = Math.floor(t / 1100) % 2;
    drawCat(c, 44, 25 + breath, { shut: true });
    rect(c, "#3b2a3e", [44, 25 + breath, 16, 1]);
    rect(c, "#2b2d38", [40, 25, 26, 2]);
    const z = Math.floor(t / 700) % 3;
    c.fillStyle = "#cdd6f5";
    for (let i = 0; i <= z; i++) {
      const [x, y] = [40 - i * 1, 12 - i * 5];
      rect(c, "#cdd6f5", [x, y, 3, 1], [x + 1, y + 1, 1, 1], [x, y + 2, 3, 1]);
    }
  },
};

// ---------- Three shops on a street. The pavement begins at line 64. ----------

const pavement = (c) => {
  rect(c, "#4a5078", [-60, 64, 240, 1]);
  rect(c, "#2b2f55", [-60, 65, 240, 7]);
  for (let x = -60; x < 180; x += 12) rect(c, "#22264a", [x, 65, 1, 7]);
};
const smoke = (c, x, y, t, colour) => {
  for (let i = 0; i < 4; i++) {
    const up = (t / 420 + i * 3) % 12;
    c.globalAlpha = 0.7 * (1 - up / 12);
    rect(c, colour, [x + Math.sin(up / 2 + i) * 2, y - up, 2 + (i % 2), 2]);
  }
  c.globalAlpha = 1;
};
const awning = (c, x, y, w, colour) => {
  for (let i = 0; i < w; i += 6) {
    rect(c, colour, [x + i, y, 3, 8]);
    rect(c, "#f6f1e7", [x + i + 3, y, 3, 8]);
  }
  rect(c, "#0b0c18", [x, y + 8, w, 1]);
};
/** Somebody looks out. */
const eyes = (c, x, y, t, i) => {
  if ((t + i * 900) % 4300 < 180) return;
  const look = Math.floor((t + i * 700) / 1700) % 2;
  rect(c, "#ffe08a", [x, y, 3, 3], [x + 5, y, 3, 3]);
  rect(c, "#0b0c18", [x + 1 + look, y + 1, 1, 1], [x + 6 + look, y + 1, 1, 1]);
};

Object.assign(SCENES, {
  // At home: the light is on, the curtains are half shut, nobody looks in.
  own(c, t) {
    pavement(c);
    rect(c, "#70453d", [16, 26, 68, 38]);
    for (let y = 28; y < 64; y += 4) rect(c, "#623a34", [16, y, 68, 1]);
    for (let i = 0; i < 17; i++) rect(c, i % 3 ? "#46304a" : "#533a57", [12 + i * 2.2, 26 - i, 76 - i * 4.4, 1]);
    rect(c, "#70453d", [66, 6, 7, 12]);
    smoke(c, 68, 4, t, "#cdd6f5");
    rect(c, "#f6e3bd", [23, 33, 32, 21]);
    rect(c, "#ffc26b", [25, 35, 28, 17]);
    rect(c, "#2b2d38", [36, 42, 14, 10]);
    rect(c, "#7fd890", [38, 49, 2, 1]);
    rect(c, Math.floor(t / 240) % 3 ? "#ff9d3e" : "#7a5426", [42, 49, 2, 1]);
    c.save();
    c.beginPath();
    c.rect(25, 35, 28, 17);
    c.clip();
    drawCat(c, 26, 52 + (Math.floor(t / 1100) % 2), { shut: true });
    c.restore();
    rect(c, "#d9664f", [25, 35, 4, 17], [49, 35, 4, 17], [25, 35, 28, 2]);
    rect(c, "#33211f", [62, 40, 14, 24]);
    rect(c, "#8a5a3c", [63, 41, 12, 23]);
    rect(c, "#ffd34e", [72, 52, 1, 2]);
    rect(c, "#d9664f", [88, 54, 7, 5]);
    rect(c, "#5a3b2a", [91, 59, 1, 5]);
  },
  // Soup for everybody. Upstairs, somebody writes down who came.
  kitchen(c, t) {
    pavement(c);
    rect(c, "#3f6158", [8, 10, 84, 54]);
    for (let y = 13; y < 64; y += 5) rect(c, "#36544c", [8, y, 84, 1]);
    rect(c, "#2a413b", [5, 7, 90, 4]);
    for (const [i, x] of [15, 42, 69].entries()) {
      rect(c, "#0f1c1a", [x, 15, 16, 10]);
      eyes(c, x + 4, 18, t, i);
    }
    awning(c, 10, 30, 60, "#e8b93c");
    rect(c, "#ffc26b", [12, 39, 56, 13]);
    drawCat(c, 16, 53, { ink: COATS.pale, flip: true, tail: Math.floor(t / 500) % 2 });
    rect(c, "#55586b", [42, 44, 16, 8]);
    rect(c, "#aab4be", [41, 43, 18, 2]);
    smoke(c, 48, 41, t, "#f6f1e7");
    rect(c, "#8a5a3c", [10, 51, 60, 3]);
    rect(c, "#2f4a43", [12, 54, 56, 10]);
    const step = Math.floor(t / 1600) % 2;
    drawCat(c, 76, 64, { tail: Math.floor(t / 400) % 2 });
    rect(c, "#f6f1e7", [73 - step, 59, 5, 2], [74 - step, 61, 3, 1]);
  },
  // A hotel: your own room and key, and the porter knows what is in the bags.
  hotel(c, t) {
    pavement(c);
    rect(c, "#34477c", [14, 4, 72, 60]);
    rect(c, "#273663", [11, 1, 78, 4]);
    for (let y = 9; y < 36; y += 10)
      for (let x = 20; x < 80; x += 12) {
        const on = (x * 7 + y * 3 + Math.floor(t / 2600)) % 5 < 2;
        rect(c, "#273663", [x - 1, y - 1, 8, 7]);
        rect(c, on ? "#ffc26b" : "#141b38", [x, y, 6, 5]);
      }
    awning(c, 32, 39, 36, "#5b8def");
    rect(c, "#ffc26b", [37, 48, 26, 16]);
    rect(c, "#8a5a3c", [49, 48, 2, 16], [37, 48, 1, 16], [62, 48, 1, 16]);
    rect(c, "#d94f4f", [30, 63, 40, 1]);
    drawCat(c, 68, 64, { ink: COATS.scout, tail: Math.floor(t / 600) % 2 });
    rect(c, "#d94f4f", [70, 51, 9, 2]);
    rect(c, "#ffd34e", [70, 53, 9, 1]);
    rect(c, "#8a5a3c", [18, 56, 11, 8]);
    rect(c, "#ffd34e", [22, 59, 3, 2]);
    rect(c, "#5a3b2a", [21, 54, 5, 2]);
  },
});

/** The cat on the lever, at `y` lines below the top. */
export function drawLever(c, y, t, { hop = 0, shut = false } = {}) {
  c.clearRect(0, 0, 44, 84);
  rect(c, "#141b2b", [30, 4, 8, 78]);
  rect(c, "#0b0f1a", [32, 6, 4, 74]);
  for (let i = 0; i < 4; i++) rect(c, "#f6e3bd", [39, 18 + i * 20, 5, 1]);
  const at = Math.round(y);
  rect(c, "#aab4be", [6, at, 28, 3]);
  rect(c, "#6d7a88", [6, at + 2, 28, 1]);
  rect(c, "#d94f4f", [30, at - 2, 8, 7], [31, at - 3, 6, 9]);
  rect(c, "#ff8a80", [32, at - 1, 2, 2]);
  drawCat(c, 9, at - hop, { tail: Math.floor(t / 700) % 2, shut, legs: hop > 1 ? 1 : 0 });
}

/** For the poster: the same cat, seen from close up and not amused. */
export function drawWarning(c) {
  rect(c, "#7c1f1a", [0, 0, 20, 14]);
  rect(c, "#b03a2e", [1, 1, 18, 12]);
  drawCat(c, 2, 13, {});
  rect(c, "#231812", [3, 5, 2, 1], [12, 5, 1, 1], [11, 5, 1, 1]);
}
