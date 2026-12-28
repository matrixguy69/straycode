import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type Mood, type MoodId } from "../../lib/api";
import { decideMood } from "../../lib/freshMood";
import { isSound, withSound } from "../../lib/gameTalk";
import {
  inMood,
  type Knob,
  type KnobValue,
  moodOf,
  moved,
  rebase,
  turned,
} from "../../lib/playKnobs";
import { changeSettings, notify } from "../../state/actions";
import { get, set, useApp } from "../../state/store";

/** After the last movement, a value is written. */
const WRITE_AFTER = 300;

/** From now on the mood from the settings is not put on here by itself. */
const ownNow = () => {
  const path = get().project?.path;
  if (path) decideMood(path, "own");
};

/**
 * What can be changed by hand. A value goes to the page at once and to the file
 * a moment later.
 */
export function useKnobs(
  project: number | undefined,
  place: number | null,
  /** Changes when the cat changed something. */
  version: string,
  tellPage: (message: unknown) => void,
  /** Loads the page again, with what is really kept. */
  reload: () => void,
) {
  const [state, setState] = useState<{ all: Knob[]; opened: Knob[] }>({ all: [], opened: [] });
  const [moods, setMoods] = useState<Mood[]>([]);
  const now = useRef(state);
  now.current = state;
  const waiting = useRef(new Map<string, { timer: number; write: () => Promise<void> }>());
  /** Grows with everything that is turned, so that an old answer changes nothing. */
  const latest = useRef(0);
  const wish = useApp((s) => s.settings.gameSound);

  const read = useCallback(async () => {
    if (project === undefined) return;
    const [found, ready] = await Promise.all([
      api.knobs(project, place).catch(() => []),
      api.moods(project, place).catch(() => []),
    ]);
    setMoods(ready);
    setState(({ all, opened }) => ({ all: found, opened: rebase(opened, all, found) }));
  }, [project, place]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the cat may have changed them
  useEffect(() => {
    void read();
  }, [read, version]);

  /** One after the other, or an older value could be written last. */
  const line = useRef(Promise.resolve());
  const keep = useCallback(
    (write: () => Promise<unknown>) => {
      line.current = line.current.then(async () => {
        try {
          await write();
          // The cat has seen it.
          set({ petCheer: Date.now() });
        } catch {
          // The core says why in words for people who code. What is shown goes
          // back to what is really kept.
          notify("That could not be kept. Try it again when the cat is done.", "error");
          await read();
          reload();
        }
      });
      return line.current;
    },
    [read, reload],
  );

  /** Writes what still waits: before the page is loaded again, or left. */
  const flush = useCallback(async () => {
    const all = [...waiting.current.values()];
    waiting.current.clear();
    for (const w of all) {
      clearTimeout(w.timer);
      void w.write();
    }
    await line.current;
  }, []);
  useEffect(() => () => void flush(), [flush]);

  const turn = useCallback(
    (id: string, value: KnobValue) => {
      if (project === undefined) return;
      ownNow();
      latest.current++;
      const knob = now.current.all.find((k) => k.id === id);
      // Where sound is on or off for all games, this is that switch.
      if (knob && isSound(knob) && get().settings.gameSound !== "game")
        changeSettings({ gameSound: value ? "on" : "off" });
      setState((s) => ({ ...s, all: turned(s.all, id, value) }));
      tellPage({ straycode: "knob", id, value });
      const old = waiting.current.get(id);
      if (old) clearTimeout(old.timer);
      const write = () => {
        waiting.current.delete(id);
        return keep(() => api.setKnob(project, place, id, value));
      };
      waiting.current.set(id, { timer: window.setTimeout(write, WRITE_AFTER), write });
    },
    [project, place, tellPage, keep],
  );

  /** Shows these values, and tells the page those it does not have yet. */
  const show = useCallback(
    (next: Knob[]) => {
      const { gameSound } = get().settings;
      const before = withSound(now.current.all, gameSound);
      for (const { id, value } of moved(before, withSound(next, gameSound)))
        tellPage({ straycode: "knob", id, value });
      setState((s) => ({ ...s, all: next }));
    },
    [tellPage],
  );
  const setMood = useCallback(
    (id: MoodId) => {
      const mood = moods.find((m) => m.id === id);
      if (project === undefined || !mood) return;
      ownNow();
      // What was turned before it is written before it.
      void flush();
      const mine = ++latest.current;
      show(inMood(now.current.all, mood));
      void keep(async () => {
        const kept = await api.setMood(project, place, id);
        if (latest.current === mine) show(kept);
      });
    },
    [moods, project, place, flush, show, keep],
  );

  const all = useMemo(() => withSound(state.all, wish), [state.all, wish]);
  const back = useMemo(() => moved(all, withSound(state.opened, wish)), [all, state.opened, wish]);
  const putBack = useCallback(() => {
    for (const { id, value } of back) turn(id, value);
  }, [back, turn]);

  return {
    /** As they are shown. */
    knobs: all,
    /** As they stand in the file. */
    kept: state.all,
    turn,
    flush,
    moved: back.length > 0,
    putBack,
    moods,
    mood: useMemo(() => moodOf(moods, state.all), [moods, state.all]),
    setMood,
  };
}
