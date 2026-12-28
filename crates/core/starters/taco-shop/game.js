// The game. What the knobs change is in knobs.js, the drawing tools are in tools.js.
// Guests come to the counter and want one to three things. Give them those before they leave.

const DAY = 40; // seconds until the door closes
const HEARTS = 5;

// What can be sold: 12 pixels wide, each letter is a colour from INK.
const FOOD = {
  taco: ["............", "....rgrg....", "..grggrggr..", ".yyyyyyyyyg.", ".yoyyyyoyyy.", "yyyyyyyyyyyy", "yyyoyyyyyoyy", "yyyyyyyyyyyy", ".oooooooooo.", "............"],
  nachos: ["..y....y....", ".yyy..yyy.y.", ".yryyyyryyyy", "yyyyryyyyyy.", ".gyyyygyyyg.", "bbbbbbbbbbbb", ".bbbbbbbbbb.", ".BBBBBBBBBB.", "..bbbbbbbb..", "............"],
  burrito: ["............", "..wwwwww....", ".wwlwwwwwg..", "wwwwwlwwrgr.", "wlwwwwwwgrg.", "sssssswwrgr.", "sSsssSswwg..", ".sSsssSww...", "..sssss.....", "............"],
  juice: [".......pp...", "......p.....", "...wwwwww...", "...wllllw...", "...wjjjjw...", "...wjljjw...", "...wjjjjw...", "...wjjjjw...", "....wwww....", "............"],
  cone: ["...ppppp....", "..pplpppp...", "..plppppp...", "..ppppppp...", ".wwwpwwpww..", "..ooooooo...", "...oyoyo....", "...ooooo....", "....oyo.....", ".....o......"],
  lolly: ["...bbbbb....", "..bblbbbb...", "..blbbbbb...", "..ppppppp...", "..pplpppp...", "..yyyyyyy...", "..yyyyyyy...", ".....o......", ".....o......", ".....o......"],
  sundae: [".....r......", "...wwwww....", "..wwwwwww.o.", ".ppppwoooo..", ".plpppooloo.", "bbbbbbbbbbb.", ".bllbbbbbb..", "..bbbbbbb...", "....bbb.....", "...bbbbb...."],
  cupcake: [".....r......", "....ppp.....", "...plppp....", "..pppppyp...", ".pyppppppp..", ".wwwwwwwww..", ".bBbBbBbBb..", "..BbBbBbB...", "..bBbBbBb...", "............"],
  donut: ["............", "..pppppppp..", ".pplpyppppp.", ".ppp....pyp.", ".pyp....ppp.", ".ppppypplpp.", ".oppppppppo.", "..oooooooo..", "............", "............"],
  cookie: ["............", "...ooooo....", "..ooSoooo...", ".oooooooSo..", ".oSooSoooo..", ".oooooooooo.", ".ooooSooSo..", "..oSooooo...", "...ooooo....", "............"],
  cocoa: ["...w..w.....", "..w..w......", "...w..w.....", ".wwwwwwww...", ".wSSwSSSwww.", ".bbbbbbbb.b.", ".bblbbbbb.b.", ".bbbbbbbbb..", "..bbbbbb....", "............"],
  red: ["....oooo....", ".....ww.....", ".....ww.....", "....wrrw....", "...wrrrrw...", "..wrlrrrrw..", "..wrrrrlrw..", "..wrrrrrrw..", "...wwwwww...", "............"],
  blue: ["....oooo....", ".....ww.....", "....wwww....", "....wbbw....", "....wlbw....", "....wbbw....", "....wblw....", "....wbbw....", "....wwww....", "............"],
  green: [".....oo.....", ".....ww.....", "...wwwwww...", "..wggggggw..", "..wglggggw..", "...wggggw...", "....wggw....", "...wggggw...", "...wwwwww...", "............"],
  shroom: ["....rrrr....", "..rrwwrrrr..", ".rrrwwrrwrr.", ".rrrrrrrrrr.", ".wrrrrwrrrw.", "....llll....", "....lSlS....", "....llll....", "...llllll...", "............"],
};
const INK = { y: "#ffcf6b", o: "#c98f45", r: "#e2574f", g: "#63c176", b: "#79aef5", B: "#4f86d6", w: "#f7f4ee", l: "#fff6dd", s: "#b9b4c8", S: "#6b4630", p: "#f28ba5", j: "#f4a254" };
const SHOPS = {
  taco: ["taco", "nachos", "burrito", "juice"],
  ice: ["cone", "lolly", "sundae", "juice"],
  cake: ["cupcake", "donut", "cookie", "cocoa"],
  magic: ["red", "blue", "green", "shroom"],
};
const NAMES = { taco: "Taco", nachos: "Nachos", burrito: "Burrito", juice: "Juice", cone: "Cone", lolly: "Lolly", sundae: "Sundae", cupcake: "Cupcake", donut: "Donut", cookie: "Cookie", cocoa: "Cocoa", red: "Red", blue: "Blue", green: "Green", shroom: "Mushroom" };

