import { Plus } from "lucide-react";
import type { CSSProperties } from "react";
import { cartColour, NEW_CART } from "../../lib/playShow";
import { STARTERS } from "../../lib/starters";
import { newChat, openStarter } from "../../state/actions";
import { useApp } from "../../state/store";
import { PerchedPet } from "../Pet";
import { Poster } from "../Poster";

/** How high the shelf stands under the toy. */
export const shelfHeight = (low: boolean) => (low ? 72 : 168);

/** The other things to start from, as long as this one was not made one's own. */
export function Shelf({
  current,
  width,
  low,
  away,
}: {
  current: string;
  width: number;
  /** Only their names, in a small window. */
  low: boolean;
  /** It is folding away. */
  away: boolean;
}) {
  const opening = useApp((s) => s.opening);
  const each = low ? 124 : 152;
  // The cat has its own end of the shelf.
  const room = Math.max(2, Math.floor((width - 64 - (low ? 64 : 180)) / each) - 1);
  const here = STARTERS.find((s) => s.id === current);
  const others = STARTERS.filter((s) => s.id !== current && s.group !== "Bots");
  const shown = [...(here ? [here] : []), ...others].slice(0, room);
  const size = low ? "h-10 w-[116px] px-2" : "h-32 w-[136px] p-2";
  return (
    <div
      className={`absolute inset-x-0 bottom-0 z-0 ${away ? "shelf-away" : ""}`}
      style={{ height: shelfHeight(low) }}
    >
      <div className={`plank absolute inset-x-0 bottom-0 ${low ? "h-3" : "h-6"}`} />
      <nav
        aria-label="Other things to start from"
        className={`absolute left-10 flex items-end ${low ? "bottom-3 gap-2 max-[860px]:left-4" : "bottom-6 gap-4"}`}
      >
        {shown.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-current={s.id === current ? "true" : undefined}
            data-tip={s.id === current ? undefined : s.about}
            disabled={opening}
            onClick={() => s.id !== current && openStarter(s.id)}
            style={{ "--k": cartColour(s.id) } as CSSProperties}
            className={`cart ${size} ${low ? "low" : ""}`}
          >
            {!low && (
              <>
                <span className="grip" />
                <span className="block h-16 overflow-hidden rounded-sm">
                  <Poster id={s.id} />
                </span>
              </>
            )}
            <span className={`block truncate font-semibold ${low ? "" : "mt-1"}`}>{s.title}</span>
          </button>
        ))}
        <button
          type="button"
          disabled={opening}
          onClick={() => newChat()}
          style={{ "--k": NEW_CART } as CSSProperties}
          className={`cart ${size} ${low ? "low" : ""}`}
        >
          {!low && (
            <>
              <span className="grip" />
              <span className="grid h-16 place-items-center rounded-sm border-2 border-dashed border-white/35">
                <Plus size={32} strokeWidth={2} />
              </span>
            </>
          )}
          <span className={`block truncate font-semibold ${low ? "" : "mt-1"}`}>Something new</span>
        </button>
      </nav>
      <div className={`absolute right-6 ${low ? "bottom-3 w-16" : "bottom-6 w-44"}`}>
        <PerchedPet size={low ? 2 : 4} />
      </div>
    </div>
  );
}
