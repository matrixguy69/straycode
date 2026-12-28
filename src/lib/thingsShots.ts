import facts from "../assets/starters/shots.json";

/**
 * Pictures of the starters, taken from the real ones by `scripts/shots.mjs`: a
 * short film of a game in its own pixels, one moment below the other, or one
 * picture of a page. They are part of the app, so they are there at once.
 */
export interface StarterShot {
  /** The address of the large one, and of the small one for lists. */
  large: string;
  small: string;
  /** Size of one moment. */
  w: number;
  h: number;
  /** 1 for a picture of a page. */
  frames: number;
  /** The best moment. */
  still: number;
  /** Where nothing must be cut off, from 0 (left, top) to 1. */
  at: [x: number, y: number];
}

const files = import.meta.glob<string>("../assets/starters/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});
const all = new Map(
  Object.entries(facts).flatMap(([id, f]): [string, StarterShot][] => {
    const large = files[`../assets/starters/${id}.webp`];
    const small = files[`../assets/starters/${id}-small.webp`];
    return large && small ? [[id, { ...f, large, small, at: [f.at[0] ?? 0.5, f.at[1] ?? 0] }]] : [];
  }),
);

/** Nothing for a starter of which there is no picture. */
export const shotOf = (starter: string) => all.get(starter);

/** Moments of a film in a second, as in `scripts/shots.mjs`. */
export const RATE = 12;
/** So many moments at the end go over into those at the beginning. */
const MEET = 6;

export interface Moment {
  at: number;
  /** What lies over it, and how strongly, 0 to 1. */
  over: number | null;
  share: number;
}

/** What is seen after so many steps. The end melts into the beginning, so there is no jump. */
export function moment(step: number, frames: number): Moment {
  if (frames <= 2 * MEET) return { at: step % frames, over: null, share: 0 };
  const round = frames - MEET;
  const at = step < frames ? step : MEET + ((step - MEET) % round);
  const over = at - round;
  return over < 0 ? { at, over: null, share: 0 } : { at, over, share: (over + 1) / (MEET + 1) };
}

/**
 * How a film lies in a frame of w x h of the screen's own pixels, which it fills:
 * the size of one of its pixels, always whole, and which part of it is seen.
 */
export function layFilm(w: number, h: number, shot: Pick<StarterShot, "w" | "h" | "at">) {
  const unit = Math.max(1, Math.ceil(Math.max(w / shot.w, h / shot.h)));
  const cols = Math.min(shot.w, Math.ceil(w / unit));
  const rows = Math.min(shot.h, Math.ceil(h / unit));
  return {
    unit,
    cols,
    rows,
    left: Math.round((shot.w - cols) * shot.at[0]),
    top: Math.round((shot.h - rows) * shot.at[1]),
  };
}
