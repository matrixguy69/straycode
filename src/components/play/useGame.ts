import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type Best,
  bestAfter,
  better,
  type GameNow,
  isSound,
  readGame,
  wishes,
} from "../../lib/gameTalk";
import type { Knob } from "../../lib/playKnobs";
import { useApp } from "../../state/store";
import { bestOf, usePlays } from "./usePlays";

/** A page may say as much as it likes. It is shown this often at most, in milliseconds. */
const EACH = 100;

const windowsLess = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The line between the app and a running game: tells it what the person likes,
 * and hears how it stands. Call `loaded` whenever the page has loaded.
 */
export function useGame({ project, frame, address, again, tellPage, knobs }: GameLine) {
  const settings = useApp((s) => s.settings);
  const played = usePlays().get(project ?? -1);
  const saved = bestOf(played);
  const [now, setNow] = useState<GameNow | null>(null);
  /** The best since this page is open. */
  const [round, setRound] = useState<Best | null>(null);

  // ---------- What it is told ----------
  const file = knobs.find(isSound)?.value;
  const said = JSON.stringify(
    useMemo(() => {
      const all: unknown[] = [wishes(settings, settings.motion === "less" || windowsLess())];
      // A game that only knows its own switch for sound gets that one turned.
      const on = settings.gameSound === "on";
      if (settings.gameSound !== "game" && file !== undefined && file !== on)
        all.push({ straycode: "knob", id: "sound", value: on });
      return all;
    }, [settings, file]),
  );
  const there = useRef(false);
  /** Which loading of the page is on screen. */
  const time = useRef(again);
  time.current = again;
  const tell = useCallback(() => {
    for (const message of JSON.parse(said)) tellPage(message);
  }, [said, tellPage]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page, or the same one from the beginning
  useEffect(() => {
    there.current = false;
    setNow(null);
  }, [address, again]);
  // Something was changed while the game runs.
  useEffect(() => {
    if (there.current) tell();
  }, [tell]);
  const loaded = useCallback(() => {
    there.current = true;
    tell();
  }, [tell]);

  // ---------- What it says ----------
  useEffect(() => {
    setRound(null);
    if (!address) return;
    const from = new URL(address).origin;
    let next: GameNow | null = null;
    let top: Best | null = null;
    let shown = Number.NEGATIVE_INFINITY;
    let timer = 0;
    const show = (loading: number) => {
      timer = 0;
      shown = performance.now();
      setRound(top);
      // It began anew meanwhile, and how it stood before is over.
      if (loading === time.current) setNow(next);
    };
    const hear = (e: MessageEvent) => {
      const page = frame.current?.contentWindow;
      if (!page || e.source !== page || e.origin !== from) return;
      const game = readGame(e.data);
      if (!game) return;
      next = game;
      top = bestAfter(top, game);
      if (timer) return;
      const wait = EACH - (performance.now() - shown);
      if (wait <= 0) show(time.current);
      else timer = window.setTimeout(show, wait, time.current);
    };
    addEventListener("message", hear);
    return () => {
      removeEventListener("message", hear);
      clearTimeout(timer);
    };
  }, [address, frame]);

  return {
    now,
    best: round ? better(saved, round) : saved,
    loaded,
    /** It is one that says when it is played: it did so now or another time. */
    tells: now !== null || !!played?.rounds,
  };
}

interface GameLine {
  project: number | undefined;
  frame: RefObject<HTMLIFrameElement | null>;
  /** Null where nobody listens, as in a page of a server of its own. */
  address: string | null;
  /** Grows when the page is loaded again. */
  again: number;
  tellPage: (message: unknown) => void;
  /** As they stand in the file. */
  knobs: Knob[];
}
