// Added by Straycode to pages shown in its preview, never to your files.
// The preview has a new address every time, so a browser would forget what a
// page saved. This gives it back before the page begins, and hands on what
// changes. It also tells the app how a game stands, when the game says so, and
// that the person did something in the page for the first time.
(() => {
  // Only the page itself: not opened alone, and not a page inside the page.
  if (window.parent === window || window.parent !== window.top) return;
  const given = /*GIVEN*/ null; // null: it could not be read just now
  const PLACE = "/.straycode-keep";
  const MARK = "straycode-kept";
  const MOST_SENT = 900 * 1024; // bytes in one go, and so in one entry
  const send = window.fetch.bind(window);
  const app = location.ancestorOrigins?.[0];
  const lone = /[\ud800-\udfff]/u; // half a letter, which can't be written down
  const letters = new TextEncoder();
  const size = (text) => (text.length > MOST_SENT ? Infinity : letters.encode(text).length);

  /* ---------- What the page saved ---------- */

  let store = null;
  const has = new Map(given?.kept); // what the app has
  const refused = new Map(); // what it can't have, until it is something else
  const unsent = new Map(); // what waits to be sent: since when, and its value
  const remember = () => {
    const times = [...unsent].map(([name, { since }]) => [name, since]);
    if (times.length) sessionStorage.setItem(MARK, JSON.stringify(times));
    else sessionStorage.removeItem(MARK);
  };

  /** Another address of the same project may have changed something since. The newer one stays. */
  function settle() {
    const before = JSON.parse(sessionStorage.getItem(MARK) ?? "[]");
    const waited = new Map(before || []);
    // The last time it began without its things: what it wrote then is not newer.
    const never = before ? 0 : -1;
    const old = new Map(given.old.map(([name, value, when]) => [name, { value, when }]));
    for (const name of new Set([...has.keys(), ...old.keys(), ...waited.keys()])) {
      const [mine, theirs, was] = [store.getItem(name), has.get(name) ?? null, old.get(name)];
      if (mine === theirs) continue;
      // Not sent yet: changed here after it was last changed there, or only here.
      if (!was || (mine !== was.value && (waited.get(name) ?? never) >= was.when)) {
        unsent.set(name, { value: mine, since: waited.get(name) ?? Date.now() });
        continue;
      }
      try {
        if (theirs === null) store.removeItem(name);
        else store.setItem(name, theirs);
      } catch {
        // No room. What stays here is old, so it is not sent, and nothing is taken away there.
        has.delete(name);
        refused.set(name, mine);
      }
    }
    remember();
  }
  try {
    store = window.localStorage;
    if (given) settle();
    else sessionStorage.setItem(MARK, "false");
  } catch {
    // Then it starts with what is there.
  }

  /** What is different here: names and values, null for what is gone. */
  function changes() {
    const [all, there] = [[], new Set()];
    if (!store || !given) return all;
    const add = (name, value) => {
      if (refused.has(name) && refused.get(name) === value) return;
      all.push({ name, value });
    };
    for (let i = 0; i < store.length; i++) {
      const name = store.key(i);
      const value = store.getItem(name);
      if (value === null) continue;
      there.add(name);
      if (has.get(name) !== value) add(name, value);
    }
    for (const name of has.keys()) if (!there.has(name)) add(name, null);
    return all;
  }

  /* ---------- What the app is told ---------- */

  let notes = []; // games begun and ended
  let used = false; // the person did something here
  let load = given?.load; // told until the app knows that the page has its things
  let busy = false;
  let pause = 1000;
  let most = Infinity; // parts in one go
  let heard = 0; // when the app last answered

  /** As much as goes at once. `parts` says how many things that are. */
  function pack() {
    const what = { load, set: [], gone: [], notes: [], used: false };
    const [all, sent, names] = [changes(), [], new Set()];
    let [room, parts] = [MOST_SENT, 0];
    for (const { name, value } of all) {
      const long = size(value === null ? JSON.stringify(name) : JSON.stringify([name, value]));
      if (long > MOST_SENT || lone.test(name) || lone.test(value ?? "")) {
        refused.set(name, value);
        continue;
      }
      names.add(name);
      if (unsent.get(name)?.value !== value) unsent.set(name, { value, since: Date.now() });
      if (parts >= most || long > room) continue;
      room -= long;
      parts++;
      sent.push({ name, value });
      if (value === null) what.gone.push(name);
      else what.set.push([name, value]);
    }
    for (const name of unsent.keys()) if (!names.has(name)) unsent.delete(name);
    if (given) remember();
    what.notes = notes.slice(0, Math.max(0, most - parts));
    parts += what.notes.length;
    what.used = used && parts < most;
    if (what.used) parts++;
    return { what, sent, parts };
  }

  async function flush(last = false) {
    if (busy && !last) return;
    let packed;
    try {
      packed = pack();
    } catch {
      return;
    }
    const { what, sent, parts } = packed;
    // Now and then without a reason: then the app knows that this page is open.
    if (!parts && load === undefined && performance.now() - heard < 30_000) return;
    notes = notes.slice(what.notes.length);
    if (what.used) used = false;
    busy = true;
    const back = () => {
      notes = [...what.notes, ...notes].slice(-20);
      used ||= what.used;
    };
    try {
      const body = JSON.stringify(what);
      // A small one arrives even when the page closes meanwhile.
      const answer = await send(PLACE, { method: "POST", body, keepalive: body.length < 20_000 });
      if (answer.ok) {
        for (const { name, value } of sent) {
          if (value === null) has.delete(name);
          else has.set(name, value);
          if (unsent.get(name)?.value === value) unsent.delete(name);
        }
        load = undefined;
        [pause, most, heard] = [1000, most * 2, performance.now()];
        if (given) remember();
      } else if (answer.status === 400 || answer.status === 413) {
        // Something in it is wrong. Fewer things at once, until it stands alone.
        most = Math.max(1, Math.floor(parts / 2));
        if (parts > 1) back();
        else for (const { name, value } of sent) refused.set(name, value);
      } else throw new Error("later");
    } catch {
      back();
      pause = Math.min(pause * 2, 30_000);
    }
    busy = false;
  }
  // Not setTimeout: many games stop every timer there is when they begin anew.
  (function again(wait) {
    AbortSignal.timeout(wait).addEventListener("abort", async () => {
      const from = performance.now();
      const sent = flush();
      // Looking through a lot takes time that belongs to the page.
      const slow = performance.now() - from > 8;
      await sent;
      again(slow ? Math.max(pause, 10_000) : pause);
    });
  })(pause);
  addEventListener("pagehide", () => flush(true));
  document.addEventListener("visibilitychange", () => document.hidden && flush(true));

  const touch = (e) => {
    if (!e.isTrusted) return;
    used = true;
    for (const what of ["pointerdown", "keydown"]) removeEventListener(what, touch, true);
    // Only that it happened, once for each loading: not where, and not which key.
    if (app) parent.postMessage({ straycode: "touched" }, app);
  };
  for (const what of ["pointerdown", "keydown"]) addEventListener(what, touch, true);

  /* ---------- A game says how it stands ---------- */

  let state = "";
  let now = null;
  let told = "";
  let timer = 0;
  const tell = () => {
    timer = 0;
    const text = JSON.stringify(now);
    if (app && text !== told) parent.postMessage({ straycode: "game", ...now }, app);
    told = text;
  };
  addEventListener("straycode-game", (e) => {
    const said = e.detail;
    if (said?.state !== "playing" && said?.state !== "over") return;
    // A game ends once, and only when it began.
    if (said.state === "over" && state !== "playing") return;
    const score = Number.isFinite(said.score) ? said.score : null;
    // Whole letters: half an emoji can't be sent.
    const whole = [...(typeof said.unit === "string" ? said.unit.slice(0, 100) : "")];
    const unit = whole.filter((c) => !lone.test(c)).slice(0, 12).join("");
    const named = typeof said.key === "string" && said.key.length <= 200 && !lone.test(said.key);
    const key = named ? said.key : null;
    const turned = said.state !== state;
    state = said.state;
    now = { state, score, unit };
    if (turned) {
      notes = [...notes, state === "over" ? { state, score, unit, key } : { state }].slice(-20);
      clearTimeout(timer);
      tell();
      if (state === "over") setTimeout(flush, 0);
    } else timer ||= setTimeout(tell, 100);
  });
})();
