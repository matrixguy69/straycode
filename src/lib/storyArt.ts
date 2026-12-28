/**
 * Small drawings for the choices of our own starters, after the drawings in the
 * games themselves. A choice without one is only its word: a game somebody made
 * looks however it looks, and nobody has drawn that.
 */
import { CAT, INK } from "./brand";
import type { Choice } from "./playKnobs";

/** How large one is drawn, in pixels of its own. Its frame may show less of it. */
export const ART = { w: 80, h: 32 };

type To = CanvasRenderingContext2D;
type Paint = (c: To) => void;

const box = (c: To, x: number, y: number, w: number, h: number, colour: string) => {
  c.fillStyle = colour;
  c.fillRect(x, y, w, h);
};
const art = (c: To, rows: string[], x: number, y: number, ink: Record<string, string>) => {
  rows.forEach((row, j) => {
    [...row].forEach((letter, i) => {
      const colour = ink[letter];
      if (colour) box(c, x + i, y + j, 1, 1, colour);
    });
  });
};
const middle = (c: To, rows: string[], ink: Record<string, string>, down = 0) =>
  art(c, rows, (ART.w - (rows[0]?.length ?? 0)) >> 1, ((ART.h - rows.length) >> 1) + down, ink);
const both = (half: string[]) => half.map((row) => row + [...row].reverse().join(""));

// ---------- Snake ----------

const LAWNS = {
  garden: { a: "#12291c", b: "#17331f", tuft: "#2f6a42", edge: "#3f8f55" },
  space: { a: "#13122b", b: "#191838", tuft: "#6f6bb0", edge: "#6a62c4" },
  beach: { a: "#5a4630", b: "#644f37", tuft: "#8d7350", edge: "#d6a765" },
};
const lawn = (c: To, place: keyof typeof LAWNS = "garden") => {
  const p = LAWNS[place];
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 9; x++) {
      const [px, py] = [x * 10 - 5, y * 10 - 9];
      box(c, px, py, 10, 10, (x + y) % 2 ? p.a : p.b);
      const kind = (x * 7 + y * 13 + x * y * 3) % 11;
      if (place === "space") {
        if (kind < 3) box(c, px + 2 + kind * 2, py + 7 - kind * 2, 1, 1, kind ? p.tuft : "#efe6cb");
      } else if (kind === 1)
        for (const i of [0, 1, 2])
          box(c, px + 3 + i * 2, py + (i === 1 ? 5 : 6), 1, i === 1 ? 3 : 2, p.tuft);
    }
};
const SNACK_INK = {
  r: "#f0817c",
  w: "#ffc9c4",
  b: "#8a5a3c",
  g: "#63c176",
  f: "#79aef5",
  k: "#0b0b18",
  s: "#c9e0ff",
  p: "#f28ba5",
  y: "#ffe6a0",
  o: "#c98f45",
};
const SNACKS = {
  apple: "....bg.. ....b... ..rrrrr. .rwrrrrr .rwrrrrr .rrrrrrr ..rrrrr. ...r.r..",
  fish: "........ ..ff...f .ffff.ff fkffffff ffffffff .fsss.ff ..ss...f ........",
  donut: "........ ..pppp.. .pypppp. ppp..ppy pyp..ppp .ppppyp. ..oooo.. ........",
};
/** Twice as large, or it would be a crumb. */
const snack =
  (kind: keyof typeof SNACKS): Paint =>
  (c) => {
    lawn(c);
    box(c, 34, 23, 12, 2, "#00000055");
    const rows = SNACKS[kind].split(" ").flatMap((r) => {
      const wide = [...r].map((l) => l + l).join("");
      return [wide, wide];
    });
    middle(c, rows, SNACK_INK);
  };
const place =
  (at: keyof typeof LAWNS): Paint =>
  (c) => {
    lawn(c, at);
    box(c, 0, 0, ART.w, 5, "#0d0d15");
    box(c, 0, 5, ART.w, 2, LAWNS[at].edge);
    art(c, SNACKS.apple.split(" "), 50, 14, SNACK_INK);
  };
