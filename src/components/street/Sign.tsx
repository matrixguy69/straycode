import { inked, paths, sharp, useRatio } from "../../lib/brand";
import { INKS, SIGNS, type Sign, signFor } from "../../lib/streetArt";
import { PixelArt } from "../ui";

const drawn = new Map<Sign, ReturnType<typeof paths>>();

/** The little drawing of something that has no picture yet, in the middle of its place. */
export function SignPicture({ name, size, className = "" }: SignPictureProps) {
  const sign = signFor(name);
  const unit = sharp(size, useRatio());
  let all = drawn.get(sign);
  if (!all) {
    all = paths(inked(SIGNS[sign].rows, INKS));
    drawn.set(sign, all);
  }
  return (
    <span
      aria-hidden="true"
      className={`grid place-items-center overflow-hidden ${className}`}
      style={{ background: SIGNS[sign].ground }}
    >
      <PixelArt all={all} w={12} h={12} unit={unit} />
    </span>
  );
}
interface SignPictureProps {
  name: string;
  /** Of one of its 12 pixels, in points. */
  size: number;
  className?: string;
}
