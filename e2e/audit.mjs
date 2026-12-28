// The polish rules of our notes, counted in the real
// Windows app, so that "finished" can be measured.
//
// Usage: node e2e/audit.mjs <straycode.exe> [folder for audit.json]
//
// Prints a table per rule (how many places break it, and the worst ten), writes
// every finding to <folder>/audit.json (default: <temp>/straycode-audit) and ends
// with 1 if any rule has findings, 0 if none, 2 if the audit itself broke.
// A few minutes. The app runs on an invisible desktop, the model and the service
// are stand-ins, and nothing leaves this PC. Ports 9409, 9412 and 11599 must be
// free. The app is started twice: the second time with nothing to think with.
//
// How to read a finding: the name a screen reader would say (or the text), a
// short CSS path with the classes as written in src/, and the screens it was on.
// One finding is one place in the code (rule, value and path), with the names of
// everything that came out of it. Controls with the same class string have their hover, press and focus checked
// once, so one finding can stand for many rows that look alike.
//
// Not seen: the pages inside the preview, the code editor, the terminal, JS-only
// hover (tooltips), timing of animations that are not running on a screen
// visited, the other themes than dark and light, and anything that needs taste.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { invoke } from "./common.mjs";
import { clear, launch } from "./driver.mjs";
import { call, say, scripted } from "./scripted.mjs";

const PORT = 9409;
const MODEL_PORT = 11599;
const BIG = { width: 1600, height: 1000 };
const SMALL = { width: 720, height: 480 };

const RULES = {
  height: "Control height is not 24, 32 or 40",
  text: "Text smaller than 12 px",
  corner: "Corner is not 4, 8, 12 or round",
  cut: "Text cut off without data-tip",
  tiny: "Control smaller than 24 px",
  lamp: "More than one lamp button in view",
  hover: "Nothing changes on hover",
  press: "Nothing changes on press (same as hover)",
  focus: "No ring on keyboard focus",
  shift: "Hover moves or resizes a neighbour, or changes a font weight",
  overlap: "Lies over another control, or is covered",
  outside: "Reaches outside the window",
  scrollbar: "Horizontal scrollbar",
  slow: "Transition or animation over 300 ms",
  layout: "Transition of a layout property (or all, box-shadow)",
  pixel: "Pixel letters under 20 px",
  idle: "Animation running while nothing goes on",
};

/** May take longer than 300 ms, and why. */
const SLOW_ALLOWED = {
  pet: "the pet walks and lands",
  "grow-bar": "a chart builds up, once",
  burst: "the party when tests pass",
  shimmer: "shows that work goes on",
  pulse: "shows that work goes on",
  shuttle: "shows that something loads",
  spin: "shows that work goes on",
  "view-transition": "the message box moves to its new place",
};

const exe = process.argv[2];
if (!exe || !fs.existsSync(exe)) {
  console.error("Usage: node e2e/audit.mjs <straycode.exe> [folder for audit.json]");
  process.exit(2);
}
const out = path.resolve(process.argv[3] ?? path.join(os.tmpdir(), "straycode-audit"));

// ---------- What runs inside the page ----------

