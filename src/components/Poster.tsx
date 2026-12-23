import type { ReactNode } from "react";
import { CAT, FACE, INK, POSTER } from "../lib/brand";

type Dot = [x: number, y: number, w: number, h: number, colour: string];

const dots = (all: Dot[]) =>
  all.map(([x, y, w, h, c]) => (
    <rect key={`${x},${y},${w}`} x={x} y={y} width={w} height={h} fill={c} />
  ));

const cat = (rows: string[], left: number, top: number, big: number) =>
  rows.flatMap((row, y) =>
    [...row].flatMap((c, x) =>
      c === "."
        ? []
        : [
            <rect
              // biome-ignore lint/suspicious/noArrayIndexKey: a pixel is its place
              key={`c${x},${y}`}
              x={left + x * big}
              y={top + y * big}
              width={big}
              height={big}
              fill={INK[c]}
            />,
          ],
    ),
  );

const { leaf, apple, water, sky, talk, quiet, lamp } = POSTER;

/** A small picture for each starter, all drawn from the same few pixels. */
const art: Record<string, { ground: string; draw: ReactNode }> = {
  snake: {
    ground: POSTER.garden,
    draw: dots([
      ...([
        [8, 22],
        [14, 22],
        [20, 22],
        [26, 22],
        [26, 16],
        [26, 10],
        [32, 10],
        [38, 10],
        [44, 10],
      ].map(([x, y]) => [x, y, 5.5, 5.5, leaf]) as Dot[]),
      [62, 10, 5.5, 5.5, apple],
    ]),
  },
  "pet-cat": { ground: POSTER.plum, draw: cat(CAT, 24, 4, 2) },
  "school-quiz": {
    ground: POSTER.sea,
    draw: dots([
      [12, 6, 56, 6, water],
      [12, 15, 56, 6, sky],
      [12, 24, 56, 6, water],
    ]),
  },
  "about-me": { ground: POSTER.clay, draw: cat(FACE, 26, 6, 2.4) },
  "chat-bot": {
    ground: POSTER.dusk,
    draw: dots([
      [8, 5, 40, 7, talk],
      [32, 15, 40, 7, quiet],
      [8, 25, 30, 7, talk],
    ]),
  },
  "habit-tracker": {
    ground: POSTER.straw,
    draw: dots([10, 16, 13, 22, 18].map((h, i) => [13 + i * 11.5, 31 - h, 8, h, lamp] as Dot)),
  },
};

export function Poster({ id, className = "" }: { id: string; className?: string }) {
  const one = art[id];
  if (!one) return null;
  return (
    <svg
      viewBox="0 0 80 36"
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`block size-full ${className}`}
    >
      <rect x="-40" y="-40" width="160" height="116" fill={one.ground} />
      {one.draw}
    </svg>
  );
}
