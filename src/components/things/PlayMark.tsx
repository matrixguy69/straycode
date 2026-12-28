import { inked, paths, useSharp } from "../../lib/brand";
import { SIGN_INK, SIGNS } from "../../lib/playShow";
import { PixelArt } from "../ui";

const mark = paths(inked(SIGNS.play, { 1: SIGN_INK }));

/** The sign on a key that opens something. `size`: of one of its 6 x 7 pixels, in points. */
export const PlayMark = ({ size }: { size: number }) => (
  <PixelArt all={mark} w={6} h={7} unit={useSharp(size)} />
);