// The guests: the left half of the head, a is the fur, d darker, l lighter.
const GUESTS = [
  { a: "#e9e2ee", d: "#b9adc6", l: "#ffffff", half: ["..aa....", "..apa...", "..apa...", "..apa...", "..aaaaaa", ".aaaaaaa", ".aaaaaaa", ".aaaaaaa", ".apaaaap", ".aaaalll", "..aaalll", "...aaaaa"] },
  { a: "#a8764e", d: "#7c5232", l: "#e3c49d", half: ["........", ".aaa....", "adda....", "adaaaaaa", ".aaaaaaa", ".aaaaaaa", ".aaaaaaa", ".aaaalll", ".aaallSS", ".aaallll", "..aaalll", "...aaaaa"] },
  { a: "#63c176", d: "#3f8f55", l: "#c9f2c4", half: ["........", "..aaaa..", ".aaaaaa.", ".aaaaaaa", ".aaaaaaa", ".aaaaaaa", ".aaaaaaa", ".aaaaaaa", ".apaaaaa", ".aaSSSSS", "..alllll", "...aaaaa"] },
  { a: "#9fb3c8", d: "#6b829b", l: "#eef4fa", half: ["..a.....", ".apa....", ".appa...", ".aaaaadd", "aaaaaaad", "aaaaaaaa", "aaaaaaaa", "aaaaaaaa", "aapaaaap", "daaaalle", ".aaaalll", "..aaaaaa"] },
  { a: "#e8834a", d: "#8d4524", l: "#fff0dc", half: [".d......", ".dd.....", ".ada....", ".aaaaaaa", ".aaaaaaa", "aaaaaaaa", "aaaaaaaa", "laaaaaaa", "llaaaaaa", ".lllllSS", "..llllll", "....llll"] },
];
const SHIRTS = ["#5a6fd8", "#d65f8a", "#4d9a7c", "#d99a3e", "#8a63c4", "#4a4766"];
const HEART = ["rr.rr", "rwrrr", "rrrrr", ".rrr.", "..r.."];
const UPGRADES = [
  { id: "hands", name: "Faster hands", cost: 25 },
  { id: "music", name: "Soft music: they wait longer", cost: 30 },
  { id: "neon", name: "Neon sign: bigger tips", cost: 35 },
];

let guests = [];
let flying = []; // food on its way to a guest
let ready = {}; // when each thing can be made again
let later = []; // taps that came a moment too early
let money = 0;
let earned = 0; // on this day
let total = 0; // in this whole game
let hearts = HEARTS;
let day = 1;
let clock = 0;
let nextGuest = 0;
let served = 0;
let lost = 0;
let row = 0;
let own = { hands: 0, music: 0, neon: 0 };
let state = "before"; // "before", "open", "between" or "closed"
let mood = "idle";
let moodEnd = 0;
let best = load("shop-best", 0);
let street;

const goods = () => SHOPS[knob("theme", "taco")] ?? SHOPS.taco;
const cooking = () => 0.75 / (1 + own.hands * 0.45);
const wait = () => (7 + knob("patience", 5) * 2.2) * (1 + own.music * 0.25) * (1 - knob("price", 3) * 0.025);
const pause = () => clamp(5.2 - knob("rush", 4) * 0.32 - day * 0.22 + knob("price", 3) * 0.12, 1.1, 6);
const counter = () => H - inPixels($("#tray").offsetHeight) - 16;
/** The cook peeks over the counter between two guests. */
const cookX = () => Math.round((spotX(1) + spotX(2)) / 2);
const besideCard = () => innerWidth > 900;
const spotX = (i) => Math.round(W / 2 + (i - 1) * Math.min(48, W * 0.325));

