// Straycode base: page
// Small helpers for page.js. You rarely need to change anything here.
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let prefs = {}; // what you like everywhere; only the app says it
  window.KNOBS ??= {};
  window.KNOBS.sound ??= { name: "Sound", kind: "switch", value: false };
  const knob = (id) => window.KNOBS[id]?.value;

  /* ---------- What the knobs change by themselves ---------- */

  /** Dark words on a light colour, white ones on a dark one. */
  const onColour = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? "#1f1b2e" : "#ffffff";
  };
  function dress() {
    const colour = knob("colour");
    const root = document.documentElement;
    if (/^#[0-9a-f]{6}$/i.test(colour ?? "")) {
      root.style.setProperty("--main", colour);
      root.style.setProperty("--on-main", onColour(colour));
    }
    for (const look of ["night", "mint", "sunset"]) root.classList.toggle(look, knob("look") === look);
    // <h1 data-knob="title"></h1> always shows what the knob says.
    for (const part of document.querySelectorAll("[data-knob]")) {
      const value = knob(part.dataset.knob);
      if (value !== undefined && part.textContent !== String(value)) part.textContent = value;
    }
    if (typeof knob("title") === "string" && knob("title")) document.title = knob("title");
  }

  /* ---------- Helpers ---------- */

  const read = (name, other) => {
    try {
      return JSON.parse(localStorage.getItem(name)) ?? other;
    } catch {
      return other;
    }
  };
  const keep = (name, value) => {
    try {
      localStorage.setItem(name, JSON.stringify(value));
    } catch {
      // Then it is forgotten when the page closes.
    }
  };

  let speaker;
  const SOUNDS = { click: [440], pop: [523, 659], coin: [784, 1047], win: [523, 659, 784, 1047], wrong: [233, 175] };
  /** A sound: click, pop, coin, win or wrong. Only when the knob "sound" is on. */
  function play(name) {
    const volume = prefs.volume ?? 1;
    if (!knob("sound") || !volume || !SOUNDS[name]) return;
    try {
      speaker ??= new AudioContext();
      speaker.resume();
      SOUNDS[name].forEach((note, i) => {
        const [tone, loud] = [speaker.createOscillator(), speaker.createGain()];
        const from = speaker.currentTime + i * 0.08;
        tone.type = "triangle";
        tone.frequency.value = note;
        loud.gain.setValueAtTime(0.08 * volume, from);
        loud.gain.exponentialRampToValueAtTime(0.0005, from + 0.14);
        tone.connect(loud).connect(speaker.destination);
        tone.start(from);
        tone.stop(from + 0.16);
      });
    } catch {
      // No sound on this device.
    }
  }

  let gone = 0;
  /** A short message at the bottom of the page. */
  function say(text) {
    document.querySelector("#said")?.remove();
    const said = document.createElement("div");
    said.id = "said";
    said.setAttribute("role", "status");
    said.textContent = text;
    document.body.append(said);
    clearTimeout(gone);
    gone = setTimeout(() => said.remove(), 2600);
  }

  /** Confetti. */
  function party() {
    play("win");
    if (still || prefs.calm || document.querySelector("#party")) return;
    const canvas = document.createElement("canvas");
    canvas.id = "party";
    [canvas.width, canvas.height] = [innerWidth, innerHeight];
    document.body.append(canvas);
    const to = canvas.getContext("2d");
    const main = getComputedStyle(document.documentElement).getPropertyValue("--main");
    const inks = [main, "#ffc774", "#79aef5", "#f28ba5", "#63c176"];
    const bits = Array.from({ length: 140 }, (_, i) => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * innerWidth * 0.5,
      y: innerHeight * 0.4,
      vx: (Math.random() - 0.5) * 900,
      vy: -300 - Math.random() * 600,
      ink: inks[i % inks.length],
    }));
    let last = performance.now();
    const first = last;
    requestAnimationFrame(function next(time) {
      const step = Math.min(0.05, (time - last) / 1000);
      last = time;
      to.clearRect(0, 0, canvas.width, canvas.height);
      bits.forEach((b, i) => {
        b.vy += 1100 * step;
        b.vx *= 0.99;
        b.x += b.vx * step;
        b.y += b.vy * step;
        to.fillStyle = b.ink;
        to.fillRect(b.x, b.y, 9, 4 + 7 * Math.abs(Math.sin(time / 90 + i)));
      });
      if (time - first < 2600) requestAnimationFrame(next);
      else canvas.remove();
    });
  }

  const helpers = {
    $: (name) => document.querySelector(name),
    load: read,
    save: keep,
    random: (from, to) => from + Math.random() * (to - from),
    pick: (list) => list[Math.floor(Math.random() * list.length)],
    play,
    say,
    party,
  };
  Object.assign(window, helpers);

  /* ---------- When page.js has a mistake: say it ---------- */

  addEventListener("error", (event) => {
    if (!event.message) return;
    const file = event.filename?.split("/").pop();
    say(`This page has a mistake: ${event.message.replace(/^Uncaught (\w*Error: )?/, "")}${file ? ` (${file}, line ${event.lineno})` : ""}`);
    clearTimeout(gone);
  });

  addEventListener("knob", dress);
  addEventListener("prefs", ({ detail }) => {
    prefs = detail ?? {};
    if (prefs.sound !== undefined) window.KNOBS.sound.value = prefs.sound;
  });
  addEventListener("DOMContentLoaded", dress);
  dress();
})();
