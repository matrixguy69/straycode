import { useRef } from "react";
import type { Starter } from "../../lib/starters";
import { shotOf } from "../../lib/thingsShots";
import { Poster } from "../Poster";
import { SignPicture } from "../street/Sign";
import { Film } from "./Film";
import { useLarge, useSmall } from "./useKept";

/** What a thing looks like, as far as anybody knows. */
export interface Look {
  /** For the sign, when there is nothing else. */
  name: string;
  /** The app's own picture of it, by its name in the data folder. */
  picture: string | null;
  starter: Starter | undefined;
}

const fill = "block size-full object-cover object-top";

/** In a list. */
export function SmallPicture({ look }: { look: Look }) {
  const place = useRef<HTMLSpanElement>(null);
  const own = useSmall(look.picture, place);
  const shot = look.starter && shotOf(look.starter.id);
  return (
    <span ref={place} aria-hidden="true" className="thing-small">
      {own || (shot && !look.picture) ? (
        <img src={own ?? shot?.small} alt="" className={fill} draggable={false} />
      ) : look.starter && !look.picture ? (
        <Poster id={look.starter.id} />
      ) : (
        <SignPicture name={look.name} size={3} className="size-full" />
      )}
    </span>
  );
}

/** On the large screen. */
export function LargePicture({ look }: { look: Look }) {
  const own = useLarge(look.picture);
  const shot = look.starter && shotOf(look.starter.id);
  if (own) return <img src={own} alt="" className={fill} draggable={false} />;
  if (look.picture || !look.starter)
    return <SignPicture name={look.name} size={16} className="size-full" />;
  if (!shot) return <Poster id={look.starter.id} />;
  // A film of its own for each, or one would begin where the other was.
  if (shot.frames > 1) return <Film key={look.starter.id} shot={shot} />;
  return <img src={shot.large} alt="" className={fill} draggable={false} />;
}
