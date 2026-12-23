import { useEffect, useLayoutEffect, useRef } from "react";
import { type Path, sharp, useRatio } from "../../lib/brand";
import { drawParty, drawShow, SIGN_INK, SIGNS, staged } from "../../lib/playShow";
import { lessMotion } from "../../lib/smooth";
import { PixelArt } from "../ui";

/** Draws about 12 times a second, and not at all while nobody can see it. */
function useLoop(draw: (seconds: number) => void) {
  const last = useRef(draw);
  const began = useRef(0);
  useLayoutEffect(() => {
    last.current = draw;
    began.current ||= performance.now();
    draw((performance.now() - began.current) / 1000);
  });
  useEffect(() => {
    if (lessMotion()) return;
    const timer = setInterval(() => {
      if (!document.hidden) last.current((performance.now() - began.current) / 1000);
    }, 80);
    return () => clearInterval(timer);
  }, []);
}

/** Pixels of the drawing the cat walks in a second. */
const PACE = 34;

/**
 * The cat builds from the first second on, at a calm pace. That is only a show
 * and claims nothing; where more of the work is done, the floor is further too.
 */
export function Builder({
  share,
  since,
  does,
  width,
  height,
}: {
  share: number;
  /** When it began. */
  since: number;
  does: "thinks" | "builds" | "rests";
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const aim = () => Math.max(share, staged((Date.now() - since) / 1000));
  const front = useRef(aim());
  const before = useRef(0);
  const ratio = useRatio();
  const unit = sharp(
    Math.max(2, Math.min(6, Math.floor(Math.min(width / 160, height / 90)))),
    ratio,
  );
  const w = Math.ceil(width / unit);
  const h = Math.ceil(height / unit);
  useLoop((t) => {
    const c = ref.current?.getContext("2d");
    if (!c || !w || !h) return;
    const still = lessMotion();
    const step = Math.max(0, t - before.current) * (PACE / w);
    before.current = t;
    // It lays nothing while it waits for an answer.
    const to = does === "rests" ? front.current : Math.max(front.current, aim());
    const left = to - front.current;
    front.current = still || Math.abs(left) <= step ? to : front.current + Math.sign(left) * step;
    drawShow(c, {
      w,
      h,
      t,
      front: front.current,
      walks: front.current !== to,
      // Now and then it stops to think.
      does: does === "thinks" && Math.floor(t / 4) % 3 < 2 ? "builds" : does,
      still,
    });
  });
  return (
    <canvas
      ref={ref}
      width={w}
      height={h}
      role="img"
      aria-label="The cat is building"
      style={{ width: w * unit, height: h * unit }}
      className="absolute top-0 left-0 max-w-none [image-rendering:pixelated]"
    />
  );
}

/** It is ready: the cat jumps, and small things fly. */
export function Cheer({ width }: { width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const unit = sharp(width < 420 ? 2 : 4, useRatio());
  const w = Math.min(130, Math.floor(width / unit));
  const h = width < 420 ? 34 : 42;
  useLoop((t) => {
    const c = ref.current?.getContext("2d");
    if (c) drawParty(c, w, h, t, lessMotion());
  });
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas takes no keyboard; the picture says nothing
    <canvas
      ref={ref}
      width={w}
      height={h}
      aria-hidden="true"
      style={{ width: w * unit, height: h * unit }}
      className="block max-w-none [image-rendering:pixelated]"
    />
  );
}

const inks = new Map<string, Path[]>();
const signOf = (name: keyof typeof SIGNS): Path[] => {
  let all = inks.get(name);
  if (!all) {
    const d = SIGNS[name]
      .flatMap((row, y) => [...row].flatMap((c, x) => (c === "1" ? [`M${x} ${y}h1v1h-1z`] : [])))
      .join("");
    all = [{ colour: SIGN_INK, d }];
    inks.set(name, all);
  }
  return all;
};
/** A small sign in pixels, for the keys of the toy. */
export const Sign = ({ name }: { name: keyof typeof SIGNS }) => (
  <PixelArt
    all={signOf(name)}
    w={SIGNS[name][0]?.length ?? 0}
    h={SIGNS[name].length}
    unit={sharp(2, useRatio())}
  />
);
