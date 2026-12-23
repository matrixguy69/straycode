import { useEffect, useRef } from "react";
import { painter, type SceneKind } from "../lib/scenes";
import { lessMotion } from "../lib/smooth";
import { useApp } from "../state/store";

const FRAME = 1000 / 30;

/** Something calm that moves behind everything. It rests whenever nobody looks. */
export function Scene({ quiet = false }: { quiet?: boolean }) {
  const kind = useApp((s) => s.settings.scene);
  const theme = useApp((s) => s.settings.theme);
  const motion = useApp((s) => s.settings.motion);
  if (kind === "none") return null;
  return <Canvas key={`${kind}-${theme}-${motion}`} kind={kind} quiet={quiet} />;
}

function Canvas({ kind, quiet }: { kind: SceneKind; quiet: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const style = getComputedStyle(el);
    const colour = (name: string) => style.getPropertyValue(name).trim();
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
      if (time - last < FRAME) return;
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
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 -z-10 size-full transition-opacity duration-500 ${quiet ? "opacity-35" : ""}`}
    >
      <canvas ref={ref} data-scene={kind} className="size-full" />
    </div>
  );
}
