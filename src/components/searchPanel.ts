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

/** Find and replace in our own look. Plain DOM, because the editor owns this panel. */
export function searchPanel(view: EditorView): Panel {
  const make = <T extends HTMLElement>(tag: string, className: string, props: object = {}) =>
    Object.assign(document.createElement(tag), { className, ...props }) as T;

  const button = (text: string, label: string, run: () => unknown) => {
    const b = make<HTMLButtonElement>("button", "find-button", {
      type: "button",
      textContent: text,
      title: label,
    });
    b.setAttribute("aria-label", label);
    b.onclick = () => void run();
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
    button("↑", "Previous match (Shift+Enter)", () => findPrevious(view)),
    button("↓", "Next match (Enter)", () => findNext(view)),
    button("✕", "Close (Esc)", () => {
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
