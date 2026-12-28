// Run by the app on a page it looks at (look.rs), never added to a file. It
// presses the page's own start button and watches the drawing. What it answers
// is information from a page that may be anybody's.
(() => {
  const seen = (e) => {
    const at = e.getBoundingClientRect();
    return at.width > 0 && at.height > 0 && (e.checkVisibility?.({ visibilityProperty: true }) ?? true);
  };
  const plain = (text) => String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const stage = () => {
    const all = [...document.querySelectorAll("canvas")].filter((c) => c.width > 0 && c.height > 0 && seen(c));
    const size = (c) => c.getBoundingClientRect().width * c.getBoundingClientRect().height;
    return all.sort((a, b) => size(b) - size(a)).find((c) => size(c) > innerWidth * innerHeight * 0.3);
  };

  const pictures = new Set(); // what the drawing looked like, as numbers
  let looks = 0;
  let full = false; // something was on it
  const sample = () => {
    try {
      const canvas = stage();
      const data = canvas?.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
      if (!data) return;
      const all = new Uint32Array(data.buffer);
      const step = Math.max(1, Math.floor(all.length / 40000));
      let sum = 7;
      for (let i = 0; i < all.length; i += step) {
        sum = (Math.imul(sum, 31) + all[i]) | 0;
        full ||= all[i] !== all[0];
      }
      pictures.add(sum);
      looks++;
    } catch {
      // Drawn in another way, or with pictures from elsewhere: nothing is known.
    }
  };

  /** Knobs the page shows as controls of its own, although the app shows them. */
  const controls = () => {
    const found = [];
    const inputs = [...document.querySelectorAll("input, select, textarea")].filter(seen);
    for (const [id, knob] of Object.entries(window.KNOBS ?? {}).slice(0, 20)) {
      const name = plain(knob?.name);
      if (!name) continue;
      const mine = inputs.find((e) => {
        const near = [e.getAttribute("aria-label"), e.labels?.[0]?.innerText, e.previousElementSibling?.innerText, e.parentElement?.innerText];
        return e.id === id || e.name === id || near.some((text) => plain(text).length < 80 && plain(text).startsWith(name));
      });
      if (mine) found.push({ name: String(knob.name).slice(0, 60), sure: ["range", "color"].includes(mine.type) });
    }
    return found.length > 1 || found.some((f) => f.sure) ? found.map((f) => f.name) : [];
  };

  const key = (type, name) => {
    const event = new KeyboardEvent(type, { key: name, code: name === " " ? "Space" : name, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
  };

  window.__straycodeLook = {
    /** Presses the start button, if there is one. */
    start() {
      const words = (b) => plain(b.innerText || b.value);
      const all = [...document.querySelectorAll("button")].filter((b) => seen(b) && !b.disabled);
      const button = all.find((b) => b.id === "play") ?? all.find((b) => /^(play|start|start game|go|begin)$/.test(words(b)));
      const canvas = stage();
      if (button && canvas) button.click();
      if (canvas) {
        sample();
        // Space now and then, or a game in which one flies is over at once.
        let n = 0;
        const timer = setInterval(() => {
          sample();
          if (++n % 4) return;
          key("keydown", " ");
          key("keyup", " ");
        }, 130);
        setTimeout(() => clearInterval(timer), 6000);
      }
      return !!canvas;
    },
    /** Some keys and a click, for games that wait for them. */
    use() {
      const canvas = stage();
      if (!canvas) return false;
      const at = canvas.getBoundingClientRect();
      const where = { clientX: at.left + at.width / 2, clientY: at.top + at.height / 2, bubbles: true, cancelable: true, pointerId: 1, isPrimary: true };
      for (const name of [" ", "ArrowLeft", "ArrowUp", "ArrowRight"]) key("keydown", name);
      for (const [Kind, type] of [[PointerEvent, "pointerdown"], [MouseEvent, "mousedown"], [PointerEvent, "pointerup"], [MouseEvent, "mouseup"], [MouseEvent, "click"]]) canvas.dispatchEvent(new Kind(type, where));
      setTimeout(() => [" ", "ArrowLeft", "ArrowUp", "ArrowRight"].forEach((name) => key("keyup", name)), 250);
      return true;
    },
    report() {
      const [canvas, page] = [stage(), document.scrollingElement ?? document.documentElement];
      const shut = [document.documentElement, document.body].some((e) => ["hidden", "clip"].includes(getComputedStyle(e).overflowY));
      const more = page.scrollHeight - innerHeight;
      return {
        controls: controls(),
        empty: !!canvas && looks > 2 && !full,
        still: !!canvas && looks > 5 && full && pictures.size === 1,
        // Whether it is a game at all, the app knows better.
        scrolls: !!canvas && !shut && more > 8 && more < innerHeight,
        odd: Array.isArray(window.KIT_TROUBLE) ? window.KIT_TROUBLE.slice(0, 4).map((t) => String(t).slice(0, 200)) : [],
      };
    },
  };
  return true;
})();
