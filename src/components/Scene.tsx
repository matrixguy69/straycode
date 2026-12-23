import { useEffect, useRef, useState } from "react";
import { painter, type SceneKind, STREET } from "../lib/scenes";
import { lessMotion } from "../lib/smooth";
import { useApp } from "../state/store";

const FRAME = 1000 / 30;
/** Stars that twinkle need no more. */
const SLOW = 1000 / 6;

/** Something calm that moves behind everything. It rests whenever nobody looks. */
export function Scene({ quiet = false }: { quiet?: boolean }) {
  const kind = useApp((s) => s.settings.scene);
  // The colours really shown: Windows may switch them while the app is open.
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  useEffect(() => {
    const root = document.documentElement;
    const watch = new MutationObserver(() => setTheme(root.dataset.theme));
    watch.observe(root, { attributeFilter: ["data-theme"] });
    setTheme(root.dataset.theme);
    return () => watch.disconnect();
  }, []);
  const motion = useApp((s) => s.settings.motion);
  // Nothing is drawn behind what is being read.
  if (kind === "none" || (kind === "street" && quiet)) return null;
  return <Canvas key={`${kind}-${theme}-${motion}`} kind={kind} quiet={quiet} />;
}

function Canvas({ kind, quiet }: { kind: SceneKind; quiet: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const style = getComputedStyle(el);
    const night = getComputedStyle(document.documentElement).colorScheme !== "light";
    // Asked as a real colour, so that mixed ones come back as something to paint with.
    const colour = (name: string) => {
      if (name === "--night") return night ? "1" : "0";
      el.style.color = `var(${name})`;
      const found = style.color;
      el.style.color = "";
      return found;
    };
    const rate = kind === "street" ? SLOW : FRAME;
    const draw = painter(kind, colour);
    // Blurred light needs few pixels: drawn small and stretched, it costs next to nothing.
    const scale = kind === "aurora" ? 0.06 : 1;
    let frame = 0;
    let last = 0;
    const still = lessMotion();
    const paint = (time: number) => {
      ctx.clearRect(0, 0, el.width, el.height);
      draw(ctx, el.width, el.height, time / 1000);
    };
    const step = (time: number) => {
      frame = requestAnimationFrame(step);
      if (time - last < rate) return;
      last = time;
      paint(time);
    };
    const rest = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const wake = () => {
      if (still || document.hidden || !document.hasFocus()) return rest();
      if (!frame) frame = requestAnimationFrame(step);
    };
    const size = new ResizeObserver(() => {
      el.width = Math.max(1, Math.round(el.clientWidth * scale));
      el.height = Math.max(1, Math.round(el.clientHeight * scale));
      paint(performance.now());
    });
    size.observe(el);
    wake();
    addEventListener("focus", wake);
    addEventListener("blur", rest);
    document.addEventListener("visibilitychange", wake);
    return () => {
      rest();
      size.disconnect();
      removeEventListener("focus", wake);
      removeEventListener("blur", rest);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [kind]);
  if (kind === "street")
    return (
      <div
        aria-hidden="true"
        style={{ height: STREET }}
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 [mask-image:linear-gradient(black_62%,transparent)]"
      >
        <canvas ref={ref} data-scene={kind} className="size-full" />
      </div>
    );
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 -z-10 size-full transition-opacity duration-500 ${quiet ? "opacity-35" : ""}`}
    >
      <canvas ref={ref} data-scene={kind} className="size-full" />
    </div>
  );
}
