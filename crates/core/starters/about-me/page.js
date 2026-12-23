// Puts the words from knobs.js on the page and draws the picture at the top.

const LOOKS = {
  night: { paper: "#12121b", card: "#1d1d2b", text: "#f0eeeb", soft: "#b5b0c0", sky: ["#0b0b18", "#1a1838", "#33275a"], hill: "#1b2b33" },
  day: { paper: "#fff8ec", card: "#ffffff", text: "#2a2118", soft: "#6d6152", sky: ["#8cc7f5", "#b4dcf7", "#e2f0ea"], hill: "#7fb56a" },
  candy: { paper: "#fff0f5", card: "#ffffff", text: "#4a2140", soft: "#86597a", sky: ["#c9a4f0", "#f0b4dc", "#ffd3cf"], hill: "#f59ac0" },
};
const PEOPLE = {
  ghost: { ink: { b: "#f0eef8", d: "#c5c0dc", e: "#1c1420", p: "#f28ba5" }, half: ["......bb", "....bbbb", "...bbbbb", "..bbbbbb", "..bbbbbb", ".bbbebbb", ".bbbebbb", ".bbbebbb", ".bppbbbe", ".bbbbbbb", "bbbbbbbb", "bbbbbbbb", ".bbbbbbb", ".bbbbbbb", ".ddbbddb", ".d..dd.d"] },
  robot: { ink: { b: "#8fb3d9", l: "#cfe1f5", d: "#5f84ad", e: "#7ff0ff", k: "#1b2440", o: "#f2a65a" }, half: [".......o", ".......o", ".......d", "..llllll", ".bbbbbbb", ".bkkkkkk", "dbkkeekk", "dbkkeekk", "dbkkkkkk", ".bkkkkee", ".bbbbbbb", "...ddddd", "..bbbbbb", ".dbbbbbo", ".d.bbbbb", "...dd..."] },
  star: { ink: { w: "#f0eef8", d: "#b9b4c8", g: "#28385f", s: "#8fb3d9", r: "#e2574f", o: "#f4a254" }, half: ["....wwww", "..wwwwww", ".wwggggg", ".wgsgggg", "wwgsgggg", "wwgggggg", "wwgggggg", ".wgggggg", ".wwggggg", "..wwwwww", "...ddddd", "..wwwwww", ".dwwwwrr", ".dwwwwoo", ".d.wwwww", "...dd..."] },
  plant: { ink: { g: "#63c176", d: "#3f8f55", t: "#c9713f", o: "#e08d55", p: "#f28ba5", y: "#ffcf6b", e: "#1c1420" }, half: [".......p", "......pp", "......py", "......pp", ".......p", ".dg....g", "..gg...g", "..ggg..g", "...ggg.g", "....gggg", "..oooooo", "..oooooo", "...ttttt", "...ttett", "...ttttt", "....tttt"] },
};
const HELLOS = ["Hello! Nice that you are here.", "Hi again!", "That tickles.", "You really like this button."];

const look = () => LOOKS[knob("look", "night")] ?? LOOKS.night;
let clicks = 0;
let jumpAt = -9;
let talks = 0; // until when it says something
let sky;
const air = Array.from({ length: 34 }, () => [Math.random(), Math.random(), random(0.6, 1.4)]);

