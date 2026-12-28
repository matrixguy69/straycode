import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Path, paths, sharp, useRatio, useSharp } from "../lib/brand";
import {
  dyed,
  EDGE,
  frames,
  HEIGHT,
  type Look,
  lookAt,
  type Mood,
  moodOf,
  type PetCoat,
  type SPECIES,
  WIDTH,
  wants,
} from "../lib/pets";
import { brokenIn } from "../lib/playSteps";
import { lessMotion } from "../lib/smooth";
import { set, useApp } from "../state/store";
import { PixelArt } from "./ui";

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
/** A walk is quicker, or its feet would slide. */
const STEP_MS = 130;
/** How far a step takes it, in its own pixels. */
const STRIDE = 2;

const none: Path[] = [];
const kept = new Map<string, Path[][]>();
/** The pictures of a mood, each worked out once. */
function drawn(kind: keyof typeof SPECIES, mood: Mood, look: Look, fur: PetCoat): Path[][] {
  // Only the cat has other coats.
  const coat = kind === "cat" ? fur : "ginger";
  const name = [kind, coat, mood, ...look].join();
  let all = kept.get(name);
  if (!all) {
    // The same picture twice is the same drawing: then nothing is drawn again.
    const known = new Map<string, Path[]>();
    all = dyed(frames(kind, mood, look), coat).map((f) => {
      const found = paths(f);
      const key = JSON.stringify(found);
      const same = known.get(key) ?? found;
      known.set(key, same);
      return same;
    });
    kept.set(name, all);
  }
  return all;
}

/** The pet, drawn pixel by pixel. */
export function PetSprite({
  kind,
  mood,
  size = 2,
  look,
}: {
  kind: keyof typeof SPECIES;
  mood: Mood;
  size?: number;
  /** What it looks at while it rests. */
  look?: Look;
}) {
  const unit = useSharp(size);
  const coat = useApp((s) => s.settings.petCoat);
  const [lx, ly] = look ?? [0, 0];
  const all = useMemo(() => drawn(kind, mood, [lx, ly], coat), [kind, mood, lx, ly, coat]);
  const [shown, setShown] = useState(all[0]);
  const at = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new pet or mood starts at its first picture
  useLayoutEffect(() => {
    at.current = 0;
  }, [kind, mood]);
  useLayoutEffect(() => {
    setShown(all[at.current % all.length]);
    if (lessMotion()) return;
    const timer = setInterval(
      () => {
        // It rests while somebody works elsewhere.
        if (!document.hasFocus()) return;
        at.current = (at.current + 1) % all.length;
        setShown(all[at.current]);
      },
      mood === "walk" ? STEP_MS : FRAME_MS,
    );
    return () => clearInterval(timer);
  }, [all, mood]);
  return <PixelArt all={shown ?? none} w={WIDTH} h={HEIGHT} unit={unit} />;
}

/**
 * Where it looks: at the mouse, while that is near. Asked at most five times a
 * second, and only when the eyes would really move is anything drawn.
 */