/* ---------- Rules ---------- */

function newGame() {
  [money, total, hearts, day] = [0, 0, HEARTS, 1];
  own = { hands: 0, music: 0, neon: 0 };
}
function openShop() {
  if (state === "before" || state === "closed") newGame();
  else day += 1;
  [guests, flying, later, ready] = [[], [], [], {}];
  [earned, served, lost, row, clock] = [0, 0, 0, 0, DAY];
  nextGuest = 0.4;
  state = "open";
  hideCard();
  tell("playing", total, "$");
  showBar();
  sound([523, 659, 784], 0.09);
}

function comeIn() {
  const spots = cardOpen() && besideCard() ? [1, 2] : [0, 1, 2]; // not behind the card
  const free = spots.filter((i) => !guests.some((g) => g.spot === i));
  if (!free.length) return;
  const many = Math.random() < 0.25 + day * 0.05 ? 3 : Math.random() < 0.6 ? 2 : 1;
  const spot = pick(free);
  const wants = Array.from({ length: day === 1 && served < 2 ? 1 : many }, () => ({ what: Math.floor(Math.random() * 4) }));
  const look = pick(GUESTS);
  guests.push({ spot, wants, look, shirt: pick(SHIRTS), x: spot < 1 ? -20 : W + 20, left: 1, mood: "idle", going: 0, bounce: -9 });
}

/** You tapped one of the four things. */
function make(i) {
  const button = $("#tray").children[i];
  if (state !== "open" || !button) return;
  if ((ready[i] ?? 0) > now) {
    if (later.length < 2) later.push(i);
    return;
  }
  // The guest who has waited longest gets it.
  const guest = guests
    .filter((g) => !g.going && g.wants.some((w) => w.what === i && !w.given))
    .sort((a, b) => a.left - b.left)[0];
  if (!guest) {
    row = 0;
    button.classList.remove("no");
    void button.offsetWidth;
    button.classList.add("no");
    sound([180], 0.1);
    return;
  }
  ready[i] = now + cooking();
  const want = guest.wants.find((w) => w.what === i && !w.given);
  want.given = true;
  flying.push({ what: i, guest, want, from: now, x: cookX() });
  sound([440 + i * 70], 0.05);
}

function arrive({ guest, want, what }) {
  want.there = true;
  guest.bounce = now;
  guest.left = Math.min(1, guest.left + 0.12);
  burst(guest.x, counter() - 14, INK[FOOD[goods()[what]].join("").match(/[a-z]/i)?.[0]] ?? "#ffe6a0", 6, 10);
  if (!guest.wants.every((w) => w.there)) return;
  row += 1;
  served += 1;
  const tip = Math.round(guest.left * (1 + own.neon) * 2 + Math.min(row, 10) * 0.3);
  const pays = guest.wants.length * knob("price", 3) + tip;
  money += pays;
  earned += pays;
  total += pays;
  // Behind the card the shop only shows itself: nobody plays yet, or not any more.
  if (state === "open") tell("playing", total, "$");
  guest.mood = "happy";
  guest.going = now;
  rise(`$${pays}`, guest.x, counter() - 46, "#a5f0b5");
  burst(guest.x, counter() - 30, "#ffe6a0", 12, 20);
  [mood, moodEnd] = ["happy", now + 0.9];
  sound([784, 988, 1319], 0.06);
  showBar(true);
}

function leave(guest) {
  guest.going = now;
  guest.mood = "angry";
  row = 0;
  if (state !== "open") return;
  lost += 1;
  hearts -= 1;
  [mood, moodEnd] = ["sad", now + 1.4];
  shake(0.25);
  sound([220, 165], 0.14);
  showBar();
  if (hearts <= 0) endDay();
}