const crawler =
  (kind: "snake" | "cat" | "train"): Paint =>
  (c) => {
    lawn(c);
    const [ink, low, light] = {
      snake: ["#63c176", "#4d8d5b", "#9ed8a9"],
      cat: ["#f4a254", "#af7443", "#f8c593"],
      train: ["#e2574f", "#a33f3f", "#ec918c"],
    }[kind] as [string, string, string];
    const y = 11;
    for (let i = 3; i > 0; i--) {
      const x = 47 - i * 10;
      const end = i === 3 ? 2 : 1;
      box(c, x + end, y + end, 10 - end, 11 - 2 * end, low);
      box(c, x + end, y + end, 10 - end, 10 - 2 * end, ink);
      if (kind === "train") {
        box(c, x + 9, y + 1, 2, 9, LAWNS.garden.a);
        box(c, x + 9, y + 5, 2, 2, INK.e ?? "");
        box(c, x + 3, y + 3, 4, 3, i === 3 ? ink : "#ffe6a0");
      } else {
        box(c, x + 9, y + 1, 3, 9, low);
        box(c, x + 9, y + 1, 3, 8, ink);
        if (kind === "cat") for (const a of [3, 6]) box(c, x + a, y + 1, 1, 4, low);
        else if (i % 2) box(c, x + 3, y + 3, 3, 2, light);
      }
    }
    const x = 47;
    if (kind === "cat")
      for (const a of [0, 8]) {
        box(c, x + a, y - 2, 2, 3, ink);
        box(c, x + a + (a ? 0 : 1), y - 1, 1, 1, "#f28ba5");
      }
    box(c, x + 1, y, 8, 10, ink);
    box(c, x, y + 1, 10, 8, ink);
    box(c, x + 1, y + 9, 8, 1, low);
    if (kind === "train") {
      box(c, x + 2, y + 2, 6, 3, "#bfe3ff");
      box(c, x + 4, y - 2, 3, 3, low);
      box(c, x + 4, y + 7, 2, 2, "#ffe6a0");
    } else if (kind === "cat") {
      for (const e of [2, 6]) box(c, x + e, y + 3, 2, 3, INK.e ?? "");
      for (const e of [3, 7]) box(c, x + e, y + 3, 1, 1, "#ffffff");
      box(c, x + 4, y + 6, 2, 1, "#f28ba5");
      box(c, x + 3, y + 7, 4, 1, "#ffe6c4");
    } else {
      for (const e of [3, 7]) {
        box(c, x + e, y + 2, 2, 3, "#ffffff");
        box(c, x + e + 1, y + 3, 1, 2, INK.e ?? "");
      }
      box(c, x + 10, y + 6, 2, 1, "#f0637c");
    }
  };

// ---------- Cats, and who else runs ----------

const wall = (c: To, colour = "#2a2745", dots = "#37335a") => {
  box(c, 0, 0, ART.w, ART.h, colour);
  for (let y = 3; y < ART.h; y += 8) for (let x = 3; x < ART.w; x += 8) box(c, x, y, 1, 1, dots);
};
const FURS = {
  ginger: {},
  night: { b: "#5b5474", d: "#3d3754", l: "#a9a2c4", e: "#ffe08a", w: "#fff6d0" },
  grey: { b: "#9fb3c8", d: "#6b829b", l: "#eef4fa" },
  cream: { b: "#f3e7d3", d: "#c9a97f", l: "#ffffff" },
};
const cat =
  (fur: keyof typeof FURS): Paint =>
  (c) => {
    wall(c);
    middle(c, CAT, { ...INK, ...FURS[fur] });
  };
const RUNNERS = {
  dog: {
    ink: { o: "#b98a5e", d: "#7c5636", c: "#f0dcc0" },
    rows: "................ .........oooooo. oo.......ddoooo. .o.......ddkook. .oooooooooddoopp .oooodddoooccccc .oooodddooooooo. ..ooccccoooo.... ..oo......oo.... .oo........oo...",
  },
  frog: {
    ink: { o: "#63c176", d: "#3f8f55", c: "#c9f2c4" },
    rows: "..........oo..oo .........okoooko .........ooooooo ....ooooooooooo. ..oodooooooppoo. .oooodoooocccco. .oodoooooooooo.. ..ooccccoooo.... ..oo......oo.... .oo........oo...",
  },
};
const runner =
  (who: keyof typeof RUNNERS): Paint =>
  (c) => {
    wall(c);
    middle(c, RUNNERS[who].rows.split(" "), { k: INK.e ?? "", p: "#f28ba5", ...RUNNERS[who].ink });
  };

// ---------- Weather, and what is outside ----------