function inPage(allowed) {
  const seen = (el, opacity = false) =>
    el.checkVisibility({ checkOpacity: opacity, checkVisibilityCSS: true }) &&
    el.getClientRects().length > 0;
  const code = (el) => el.closest(".cm-editor, .xterm, pre");
  const pet = (el) =>
    !!(
      el.closest('[aria-label^="Your pet"]') ||
      el.querySelector(':scope > [aria-label^="Your pet"]')
    );
  const ownText = (el) =>
    [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim().length > 0);

  const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const nameOf = (el) =>
    clean(el.getAttribute("aria-label")) ||
    clean(el.textContent) ||
    clean(el.title) ||
    clean(el.getAttribute("placeholder")) ||
    clean(el.getAttribute("alt")) ||
    clean(el.labels?.[0]?.textContent);
  const step = (el) => {
    let s = el.localName;
    const label = el.getAttribute("aria-label");
    // A control's own label differs from row to row; its classes are what the code says.
    const own = el.matches("button, a, input") && el.hasAttribute("class");
    if (label && !own && !/\d/.test(label)) return `${s}[aria-label="${clean(label)}"]`;
    const classes = (el.getAttribute("class") ?? "").split(/\s+/).filter((c) => /^[a-z]/.test(c));
    if (classes.length) s += `.${classes.slice(0, 4).join(".")}`;
    return s;
  };
  const pathOf = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body && parts.length < 3; e = e.parentElement)
      parts.unshift(step(e));
    return parts.join(" > ");
  };
  const who = (el) => ({ name: nameOf(el), path: pathOf(el) });

  const CONTROLS =
    'button, a[href], select, summary, input:not([type=hidden]):not([type=file]), textarea, [role="button"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="tab"], [role="option"], [role="treeitem"], [role="switch"], [role="radio"], [role="checkbox"]';
  // Something to press inside a text is as high as the text.
  const inline = (el) =>
    el.matches(".link") || (el.matches("a") && getComputedStyle(el).display === "inline");
  /** The menu or window on top, if one is open: only it can be used. */
  const layer = () =>
    [...document.querySelectorAll('dialog[open], [role="dialog"], [role="menu"]')]
      .filter((e) => seen(e))
      .at(-1) ?? document.body;

  /** The part of an element that is really on screen, or null. */
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    let [l, t, rt, b] = [r.left, r.top, r.right, r.bottom];
    let fixed = getComputedStyle(el).position === "fixed";
    for (let p = el.parentElement; p && !fixed; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") {
        const c = p.getBoundingClientRect();
        [l, t, rt, b] = [
          Math.max(l, c.left),
          Math.max(t, c.top),
          Math.min(rt, c.right),
          Math.min(b, c.bottom),
        ];
      }
      fixed = s.position === "fixed";
    }
    [l, t, rt, b] = [
      Math.max(l, 0),
      Math.max(t, 0),
      Math.min(rt, innerWidth),
      Math.min(b, innerHeight),
    ];
    return rt - l > 1 && b - t > 1 ? { l, t, r: rt, b } : null;
  };

  /** The window's own buttons are as large as Windows draws them. */
  const windowButton = (el) =>
    /^(Minimise|Maximise|Restore|Close)( window)?$/.test(el.ariaLabel) &&
    el.matches(".w-11.h-full");

  const lines = (el) => {
    const tops = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.data.trim() || !seen(n.parentElement)) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects())
        if (r.width > 1 && !tops.some((t) => Math.abs(t - (r.top + r.height / 2)) < 9))
          tops.push(r.top + r.height / 2);
    }
    return tops.length;
  };

  const seconds = (list) =>
    list.split(",").map((v) => Number.parseFloat(v) * (v.trim().endsWith("ms") ? 0.001 : 1));

  function still() {
    const found = [];
    const add = (rule, el, detail = "", weight = 0) =>
      found.push({ rule, detail, weight, ...who(el) });
    const lamps = [...layer().querySelectorAll(".lamp")].filter((e) => seen(e, true) && shown(e));
    if (lamps.length > 1)
      for (const e of lamps) add("lamp", e, `${lamps.length} in view`, lamps.length);

    for (const el of document.querySelectorAll("body *")) {
      if (el.closest("svg") && el.localName !== "svg") continue;
      if (!seen(el) || code(el)) continue;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const control = el.matches(CONTROLS);

      if (ownText(el) && r.width > 1) {
        const size = Number.parseFloat(s.fontSize);
        if (size < 12) add("text", el, `${size} px`, 12 - size);
        if (/^["']?Jersey/.test(s.fontFamily) && size < 20)
          add("pixel", el, `${size} px`, 20 - size);
        const clipped = s.overflowX !== "visible" || s.overflowY !== "visible";
        const wide = el.scrollWidth > el.clientWidth + 1;
        const tall = s.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 1;
        if (clipped && (wide || tall) && !el.closest("[data-tip]"))
          add("cut", el, "", el.scrollWidth - el.clientWidth);
      }

      // Corners that can be seen: something must be drawn inside them.
      const drawn =
        control ||
        s.backgroundColor !== "rgba(0, 0, 0, 0)" ||
        s.borderTopWidth !== "0px" ||
        s.boxShadow !== "none" ||
        el.localName === "img" ||
        el.localName === "iframe";
      if (drawn) {
        const round = Math.min(r.width, r.height) / 2 - 0.5;
        const odd = [
          s.borderTopLeftRadius,
          s.borderTopRightRadius,
          s.borderBottomRightRadius,
          s.borderBottomLeftRadius,
        ].filter((v) => {
          const n = Number.parseFloat(v);
          return !v.includes("%") && ![0, 4, 8, 12].includes(n) && n < round;
        });
        if (odd.length) add("corner", el, [...new Set(odd)].join(" "), Number.parseFloat(odd[0]));
      }

      if (control && !el.matches("textarea, [data-composer]") && !inline(el)) {
        const box = el.matches(
          'input[type=checkbox], input[type=radio], input[type=range], [role="switch"]',
        );
        const card = r.height > 56 || el.querySelector("img, iframe, figure");
        // A field is as high as the frame around it.
        const frame = (el.localName === "input" && el.closest("label")) || el;
        const h = Math.round(frame.getBoundingClientRect().height);
        if (
          !box &&
          !card &&
          !pet(el) &&
          !windowButton(el) &&
          ![24, 32, 40].includes(h) &&
          lines(el) < 2
        )
          add("height", el, `${h} px`, Math.min(...[24, 32, 40].map((g) => Math.abs(g - h))));
      }
      if (control && !inline(el) && !(el.localName === "input" && s.opacity === "0")) {
        // A small box inside a big label is as easy to hit as the label.
        const hit = el.localName === "input" ? (el.closest("label") ?? el) : el;
        const b = hit.getBoundingClientRect();
        const least = Math.min(b.width, b.height);
        // Our tick box is drawn at 20 and can be hit 6 px around it.
        const wider = el.matches("input[type=checkbox].before\\:-inset-1\\.5");
        if (least < 23.5 && !wider)
          add("tiny", el, `${Math.round(b.width)} x ${Math.round(b.height)}`, 24 - least);
      }

      if (/auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1)
        add("scrollbar", el, "", el.scrollWidth - el.clientWidth);

      for (const pseudo of [null, "::before", "::after"]) {
        const p = pseudo ? getComputedStyle(el, pseudo) : s;
        if (pseudo && p.content === "none") continue;
        const tag = pseudo ?? "";
        const durations = seconds(p.transitionDuration);
        p.transitionProperty.split(",").forEach((raw, i) => {
          const property = raw.trim();
          const d = durations[i % durations.length];
          if (!(d > 0)) return;
          // The pill behind a row of choices glides: small, on its own, and seldom.
          const pill = pseudo === "::before" && el.matches(".slides");
          if (
            !pill &&
            !el.matches(".grow-bar") &&
            /^(all|width|height|top|left|right|bottom|margin.*|padding.*|box-shadow)$/.test(
              property,
            )
          )
            add("layout", el, `${property}${tag}`, d * 1000);
          if (d > 0.3 && !pet(el) && !el.matches(".grow-bar"))
            add("slow", el, `transition ${property} ${Math.round(d * 1000)} ms${tag}`, d * 1000);
        });
        const times = seconds(p.animationDuration);
        p.animationName.split(",").forEach((raw, i) => {
          const name = raw.trim();
          const d = times[i % times.length];
          if (name === "none" || !(d > 0.3) || pet(el) || name in allowed) return;
          add("slow", el, `animation ${name} ${Math.round(d * 1000)} ms${tag}`, d * 1000);
        });
      }
    }

    const wide = document.documentElement.scrollWidth - innerWidth;
    if (wide > 0) add("scrollbar", document.body, `page ${wide} px too wide`, wide);

    // What lies over what, and what leaves the window.
    const top = layer();
    const controls = [...top.querySelectorAll(CONTROLS)].filter(
      (e) => seen(e, true) && !code(e) && !inline(e),
    );
    const boxes = controls.map((e) => [e, shown(e)]).filter(([, r]) => r);
    boxes.forEach(([a, x], i) => {
      for (const [b, y] of boxes.slice(i + 1)) {
        if (a.contains(b) || b.contains(a)) continue;
        const w = Math.min(x.r, y.r) - Math.max(x.l, y.l);
        const h = Math.min(x.b, y.b) - Math.max(x.t, y.t);
        const inside = (p, q) =>
          p.l >= q.l - 1 && p.t >= q.t - 1 && p.r <= q.r + 1 && p.b <= q.b + 1;
        // One that sits wholly on another (a close button on its tab) is meant.
        if (w > 3 && h > 3 && !inside(x, y) && !inside(y, x))
          add(
            "overlap",
            a,
            `over "${nameOf(b)}" by ${Math.round(w)} x ${Math.round(h)}`,
            Math.min(w, h),
          );
      }
      const hit = document.elementFromPoint((x.l + x.r) / 2, (x.t + x.b) / 2);
      if (!hit || a.contains(hit) || hit.contains(a)) return;
      if (hit.closest(CONTROLS) || [...(a.labels ?? [])].some((l) => l.contains(hit))) return;
      add("overlap", a, `covered by ${step(hit)}`, 50);
    });
    const animal = boxes.find(([e]) => e.matches('[aria-label^="Your pet"]'));
    if (animal) {
      const [e, x] = animal;
      const range = document.createRange();
      for (const t of top.querySelectorAll("*")) {
        if (!ownText(t) || pet(t) || !seen(t, true) || !shown(t)) continue;
        range.selectNodeContents(t);
        const covers = [...range.getClientRects()].some(
          (y) =>
            Math.min(x.r, y.right) - Math.max(x.l, y.left) > 3 &&
            Math.min(x.b, y.bottom) - Math.max(x.t, y.top) > 3,
        );
        if (covers) add("overlap", e, `over the text "${nameOf(t)}"`, 20);
      }
    }
    for (const el of top.querySelectorAll("*")) {
      if (!(el.matches(CONTROLS) || ownText(el)) || !seen(el, true) || code(el) || pet(el))
        continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      let scrolls = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (/auto|scroll/.test(`${s.overflowX} ${s.overflowY}`)) scrolls = true;
      }
      const over = Math.max(r.right - innerWidth, r.bottom - innerHeight, -r.left, -r.top);
      if (!scrolls && over > 1) add("outside", el, `${Math.round(over)} px`, over);
    }
    return found;
  }

  /** Animations still going, once the finite ones had their time. */
  const idle = () =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running" && a.effect?.target && !pet(a.effect.target))
      .map((a) => ({
        rule: "idle",
        detail: `${a.animationName ?? a.transitionProperty ?? "animation"}${a.effect.pseudoElement ?? ""}`,
        weight: 1,
        ...who(a.effect.target),
      }));

  // ----- Hover, press and focus -----

  let all = [];
  let marks = [];
  /** Marks the controls whose look was not yet tried, and says what to force. */
  function pick(done) {
    for (const e of marks) e.removeAttribute("data-au");
    marks = [];
    all = [...document.querySelectorAll("body *")].filter(
      (e) => !e.closest("svg") && seen(e) && !pet(e),
    );
    const mark = (e) => {
      if (!e.hasAttribute("data-au")) {
        e.setAttribute("data-au", String(marks.length));
        marks.push(e);
      }
      return Number(e.getAttribute("data-au"));
    };
    document.activeElement?.blur();
    const picked = [];
    for (const el of layer().querySelectorAll(CONTROLS)) {
      if (!seen(el) || code(el) || pet(el) || el.matches(":disabled, [aria-disabled=true]"))
        continue;
      const chosen = el.matches(
        '[aria-current]:not([aria-current="false"]), [aria-selected="true"], [aria-pressed="true"], [aria-checked="true"], :checked',
      );
      const key = `${el.localName} ${el.getAttribute("role")} ${el.type} ${el.getAttribute("class")} ${chosen}`;
      if (done.includes(key)) continue;
      done.push(key);
      const area = el.offsetWidth * el.offsetHeight;
      const up = [];
      for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement)
        // A row that the control fills is part of the control: pointing at one is pointing at both.
        up.push({
          id: mark(p),
          // A hidden native box is pointed at through its label.
          same:
            area >= p.offsetWidth * p.offsetHeight * 0.9 ||
            (p.localName === "label" && el.localName === "input" && area < 64),
        });
      const typed = el.matches(
        "textarea, input:not([type=checkbox]):not([type=radio]):not([type=range])",
      );
      picked.push({
        id: mark(el),
        up,
        key,
        hover: !chosen && !typed && !el.matches("select"),
        press: !chosen && !typed && !el.matches("select, input"),
        // Some menus light a row by giving it the keyboard when the mouse moves on it.
        type: el.matches(
          "textarea, input:not([type=checkbox]):not([type=radio]):not([type=range])",
        ),
        byFocus: /(^| )focus:bg-/.test(el.getAttribute("class") ?? ""),
        ...who(el),
      });
    }
    return { picked, done };
  }

  const LOOK = [
    "backgroundColor",
    "backgroundImage",
    "backgroundSize",
    "color",
    "boxShadow",
    "transform",
    "translate",
    "scale",
    "filter",
    "opacity",
    "visibility",
    "display",
    "fill",
    "stroke",
  ];
  const paint = (el, ring) =>
    [null, "::before", "::after"]
      .map((pseudo) => {
        const s = getComputedStyle(el, pseudo);
        if (pseudo && s.content === "none") return "";
        const edges = ["Top", "Right", "Bottom", "Left"]
          .map((k) =>
            s[`border${k}Width`] === "0px" ? "" : `${s[`border${k}Width`]} ${s[`border${k}Color`]}`,
          )
          .join();
        const outline =
          s.outlineStyle === "none" ? "" : `${s.outlineWidth} ${s.outlineStyle} ${s.outlineColor}`;
        if (ring) return [s.boxShadow, s.backgroundColor, s.backgroundSize, edges, outline].join();
        const under =
          s.textDecorationLine === "none" ? "" : `${s.textDecorationLine} ${s.textDecorationColor}`;
        return [...LOOK.map((k) => s[k]), edges, outline, under].join();
      })
      .join(";");

  function measure(id, what, whole) {
    const el = marks[id];
    const near = [el, ...[...el.querySelectorAll("*")].slice(0, 24)];
    for (const side of [el.previousElementSibling, el.nextElementSibling])
      if (side) near.push(side, ...[...side.querySelectorAll("*")].slice(0, 6));
    for (let p = el.parentElement, i = 0; p && i < 3; p = p.parentElement, i++) near.push(p);
    const look = near.map((e) => paint(e, what === "ring")).join("|");
    if (what !== "place") return { look };
    const places = all.map((e) => {
      if (marks[whole].contains(e)) return "";
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 2)).join();
    });
    const weights = [el, ...el.querySelectorAll("*")].map((e) => getComputedStyle(e).fontWeight);
    return { look, places, weights: weights.join() };
  }

  const moved = (before, after) => {
    const i = before.findIndex((v, n) => v !== after[n]);
    return i < 0 ? "" : `moves ${step(all[i])} "${nameOf(all[i])}"`;
  };

  const calm = new CSSStyleSheet();
  calm.replaceSync(
    "*, *::before, *::after { transition: none !important; animation-play-state: paused !important; }",
  );
  const freeze = (on) => {
    document.adoptedStyleSheets = on
      ? [...document.adoptedStyleSheets, calm]
      : document.adoptedStyleSheets.filter((s) => s !== calm);
  };

  /** Waits until nothing moves any more: no finite animation, and the page holds still. */
  const settle = () =>
    new Promise((done) => {
      const end = performance.now() + 2500;
      let changed = performance.now();
      const watch = new MutationObserver(() => {
        changed = performance.now();
      });
      watch.observe(document.body, { subtree: true, childList: true, characterData: true });
      const tick = () => {
        const busy = document
          .getAnimations()
          .some(
            (a) =>
              a.playState === "running" &&
              a.effect?.getTiming().iterations !== Infinity &&
              a.effect,
          );
        const now = performance.now();
        if ((!busy && now - changed > 350) || now > end) {
          watch.disconnect();
          done();
        } else setTimeout(tick, 40);
      };
      tick();
    });

  window.__audit = { still, idle, pick, measure, moved, freeze, settle };
}