function useLook(ref: RefObject<HTMLElement | null>, on: boolean): Look {
  const [look, setLook] = useState<Look>([0, 0]);
  useEffect(() => {
    const turn = ([x, y]: Look) => setLook((was) => (was[0] === x && was[1] === y ? was : [x, y]));
    if (!on) return turn([0, 0]);
    let timer = 0;
    let mouse = { x: 0, y: 0 };
    const see = () => {
      timer = 0;
      const box = ref.current?.getBoundingClientRect();
      if (!box?.width || lessMotion() || !document.hasFocus()) return turn([0, 0]);
      // Between its eyes: its tail is no part of its face.
      turn(lookAt(mouse.x - box.left - box.width * 0.38, mouse.y - box.top - box.height * 0.55));
    };
    const moved = (e: PointerEvent) => {
      mouse = { x: e.clientX, y: e.clientY };
      if (!timer) timer = window.setTimeout(see, 200);
    };
    const away = () => turn([0, 0]);
    addEventListener("pointermove", moved, { passive: true });
    addEventListener("blur", away);
    document.documentElement.addEventListener("pointerleave", away);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointermove", moved);
      removeEventListener("blur", away);
      document.documentElement.removeEventListener("pointerleave", away);
    };
  }, [ref, on]);
  return look;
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
  const chats = useApp((s) => !!s.project?.chats);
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
  // Before a run is over nothing is asked of its steps, and they are many.
  const over = run?.state === "done" ? run : undefined;
  const steps = history?.steps;
  const left = useMemo(() => wants(over, steps ?? [], chats), [over, steps, chats]);
  const broken = useMemo(() => !!over && !!brokenIn(steps ?? [], over.id), [over, steps]);
  const cheering = now - cheer < 2500;
  const felt = moodOf({
    state: task?.state,
    phase: history?.live?.phase,
    since: now - (run?.ended ?? task?.updated ?? 0),
    planDone,
    passed: run?.check.result === "passed",
    wants: left,
    cheer: cheering,
  });
  // An answer in a talk is no work that got done.
  // And nothing to cheer about when something in it is broken.
  const happy = felt === "wave" || felt === "celebrate" || felt === "pounce";
  const mood = !cheering && ((felt === "wave" && chats) || (happy && broken)) ? "idle" : felt;
  const lines = said[mood];
  const line = cheering
    ? (petted[Math.floor(cheer / 1000) % petted.length] ?? "")
    : (lines[(task?.id ?? 0) % lines.length] ?? "");
  return { kind, mood, line };
}

const cheerUp = () => set({ petCheer: Date.now() });

/** Moods in which it has something to say. */
const talks = new Set<Mood>(["waiting", "wave", "celebrate", "pounce", "failed"]);

/** Height of the title bar with the window's own buttons. */
const BAR = 40;

/**
 * What the pet may take of the room above its edge, in points: `lift` is how
 * high something stands on the edge already (the plan of a task: then it sits
 * on that), `free` how far to the left there are no words, `high` how much is
 * free above.
 */
function roomAt(ground: HTMLElement, height: number) {
  const edge = ground.getBoundingClientRect();
  let lift = 0;
  let free = edge.width;
  // Its own wrapper has no height, so what stands before that counts too.
  let el: Element = ground;
  while (!el.previousElementSibling && el.parentElement && el.parentElement.offsetHeight === 0)
    el = el.parentElement;
  for (let up = el.previousElementSibling; up; up = up.previousElementSibling) {
    if (getComputedStyle(up).position === "absolute") continue;
    const box = up.getBoundingClientRect();
    if (!box.height) continue;
    if (up.tagName === "SECTION") {
      lift = Math.max(lift, edge.top - box.top);
      continue;
    }
    if (box.bottom <= edge.top - lift - height) break;
    // Only the words themselves: a title is as wide as the page.
    const words = document.createRange();
    words.selectNodeContents(up);
    for (const line of words.getClientRects())
      if (line.width && line.bottom > edge.top - lift - height)
        free = Math.min(free, edge.right - line.right - 8);
  }
  return { lift, free: Math.max(0, free), high: edge.top - lift - BAR, width: edge.width };
}

/**
 * It lives on the edge of whatever is below it, its paws over it. When nothing
 * is going on it takes a walk now and then, and it sits still while there is
 * work. It never stands on words, buttons or the bar of the window.
 */
