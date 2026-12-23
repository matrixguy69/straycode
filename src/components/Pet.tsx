import { useEffect, useMemo, useRef, useState } from "react";
import { frames, HEIGHT, type Mood, moodOf, type SPECIES, WIDTH } from "../lib/pets";
import { lessMotion } from "../lib/smooth";
import { set, useApp } from "../state/store";

const said: Record<Mood, string[]> = {
  // Only what is really going on, so that it is worth a look.
  idle: ["Ready when you are"],
  sleeping: ["Asleep"],
  thinking: ["Thinking"],
  working: ["Working"],
  waiting: ["It needs your answer above"],
  wave: ["Done"],
  celebrate: ["Everything on the plan is done"],
  pounce: ["Done, and the check passed"],
  walk: ["Taking a walk"],
  failed: ["That didn't work. The reason is above"],
};
/** When it is petted or thanked. */
const petted = ["Purr"];

/** How long a frame stays: six frames make about one second, as in Hermes. */
const FRAME_MS = 180;

/** The pet, drawn pixel by pixel. */
export function PetSprite({
  kind,
  mood,
  size = 2.5,
}: {
  kind: keyof typeof SPECIES;
  mood: Mood;
  size?: number;
}) {
  const all = useMemo(() => frames(kind, mood), [kind, mood]);
  const [at, setAt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new pet or mood starts at its first picture
  useEffect(() => {
    setAt(0);
    if (lessMotion()) return;
    const timer = setInterval(() => setAt((n) => (n + 1) % 6), FRAME_MS);
    return () => clearInterval(timer);
  }, [kind, mood]);
  const frame = all[at] ?? all[0] ?? [];
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width={WIDTH * size}
      height={HEIGHT * size}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="shrink-0"
    >
      {frame.map((p) => (
        <rect key={`${p.x},${p.y}`} x={p.x} y={p.y} width={1} height={1} fill={p.colour} />
      ))}
    </svg>
  );
}

/** How the pet feels right now, and what it says. */
function useMood() {
  const kind = useApp((s) => s.settings.pet);
  // The task on screen if it is at work, otherwise one that is.
  const task = useApp((s) => {
    const at = s.running.find((t) => t === s.task) ?? s.running[0] ?? s.task;
    return s.tasks.find((t) => t.id === at);
  });
  const history = useApp((s) => (task ? s.histories[task.id] : undefined));
  const cheer = useApp((s) => s.petCheer);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const run = history?.runs.at(-1);
  let planDone = false;
  for (let i = (history?.steps.length ?? 0) - 1; i >= 0; i--) {
    const step = history?.steps[i];
    if (step?.run !== run?.id) break;
    if (step?.body.kind === "plan") {
      planDone = step.body.done >= step.body.steps.length;
      break;
    }
  }
  const cheering = now - cheer < 2500;
  const mood = moodOf({
    state: task?.state,
    phase: history?.live?.phase,
    since: now - (run?.ended ?? task?.updated ?? 0),
    planDone,
    passed: run?.check.result === "passed",
    cheer: cheering,
  });
  const lines = said[mood];
  const line = cheering
    ? (petted[Math.floor(cheer / 1000) % petted.length] ?? "")
    : (lines[(task?.id ?? 0) % lines.length] ?? "");
  return { kind, mood, line };
}

const cheerUp = () => set({ petCheer: Date.now() });

/** Moods in which it has something to say. */
const talks = new Set<Mood>(["waiting", "wave", "celebrate", "pounce", "failed"]);

/**
 * It lives on the edge of whatever is below it. When nothing is going on it
 * takes a walk now and then, and it sits still while there is work.
 */
export function PerchedPet({ size = 3, roam = 1 }: { size?: number; roam?: number }) {
  const { kind, mood, line } = useMood();
  const chatty = useApp((s) => s.settings.petTalks);
  const ground = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // How far it is from the right end, as a share of the room it has.
  const [walk, setWalk] = useState({ at: 0.04, ms: 0 });
  const [walking, setWalking] = useState(false);
  const [left, setLeft] = useState(true);
  const now = mood === "sleeping" && size > 2 ? "idle" : mood;
  const free = now === "idle";
  const room = Math.max(0, width * roam - WIDTH * size);
  useEffect(() => {
    const el = ground.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWidth(el.offsetWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!free || room < 80) return;
    const next = setTimeout(
      () => {
        if (lessMotion() || !document.hasFocus()) return setWalk((w) => ({ ...w }));
        const at = Math.random();
        const ms = Math.min(2600, (Math.abs(at - walk.at) * room * 1000) / 90);
        // Its face looks where it goes, and its tail follows.
        setLeft(at > walk.at);
        setWalk({ at, ms });
        setWalking(true);
        setTimeout(() => setWalking(false), ms);
      },
      6000 + Math.random() * 9000,
    );
    return () => clearTimeout(next);
  }, [free, room, walk]);
  if (kind === "none") return null;
  return (
    <div ref={ground} className="pointer-events-none relative z-10 h-0 w-full">
      <div
        className="absolute right-0 bottom-0"
        style={{
          transform: `translateX(${-walk.at * room}px)`,
          transition: `transform ${walk.ms}ms linear`,
        }}
      >
        {chatty && talks.has(mood) && size < 3 && (
          <span
            className={`fade-in absolute right-full bottom-3 mr-1 rounded-lg bg-raised px-2.5 py-1 text-sm whitespace-nowrap ${mood === "waiting" ? "text-warn" : "text-muted"}`}
          >
            {line}
          </span>
        )}
        <button
          type="button"
          aria-label={`Your pet: ${mood === "sleeping" && size > 2 ? "Ready when you are" : line}`}
          onClick={cheerUp}
          // Its picture has empty rows below the feet.
          style={{ marginBottom: (kind === "cat" ? -1 : -2) * size }}
          className={`pointer-events-auto block rounded-md ${walking && kind !== "cat" ? "hops" : "hop-in"}`}
        >
          <span className={`block ${left ? "" : "-scale-x-100"}`}>
            <PetSprite kind={kind} mood={walking ? "walk" : now} size={size} />
          </span>
        </button>
      </div>
    </div>
  );
}

/** A companion at the bottom of the sidebar that shows how things stand. */
export function Pet() {
  const { kind, mood, line } = useMood();
  // Wherever there is a message box, it sits on that instead.
  const elsewhere = useApp((s) => s.settings.mode !== "code");
  if (kind === "none" || elsewhere) return null;
  return (
    <button
      type="button"
      aria-label={`Your pet: ${line}`}
      onClick={cheerUp}
      className="flex w-full shrink-0 items-center gap-2 border-t border-rule px-2.5 py-1 text-left"
    >
      <PetSprite kind={kind} mood={mood} />
      <span
        className={`min-w-0 truncate text-sm ${mood === "waiting" ? "text-warn" : "text-muted"}`}
      >
        {line}
      </span>
    </button>
  );
}