/** Small pictures for the things you like. A word on the left brings the picture on the right. */
const ICONS = [
  [/\b(game|play|snake|console|spiel|chess)/i, ["...........", ".ccccccccc.", "ccwcccccrcc", "cwwwccccccc", "ccwcccrcccc", "ccccccccccc", "cc.......cc", "c.........c", "..........."]],
  [/\b(cat|dog|pet|animal|horse|hamster|bunny)/i, ["..c.....c..", "..cc...cc..", "..ccccccc..", ".ccccccccc.", ".ckccccckc.", ".ckccccckc.", ".ccccrcccc.", "..ccwwwcc..", "..........."]],
  [/\b(rain|cloud|weather|storm|snow)/i, ["....www....", "..wwwwwww..", ".wwwwwwwww.", ".wwwwwwwww.", "...........", "..c..c..c..", ".c..c..c...", "...c..c..c.", "..........."]],
  [/\b(music|song|sing|guitar|piano|drum|band)/i, ["....cccccc.", "....cccccc.", "....c....c.", "....c....c.", "....c....c.", "..ccc..ccc.", ".cccc.cccc.", "..cc...cc..", "..........."]],
  [/\b(book|read|story|stories|write|writing|school|comic|manga)/i, ["...........", ".wwww.wwww.", ".wccw.wccw.", ".wwwwcwwww.", ".wccwcwccw.", ".wwwwcwwww.", ".ccccccccc.", "...........", "..........."]],
  [/\b(football|soccer|sport|ball|basketball|tennis)/i, ["....www....", "..wwkkkww..", ".wwwkkkwww.", ".wkwwkwwkw.", ".kkwwwwwkk.", ".wkwwwwwkw.", "..wwkwkww..", "....www....", "..........."]],
  [/\b(draw|paint|art|colour|color|photo|picture)/i, ["..ccccccc..", ".ccrcwcccc.", "ccccccccbcc", "ccwccccccc.", "ccccccc....", ".cccrccc...", "..cccccc...", "...........", "..........."]],
  [/\b(pizza|food|cook|bak|cake|chocolate|taco|cocoa|tea)/i, ["...w..w....", "..w..w.....", "...........", ".ccccccc...", ".cccccccwww", ".ccccccc..w", ".cccccccww.", "..ccccc....", "..........."]],
  [/\b(plant|garden|flower|tree|nature|forest)/i, ["....rrr....", "...rrwrr...", "....rrr....", ".....g.....", ".gg..g.gg..", "..gg.ggg...", "...ggg.....", ".....g.....", "..........."]],
  [/\b(star|space|moon|planet|science|rocket)/i, [".....c.....", "....ccc....", "....ccc....", ".ccccccccc.", "..ccccccc..", "...ccccc...", "..ccc.ccc..", "..c.....c..", "..........."]],
];
const LIKE = ["...........", "..cc...cc..", ".cwwc.cccc.", ".cwccccccc.", ".ccccccccc.", "..ccccccc..", "...ccccc...", "....ccc....", ".....c....."];
function icon(text, colour) {
  const rows = ICONS.find(([find]) => find.test(text))?.[1] ?? LIKE;
  const inks = { c: colour, w: "#ffffff", k: "#1c1420", r: "#f0637c", b: "#79aef5", g: "#63c176" };
  return sheet(13, 11, (to) => art(rows, 1, 1, inks, to));
}

/** Puts all the words on the page. */
function words_() {
  const inks = look();
  const colour = knob("colour", "#f4a254");
  const style = document.documentElement.style;
  for (const part of ["paper", "card", "text", "soft"]) style.setProperty(`--${part}`, inks[part]);
  style.setProperty("--colour", colour);
  $("#name").textContent = knob("name", "").trim() || "me";
  document.title = `${knob("name", "").trim() || "About me"}`;
  $("#line").textContent = knob("line", "");
  $("#now").textContent = knob("now", "");
  $("#now").previousElementSibling.hidden = !knob("now", "").trim();
  const things = knob("things", []).filter(([what]) => what?.trim());
  $("#things").previousElementSibling.hidden = !things.length;
  $("#things").replaceChildren(
    ...things.map(([what, why = ""]) => {
      const [item, text, title, more] = ["li", "div", "h3", "p"].map((name) => document.createElement(name));
      title.textContent = what;
      more.textContent = why;
      text.append(title, more);
      item.append(icon(what, colour), text);
      return item;
    }),
  );
}

/* ---------- The picture at the top ---------- */

