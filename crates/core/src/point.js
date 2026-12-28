// Added by Straycode to pages shown in its preview, never to your files.
// It does nothing by itself: the app asks it to let you point at something, to
// pass on a value you changed beside the page or what you like in games, to press the page's own start
// button when you press Play in the app, or to film a drawing for a friend.
(() => {
  if (window.parent === window) return;
  const names = {
    a: "link", button: "button", img: "picture", svg: "picture", canvas: "drawing", video: "video",
    input: "field", textarea: "field", select: "menu", label: "label", p: "text", span: "text",
    li: "list entry", ul: "list", ol: "list", nav: "menu", header: "top part", footer: "bottom part",
    form: "form", table: "table", h1: "heading", h2: "heading", h3: "heading", h4: "heading",
  };
  let app = "";
  let box = null;
  let now = null;

  const words = (el) =>
    (el.innerText || el.value || el.alt || el.getAttribute("aria-label") || "")
      .replace(/\s+/g, " ").trim().slice(0, 60);

  /** The shortest way to find it again with CSS. */
  const way = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.documentElement && parts.length < 5; e = e.parentElement) {
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) {
        parts.unshift(`#${e.id}`);
        break;
      }
      const tag = e.tagName.toLowerCase();
      const first = [...e.classList].find((c) => /^[A-Za-z][\w-]*$/.test(c));
      const alike = e.parentElement
        ? [...e.parentElement.children].filter((x) => x.tagName === e.tagName)
        : [e];
      const place = alike.length > 1 ? `:nth-of-type(${alike.indexOf(e) + 1})` : "";
      parts.unshift(tag + (first ? `.${first}` : "") + place);
    }
    return parts.join(" > ").slice(0, 200);
  };

  const mark = () => {
    if (!box || !now) return;
    const at = now.getBoundingClientRect();
    Object.assign(box.style, {
      display: "block",
      left: `${at.left - 4}px`,
      top: `${at.top - 4}px`,
      width: `${at.width + 8}px`,
      height: `${at.height + 8}px`,
    });
  };
  const over = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === box || el === document.documentElement) return;
    now = el;
    mark();
  };
  const hold = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const take = (e) => {
    hold(e);
    if (!e.isTrusted) return;
    over(e);
    if (!now) return;
    const what = {
      straycode: "pointed",
      kind: names[now.tagName.toLowerCase()] ?? "part",
      text: words(now),
      way: way(now),
      page: decodeURIComponent(location.pathname).slice(1) || "index.html",
    };
    stop();
    parent.postMessage(what, app);
  };
  const key = (e) => {
    if (e.key !== "Escape") return;
    hold(e);
    stop();
    parent.postMessage({ straycode: "left" }, app);
  };
  const held = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"];

  function start() {
    if (box) return;
    box = document.createElement("div");
    box.style.cssText =
      "all:initial;position:fixed;display:none;z-index:2147483647;pointer-events:none;" +
      "border:2px solid #2f7ae5;border-radius:8px;box-shadow:0 0 0 9999px #0003;box-sizing:border-box";
    document.documentElement.append(box);
    addEventListener("pointermove", over, true);
    addEventListener("click", take, true);
    addEventListener("keydown", key, true);
    addEventListener("scroll", mark, true);
    for (const h of held) addEventListener(h, hold, { capture: true, passive: false });
  }
  function stop() {
    if (!box) return;
    box.remove();
    box = now = null;
    removeEventListener("pointermove", over, true);
    removeEventListener("click", take, true);
    removeEventListener("keydown", key, true);
    removeEventListener("scroll", mark, true);
    for (const h of held) removeEventListener(h, hold, { capture: true });
  }

  /** A value the user changed beside the page. Only one the page has already. */
  function turn(id, value) {
    const all = window.KNOBS;
    if (typeof id !== "string" || !/^[a-z][a-zA-Z0-9]{0,30}$/.test(id)) return;
    if (!all || typeof all !== "object" || !Object.hasOwn(all, id)) return;
    const knob = all[id];
    if (!knob || typeof knob !== "object" || !Object.hasOwn(knob, "value")) return;
    if (typeof knob.value !== typeof value) return;
    if (Array.isArray(knob.value) !== Array.isArray(value)) return;
    knob.value = value;
    dispatchEvent(new CustomEvent("knob", { detail: { id, value } }));
  }

  /** What the person likes in every game. The page hears it as the event "prefs". */
  function like(said) {
    const good = {
      sound: (v) => typeof v === "boolean",
      calm: (v) => typeof v === "boolean",
      volume: (v) => typeof v === "number" && v >= 0 && v <= 1,
      mood: (v) => ["chill", "normal", "insane"].includes(v),
      keys: (v) => ["arrows", "wasd"].includes(v),
      name: (v) => typeof v === "string" && v.length <= 40,
    };
    const detail = {};
    for (const [what, fits] of Object.entries(good)) if (fits(said[what])) detail[what] = said[what];
    dispatchEvent(new CustomEvent("prefs", { detail }));
  }

  let played = false;
  /** Play was pressed in the app: the page's own start button too, once. */
  function play() {
    window.focus?.();
    if (played) return;
    const all = [...document.querySelectorAll("button")].filter((b) => {
      const at = b.getBoundingClientRect();
      const seen = b.checkVisibility?.({ visibilityProperty: true }) ?? true;
      return seen && !b.disabled && at.width > 0 && at.height > 0;
    });
    // A button with a value inside it, such as how much fun a pet has, starts nothing.
    const key =
      all.find((b) => b.id === "play") ??
      all.find((b) => /^(play|start|start game|go|begin)$/i.test(words(b)) && !b.querySelector("[id]"));
    if (!key) return;
    played = true;
    key.click();
  }

  const MOST = 20 * 1024 * 1024;
  let filming = false;

  /** The largest drawing that can be seen. */
  const stage = () => {
    let best = null;
    let most = 0;
    for (const c of document.querySelectorAll("canvas")) {
      const at = c.getBoundingClientRect();
      const seen = c.width > 0 && c.height > 0 && (c.checkVisibility?.() ?? true);
      if (seen && at.width * at.height > most) {
        best = c;
        most = at.width * at.height;
      }
    }
    return best;
  };

  /** Films it for some seconds. Null if this kind of film did not work. */
  const film = (canvas, type, seconds) =>
    new Promise((done) => {
      let stream = null;
      let camera = null;
      let timer = 0;
      let size = 0;
      const parts = [];
      const end = (blob) => {
        clearTimeout(timer);
        for (const track of stream?.getTracks() ?? []) track.stop();
        done(blob);
      };
      try {
        // Fails when the drawing holds a picture from another place.
        stream = canvas.captureStream(30);
        camera = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
        camera.ondataavailable = (e) => {
          size += e.data.size;
          if (size <= MOST) parts.push(e.data);
          else if (camera.state !== "inactive") camera.stop();
        };
        camera.onerror = () => end(null);
        camera.onstop = () => end(size > 0 && size <= MOST ? new Blob(parts, { type }) : null);
        camera.start(500);
        timer = setTimeout(() => {
          if (camera.state !== "inactive") camera.stop();
        }, seconds * 1000);
      } catch {
        end(null);
      }
    });

  async function clip(wanted, to) {
    const say = (what, moved = []) =>
      parent.postMessage({ straycode: "clip", ...what }, to, moved);
    if (filming) return say({ error: "busy" });
    const canvas = stage();
    if (!canvas) return say({ error: "none" });
    filming = true;
    try {
      const seconds = Math.min(10, Math.max(1, Number(wanted) || 6));
      const can = (type) => window.MediaRecorder?.isTypeSupported(type);
      for (const type of ["video/mp4", "video/webm"].filter(can)) {
        const blob = await film(canvas, type, seconds);
        if (!blob) continue;
        const data = await blob.arrayBuffer();
        return say({ data, type }, [data]);
      }
      say({ error: "failed" });
    } catch {
      say({ error: "failed" });
    } finally {
      filming = false;
    }
  }

  addEventListener("message", (e) => {
    if (!e.isTrusted || e.source !== parent || typeof e.data?.straycode !== "string") return;
    app = e.origin;
    if (e.data.straycode === "point") start();
    if (e.data.straycode === "stop") stop();
    if (e.data.straycode === "knob") turn(e.data.id, e.data.value);
    if (e.data.straycode === "play") play();
    if (e.data.straycode === "prefs") like(e.data);
    if (e.data.straycode === "clip") clip(e.data.seconds, e.origin);
  });
})();
