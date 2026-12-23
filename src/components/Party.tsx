import { useEffect, useState } from "react";
import { INK, PAINT } from "../lib/brand";
import { lessMotion } from "../lib/smooth";
import { useApp } from "../state/store";

const inks = [INK.b, INK.p, INK.l, PAINT.sky, PAINT.good];
const bits = Array.from({ length: 34 }, (_, i) => {
  const angle = -Math.PI / 2 + ((i % 17) / 16 - 0.5) * 2.3;
  const far = 90 + ((i * 53) % 130);
  return {
    x: Math.cos(angle) * far,
    y: Math.sin(angle) * far,
    ink: inks[i % inks.length],
    wait: (i * 17) % 120,
  };
});

/** The tests passed: a short burst of pixels from where the cat sits. */
export function Party({ task }: { task: number }) {
  const at = useApp((s) => (s.party?.task === task ? s.party.at : 0));
  const [shown, setShown] = useState(0);
  useEffect(() => {
    // Only when it just happened, not when the task is opened later.
    if (!at || Date.now() - at > 1000 || lessMotion()) return;
    setShown(at);
    const timer = setTimeout(() => setShown(0), 1500);
    return () => clearTimeout(timer);
  }, [at]);
  if (!shown) return null;
  return (
    <div
      key={shown}
      aria-hidden="true"
      data-party=""
      className="pointer-events-none absolute right-16 bottom-full z-20"
    >
      {bits.map((b) => (
        <span
          key={`${b.x}${b.wait}`}
          className="burst absolute size-1.5"
          style={
            {
              background: b.ink,
              "--x": `${b.x}px`,
              "--y": `${b.y}px`,
              animationDelay: `${b.wait}ms`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
