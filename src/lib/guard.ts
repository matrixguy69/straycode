/**
 * Keeps a page inside the app from taking the keyboard away from whoever is
 * writing. A page can call `focus()` for some seconds after a click into it, and
 * the browser lets it. So while a field of ours is written in, a click into the
 * page has to go through us (see the pane in `ForeignPage`). Then every other way
 * in is not the person's, and is noticed at once.
 */

const NO_TEXT = new Set(
  "button checkbox color file hidden image radio range reset submit".split(" "),
);

/** A place somebody writes in: a field, the editor, the terminal. */
export const writes = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !NO_TEXT.has(el.type)) ||
  (el instanceof HTMLElement && el.isContentEditable === true);

/** Somebody is in a field: then the app itself gives the keyboard to no page either. */
export const isWriting = () => writes(document.activeElement);

const shown = (el: HTMLElement) => el.isConnected && (el.checkVisibility?.() ?? true);

/** So often it is looked at as well: a window behind others tells nothing. */
const EACH = 100;

export interface Guard {
  /** The person leaves the field for the page, by a click we have seen. */
  letIn: () => void;
  stop: () => void;
}

export function guardKeyboard({
  frame,
  writing,
  taken,
}: {
  frame: () => HTMLElement | null;
  /** Somebody began to write, or left the field. */
  writing: (is: boolean) => void;
  /** The page took the keyboard. What was written in is handed back. */
  taken: (field: HTMLElement) => void;
}): Guard {
  let field: HTMLElement | null = null;
  let timer = 0;
  /** Tab was pressed: the person may walk into the page with it. */
  let walks = false;
  const now = (el: HTMLElement | null) => {
    if (el === field) return;
    field = el;
    clearInterval(timer);
    if (el) timer = window.setInterval(look, EACH);
    writing(!!el);
  };
  function look() {
    if (!field) return;
    // A window that closes gives the keyboard back to where it was before.
    if (!shown(field)) return now(null);
    const page = frame();
    if (!page || document.activeElement !== page) return;
    const from = field;
    now(null);
    if (!walks) taken(from);
  }
  const later = () => setTimeout(look);
  const into = (e: FocusEvent) => {
    const el = e.target as Element | null;
    if (el && el === frame()) return look();
    now(writes(el) ? el : null);
  };
  const press = (e: PointerEvent) => {
    // Beside the field, where nothing takes the keyboard: they left it.
    const to = e.target as Node | null;
    setTimeout(() => {
      if (field && !field.contains(to) && document.activeElement === document.body) now(null);
    });
  };
  const key = (e: KeyboardEvent) => {
    if (!e.isTrusted || e.key !== "Tab" || e.defaultPrevented) return;
    walks = true;
    setTimeout(() => {
      walks = false;
    }, 50);
  };
  // The browser says it in different orders, so all of them are heard.
  addEventListener("blur", look);
  addEventListener("blur", later);
  addEventListener("focus", later);
  document.addEventListener("focusin", into);
  document.addEventListener("focusout", later);
  document.addEventListener("pointerdown", press, true);
  addEventListener("keydown", key);
  if (writes(document.activeElement)) now(document.activeElement);
  return {
    letIn: () => now(null),
    stop: () => {
      clearInterval(timer);
      field = null;
      removeEventListener("blur", look);
      removeEventListener("blur", later);
      removeEventListener("focus", later);
      document.removeEventListener("focusin", into);
      document.removeEventListener("focusout", later);
      document.removeEventListener("pointerdown", press, true);
      removeEventListener("keydown", key);
    },
  };
}
