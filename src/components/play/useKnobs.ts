import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { type Knob, type KnobValue, moved, rebase, turned } from "../../lib/playKnobs";
import { notify } from "../../state/actions";
import { set } from "../../state/store";

/** After the last movement, a value is written. */
const WRITE_AFTER = 300;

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
  const now = useRef(state);
  now.current = state;
  const waiting = useRef(new Map<string, { timer: number; write: () => Promise<void> }>());

  const read = useCallback(async () => {
    if (project === undefined) return;
    const found = await api.knobs(project, place).catch(() => []);
    setState(({ all, opened }) => ({ all: found, opened: rebase(opened, all, found) }));
  }, [project, place]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the cat may have changed them
  useEffect(() => {
    void read();
  }, [read, version]);

  /** Writes what still waits: before the page is loaded again, or left. */
  const flush = useCallback(async () => {
    const all = [...waiting.current.values()];
    waiting.current.clear();
    for (const w of all) clearTimeout(w.timer);
    await Promise.all(all.map((w) => w.write()));
  }, []);
  useEffect(() => () => void flush(), [flush]);

  const turn = useCallback(
    (id: string, value: KnobValue) => {
      if (project === undefined) return;
      setState((s) => ({ ...s, all: turned(s.all, id, value) }));
      tellPage({ straycode: "knob", id, value });
      const old = waiting.current.get(id);
      if (old) clearTimeout(old.timer);
      const write = async () => {
        waiting.current.delete(id);
        try {
          await api.setKnob(project, place, id, value);
          // The cat has seen it.
          set({ petCheer: Date.now() });
        } catch {
          // The core says why in words for people who code. What is shown goes
          // back to what is really kept.
          notify("That could not be kept. Try it again when the cat is done.", "error");
          await read();
          reload();
        }
      };
      waiting.current.set(id, { timer: window.setTimeout(write, WRITE_AFTER), write });
    },
    [project, place, tellPage, read, reload],
  );

  const back = useMemo(() => moved(state.all, state.opened), [state]);
  const putBack = useCallback(() => {
    for (const { id, value } of moved(now.current.all, now.current.opened)) turn(id, value);
  }, [turn]);

  return { knobs: state.all, turn, flush, moved: back.length > 0, putBack };
}
