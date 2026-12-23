import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useFloating } from "../lib/floating";
import { Keys } from "./ui";

export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  detail?: string;
  keys?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Draws a line above this item. */
  separated?: boolean;
  /** Items that follow each other with the same group get one heading. */
  group?: string;
  run: () => unknown;
}

/** Drawing hundreds of items makes a menu slow. The rest is found by typing. */
const MOST = 80;

/** A menu at a screen position. It closes itself and gives focus back. */
export function Menu({
  label,
  x,
  y,
  items: all,
  always = [],
  search,
  width = 200,
  up = false,
  close,
}: {
  label: string;
  x: number;
  y: number;
  items: MenuItem[];
  /** Shown below the others, whatever is searched for. */
  always?: MenuItem[];
  /** Shows a box to narrow down a long list. */
  search?: string;
  width?: number;
  /** Opens upwards from `y`. */
  up?: boolean;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/);
  const found = all.filter((i) => {
    const text = `${i.label} ${i.detail ?? ""} ${i.group ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const items = [...found.slice(0, MOST), ...always];

  const at = useFloating(ref, x, y, width, up);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, button:enabled")?.focus();
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    addEventListener("pointerdown", outside, true);
    addEventListener("blur", close);
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("blur", close);
      before?.focus();
    };
  }, [close]);

  const onKeyDown = (e: KeyboardEvent) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLElement>("button:enabled") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => buttons[(i + buttons.length) % buttons.length]?.focus();
    const typing = e.target instanceof HTMLInputElement;
    if (typing && e.key === "Enter") buttons[0]?.click();
    else if (typing && (e.key === "Home" || e.key === "End")) return;
    else if (e.key === "ArrowDown") go(index + 1);
    else if (e.key === "ArrowUp") go(index - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(-1);
    else if (e.key === "Escape" || e.key === "Tab") close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`${up ? "float-up" : "float-in"} fixed z-50 max-h-[70vh] overflow-y-auto rounded-lg border border-rule bg-raised p-1 shadow-float`}
      // It grows out of the place it was opened from.
      style={{
        ...at,
        width,
        transformOrigin: `${Math.round(x - at.left)}px ${up ? "100%" : "0"}`,
      }}
    >
      {search && (
        <input
          type="text"
          aria-label={search}
          placeholder={search}
          spellCheck={false}
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="sticky top-0 mb-1 h-8 w-full rounded-md border border-rule bg-box px-2 select-text placeholder:text-muted focus-visible:border-edge focus-visible:outline-none"
        />
      )}
      {search && !found.length && (
        <p role="status" className="px-2 py-1.5 text-muted">
          Nothing matches.
        </p>
      )}
      {items.map((item, i) => (
        <div
          key={item.id}
          role="none"
          className={item.separated ? "mt-1 border-t border-rule pt-1" : ""}
        >
          {item.group && item.group !== items[i - 1]?.group && (
            <p role="presentation" className="px-2 pt-2 pb-1 text-sm text-muted">
              {item.group}
            </p>
          )}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            // While somebody types, a resting mouse must not take the keyboard.
            onMouseMove={(e) => {
              if (!query) e.currentTarget.focus();
            }}
            onClick={() => {
              close();
              void item.run();
            }}
            className={`flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-left focus:bg-hover active:bg-press focus-visible:outline-none disabled:opacity-50 ${
              item.danger ? "text-danger" : ""
            }`}
          >
            {item.icon}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{item.label}</span>
              {item.detail && (
                <span className="block truncate text-xs text-muted">{item.detail}</span>
              )}
            </span>
            {item.keys && <Keys keys={item.keys} />}
          </button>
        </div>
      ))}
    </div>
  );
}
