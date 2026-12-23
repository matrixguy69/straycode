import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Keys } from "./ui";

interface Tip {
  text: string;
  keys?: string;
  x: number;
  top: number;
  bottom: number;
  /** Another tip was just there, so this one is simply shown. */
  warm: boolean;
}

/**
 * One tooltip for the whole app. Anything with `data-tip` gets it on hover and
 * on keyboard focus. Screen readers use the element's own label instead.
 */
export function Tooltip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastShown = 0;
    const hide = () => {
      clearTimeout(timer);
      setTip((now) => {
        if (now) lastShown = Date.now();
        return null;
      });
    };
    const show = (e: Event) => {
      const el = (e.target as Element).closest?.<HTMLElement>("[data-tip]");
      hide();
      if (!el) return;
      if (e.type === "focusin" && !el.matches(":focus-visible")) return;
      // Moving along a row of buttons shows the next tip at once.
      const warm = Date.now() - lastShown < 300;
      timer = setTimeout(
        () => {
          if (!el.isConnected) return;
          const box = el.getBoundingClientRect();
          setTip({
            text: el.dataset.tip ?? "",
            keys: el.dataset.keys,
            x: box.left + box.width / 2,
            top: box.top,
            bottom: box.bottom,
            warm,
          });
        },
        warm ? 0 : 450,
      );
    };
    const events = ["pointerdown", "keydown", "wheel", "blur"] as const;
    addEventListener("pointerover", show);
    addEventListener("focusin", show);
    for (const name of events) addEventListener(name, hide, { capture: true, passive: true });
    document.addEventListener("pointerleave", hide);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerover", show);
      removeEventListener("focusin", show);
      for (const name of events) removeEventListener(name, hide, { capture: true });
      document.removeEventListener("pointerleave", hide);
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !tip) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const below = tip.bottom + 6 + h < innerHeight;
    el.style.left = `${Math.max(6, Math.min(tip.x - w / 2, innerWidth - w - 6))}px`;
    el.style.top = `${below ? tip.bottom + 6 : tip.top - h - 6}px`;
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`${tip.warm ? "" : "fade-in"} pointer-events-none fixed z-40 flex max-w-80 items-center gap-2 rounded-md border border-rule bg-raised px-2 py-1 text-sm shadow-float`}
    >
      <span className="break-words">{tip.text}</span>
      {tip.keys && <Keys keys={tip.keys} />}
    </div>
  );
}
