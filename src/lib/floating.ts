import { type RefObject, useLayoutEffect, useState } from "react";

/** Keeps something that floats (a menu) inside the window, near where it was
 * opened. It is placed again whenever its size or the window's size changes, so
 * a menu that grows ("Show more", a search that finds more) never runs off the
 * edge where it can't be scrolled. */
export function useFloating(
  ref: RefObject<HTMLElement | null>,
  x: number,
  y: number,
  width: number,
  /** `y` is where it ends, not where it begins: it opens upwards. */
  up = false,
) {
  const [at, setAt] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const left = Math.max(8, Math.min(x, innerWidth - width - 8));
      const top = Math.max(
        8,
        Math.min(up ? y - el.offsetHeight : y, innerHeight - el.offsetHeight - 8),
      );
      setAt((was) => (was.left === left && was.top === top ? was : { left, top }));
    };
    place();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    watch?.observe(el);
    addEventListener("resize", place);
    return () => {
      watch?.disconnect();
      removeEventListener("resize", place);
    };
  }, [ref, x, y, width, up]);
  return at;
}
