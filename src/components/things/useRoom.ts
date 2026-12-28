import { type RefObject, useLayoutEffect, useState } from "react";

/** Below this there is only the list, and a press opens at once. In points. */
const LEAST = { w: 640, h: 340 };

/** Whether the large screen has room beside the list. */
export function useRoom(ref: RefObject<HTMLElement | null>) {
  const [room, setRoom] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = el;
      // Nothing is laid out yet: the usual window has room.
      if (w && h) setRoom(w >= LEAST.w && h >= LEAST.h);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return room;
}
