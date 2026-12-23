import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorView, Panel, ViewUpdate } from "@codemirror/view";

const COUNT_LIMIT = 1000;

const SIGNS = {
  up: "m5 12 7-7 7 7M12 19V5",
  down: "M12 5v14M19 12l-7 7-7-7",
  close: "M18 6 6 18M6 6l12 12",
};

/** The same line icons as everywhere else, drawn by hand because this is plain DOM. */
function sign(path: string) {
  const make = (tag: string, props: Record<string, string>) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
    return el;
  };
  const svg = make("svg", {
    width: "16",
    height: "16",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.75",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    style: "display:block;margin:auto",
  });
  svg.append(make("path", { d: path }));
  return svg;
}

/** Find and replace in our own look. Plain DOM, because the editor owns this panel. */
export function searchPanel(view: EditorView): Panel {
  const make = <T extends HTMLElement>(tag: string, className: string, props: object = {}) =>
    Object.assign(document.createElement(tag), { className, ...props }) as T;

  const button = (text: string, label: string, run: () => unknown) => {
    const b = make<HTMLButtonElement>("button", "find-button", {
      type: "button",
      textContent: text,
    });
    b.setAttribute("aria-label", label);
    b.dataset.tip = label;
    b.onclick = () => void run();
    return b;
  };
  const icon = (path: string, label: string, run: () => unknown) => {
    const b = button("", label, run);
    b.append(sign(path));
    return b;
  };
  const field = (label: string) => {
    const i = make<HTMLInputElement>("input", "find-field", {
      placeholder: label,
      spellcheck: false,
    });
    i.setAttribute("aria-label", label);
    return i;
  };
  const toggle = (text: string, label: string) => {
    const b = button(text, label, () => {
      b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
      commit();
    });
    b.setAttribute("aria-pressed", "false");
    return b;
  };
  const on = (b: HTMLElement) => b.getAttribute("aria-pressed") === "true";

  const find = field("Find");
  find.setAttribute("main-field", "true");
  const replace = field("Replace with");
  const matchCase = toggle("Aa", "Match capital letters");
  const word = toggle("Word", "Whole words only");
  const regexp = toggle(".*", "Use a regular expression");
  const count = make("span", "find-count");
  count.setAttribute("role", "status");

  const commit = () => {
    const query = new SearchQuery({
      search: find.value,
      replace: replace.value,
      caseSensitive: on(matchCase),
      wholeWord: on(word),
      regexp: on(regexp),
    });
    if (!query.eq(getSearchQuery(view.state))) {
      view.dispatch({ effects: setSearchQuery.of(query) });
    }
  };

  const show = () => {
    const query = getSearchQuery(view.state);
    if (!query.search) {
      count.textContent = "";
      return;
    }
    if (!query.valid) {
      count.textContent = "Not a valid expression";
      return;
    }
    const { from, to } = view.state.selection.main;
    const cursor = query.getCursor(view.state);
    let total = 0;
    let current = 0;
    for (let next = cursor.next(); !next.done && total < COUNT_LIMIT; next = cursor.next()) {
      total++;
      if (next.value.from === from && next.value.to === to) current = total;
    }
    const all = total === COUNT_LIMIT ? `${COUNT_LIMIT}+` : String(total);
    count.textContent = !total ? "No matches" : current ? `${current} of ${all}` : `${all} found`;
  };

  const top = make("div", "find-row");
  top.append(
    find,
    matchCase,
    word,
    regexp,
    count,
    icon(SIGNS.up, "Previous match (Shift+Enter)", () => findPrevious(view)),
    icon(SIGNS.down, "Next match (Enter)", () => findNext(view)),
    icon(SIGNS.close, "Close (Esc)", () => {
      closeSearchPanel(view);
      view.focus();
    }),
  );
  const bottom = make("div", "find-row");
  bottom.append(
    replace,
    button("Replace", "Replace this match", () => replaceNext(view)),
    button("Replace all", "Replace every match", () => replaceAll(view)),
  );
  const dom = make("div", "find-panel");
  dom.append(top, bottom);

  find.oninput = commit;
  replace.oninput = commit;
  dom.onkeydown = (e) => {
    if (e.key === "Enter" && e.target === find) (e.shiftKey ? findPrevious : findNext)(view);
    else if (e.key === "Enter" && e.target === replace) replaceNext(view);
    else if (e.key === "Escape") {
      closeSearchPanel(view);
      view.focus();
    } else return;
    e.preventDefault();
  };

  const load = () => {
    const q = getSearchQuery(view.state);
    if (find.value !== q.search) find.value = q.search;
    if (replace.value !== q.replace) replace.value = q.replace;
    matchCase.setAttribute("aria-pressed", String(q.caseSensitive));
    word.setAttribute("aria-pressed", String(q.wholeWord));
    regexp.setAttribute("aria-pressed", String(q.regexp));
  };
  load();

  return {
    dom,
    top: true,
    mount: () => {
      find.select();
      show();
    },
    update(u: ViewUpdate) {
      const changed = u.transactions.some((t) => t.effects.some((e) => e.is(setSearchQuery)));
      if (changed) load();
      if (changed || u.docChanged || u.selectionSet) show();
    },
  };
}