function endDay() {
  const over = hearts <= 0;
  state = over ? "closed" : "between";
  for (const g of guests) g.going ||= now;
  const shop = knob("name", "Taco shop") || "The shop";
  if (over) {
    tell("over", total, "$", "shop-best");
    const record = total > best;
    if (record) save("shop-best", (best = total));
    fillShop();
    showCard("Closed", `${shop} made $${total} in ${day} ${day === 1 ? "day" : "days"}. ${record ? `That is your best so far${prefs.name ? `, ${prefs.name}` : ""}!` : `Your best is $${best}.`}`, "Open again");
    return;
  }
  if (!lost && hearts < HEARTS) hearts += 1;
  showBar();
  fillShop();
  showCard(`Day ${day} done`, `$${earned} from ${served} ${served === 1 ? "guest" : "guests"}. ${lost ? `${lost} left hungry.` : "Nobody left hungry!"}`, `Day ${day + 1}`);
  burst(W / 2, H / 3, "#ffc774", 40, 30);
  sound([523, 659, 784, 1047], 0.09);
}

/** Between two days money can be spent. */
function fillShop() {
  const cost = (u) => Math.round((u.cost * (1 + own[u.id] * 0.9) * knob("price", 3)) / 3);
  $("#shop").replaceChildren(
    ...(state === "between" ? UPGRADES : []).map((u) => {
      const button = document.createElement("button");
      const full = own[u.id] >= 3;
      const [name, price] = [document.createElement("span"), document.createElement("b")];
      name.textContent = `${u.name}${own[u.id] ? ` (${own[u.id]})` : ""}`;
      price.textContent = full ? "All" : `$${cost(u)}`;
      button.append(name, price);
      button.disabled = full || money < cost(u);
      button.addEventListener("click", () => {
        money -= cost(u);
        own[u.id] += 1;
        sound([659, 880], 0.07);
        showBar();
        fillShop();
      });
      return button;
    }),
  );
}

/** Behind the card the shop runs by itself. */
function think() {
  if (now % 1.1 > 0.02) return;
  const guest = guests.find((g) => !g.going && g.wants.some((w) => !w.given) && Math.abs(g.x - spotX(g.spot)) < 2);
  const want = guest?.wants.find((w) => !w.given);
  if (!want) return;
  want.given = true;
  flying.push({ what: want.what, guest, want, from: now, x: cookX() });
}

function showBar(up) {
  $("#score").textContent = money;
  $("#day").textContent = `Day ${day}`;
  const heart = drawing(HEART, { r: "#f0637c", w: "#ffc2cd" });
  $("#lives").replaceChildren(...Array.from({ length: Math.max(0, hearts) }, () => sheet(5, 5, (to) => to.drawImage(heart, 0, 0))));
  if (!up) return;
  $("#score").classList.remove("up");
  void $("#score").offsetWidth;
  $("#score").classList.add("up");
}

function fillTray() {
  $("#tray").replaceChildren(
    ...goods().map((id, i) => {
      const button = document.createElement("button");
      const [bar, name] = [document.createElement("i"), document.createElement("span")];
      name.textContent = NAMES[id];
      button.append(sheet(12, 10, (to) => art(FOOD[id], 0, 0, INK, to)), name, bar);
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        make(i);
      });
      button.addEventListener("click", (event) => {
        if (!event.detail) make(i); // from the keyboard
      });
      return button;
    }),
  );
}

/* ---------- Drawing ---------- */

function drawStreet() {
  street = sheet(W, H, (to) => {
    const floor = counter() - 6;
    for (let y = 0; y < H; y++) box(0, y, W, 1, ["#10102a", "#19173b", "#241f4c", "#31285c", "#43305f"][Math.min(4, Math.floor((y / floor) * 5))], to);
    for (let i = 0; i < W / 3; i++) box(random(0, W), random(0, floor * 0.6), 1, 1, pick(["#efeae2", "#8f8bb8"]), to);
    if (floor > 90) oval(W * 0.13, Math.max(inPixels(48) + 24, floor * 0.3), 8, 8, "#efe6cb", to);
    for (let x = -4; x < W; ) {
      const [w, h] = [Math.round(random(16, 30)), Math.round(random(0.35, 0.72) * floor)];
      box(x, floor - h, w, H, "#1b1a3c", to);
      for (let y = floor - h + 4; y < floor - 4; y += 6) for (let a = x + 3; a < x + w - 4; a += 6) if (Math.random() > 0.62) box(a, y, 3, 3, pick(["#ffc774", "#c98f45", "#6a5f94"]), to);
      x += w + 1;
    }
    box(0, floor, W, H, "#2c2744", to);
  });
}

