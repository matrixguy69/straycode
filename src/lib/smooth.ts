import { useEffect, useRef, useState } from "react";

/** Whether the user asked for less motion, here or in Windows. */
export const lessMotion = () =>
  document.documentElement.dataset.motion === "less" ||
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * How much more to show in the next frame: a share of what is still hidden, so
 * a large piece catches up within a few frames and a trickle flows evenly.
 */
export const nextLength = (shown: number, goal: number) =>
  goal <= shown ? goal : shown + Math.max(1, Math.ceil((goal - shown) / 5));

/**
 * Streamed text, shown at an even pace instead of in jumps as pieces arrive.
 * Runs only while it is behind; text that was already there shows at once.
 */
export function useSmoothText(text: string): string {
  const [shown, setShown] = useState(text.length);
  const goal = useRef(text.length);
  const frame = useRef(0);
  goal.current = text.length;
  useEffect(() => {
    if (text.length <= shown) {
      if (text.length < shown) setShown(text.length);
      return;
    }
    if (lessMotion()) {
      setShown(text.length);
      return;
    }
    if (frame.current) return;
    const tick = () => {
      setShown((n) => {
        const next = nextLength(n, goal.current);
        frame.current = next < goal.current ? requestAnimationFrame(tick) : 0;
        return next;
      });
    };
    frame.current = requestAnimationFrame(tick);
  }, [text, shown]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return text.slice(0, shown);
}