const night = (c: To, sky = "#17173a") => {
  box(c, 0, 0, ART.w, ART.h, sky);
  for (let x = 4; x < ART.w; x += 13) box(c, x, 3 + ((x * 7) % 11), 1, 1, "#cfd3ee");
};
const moon = (c: To) => {
  box(c, 45, 4, 6, 10, "#efe6cb");
  box(c, 43, 6, 10, 6, "#efe6cb");
};
const roofs = (c: To, colour = "#2c2a55") => {
  for (let x = 0; x < ART.w; x += 20) {
    box(c, x, 22, 12, 10, colour);
    box(c, x + 12, 25, 8, 7, colour);
    box(c, x + 4, 25, 2, 2, "#ffc774");
  }
};
const weather =
  (kind: "clear" | "rain" | "snow" | "wind" | "fog"): Paint =>
  (c) => {
    night(c);
    if (kind !== "rain") moon(c);
    roofs(c);
    for (let i = 0; i < 26; i++) {
      const [x, y] = [(i * 29) % ART.w, (i * 17) % ART.h];
      if (kind === "rain") box(c, x, y, 1, 4, i % 3 ? "#79aef5" : "#a9cbff");
      if (kind === "snow") box(c, x, y, i % 3 ? 1 : 2, i % 3 ? 1 : 2, "#ffffff");
      if (kind === "wind" && i % 2)
        box(
          c,
          x,
          y,
          i % 4 === 1 ? 3 : 2,
          i % 4 === 1 ? 1 : 2,
          ["#f4a254", "#d9643f", "#ffc774"][i % 3] ?? "",
        );
    }
    if (kind === "fog")
      for (const [y, h] of [
        [6, 3],
        [12, 4],
        [19, 3],
        [25, 5],
      ] as const)
        box(c, 0, y, ART.w, h, "#b7b4cc66");
  };
const outside =
  (kind: "night" | "day" | "space" | "rain"): Paint =>
  (c) => {
    if (kind === "rain") return weather("rain")(c);
    if (kind === "day") {
      box(c, 0, 0, ART.w, ART.h, "#79b7f5");
      box(c, 45, 5, 7, 7, "#ffe08a");
      box(c, 26, 12, 12, 3, "#ffffff");
      box(c, 29, 10, 6, 2, "#ffffff");
      box(c, 0, 24, ART.w, 8, "#4d9a5e");
      return;
    }
    night(c, kind === "space" ? "#0d0b22" : undefined);
    if (kind === "night") {
      moon(c);
      return roofs(c);
    }
    box(c, 34, 9, 12, 14, "#a98be8");
    box(c, 33, 11, 14, 10, "#a98be8");
    box(c, 28, 15, 24, 2, "#ffc774");
  };

// ---------- Night drive ----------

const ROADS = {
  city: { sky: ["#17143a", "#33235a", "#5b2f6e"], land: "#191933", hill: "#16152f" },
  forest: { sky: ["#0d1c2b", "#15303d", "#24484a"], land: "#14291d", hill: "#0c1b1c" },
  desert: { sky: ["#2b1738", "#56264a", "#97444e"], land: "#432b34", hill: "#2a1830" },
};
const road =
  (at: keyof typeof ROADS): Paint =>
  (c) => {
    const r = ROADS[at];
    r.sky.forEach((colour, i) => {
      box(c, 0, i * 5, ART.w, 6, colour);
    });
    box(c, 0, 15, ART.w, 17, r.land);
    for (let x = 0; x < ART.w; x += 8) {
      const h = at === "city" ? 4 + ((x * 5) % 7) : at === "forest" ? 6 : 2 + ((x / 8) % 2);
      if (at === "forest")
        for (let i = 0; i < 6; i++) box(c, x + 3 - (i >> 1), 9 + i, 1 + 2 * (i >> 1), 1, r.hill);
      else box(c, x, 15 - h, at === "city" ? 6 : 8, h, r.hill);
      if (at === "city") box(c, x + 2, 16 - h, 1, 1, "#ffc774");
    }
    for (let y = 15; y < ART.h; y++) {
      const half = 2 + (y - 15) * 1.3;
      box(c, Math.round(40 - half), y, Math.round(half * 2), 1, "#2b2944");
      if ((y >> 1) % 2) box(c, 40, y, 1, 1, "#ffc774");
    }
  };