function drawAwning() {
  const [top_, ink] = [inPixels(48), knob("colour", "#e2574f")];
  const wave = calm ? 0 : Math.sin(now * 1.4);
  for (let x = -4, i = 0; x < W; x += 10, i++) {
    const colour = i % 2 ? "#f4ede1" : ink;
    box(x, top_, 10, 9, colour);
    const low = Math.round(Math.sin(i * 0.9 + wave) * 0.6);
    box(x + 1, top_ + 9, 8, 2 + low, colour);
    box(x + 2, top_ + 11 + low, 6, 1, colour);
    box(x, top_ + 8, 10, 1, mix(colour, "#1c1420", 0.25));
  }
}
const picSize = (name) => {
  let size = 10;
  while (size > 7 && letters(name, size, "#ffe6a0").width > W - 16) size--;
  return size;
};

function drawGuest(g) {
  const base = counter();
  const walks = g.going ? now - g.going > 0.5 : Math.abs(g.x - spotX(g.spot)) > 1;
  const hop = walks ? Math.abs(Math.round(Math.sin(now * 11 + g.spot) * 2)) : now - g.bounce < 0.3 ? Math.round(Math.sin(((now - g.bounce) / 0.3) * 3.1) * 4) : 0;
  const angry = g.mood === "angry" || (!g.going && g.left < 0.3);
  const x = Math.round(g.x + (angry && !calm && !walks ? Math.sin(now * 40) * 0.7 : 0));
  const y = base - 27 - hop;
  const { a, d, l, half } = g.look;
  box(x - 7, y + 11, 14, 24, g.shirt);
  box(x - 8, y + 13, 16, 24, g.shirt);
  box(x - 8, y + 16, 2, 20, mix(g.shirt, "#1c1420", 0.3));
  box(x + 6, y + 16, 2, 20, mix(g.shirt, "#1c1420", 0.3));
  box(x - 3, y + 11, 6, 2, mix(g.shirt, "#ffffff", 0.35));
  const red = angry ? 0.28 : 0;
  art(both(half), x - 8, y, { a: mix(a, "#e2414f", red), d, l, p: "#f28ba5", S: "#1c1420", e: "#1c1420" });
  for (const eye of [-5, 3]) {
    if (g.mood === "happy") {
      box(x + eye, y + 6, 2, 1, "#1c1420");
      box(x + eye - 1, y + 7, 1, 1, "#1c1420");
      box(x + eye + 2, y + 7, 1, 1, "#1c1420");
      continue;
    }
    box(x + eye, y + 5, 2, 3, "#1c1420");
    box(x + eye + 1, y + 5, 1, 1, "#ffffff");
    if (angry) {
      box(x + eye + (eye < 0 ? -1 : 0), y + 3, 3, 1, "#1c1420");
      box(x + eye + (eye < 0 ? 1 : 0), y + 4, 1, 1, "#1c1420");
    }
  }
  if (g.going || walks) return;
  // The bubble: what is still missing, and how long the guest will wait.
  const open = g.wants.filter((w) => !w.there);
  const each = W < 150 ? 12 : 14;
  const w = open.length * each + (W < 150 ? 1 : 3);
  const [bx, by] = [Math.round(x - w / 2), y - 21];
  box(bx, by - 1, w, 19, "#f7f4ee");
  box(bx - 1, by, w + 2, 17, "#f7f4ee");
  box(x - 1, by + 18, 3, 1, "#f7f4ee");
  box(x, by + 19, 1, 1, "#f7f4ee");
  open.forEach((want, i) => {
    ctx.globalAlpha = want.given ? 0.35 : 1;
    art(FOOD[goods()[want.what]], bx + (W < 150 ? 1 : 2) + i * each, by + 1, INK);
    ctx.globalAlpha = 1;
  });
  box(bx + 1, by + 13, w - 2, 3, "#d3ccc0");
  box(bx + 1, by + 13, (w - 2) * g.left, 3, g.left > 0.55 ? "#4fb06a" : g.left > 0.3 ? "#e9a13b" : "#e2414f");
}

