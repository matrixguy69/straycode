import { type CSSProperties, useMemo, useState } from "react";
import { cartColour, LAST_CART, NEW_CART } from "../../lib/playShow";
import { STARTERS, type Starter } from "../../lib/starters";
import type { Thing } from "../../lib/things";
import { shotOf } from "../../lib/thingsShots";
import { changeDraft, focusComposer, openStarter } from "../../state/actions";
import { set, useApp } from "../../state/store";
import { Shot } from "../Pictures";
import { Poster } from "../Poster";
import "../play/play.css";
import { openThing } from "../things/items";
import { SignPicture } from "./Sign";

/** Room for the ideas and the games under the street, in points. */
export const SHELF = 204;
/** Below this height of the page the street needs everything for itself. */
export const SHELF_FROM = 640;

/**
 * Wishes that show what can be asked for, as different as possible. Each has to
 * be understood as something to make: see `new_thing` in agent/intent.rs.
 */
export const WISHES = [
  "A 1v1 game on one keyboard",
  "A site with all my links",
  "A soundboard for my stream",
  "A grade calculator for finals",
  "A countdown to summer",
];

/** As many as stand in one row: a second one would be cut off but still get the keyboard. */
export function wishesFor(width: number) {
  let left = width - 48 + 8;
  const fit = WISHES.filter((text) => {
    left -= text.length * 7.2 + 24 + 8;
    return left >= 0;
  });
  return fit.length ? fit : WISHES.slice(0, 1);
}

const verb = (s: Starter) => (s.group === "Games" ? "Play" : "Open");

const CART = 136 + 16;

/** Under the street: what to ask for, what to go on with, and what to play at once. */
export function StreetShelf({ things, width }: { things: Thing[] | null; width: number }) {
  const opening = useApp((s) => s.opening);
  // What somebody wrote is never replaced, so the ideas step back meanwhile.
  const own = useApp((s) => {
    const text = s.drafts.new?.request.trim();
    return !!text && !WISHES.includes(text);
  });
  const [busy, setBusy] = useState<string | null>(null);
  const last = things?.[0];
  const lastShot = last?.starter && shotOf(last.starter.id);
  const room = Math.max(3, Math.floor((width - 48 + 16) / CART));
  // What is already on the shelf as "go on" is not there twice.
  const games = useMemo(
    () => STARTERS.filter((s) => s.group !== "Code" && s.title !== last?.name),
    [last],
  );
  const shown = games.slice(0, room - (last ? 1 : 0) - 1);
  const open = async (key: string, how: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await how();
    } finally {
      setBusy(null);
    }
  };
  const cart = (key: string) =>
    `cart h-32 w-[136px] p-2 focus-visible:outline-offset-2 ${opening && busy !== key ? "opacity-50" : ""}`;
  return (
    <section
      aria-label="Ideas and games"
      className="absolute inset-x-0 bottom-0 z-10 bg-wing"
      style={{ height: SHELF }}
    >
      <ul
        aria-label="Ideas to ask for"
        className={`flex h-8 justify-center gap-2 px-6 ${own ? "invisible" : ""}`}
      >
        {wishesFor(width).map((text) => (
          <li key={text}>
            <button
              type="button"
              onClick={() => {
                changeDraft("new", { request: text });
                focusComposer();
              }}
              className="h-8 rounded-md bg-fill px-3 whitespace-nowrap text-muted hover:bg-fill-hover hover:text-text active:scale-[0.97]"
            >
              {text}
            </button>
          </li>
        ))}
      </ul>
      <div className="plank absolute inset-x-0 bottom-0 h-6" />
      <nav
        aria-label="Open one now"
        className="absolute inset-x-0 bottom-6 flex items-end justify-center gap-4 px-6"
      >
        {/* Not before it is known what there is, or everything would jump aside. */}
        {last && (
          <button
            type="button"
            disabled={opening}
            aria-busy={busy === "last" || undefined}
            aria-label={`Go on with ${last.name}`}
            data-tip={last.name}
            onClick={() => open("last", () => openThing(last))}
            style={{ "--k": LAST_CART } as CSSProperties}
            className={cart("last")}
          >
            <span className="grip" />
            <span className="block h-16 overflow-hidden rounded-sm">
              {last.picture ? (
                <Shot name={last.picture} label="" />
              ) : lastShot ? (
                <img
                  src={lastShot.small}
                  alt=""
                  className="size-full object-cover"
                  draggable={false}
                />
              ) : (
                <SignPicture name={last.name} size={4} className="h-16" />
              )}
            </span>
            <span className="mt-1 block truncate font-semibold">Go on</span>
          </button>
        )}
        {things &&
          shown.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={opening}
              aria-busy={busy === s.id || undefined}
              aria-label={`${verb(s)} ${s.title}`}
              data-tip={s.about}
              onClick={() => open(s.id, () => openStarter(s.id))}
              style={{ "--k": cartColour(s.id) } as CSSProperties}
              className={cart(s.id)}
            >
              <span className="grip" />
              <span className="block h-16 overflow-hidden rounded-sm">
                <Poster id={s.id} />
              </span>
              <span className="mt-1 block truncate font-semibold">{s.title}</span>
            </button>
          ))}
        {things && (
          <button
            type="button"
            disabled={opening}
            onClick={() => set({ view: "starters" })}
            style={{ "--k": NEW_CART } as CSSProperties}
            className={cart("all")}
          >
            <span className="grip" />
            <span className="grid h-16 grid-cols-2 gap-1 overflow-hidden rounded-sm">
              {games.slice(-4).map((s) => (
                <span key={s.id} className="block overflow-hidden rounded-sm">
                  <Poster id={s.id} />
                </span>
              ))}
            </span>
            <span className="mt-1 block truncate font-semibold">All of them</span>
          </button>
        )}
      </nav>
    </section>
  );
}