const CAR_INK = {
  l: "#f5a09a",
  d: "#9b3a44",
  g: "#1e1c3e",
  s: "#8fb3d9",
  r: "#f0637c",
  R: "#ffd0d6",
};
const CARS = {
  sporty:
    "........bbbbbbb .......bbbbbbbb ......bgggggggg .....bggggggggg .....bgsggggggg ....bbggggggggg ..bbbbbbbbbbbbb .bbllllllllllll bbbbbbbbbbbbbbb brrrrrbbbbbbbbb brRRrrbbddddddd brrrrrbbdwwwwww bbbbbbbbdwwwwww ddddddddddddddd .ddddddddeddddd .tttt.......... .tttt..........",
  van: "...wwwwwwwwwwww ..wwwwwwwwwwwww ..wwwwwwwwwwwww ..wwggggggggggg ..wwggsgggggggg ..wwggggggggggg ..wwwwwwwwwwwww ..wwwwwwwwwwwww .bbbbbbbbbbbbbb .blllllllllllll .bbbbbbbbbbbbbb .brrbbbbbbbbbbb .bRrbbbbbdddddd .brrbbbbbdwwwww .bbbbbbbbdwwwww .dddddddddddddd ..ddddddddddddd ..tttt......... ..tttt.........",
  bed: "...oo.......... ..ooooooooooooo ..owwwwwwwwwwww ..owwwwwwwwwwww ..owwwwwwwwwwww ..obbbbbbbbbbbb .obllllllllllll .obbbbbbbbbbbbb .obbbbyybbbbbbb .obbbbyybbbbbbb .obbbbbbbbbbbbb .oddddddddddddd .oooooooooooooo .oo............ ..o............",
};
const car =
  (kind: keyof typeof CARS): Paint =>
  (c) => {
    wall(c, "#2b2944", "#3a3757");
    middle(c, both(CARS[kind].split(" ")), {
      ...CAR_INK,
      b: "#e2574f",
      w: "#f7f4ee",
      t: "#14141c",
      e: "#ffc774",
      o: "#c98f45",
      y: "#ffcf6b",
    });
  };

// ---------- Taco shop ----------

const FOOD_INK = {
  y: "#ffcf6b",
  o: "#c98f45",
  r: "#e2574f",
  g: "#63c176",
  b: "#79aef5",
  B: "#4f86d6",
  w: "#f7f4ee",
  l: "#fff6dd",
  p: "#f28ba5",
};
const FOOD = {
  taco: "............ ....rgrg.... ..grggrggr.. .yyyyyyyyyg. .yoyyyyoyyy. yyyyyyyyyyyy yyyoyyyyyoyy yyyyyyyyyyyy .oooooooooo. ............",
  ice: "...ppppp.... ..pplpppp... ..plppppp... ..ppppppp... .wwwpwwpww.. ..ooooooo... ...oyoyo.... ...ooooo.... ....oyo..... .....o......",
  cake: ".....r...... ....ppp..... ...plppp.... ..pppppyp... .pyppppppp.. .wwwwwwwww.. .bBbBbBbBb.. ..BbBbBbB... ..bBbBbBb... ............",
  magic:
    "....oooo.... .....ww..... .....ww..... ....wrrw.... ...wrrrrw... ..wrlrrrrw.. ..wrrrrlrw.. ..wrrrrrrw.. ...wwwwww... ............",
};
const food =
  (kind: keyof typeof FOOD): Paint =>
  (c) => {
    wall(c);
    middle(c, FOOD[kind].split(" "), FOOD_INK, 1);
  };

const coats = {
  ginger: cat("ginger"),
  night: cat("night"),
  grey: cat("grey"),
  cream: cat("cream"),
};
const falls = { clear: weather("clear"), rain: weather("rain"), snow: weather("snow") };

/** By starter and control: a drawing for each of its options. */
const ALL: Record<string, Record<string, Record<string, Paint>>> = {
  snake: {
    hero: { snake: crawler("snake"), cat: crawler("cat"), train: crawler("train") },
    snack: { apple: snack("apple"), fish: snack("fish"), donut: snack("donut") },
    place: { garden: place("garden"), space: place("space"), beach: place("beach") },
  },
  "rooftop-cat": {
    hero: { ...coats, dog: runner("dog"), frog: runner("frog") },
    weather: { ...falls, wind: weather("wind") },
  },
  "night-drive": {
    car: { sporty: car("sporty"), van: car("van"), bed: car("bed") },
    place: { city: road("city"), forest: road("forest"), desert: road("desert") },
    weather: { ...falls, fog: weather("fog") },
  },
  "taco-shop": {
    theme: { taco: food("taco"), ice: food("ice"), cake: food("cake"), magic: food("magic") },
    cook: coats,
  },
  "pet-cat": {
    coat: coats,
    window: {
      night: outside("night"),
      day: outside("day"),
      rain: outside("rain"),
      space: outside("space"),
    },
  },
  "flag-quiz": { coat: coats },
  "school-quiz": { coat: coats },
  flashcards: { coat: coats },
  "grade-calculator": { coat: coats },
};

/** Drawings for every option of a choice, or null: some with and some without look broken. */
export function drawingsOf(starter: string | undefined, k: Choice): Record<string, Paint> | null {
  const own = (starter && ALL[starter]?.[k.id]) || null;
  return own && k.options.every(([id]) => Object.hasOwn(own, id)) ? own : null;
}
/** Which controls of which starters have drawings, for the test. */
export const DRAWN = Object.entries(ALL).flatMap(([starter, all]) =>
  Object.keys(all).map((id) => [starter, id] as const),
);
