import { LoaderCircle, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { STARTERS } from "../../lib/starters";
import type { House } from "../../lib/streetPlan";
import { agoText } from "../../lib/time";
import { focusComposer, openStarter } from "../../state/actions";
import { set, useApp } from "../../state/store";
import { Shot } from "../Pictures";
import type { Thing } from "../Places";
import { Poster } from "../Poster";
import { Button, IconButton, linkStyle } from "../ui";
import { SignPicture } from "./Sign";

const NAMES: Record<House, string> = { games: "Games", pages: "Pages", yours: "Yours" };
/** Of what was made, so many are close at hand. The rest is one press away. */
const NEWEST = 8;

/** One thing to open: the whole row is the button. */
function Row({ name, about, word, picture, busy, disabled, onOpen }: RowProps) {
  return (
    <li>
      <button
        type="button"
        aria-label={`${word} ${name}`}
        aria-busy={busy || undefined}
        disabled={disabled}
        onClick={onOpen}
        className="group flex w-full items-center gap-3 rounded-md p-2 text-left answers"
      >
        <span className="block h-12 w-[76px] shrink-0 overflow-hidden rounded-sm">{picture}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{name}</span>
          <span className="block truncate text-sm text-muted">{about}</span>
        </span>
        <span
          className={`relative grid h-8 shrink-0 place-items-center rounded-md bg-fill px-3 font-medium group-hover:bg-fill-hover ${disabled && !busy ? "opacity-40" : ""}`}
        >
          <span className={busy ? "opacity-0" : ""}>{word}</span>
          {busy && <LoaderCircle size={16} strokeWidth={1.75} className="absolute animate-spin" />}
        </span>
      </button>
    </li>
  );
}
interface RowProps {
  name: string;
  about: string;
  word: string;
  picture: ReactNode;
  busy: boolean;
  disabled: boolean;
  onOpen: () => void;
}

/** What a house offers: things to play, pages to begin with, or what was made. */
export function StreetPanel({ house, things, style, close }: PanelProps) {
  const box = useRef<HTMLElement>(null);
  const opening = useApp((s) => s.opening);
  const coder = useApp((s) => s.settings.coder);
  const [busy, setBusy] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another house is another list
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("li button, [data-first]")?.focus({
      preventScroll: true,
    });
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
  const open = async (key: string, how: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await how();
    } finally {
      setBusy(null);
    }
  };
  const groups = house === "games" ? ["Games", "School"] : coder ? ["Pages", "Bots"] : ["Pages"];
  const list = "-mx-2 min-h-0 overflow-y-auto";
  return (
    <section
      ref={box}
      role="dialog"
      aria-label={NAMES[house]}
      style={style}
      className="float-up absolute z-20 flex w-[352px] flex-col rounded-lg border border-rule bg-box p-4 pb-2 shadow-float"
    >
      <div className="mb-2 flex h-8 shrink-0 items-center gap-2">
        <h2 className="flex-1 font-pixel text-3xl">{NAMES[house]}</h2>
        {house === "yours" && !!things?.length && (
          <button
            type="button"
            className={`${linkStyle} mr-2`}
            onClick={() => set({ view: "library" })}
          >
            See all
          </button>
        )}
        <IconButton label="Close" className="-mr-2" onClick={() => close(true)}>
          <X size={16} strokeWidth={1.75} />
        </IconButton>
      </div>
      {house !== "yours" ? (
        <ul className={list}>
          {STARTERS.filter((s) => groups.includes(s.group)).map((s) => (
            <Row
              key={s.id}
              name={s.title}
              about={s.about}
              word={house === "games" ? "Play" : "Open"}
              picture={<Poster id={s.id} />}
              busy={busy === s.id}
              disabled={opening || !!busy}
              onOpen={() => open(s.id, () => openStarter(s.id))}
            />
          ))}
        </ul>
      ) : things?.length ? (
        <ul className={list}>
          {things.slice(0, NEWEST).map((t) => (
            <Row
              key={t.key}
              name={t.name}
              about={t.at ? agoText(t.at) : "Ready to change"}
              word="Open"
              picture={
                t.picture ? (
                  <Shot name={t.picture} label="" className="h-full" />
                ) : (
                  <SignPicture name={t.name} size={3} className="size-full" />
                )
              }
              busy={busy === t.key}
              disabled={opening || !!busy}
              onOpen={() => open(t.key, t.open)}
            />
          ))}
        </ul>
      ) : (
        <div className="pb-2">
          <p className="text-pretty text-muted">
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
        </div>
      )}
    </section>
  );
}
interface PanelProps {
  house: House;
  things: Thing[] | null;
  style: CSSProperties;
  /** `back`: the keyboard goes back to the house. */
  close: (back: boolean) => void;
}