function fit() {
  const sharp = window.devicePixelRatio || 1;
  const [wide, high] = [$("#scene").clientWidth * sharp, $("#scene").clientHeight * sharp];
  unit = Math.max(1, Math.floor(high / 46));
  [W, H] = [Math.ceil(wide / unit), Math.ceil(high / unit)];
  [canvas.width, canvas.height] = [W, H];
  canvas.style.width = `${(W * unit) / sharp}px`;
  canvas.style.height = `${(H * unit) / sharp}px`;
  drawSky();
}
function drawSky() {
  const inks = look();
  const dark = knob("look", "night") === "night";
  sky = sheet(W, H, (to) => {
    inks.sky.forEach((c, i) => box(0, (H * i) / 3.4, W, H, c, to));
    if (dark) for (let i = 0; i < W / 3; i++) box(random(0, W), random(0, H * 0.7), 1, 1, pick(["#efeae2", "#8f8bb8"]), to);
    oval(W * 0.82, H * 0.3, 5, 5, dark ? "#efe6cb" : "#fff3b8", to);
    for (const [size, part, speed] of [[13, 0.3, 17], [8, 0, 9]]) {
      for (let x = 0; x < W; x++) {
        const h = size + Math.sin(x / speed) * size * 0.3 + Math.sin(x / (speed * 0.37) + 2) * 1.2;
        box(x, H - h, 1, h + 1, part ? mix(inks.hill, inks.sky[2], 0.45) : inks.hill, to);
      }
    }
  });
}

function frame() {
  if (talks && now > talks) {
    $("#reply").textContent = "";
    talks = 0;
  }
  ctx.drawImage(sky, 0, 0);
  const kind = knob("air", "stars");
  for (const [i, [a, b, v]] of air.entries()) {
    if (kind === "none" || calm) break;
    if (kind === "stars") {
      if (i > 5) break;
      const part = (now * 0.28 * v + b) % 3;
      if (part > 1) continue;
      for (let t = 0; t < 7; t++) box(a * W * 1.3 - part * W * 0.5 + t, part * H - t * 0.6, 1, 1, t < 2 ? "#ffffff" : "#ffe6a077");
    } else if (kind === "snow") box((a * W + Math.sin(now * v + b * 9) * 4 + W) % W, (b * H + now * 6 * v) % H, 1, 1, "#ffffff");
    else if (i < 14) {
      const [x, y] = [a * W + Math.sin(now * v + b * 9) * 3, H - ((b * H + now * 6 * v) % (H + 5))];
      art(["r.r", "rrr", ".r."], x, y, { r: i % 2 ? "#f0637c" : "#ff9db0" });
    }
  }
  const x = Math.round(W / 2 - 9);
  const ground = H - 5;
  const jump = now - jumpAt < 0.4 ? Math.round(Math.sin(((now - jumpAt) / 0.4) * 3.14) * 9) : 0;
  const breath = calm ? 0 : Math.floor(now * 1.6) % 2;
  oval(x + 8, ground, 8, 1, "#00000044");
  const who = PEOPLE[knob("who", "cat")];
  if (who) {
    const floats = knob("who") === "ghost" ? 2 + breath : 0;
    art(both(who.half), x, ground - 16 - jump - floats, who.ink);
  } else drawCat(x, ground - 17 - jump, now - jumpAt < 1.4 ? "happy" : "idle");
}

$("#scene").addEventListener("click", () => {
  $("#reply").textContent = HELLOS[Math.min(clicks, HELLOS.length - 1)];
  clicks += 1;
  talks = now + 3;
  jumpAt = now;
  burst(W / 2, H - 16, knob("colour", "#f4a254"), 16, 24);
});
addEventListener("knob", (event) => {
  words_();
  if (event.detail?.id === "look") drawSky();
  if (["who", "colour"].includes(event.detail?.id)) {
    jumpAt = now;
    burst(W / 2, H - 14, knob("colour", "#f4a254"), 14, 20);
  }
});
addEventListener("resize", fit);
words_();
fit();
run(frame);
