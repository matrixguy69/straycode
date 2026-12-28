import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRatio } from "../../lib/brand";
import { lessMotion } from "../../lib/smooth";
import { layFilm, moment, RATE, type StarterShot } from "../../lib/thingsShots";
import { useApp } from "../../state/store";

/** Whether something may move: somebody looks at the window, and likes movement. */
function useAwake() {
  // Only so that it is asked again when the setting changes.
  const motion = useApp((s) => s.settings.motion);
  const [awake, setAwake] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the setting is read by lessMotion
  useEffect(() => {
    const look = () => setAwake(!document.hidden && document.hasFocus() && !lessMotion());
    look();
    const less = matchMedia("(prefers-reduced-motion: reduce)");
    addEventListener("focus", look);
    addEventListener("blur", look);
    document.addEventListener("visibilitychange", look);
    less.addEventListener("change", look);
    return () => {
      removeEventListener("focus", look);
      removeEventListener("blur", look);
      document.removeEventListener("visibilitychange", look);
      less.removeEventListener("change", look);
    };
  }, [motion]);
  return awake;
}

/**
 * A few seconds of a game, again and again, never the game itself. The canvas is
 * as small as the game's own pixels, so a step costs next to nothing.
 */
export function Film({ shot }: { shot: StarterShot }) {
  const box = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [sheet, setSheet] = useState<HTMLImageElement | null>(null);
  const step = useRef(shot.still);
  const ratio = useRatio();
  const awake = useAwake();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    let gone = false;
    step.current = shot.still;
    void (async () => {
      const img = new Image();
      img.src = shot.large;
      try {
        await img.decode();
        if (!gone) setSheet(img);
      } catch {
        // Then its place stays plain, and everything else works.
      }
    })();
    return () => {
      gone = true;
    };
  }, [shot]);

  const { unit, cols, rows, left, top } = layFilm(size.w * ratio, size.h * ratio, shot);
  useLayoutEffect(() => {
    const c = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (!c || !sheet || !size.w) return;
    const put = (at: number) =>
      c.drawImage(sheet, left, at * shot.h + top, cols, rows, 0, 0, cols, rows);
    const draw = () => {
      const { at, over, share } = moment(step.current, shot.frames);
      put(at);
      if (over === null) return;
      c.globalAlpha = share;
      put(over);
      c.globalAlpha = 1;
    };
    draw();
    if (!awake) return;
    const timer = setInterval(() => {
      step.current++;
      draw();
    }, 1000 / RATE);
    return () => clearInterval(timer);
  }, [sheet, shot, size.w, left, top, cols, rows, awake]);

  return (
    <span ref={box} aria-hidden="true" className="block size-full overflow-hidden">
      {size.w > 0 && (
        // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas takes no keyboard; the picture says nothing
        <canvas
          ref={canvas}
          aria-hidden="true"
          width={cols}
          height={rows}
          style={{ width: (cols * unit) / ratio, height: (rows * unit) / ratio }}
          className="block max-w-none [image-rendering:pixelated]"
        />
      )}
    </span>
  );
}
