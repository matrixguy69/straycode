import { type KeyboardEvent, type PointerEvent, useRef } from "react";

/**
 * A draggable border between two areas. Arrow keys work too, and a double
 * click goes back to the normal size.
 */
export function Resizer({
  label,
  value,
  min,
  max,
  step,
  toValue,
  onChange,
  onDone,
  reset,
  across = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Turns a pointer position into a size. */
  toValue: (at: number) => number;
  onChange: (value: number) => void;
  onDone: (value: number) => void;
  reset: number;
  /** It lies between two areas above each other, so it moves up and down. */
  across?: boolean;
}) {
  const latest = useRef(value);
  const limit = (v: number) => Math.max(min, Math.min(max, v));

  const move = (e: PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    latest.current = limit(toValue(across ? e.clientY : e.clientX));
    onChange(latest.current);
  };
  const key = (e: KeyboardEvent) => {
    const [less, more] = across ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
    const by = e.key === less ? -step : e.key === more ? step : 0;
    if (!by) return;
    e.preventDefault();
    onDone(limit(value + by));
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={across ? "horizontal" : "vertical"}
      aria-valuemin={Math.round(min * 100) / 100}
      aria-valuemax={Math.round(max * 100) / 100}
      aria-valuenow={Math.round(value * 100) / 100}
      onPointerDown={(e) => {
        latest.current = value;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={() => onDone(latest.current)}
      onDoubleClick={() => onDone(reset)}
      onKeyDown={key}
      className={`relative z-20 shrink-0 after:absolute after:bg-rule after:transition-colors hover:after:bg-edge focus-visible:outline-none focus-visible:after:bg-track active:after:bg-track ${
        across
          ? "-my-1 h-2 cursor-row-resize after:inset-x-0 after:top-1 after:h-px focus-visible:after:h-0.5 active:after:h-0.5"
          : "-mx-1 w-2 cursor-col-resize after:inset-y-0 after:left-1 after:w-px focus-visible:after:w-0.5 active:after:w-0.5"
      }`}
    />
  );
}
