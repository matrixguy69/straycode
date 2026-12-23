// Added by Straycode to pages shown in its preview, never to your files.
// It does nothing until you click "Point at something" in the app.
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

  addEventListener("message", (e) => {
    if (e.source !== parent || typeof e.data?.straycode !== "string") return;
    app = e.origin;
    if (e.data.straycode === "point") start();
    if (e.data.straycode === "stop") stop();
  });
})();