export function PerchedPet({ size = 3, roam = 1 }: { size?: number; roam?: number }) {
  const { kind, mood, line } = useMood();
  const chatty = useApp((s) => s.settings.petTalks);
  const ground = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const ratio = useRatio();
  const [place, setPlace] = useState({ lift: 0, free: 0, high: 999, width: 0 });
  // How far it is from the right end, in its own pixels.
  const [walk, setWalk] = useState({ at: 1, steps: 0 });
  const [walking, setWalking] = useState(false);
  const [left, setLeft] = useState(true);
  const now = mood === "sleeping" && size > 2 ? "idle" : mood;
  const resting = now === "idle";
  // In a small window it is smaller, and stays away where it still has no room.
  const fits = [size, 3, 2].find((n) => {
    const unit = sharp(n, ratio);
    return n <= size && place.high >= (HEIGHT - 5) * unit && place.free >= (WIDTH - 2) * unit;
  });
  const unit = sharp(fits ?? size, ratio);
  const most = Math.max(1, Math.floor(Math.min(place.width * roam, place.free) / unit) - WIDTH);
  const look = useLook(button, resting && !walking);
  const measure = useCallback(() => {
    const el = ground.current;
    if (!el) return;
    const next = roomAt(el, HEIGHT * sharp(size, devicePixelRatio));
    setPlace((was) =>
      was.lift === next.lift &&
      was.free === next.free &&
      was.high === next.high &&
      was.width === next.width
        ? was
        : next,
    );
  }, [size]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another mood often comes with other things above it
  useLayoutEffect(() => {
    measure();
    const el = ground.current;
    if (!el) return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    // What stands above it can grow, come and go.
    let above: Element | null = el.parentElement;
    if (above && above.clientHeight === 0) above = above.parentElement;
    if (above) watch.observe(above);
    addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      removeEventListener("resize", measure);
    };
  }, [measure, mood]);
  useEffect(() => {
    if (!resting || most < 16) return;
    const next = setTimeout(
      () => {
        if (lessMotion() || !document.hasFocus()) return setWalk((w) => ({ ...w, steps: 0 }));
        // A short way: far across the whole box it would be a hurry.
        const [from, to] = [Math.max(1, walk.at - 60), Math.min(most, walk.at + 60)];
        const far = from + Math.random() * (to - from) - walk.at;
        // Whole steps, so that each one ends on a pixel of the screen.
        const steps = Math.trunc(Math.abs(far) / STRIDE);
        const at = walk.at + Math.sign(far) * steps * STRIDE;
        if (steps < 3) return setWalk((w) => ({ ...w, steps: 0 }));
        // Its face looks where it goes, and its tail follows.
        setLeft(at > walk.at);
        setWalk({ at, steps });
        setWalking(true);
      },
      6000 + Math.random() * 9000,
    );
    return () => clearTimeout(next);
  }, [resting, most, walk]);
  // A walk is finished before anything else: at most a few seconds.
  useEffect(() => {
    if (!walking) return;
    const arrive = setTimeout(() => setWalking(false), walk.steps * STEP_MS);
    return () => clearTimeout(arrive);
  }, [walking, walk]);
  if (kind === "none") return null;
  const shown = Math.min(walk.at, most);
  const idle = mood === "sleeping" && size > 2;
  return (
    <div ref={ground} className="pointer-events-none relative z-10 h-0 w-full">
      {fits && place.width > 0 && (
        <div
          className="absolute right-0"
          style={{
            // One row of it, the paws, lies over the edge.
            bottom: place.lift - unit,
            transform: `translateX(${-shown * unit}px)`,
            // Step by step, so that its pixels stay on those of the screen.
            transition: walking
              ? `transform ${walk.steps * STEP_MS}ms steps(${walk.steps})`
              : undefined,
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
            ref={button}
            type="button"
            aria-label={`Your pet: ${idle ? "Ready when you are" : line}`}
            onClick={cheerUp}
            className="hop-in block rounded-md"
          >
            <span className={`relative block ${walking && !left ? "-scale-x-100" : ""}`}>
              {/* Only the pet itself takes the mouse, not the air around it. */}
              <span
                className="pointer-events-auto absolute"
                style={{
                  left: 2 * unit,
                  top: 6 * unit,
                  width: 16 * unit,
                  height: (EDGE - 6) * unit,
                }}
              />
              <PetSprite
                kind={kind}
                mood={walking ? "walk" : now}
                size={fits}
                look={resting ? look : undefined}
              />
            </span>
          </button>
        </div>
      )}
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
