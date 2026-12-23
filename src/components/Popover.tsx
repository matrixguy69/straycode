import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useFloating } from "../lib/floating";

/**
 * A panel that opens upwards from a button. A click elsewhere or Escape closes
 * it. The button carries `data-opens` with the same name, so its own click
 * closes the panel instead of opening it again.
 */
export function Popover({
  label,
  name,
  x,
  y,
  width,
  close,
  children,
}: {
  label: string;
  name: string;
  x: number;
  y: number;
  width: number;
  close: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const at = useFloating(box, x, y, width, true);
  useEffect(() => {
    const outside = (e: Event) => {
      const target = e.target as Element;
      if (!box.current?.contains(target) && !target.closest?.(`[data-opens="${name}"]`)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    addEventListener("pointerdown", outside, true);
    addEventListener("keydown", onKey, true);
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("keydown", onKey, true);
    };
  }, [close, name]);
  // The message box is a layer of its own. Inside it, the panel could end up
  // below what floats over the conversation.
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      className="float-up fixed z-50 max-h-[80vh] overflow-y-auto rounded-lg border border-rule bg-raised shadow-float"
      style={{ ...at, width, transformOrigin: `${Math.round(x - at.left)}px 100%` }}
    >
      {children}
    </div>,
    document.body,
  );
}