// ---------- Driving it ----------

const started = performance.now();
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-au-"));
const model = scripted(MODEL_PORT);
const findings = new Map();
const visited = [];
const missed = [];
let tried = [];
let app;
let serving = false;
let code = 2;

function keep(list, screen) {
  for (const f of list) {
    const key = [f.rule, f.detail, f.path].join("|");
    const old = findings.get(key);
    if (!old) {
      const { name, ...rest } = f;
      findings.set(key, { ...rest, names: [name], screens: [screen] });
      continue;
    }
    if (!old.screens.includes(screen)) old.screens.push(screen);
    if (!old.names.includes(f.name)) old.names.push(f.name);
  }
}

/** Tries hover, press and focus on every control not seen before. */
async function states(page, cdp, screen) {
  await page.evaluate(() => window.__audit.freeze(true));
  const { picked, done } = await page.evaluate((d) => window.__audit.pick(d), tried);
  tried = done;
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", {
    nodeId: root.nodeId,
    selector: "[data-au]",
  });
  const nodes = [];
  await Promise.all(
    nodeIds.map(async (nodeId) => {
      const { attributes } = await cdp.send("DOM.getAttributes", { nodeId });
      nodes[Number(attributes[attributes.indexOf("data-au") + 1])] = nodeId;
    }),
  );
  const force = (ids, classes) =>
    Promise.all(
      ids.map((id) =>
        cdp.send("CSS.forcePseudoState", { nodeId: nodes[id], forcedPseudoClasses: classes }),
      ),
    );
  const measure = (id, what, whole = id) =>
    page.evaluate(([i, w, o]) => window.__audit.measure(i, w, o), [id, what, whole]);
  for (const c of picked) {
    const above = c.up.filter((u) => !u.same).map((u) => u.id);
    const own = [c.id, ...c.up.filter((u) => u.same).map((u) => u.id)];
    const found = [];
    const add = (rule, detail = "") =>
      found.push({ rule, detail, weight: 1, name: c.name, path: c.path });
    if (c.hover) {
      const lit = c.byFocus ? ["hover", "focus"] : ["hover"];
      // The row or tile that is one with the control may move as a whole.
      const whole = c.up.findLast((u) => u.same)?.id ?? c.id;
      const compare = async () => {
        await force([...own, ...above], []);
        await force(above, ["hover"]);
        const before = await measure(c.id, "place", whole);
        await force(own, ["hover"]);
        if (c.byFocus) await force([c.id], lit);
        const over = await measure(c.id, "place", whole);
        const push = await page.evaluate(
          ([a, b]) => window.__audit.moved(a, b),
          [before.places, over.places],
        );
        return { before, over, push, bold: over.weights !== before.weights };
      };
      let seen = await compare();
      // Something that arrives late looks like a push, so a push must happen twice.
      if (seen.push || seen.bold) seen = await compare();
      if (seen.over.look === seen.before.look) add("hover");
      if (seen.push) add("shift", seen.push);
      if (seen.bold) add("shift", "font weight changes");
      if (c.press) {
        await force(own, ["hover", "active"]);
        if (c.byFocus) await force([c.id], [...lit, "active"]);
        if ((await measure(c.id, "look")).look === seen.over.look) add("press");
      }
      await force([...own, ...above], []);
    }
    {
      // A field to type in shows the text mark, which is as clear as a ring.
      const typing = c.type;
      const rest = await measure(c.id, "ring");
      await force(
        c.up.map((u) => u.id),
        ["focus-within"],
      );
      await force([c.id], ["focus", "focus-visible"]);
      if (!typing && (await measure(c.id, "ring")).look === rest.look) add("focus");
      await force([c.id, ...c.up.map((u) => u.id)], []);
    }
    keep(found, screen);
  }
  await page.evaluate(() => window.__audit.freeze(false));
}

