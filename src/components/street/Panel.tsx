import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { FOR_CODERS, PLAIN } from "../../lib/starters";
import type { House } from "../../lib/streetPlan";
import { isGame, type Thing } from "../../lib/things";
import { focusComposer, openStarter } from "../../state/actions";
import { set, useApp } from "../../state/store";
import { usePlays } from "../play/usePlays";
import { lined, openThing, openToChange, ownItem, starterItem } from "../things/items";
import { type Item, List } from "../things/List";
import { Screen } from "../things/Screen";
import { useRoom } from "../things/useRoom";
import { Button, IconButton, linkStyle } from "../ui";
import "../things/things.css";

const NAMES: Record<House, string> = { games: "Games", pages: "Tools", yours: "Yours" };
/** Of what was made, so many are close at hand. The rest is one press away. */
const NEWEST = 8;

/** What a house offers: things to play, things to use, or what was made. */
export function StreetPanel({ house, things, close }: PanelProps) {
  const box = useRef<HTMLElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const room = useRoom(inside);
  const opening = useApp((s) => s.opening);
  const coder = useApp((s) => s.settings.coder);
  const plays = usePlays();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  const items = useMemo((): Item[] => {
    const all = things ?? [];
    if (house === "yours") return all.slice(0, NEWEST).map((t) => lined(ownItem(t, plays)));
    const mine = (coder ? FOR_CODERS : PLAIN).filter((s) => isGame(s) === (house === "games"));
    // Of several copies the one used last: it is what a press opens.
    const copyOf = new Map(mine.map((s) => [s, all.find((t) => t.starter?.id === s.id)]));
    // What was used last first, then what nobody tried yet.
    const place = (copy: Thing | undefined) => (copy ? all.indexOf(copy) : all.length);
    return [...mine]
      .sort((a, b) => place(copyOf.get(a)) - place(copyOf.get(b)))
      .map((s) => lined(starterItem(s, copyOf.get(s), plays)));
  }, [house, things, plays, coder]);
  const item = items.find((i) => i.key === picked) ?? items[0];

  // biome-ignore lint/correctness/useExhaustiveDependencies: another house is another list
  useEffect(() => {
    box.current
      ?.querySelector<HTMLElement>("[aria-selected=true], [data-first]")
      ?.focus({ preventScroll: true });
  }, [house]);
  useEffect(() => {
    const outside = (e: Event) => {
      const at = e.target as Element;
      // The houses answer for themselves, or this would close and open again.
      if (!box.current?.contains(at) && !at.closest?.("[data-house]")) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close(true);
    };
    addEventListener("pointerdown", outside, true);
    addEventListener("keydown", onKey, true);
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("keydown", onKey, true);
    };
  }, [close]);

  const opener = (key: string) => {
    const thing = things?.find((t) => t.key === key);
    return thing ? () => openThing(thing) : () => openStarter(key.replace("new/", ""));
  };
  const run = async (what: () => Promise<unknown>) => {
    if (busy || opening) return;
    setBusy(true);
    try {
      await what();
    } finally {
      setBusy(false);
    }
  };
  const go = (key: string) => {
    setPicked(key);
    void run(opener(key));
  };

  const head = (
    <header className="flex shrink-0 items-center gap-2">
      <h2 className="flex-1 font-pixel text-3xl">{NAMES[house]}</h2>
      {house === "yours" && items.length > 0 && (
        <button
          type="button"
          className={`${linkStyle} mr-2`}
          onClick={() => set({ view: "library" })}
        >
          See all
        </button>
      )}
      <IconButton label="Close" onClick={() => close(true)}>
        <X size={16} strokeWidth={1.75} />
      </IconButton>
    </header>
  );
  const surface =
    "float-up absolute z-20 overflow-hidden rounded-lg border border-rule bg-box shadow-float";
  if (!item)
    return (
      <section
        ref={box}
        role="dialog"
        aria-label={NAMES[house]}
        className={`house-empty ${surface} w-[352px] p-4`}
      >
        {head}
        <p className="mt-2 text-pretty text-muted">
          Nobody lives here yet. Each thing you make lights a window.
        </p>
        <Button
          data-first=""
          className="mt-4"
          onClick={() => {
            close(false);
            focusComposer();
          }}
        >
          Make the first one
        </Button>
      </section>
    );
  return (
    <section
      ref={box}
      role="dialog"
      aria-label={NAMES[house]}
      data-house-of={house}
      className={`house-panel ${surface}`}
    >
      <div ref={inside} className="things panel h-full">
        <div className={`split ${room ? "" : "alone"}`}>
          <div className="side">
            {head}
            <List
              label={NAMES[house]}
              sections={[{ items }]}
              chosen={item.key}
              alone={!room}
              choose={setPicked}
              go={go}
            />
          </div>
          {room && (
            <Screen
              item={item}
              busy={busy}
              go={() => go(item.key)}
              change={() => run(() => openToChange(opener(item.key)))}
            />
          )}
        </div>
      </div>
    </section>
  );
}
interface PanelProps {
  house: House;
  things: Thing[] | null;
  /** `back`: the keyboard goes back to the house. */
  close: (back: boolean) => void;
}
