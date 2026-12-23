import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Step } from "../lib/api";
import { stops } from "../lib/journey";
import { set, useApp } from "../state/store";
import { Diff, Stat } from "./Diff";
import { FileIcon } from "./FileIcon";
import { surface, useModal } from "./Overlays";
import { Button, IconButton } from "./ui";

const none: Step[] = [];

/** Goes through everything a task changed again, one change after the other. */
export function Replay({ task }: { task: number }) {
  const ref = useModal();
  const steps = useApp((s) => s.histories[task]?.steps) ?? none;
  const all = useMemo(() => stops(steps), [steps]);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(true);
  const stop = all[at];
  const last = at >= all.length - 1;
  const close = () => set({ replay: null });
  const lines = stop?.files.reduce((n, f) => n + f.diff.added + f.diff.removed, 0) ?? 0;
  useEffect(() => {
    if (!playing) return;
    if (last) return setPlaying(false);
    // Long changes stay a little longer.
    const timer = setTimeout(() => setAt(at + 1), 1500 + Math.min(lines, 40) * 60);
    return () => clearTimeout(timer);
  }, [playing, at, last, lines]);
  const go = (n: number) => {
    setPlaying(false);
    setAt(Math.max(0, Math.min(all.length - 1, n)));
  };
  if (!stop) return null;
  return (
    <dialog
      ref={ref}
      aria-label="Replay"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className={`${surface} flex h-[78vh] w-[820px] max-w-[94vw] flex-col overflow-hidden`}
    >
      <header className="flex items-start gap-4 border-b border-rule px-6 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">
            Change {at + 1} of {all.length}
          </h2>
          <p className="truncate text-muted">{stop.asked}</p>
        </div>
        <Button kind="quiet" onClick={close}>
          Close
        </Button>
      </header>
      <div key={stop.step} className="fade-in min-h-0 flex-1 overflow-y-auto bg-wing">
        {stop.files.map((f) => (
          <section key={f.path} aria-label={f.path}>
            <h3 className="sticky top-0 z-10 flex h-10 items-center gap-2 border-b border-rule bg-wing px-4">
              <FileIcon name={f.path} size={16} />
              <span className="min-w-0 flex-1 truncate font-mono text-sm">{f.path}</span>
              <Stat files={[f]} />
            </h3>
            <Diff file={f} writes />
          </section>
        ))}
      </div>
      <footer className="flex items-center gap-2 border-t border-rule px-4 py-3">
        <IconButton label="Earlier" disabled={at === 0} onClick={() => go(at - 1)}>
          <ChevronLeft size={16} strokeWidth={1.75} />
        </IconButton>
        <IconButton
          label={playing ? "Pause" : "Play"}
          onClick={() => {
            if (!playing && last) setAt(0);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause size={16} strokeWidth={1.75} /> : <Play size={16} strokeWidth={1.75} />}
        </IconButton>
        <IconButton label="Later" disabled={last} onClick={() => go(at + 1)}>
          <ChevronRight size={16} strokeWidth={1.75} />
        </IconButton>
        <input
          type="range"
          aria-label="Go through the changes"
          min={0}
          max={all.length - 1}
          value={at}
          onChange={(e) => go(Number(e.target.value))}
          className="h-6 min-w-0 flex-1 accent-text"
        />
      </footer>
    </dialog>
  );
}