/** Everything about the screen as it stands. */
async function audit(page, cdp, screen, { full = true } = {}) {
  await page.evaluate(() => window.__audit.settle());
  visited.push(screen);
  keep(await page.evaluate(() => window.__audit.still()), screen);
  if (!full) return;
  keep(await page.evaluate(() => window.__audit.idle()), screen);
  await states(page, cdp, screen);
  const theme = (t) =>
    page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, t);
  await theme("light");
  keep(await page.evaluate(() => window.__audit.still()), `${screen} (light)`);
  await theme("dark");
}

/** A screen that can't be reached is reported, and the rest goes on. */
async function visit(name, go) {
  try {
    await go();
  } catch (e) {
    missed.push(`${name}: ${String(e.message ?? e).split("\n")[0]}`);
    // A picture says at once what was in the way.
    fs.mkdirSync(out, { recursive: true });
    await app.page
      .screenshot({ path: path.join(out, `missed-${name.replace(/\W+/g, "-")}.png`) })
      .catch(() => {});
    await app.page.keyboard.press("Escape").catch(() => {});
    await app.page.setViewportSize(BIG).catch(() => {});
  }
}

function report() {
  const list = [...findings.values()].sort(
    (a, b) =>
      b.weight - a.weight || b.screens.length - a.screens.length || a.path.localeCompare(b.path),
  );
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, "audit.json");
  const counts = Object.fromEntries(
    Object.keys(RULES).map((r) => [r, list.filter((f) => f.rule === r).length]),
  );
  fs.writeFileSync(
    file,
    JSON.stringify(
      { exe, counts, visited, missed, allowedSlow: SLOW_ALLOWED, findings: list },
      null,
      1,
    ),
  );
  console.log("\nFindings per rule");
  for (const [rule, title] of Object.entries(RULES))
    console.log(`  ${String(counts[rule]).padStart(4)}  ${rule.padEnd(10)} ${title}`);
  for (const [rule, title] of Object.entries(RULES)) {
    if (!counts[rule]) continue;
    console.log(`\n== ${title} (${counts[rule]})`);
    for (const f of list.filter((f) => f.rule === rule).slice(0, 10)) {
      const more = f.screens.length > 1 ? ` +${f.screens.length - 1}` : "";
      const names = `"${f.names[0]}"${f.names.length > 1 ? ` and ${f.names.length - 1} more alike` : ""}`;
      console.log(
        `  ${names}${f.detail ? ` [${f.detail}]` : ""}\n      ${f.path}  (${f.screens[0]}${more})`,
      );
    }
  }
  if (missed.length) console.log(`\nNot visited:\n  ${missed.join("\n  ")}`);
  console.log(
    `\n${list.length} findings on ${visited.length} screens in ${Math.round((performance.now() - started) / 1000)} s. All of them: ${file}`,
  );
  return list.length || missed.length ? 1 : 0;
}