function drawCounter() {
  const y = counter();
  box(0, y, W, H, "#7a4b45");
  box(0, y, W, 3, "#c98a5e");
  box(0, y + 3, W, 1, "#4f2f33");
  for (let x = 6; x < W; x += 18) box(x, y + 4, 1, H, "#693f3d");
  // The name of the shop hangs on the counter.
  const name = knob("name", "Taco shop").trim();
  if (!name) return;
  const picture = letters(name, picSize(name), "#ffe6a0");
  const [w, h] = [picture.width + 8, 13];
  const x = Math.round((W - w) / 2);
  box(x, y + 2, w, h, "#1c1828");
  box(x + 1, y + 3, w - 2, h - 2, own.neon && Math.floor(now * 2) % 2 ? "#6b2f57" : "#2f2944");
  ctx.drawImage(picture, x + 4, y + 2);
}

function frame(step) {
  if (state === "open") {
    clock -= step;
    if (clock <= 0 && !guests.length) endDay();
    for (const i of later.filter((one) => (ready[one] ?? 0) <= now)) {
      later.splice(later.indexOf(i), 1);
      make(i);
    }
    $("#day").textContent = clock > 0 ? `Day ${day} · ${Math.ceil(clock)}` : "Last guests";
  } else if (state === "before") think();
  const comes = state === "before" || (state === "open" && clock > 0);
  nextGuest -= step;
  if (comes && nextGuest <= 0) {
    comeIn();
    nextGuest = pause() * random(0.7, 1.3) * (guests.length ? 1 : 0.4);
  }
  for (const g of guests) {
    if (g.going && now - g.going > 0.5) g.x += (g.spot < 1 ? -1 : 1) * step * 90;
    else if (!g.going) {
      const to = spotX(g.spot);
      const far = to - g.x;
      g.x = Math.abs(far) < 2 ? to : g.x + Math.sign(far) * step * 95;
      if (g.x === to && !g.wants.every((w) => w.given)) g.left -= step / wait();
      if (g.left <= 0) leave(g);
    }
  }
  guests = guests.filter((g) => !g.going || (g.x > -24 && g.x < W + 24));

  ctx.drawImage(street, 0, 0);
  for (const g of guests) drawGuest(g);
  if (now > moodEnd) mood = "idle";
  drawCat(cookX() - 8, counter() - 10, mood, knob("cook", "ginger"));
  drawCounter();
  for (const f of flying) {
    const part = clamp((now - f.from) / 0.32, 0, 1);
    const x = f.x + (f.guest.x - f.x) * part;
    const y = counter() + 6 - Math.sin(part * 2.4) * 34;
    art(FOOD[goods()[f.what]], x - 6, y, INK);
    if (part === 1) arrive(f);
  }
  flying = flying.filter((f) => now - f.from < 0.32);
  drawAwning();
  [...$("#tray").children].forEach((button, i) => {
    const left = clamp(((ready[i] ?? 0) - now) / cooking(), 0, 1);
    button.lastChild.style.transform = `scaleX(${left})`;
  });
}

/* ---------- Keys and knobs ---------- */

addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    if (!cardReady() || event.target.closest?.("#shop")) return;
    event.preventDefault();
    return openShop();
  }
  if (!event.repeat && "1234".includes(event.key)) make(Number(event.key) - 1);
});
$("#play").addEventListener("click", openShop);

const hello = () => showCard(knob("name", "Taco shop") || "My shop", "Tap what the guests want, or press 1 to 4. Be quick: every guest who leaves costs a heart.", "Open");
addEventListener("knob", (event) => {
  const id = event.detail?.id;
  if (id === "theme") {
    fillTray();
    burst(W / 2, counter(), "#ffe6a0", 20, 30);
  }
  if (id === "name" && state === "before") hello();
  if (id === "price" && state === "between") fillShop();
  if (id === "price") rise(`$${knob("price", 3)} each`, W / 2, counter() - 20, "#a5f0b5");
  if (id === "patience") for (const g of guests) g.left = 1;
  if (id === "rush") nextGuest = Math.min(nextGuest, 0.3);
  if (id === "cook") burst(cookX(), counter() - 6, "#ffc774", 12);
  if (id === "sound") sound([523, 659, 784]);
});

fillTray();
// The guests with their bubbles need 76 big pixels between the bar and the tray.
fitScreen(() => {
  const free = Math.max(80, innerHeight - 48 - $("#tray").offsetHeight);
  return [120, (76 * innerHeight) / free];
}, drawStreet);
showBar();
hello();
run(frame);
