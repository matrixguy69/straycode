import { type KeyboardEvent, type MouseEvent, type ReactNode, type Ref, useId } from "react";
import { type Look, SmallPicture } from "./Picture";
import { PlayMark } from "./PlayMark";

/** One thing as the list and the large screen show it. */
export interface Item {
  key: string;
  look: Look;
  name: string;
  /** Under its name in the list. */
  line: string;
  /** Under its name on the screen. */
  about: string;
  /** The best score, where there is one. */
  score: string | null;
  facts: [label: string, value: string][];
  /** What the main button says. */
  word: "Go on" | "Play" | "Open";
  /** There is nothing of it yet. */
  fresh: boolean;
}

export interface Section {
  /** Nothing where the list needs no word for it. */
  title?: string;
  items: Item[];
}

/** The full name in a tip, only where it does not fit. */
export const tipIfCut = (e: { currentTarget: HTMLElement }) => {
  const el = e.currentTarget;
  if (el.scrollWidth > el.clientWidth) el.dataset.tip = el.textContent ?? "";
  else delete el.dataset.tip;
};

const Row = ({ item, on, alone, choose, go, menu }: RowProps) => (
  <button
    type="button"
    role="option"
    aria-selected={on}
    data-row=""
    data-key={item.key}
    data-new={item.fresh}
    // The list is one stop for the Tab key; the arrows go through it.
    tabIndex={on ? 0 : -1}
    onClick={(e) => {
      // Enter, a second press and the mark open it. The first press only shows it.
      const mark = (e.target as Element).closest("[data-go]");
      if (e.detail === 0 || on || alone || mark) go(item.key);
      else choose(item.key);
    }}
    onContextMenu={(e) => menu?.(item.key, e)}
    className="thing-row answers"
  >
    <SmallPicture look={item.look} />
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium" onPointerEnter={tipIfCut}>
        {item.name}
      </span>
      <span className="block truncate text-sm text-muted" onPointerEnter={tipIfCut}>
        {item.line}
      </span>
    </span>
    {item.score && (
      <span className="score shrink-0 font-semibold tabular-nums">
        <span className="sr-only">Best </span>
        {item.score}
      </span>
    )}
    <span data-go="" aria-hidden="true" className="go thing-key size-8 shrink-0 place-items-center">
      <PlayMark size={2} />
    </span>
  </button>
);
interface RowProps {
  item: Item;
  on: boolean;
  /** There is no screen that could show it, so the first press opens it. */
  alone?: boolean;
  choose: (key: string) => void;
  go: (key: string) => void;
  menu?: (key: string, e: MouseEvent) => void;
}

/** Things below each other, of which one is chosen. */
export function List({ label, sections, chosen, children, ref, ...rest }: ListProps) {
  const id = useId();
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-row]")];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const row = rows[to];
    if (!row) return;
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: "nearest" });
    if (row.dataset.key) rest.choose(row.dataset.key);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrows go through the buttons in it
    <div ref={ref} className="list" onKeyDown={onKeyDown}>
      <div role="listbox" aria-label={label} tabIndex={-1}>
        {sections
          .filter((s) => s.items.length)
          .map(({ title, items }, i) => (
            <div
              key={title ?? "all"}
              role="group"
              aria-labelledby={title ? `${id}-${i}` : undefined}
              className={i ? "mt-4" : ""}
            >
              {title && (
                <p id={`${id}-${i}`} className="mb-1 px-2 text-sm text-muted">
                  {title}
                </p>
              )}
              {items.map((item) => (
                <Row key={item.key} item={item} on={item.key === chosen} {...rest} />
              ))}
            </div>
          ))}
      </div>
      {children}
    </div>
  );
}
interface ListProps extends Omit<RowProps, "item" | "on"> {
  label: string;
  sections: Section[];
  chosen: string | undefined;
  /** What else stands in the list, after the things. */
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}