const watchdog = setTimeout(() => {
  console.error("The audit took over nine minutes and was stopped.");
  process.exit(2);
}, 540_000);

/** A PC of the test's own for the cards of programs: see toolbox.mjs. */
const pc = path.join(work, "pc");
const local = path.join(pc, "AppData", "Local");
fs.mkdirSync(local, { recursive: true });

/** The rules inside the page, the colours and the DevTools line. */
async function prepare(page) {
  page.setDefaultTimeout(6000);
  await page.setViewportSize(BIG);
  // A PC set to less motion would hide every slow animation.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(`(${inPage})(${JSON.stringify(SLOW_ALLOWED)})`);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  return cdp;
}

/** A stand-in for the free service: it connects, and then says the day is used up. */
const service = http.createServer((req, res) => {
  const json = (value, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  if (req.url.endsWith("/models"))
    return json({
      data: [
        {
          id: "free/one:free",
          name: "free/one:free",
          context_length: 128_000,
          supported_parameters: ["tools"],
          pricing: { prompt: "0", completion: "0", request: "0" },
        },
      ],
    });
  json({ error: { message: "Rate limit exceeded: free-models-per-day" } }, 429);
});

try {
  app = await launch({
    exe,
    work,
    data: path.join(work, "data"),
    port: PORT,
    fold: true,
    welcome: true,
    env: {
      OLLAMA_HOST: `127.0.0.1:${MODEL_PORT}`,
      GIT_CONFIG_GLOBAL: "NUL",
      PATCHBAY_TEST_PC: pc,
    },
  });
  const { page } = app;
  const cdp = await prepare(page);
  if (!(await page.evaluate(() => matchMedia("(hover: hover)").matches)))
    console.warn("This desktop reports no mouse: hover findings can't be trusted.");

  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const tasks = page.getByRole("navigation", { name: "Tasks" });
  const main = page.getByRole("main");
  const heading = (name) => page.getByRole("heading", { name });
  const home = () => heading(/What's up\?$/).waitFor();
  const look = (name, options) => audit(page, cdp, name, options);
  const small = async (name) => {
    await page.setViewportSize(SMALL);
    await look(`${name} 720x480`, { full: false });
    await page.setViewportSize(BIG);
  };
  const snake = async () => {
    await tasks.getByRole("button", { name: "Library", exact: true }).click();
    await main.getByRole("button", { name: /^Snake/ }).click();
    await page.getByRole("tab", { name: "Preview", exact: true }).waitFor();
  };

  await visit("first question", async () => {
    await heading("Hi! How do you want to start?").waitFor();
    await look("first question");
    await small("first question");
  });
  // Whatever happened there, the rest needs the answer.
  await button(/^I can code/, false).click();
  await visit("first screen, no model", async () => {
    await home();
    await look("first screen, no model");
    await small("first screen");
  });
  await model.on();
  serving = true;

  await visit("starters", async () => {
    await tasks.getByRole("button", { name: "Starters", exact: true }).click();
    await heading("Starters").waitFor();
    await look("starters");
  });
  await visit("starter with preview", async () => {
    await main.getByRole("button", { name: /^Snake/ }).click();
    await heading("Play it. Then change it.").waitFor();
    await page
      .frameLocator('iframe[title="Preview of the project"]')
      .locator("canvas")
      .first()
      .waitFor();
    await look("starter with preview");
    model.script.push(call("look_at_page", { path: "index.html" }), say("Snake was looked at.", 2));
    await page.locator("[data-composer]").last().fill("check index.html");
    await page.keyboard.press("Enter");
    await page.getByText("Snake was looked at.").waitFor({ timeout: 20_000 });
    await button("Stop", false).waitFor({ state: "detached" });
    await look("project after a run");
    await small("project");
  });
  await visit("commit window", async () => {
    await page.keyboard.press("Control+Shift+G");
    const commit = page.getByRole("dialog", { name: "Commit changes" });
    await commit.waitFor();
    await look("commit window, start");
    await commit.getByRole("button", { name: "Start tracking with Git" }).click();
    await commit.getByRole("textbox", { name: "Commit message" }).waitFor();
    await look("commit window");
    await page.keyboard.press("Escape");
    await commit.waitFor({ state: "detached" });
  });
  await visit("library", async () => {
    await tasks.getByRole("button", { name: "Library", exact: true }).click();
    await heading("Library").waitFor();
    await main.getByRole("button", { name: /^Snake/ }).waitFor();
    await look("library");
  });
  await visit("model menu", async () => {
    await page.keyboard.press("Control+n");
    await tasks
      .getByRole("button", { name: "New chat", exact: true })
      .click()
      .catch(() => {});
    const without = button("New chat without a folder");
    if (await without.isVisible()) await without.click();
    await home();
    await button(/^Model:/, false).click();
    const again = page.getByRole("menuitem", { name: "Check for models again" });
    if (await again.isVisible()) await again.click();
    if (!(await page.getByRole("menu").first().isVisible())) await button(/^Model:/, false).click();
    await page.getByRole("menuitem", { name: /^scripted:1b/ }).waitFor();
    await look("model menu");
    await page.getByRole("menuitem", { name: /^scripted:1b/ }).click();
  });
  await visit("chat", async () => {
    model.script.push(
      say("Sure, I can help with that. Which subject is it, and what is due first?", 2),
    );
    const box = page.locator("[data-composer]").last();
    await box.fill("can u help me with my homework");
    await page.keyboard.press("Enter");
    await page.getByText("what is due first?").waitFor();
    await button("Stop", false).waitFor({ state: "detached" });
    await look("chat");
    await small("chat");
  });
  await visit("program cards", async () => {
    const wish = async () => {
      await tasks.getByRole("button", { name: "New chat", exact: true }).click();
      const without = button("New chat without a folder");
      if (await without.isVisible()) await without.click();
      await home();
      await page.locator("[data-composer]").last().fill("make a game in gdevelop with a frog");
      await page.keyboard.press("Enter");
      await page
        .getByRole("region", { name: "Make a project" })
        .getByRole("button", { name: /^Make / })
        .click();
    };
    const form = (name) => page.getByRole("form", { name, exact: true });
    const goOn = async (card, word) => {
      model.script.push(say("Then I explain it.", 2));
      await card.getByRole("button", { name: word, exact: true }).click();
      await page.getByText("Then I explain it.").last().waitFor({ timeout: 20_000 });
      await button("Stop", false).waitFor({ state: "detached" });
    };
    await wish();
    await form("Install GDevelop?").waitFor({ timeout: 30_000 });
    await look("card to install");
    await small("card to install");
    await goOn(form("Install GDevelop?"), "No");
    // Only its file is needed: nothing is started and nothing listens.
    fs.mkdirSync(path.join(local, "Programs", "GDevelop"), { recursive: true });
    fs.writeFileSync(path.join(local, "Programs", "GDevelop", "GDevelop.exe"), "");
    await wish();
    const connect = form("Use GDevelop for this?");
    await connect.waitFor({ timeout: 30_000 });
    await look("card to connect");
    await small("card to connect");
    await connect.getByRole("textbox", { name: "Access key for GDevelop" }).fill("test-key-123456");
    await connect.getByRole("button", { name: "Yes, use it" }).click();
    await form("Waiting for GDevelop").getByRole("status").waitFor({ timeout: 20_000 });
    await look("card while waiting");
    await goOn(form("Waiting for GDevelop"), "Go on without it");
  });
  await visit("context menu", async () => {
    await tasks
      .getByRole("button", { name: /^can u help me/ })
      .first()
      .click({ button: "right" });
    await page.getByRole("menu").first().waitFor();
    await look("context menu");
    await page.keyboard.press("Escape");
  });
  await visit("settings", async () => {
    await page.keyboard.press("Control+,");
    const nav = page.getByRole("navigation", { name: "Settings" });
    await nav.waitFor();
    const labels = (await nav.locator("button:has(svg)").allInnerTexts())
      .map((t) => t.trim())
      .filter((t) => t !== "Back to app");
    for (const label of labels)
      await visit(`settings: ${label}`, async () => {
        await nav.getByRole("button", { name: label, exact: true }).click();
        await page.getByRole("region", { name: label, exact: true }).waitFor();
        // This list comes later than its page.
        if (label === "About")
          await page
            .getByRole("list", { name: "Licences" })
            .getByRole("listitem")
            .nth(50)
            .waitFor();
        await look(`settings: ${label}`);
      });
    for (const needed of ["Services", "Connectors"])
      if (!labels.includes(needed)) missed.push(`settings: no page called ${needed}`);
    await button("Back to app").click();
  });
  // Last, so that a project left open does not change what the other screens show.
  await visit("project again", async () => {
    await snake();
    await look("project from the library");
  });

  // The same for everybody who did not say "I can code".
  const box = () => page.locator("[data-composer]").last();
  const nav = page.getByRole("navigation", { name: "Settings" });
  const street = async () => {
    await button(/^Straycode/, false).click();
    await button("Games").waitFor();
  };
  const myThings = async () => {
    await button("My things").click();
    await heading("My things").waitFor();
  };
  await visit("easy app", async () => {
    await page.keyboard.press("Control+,");
    await nav.getByRole("button", { name: "General", exact: true }).click();
    await page.getByRole("switch", { name: "I can code" }).click();
    await look("easy settings");
    await street();
    await page
      .getByRole("region", { name: "Ideas and games" })
      .getByRole("button", { name: "All of them" })
      .waitFor();
    await look("street with shelf");
    await small("street");
  });
  for (const house of ["Games", "Tools", "Yours"])
    await visit(`panel: ${house}`, async () => {
      await street();
      await button(house).click();
      await page.getByRole("dialog", { name: house }).waitFor();
      await look(`panel: ${house}`);
      await small(`panel: ${house}`);
      await page.keyboard.press("Escape");
    });
  await visit("playroom", async () => {
    await street();
    await button("Games").click();
    await page
      .getByRole("dialog", { name: "Games" })
      .getByRole("option", { name: /^Rooftop cat/ })
      .dblclick();
    await page.getByRole("slider").first().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(800);
    await look("playroom open");
    await small("playroom open");
    await button("Send to a friend").click();
    await page.getByRole("dialog").waitFor();
    await look("send to a friend");
    await page.keyboard.press("Escape");
    await page.frameLocator("main iframe").locator("canvas").first().click();
    await page.locator("main[data-alone=true]").waitFor();
    await look("playroom while playing");
    await small("playroom while playing");
    await button("Change the game").click();
  });
  await visit("playroom after a change", async () => {
    model.script.push(
      call("edit_file", {
        path: "knobs.js",
        old_text: '"name": "Sound"',
        new_text: '"name": "Noise"',
      }),
      say("It is changed now.", 2),
    );
    await box().fill("call the sound switch noise");
    await box().press("Enter");
    await page.getByText("It is changed now.").waitFor({ timeout: 40_000 });
    await button("Stop", false).waitFor({ state: "detached" });
    await look("playroom after a change");
    await small("playroom after a change");
  });
  await visit("my things", async () => {
    await myThings();
    await look("my things, few");
    await small("my things, few");
    const all = await invoke(page, "list_projects");
    const one = all.find((p) => p.name === "rooftop-cat");
    for (let n = 1; n <= 40; n++)
      await invoke(page, "copy_thing", { id: one.id, name: `A rather long name of thing ${n}` });
    await page.reload();
    await button("Close window").waitFor({ timeout: 30_000 });
    await page.evaluate(`(${inPage})(${JSON.stringify(SLOW_ALLOWED)})`);
    await myThings();
    await look("my things, many");
    await small("my things, many");
    await main.getByRole("option").first().click({ button: "right" });
    await page.getByRole("menu").waitFor();
    await look("my things, menu");
    await page.keyboard.press("Escape");
  });
  await visit("easy settings pages", async () => {
    await page.keyboard.press("Control+,");
    for (const label of ["You", "Look", "Games", "AI", "My stuff", "Keys", "Notices", "About"])
      await visit(`easy settings: ${label}`, async () => {
        await nav.getByRole("button", { name: label, exact: true }).click();
        await page.getByRole("region", { name: label, exact: true }).waitFor();
        await look(`easy settings: ${label}`);
        await small(`easy settings: ${label}`);
      });
  });
  await visit("services with ChatGPT", async () => {
    await nav.getByRole("button", { name: "AI", exact: true }).click();
    await button("Show all").click();
    await button("Connect ChatGPT").scrollIntoViewIfNeeded();
    await look("services with ChatGPT");
    await small("services with ChatGPT");
    await button("Connect ChatGPT").click();
    await page.getByRole("dialog").waitFor();
    await look("connect ChatGPT");
    await small("connect ChatGPT");
    await page.keyboard.press("Escape");
    await button("Back to app").click();
  });
  await visit("coder after the switch", async () => {
    await street();
    // The way back with the switch, and the bar of the coders where it is tightest.
    await button("Coder").click();
    await tasks.waitFor();
    await small("coder after the switch");
  });

  // Once more, with nothing to think with: the questions about that.
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  await new Promise((r) => service.listen(0, "127.0.0.1", r));
  app = await launch({
    exe,
    work: path.join(work, "second"),
    data: path.join(work, "second", "data"),
    port: PORT + 3,
    coder: false,
    env: {
      // Nothing listens there.
      OLLAMA_HOST: "127.0.0.1:11598",
      PATCHBAY_TEST_ORIGIN: `http://127.0.0.1:${service.address().port}`,
      GIT_CONFIG_GLOBAL: "NUL",
    },
  });
  {
    const { page } = app;
    const cdp = await prepare(page);
    const look = (name, options) => audit(page, cdp, name, options);
    const small = async (name) => {
      await page.setViewportSize(SMALL);
      await look(`${name} 720x480`, { full: false });
      await page.setViewportSize(BIG);
    };
    const dialog = page.getByRole("dialog");
    await visit("trying the AI", async () => {
      const box = page.locator("[data-composer]").last();
      await box.fill("a snake game where the snake is a cat");
      await box.press("Enter");
      await dialog.getByText("Want to try the AI now?").waitFor();
      await look("trying the AI");
      await small("trying the AI");
      await dialog.getByRole("button", { name: "Other ways" }).click();
      await look("ways to think");
      await small("ways to think");
      await dialog.getByRole("button", { name: "Back" }).click();
    });
    await visit("window at a limit", async () => {
      await dialog.getByRole("checkbox", { name: /terms/ }).check();
      await dialog.getByRole("button", { name: "Try it now" }).click();
      await dialog.getByText("is used up", { exact: false }).first().waitFor({ timeout: 40_000 });
      await look("window at a limit");
      await small("window at a limit");
      await dialog.getByRole("button", { name: "Not now" }).click();
    });
  }

  clearTimeout(watchdog);
  code = report();
} catch (e) {
  console.error("The audit broke:", e);
  code = 2;
} finally {
  if (app) {
    app.child.kill();
    await app.exited;
    await app.browser.close().catch(() => {});
  }
  if (serving) await model.off();
  service.closeAllConnections();
  service.close();
  clear(work);
}
process.exit(code);
