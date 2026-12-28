import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { useRatio } from "../lib/brand";
import { lessMotion } from "../lib/smooth";
import { signFor } from "../lib/streetArt";
import { FAST, type Pane, SLOW, StreetPainter } from "../lib/streetPaint";
import {
  freshOf,
  HOUSES,
  type House,
  type Plan,
  planStreet,
  readSeen,
  writeSeen,
} from "../lib/streetPlan";
import { pictureTile, signTile } from "../lib/streetTile";
import type { Thing } from "../lib/things";
import { set, useApp } from "../state/store";
import { PerchedPet } from "./Pet";
import { PromptBox } from "./PromptBox";
import { StreetPanel } from "./street/Panel";
import { Quiet } from "./street/Quiet";
import { SHELF, SHELF_FROM, StreetShelf } from "./street/Shelf";
import { useStreetLight } from "./street/useStreetLight";
import { useMade, useThings } from "./things/useThings";

const NAMES: Record<House, string> = { games: "Games", pages: "Tools", yours: "Yours" };
const SAYS: Record<House, string> = {
  games: "Play a game or make one",
  pages: "Tools and pages",
  yours: "Things you made",
};
const now = () => performance.now() / 1000;

/** The first screen: a street in which everything made lights a window. */
export function Street() {
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ratio = useRatio();
  const scene = useApp((s) => s.settings.scene);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    // Drawn again before the window shows its new size, or it would flicker.
    const watch = new ResizeObserver(() => flushSync(measure));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // The games stand under the street wherever there is room for both.
  const shelf = scene === "street" && size.h >= SHELF_FROM;
  const height = size.h - (shelf ? SHELF : 0);
  const plan = useMemo(() => planStreet(size.w, height, ratio), [size.w, height, ratio]);
  const things = useThings(useMade());
  return (
    <main
      data-notices="top"
      ref={ref}
      className="@container relative isolate h-full min-w-0 flex-1 overflow-hidden bg-stage has-[[role=menu]]:z-30"
    >
      {size.w > 0 &&
        (plan && scene === "street" ? (
          <>
            <div className="absolute inset-x-0 top-0 overflow-hidden" style={{ height }}>
              <Houses plan={plan} width={size.w} height={height} things={things} page={ref} />
            </div>
            {shelf && <StreetShelf things={things} width={size.w} />}
          </>
        ) : (
          <Quiet />
        ))}
    </main>
  );
}

function Houses({ plan, width, height, things, page }: HousesProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<StreetPainter>(null);
  const [open, setOpen] = useState<House | null>(null);
  const [over, setOver] = useState<House | null>(null);
  const houses = useRef<Partial<Record<House, HTMLButtonElement | null>>>({});
  const { day, top } = useStreetLight();
  const weather = useApp((s) => s.settings.streetWeather);
  const motion = useApp((s) => s.settings.motion);
  const { word, waken } = useWindows(painter, things);

  useLayoutEffect(() => {
    if (!canvas.current) return;
    painter.current ??= new StreetPainter(canvas.current);
    painter.current.setStreet(plan, day, top);
    painter.current.draw(now());
  }, [plan, day, top]);

  useLayoutEffect(() => {
    if (!painter.current) return;
    painter.current.weather = weather;
    painter.current.draw(now());
  }, [weather]);

  // It moves only while somebody can see it, and at most twelve times a second.
  const restart = useRef(() => {});
  // biome-ignore lint/correctness/useExhaustiveDependencies: the setting is read by lessMotion
  useEffect(() => {
    const less = matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    const step = () => {
      const p = painter.current;
      if (!p) return;
      p.draw(now());
      clearTimeout(timer);
      if (p.moving && !document.hidden && document.hasFocus())
        timer = window.setTimeout(step, p.busy(now()) ? FAST : SLOW);
    };
    const wake = () => {
      if (painter.current) painter.current.moving = !lessMotion();
      if (!document.hidden && document.hasFocus()) waken();
      step();
    };
    const rest = () => clearTimeout(timer);
    restart.current = step;
    wake();
    addEventListener("focus", wake);
    addEventListener("blur", rest);
    document.addEventListener("visibilitychange", wake);
    less.addEventListener("change", wake);
    return () => {
      rest();
      removeEventListener("focus", wake);
      removeEventListener("blur", rest);
      document.removeEventListener("visibilitychange", wake);
      less.removeEventListener("change", wake);
    };
  }, [motion, waken]);

  // Once the things are known, their windows are painted.
  useEffect(() => {
    if (things) restart.current();
  }, [things]);

  const change = useCallback((patch: Partial<Pick<StreetPainter, "over" | "press" | "open">>) => {
    const p = painter.current;
    if (!p) return;
    if (patch.over !== undefined && patch.over !== p.over) p.overSince = now();
    Object.assign(p, patch);
    restart.current();
  }, []);
  const hover = (house: House | null) => {
    setOver(house);
    change({ over: house, press: null });
  };
  const show = useCallback(
    (house: House | null) => {
      setOpen(house);
      change({ open: house, press: null });
    },
    [change],
  );
  const close = useCallback(
    (back: boolean) => {
      const was = painter.current?.open;
      show(null);
      if (back && was) houses.current[was]?.focus({ preventScroll: true });
    },
    [show],
  );

  // Whoever just starts to write means the message box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || e.key === " " || e.ctrlKey || e.altKey || e.metaKey) return;
      const at = document.activeElement;
      if (at && at !== document.body && !at.matches("[data-house]")) return;
      if (painter.current?.open || document.querySelector("dialog[open]")) return;
      canvas.current?.parentElement?.querySelector<HTMLElement>("[data-composer]")?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const { unit, box } = plan;
  const says = open ? null : over ? { house: over, text: SAYS[over] } : word;
  return (
    <>
      {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas takes no keyboard; the houses are buttons */}
      <canvas
        ref={canvas}
        data-scene="street"
        aria-hidden="true"
        width={plan.w}
        height={plan.h}
        style={{ width: plan.w * unit, height: plan.h * unit }}
        className="absolute top-0 left-0 max-w-none [image-rendering:pixelated]"
      />
      <h1 className="sr-only">Your street</h1>
      {HOUSES.map((house) => {
        const b = plan.houses[house];
        return (
          <button
            key={house}
            ref={(el) => {
              houses.current[house] = el;
            }}
            type="button"
            data-house={house}
            aria-label={NAMES[house]}
            aria-haspopup="dialog"
            aria-expanded={open === house}
            onPointerEnter={() => hover(house)}
            onPointerLeave={() => hover(null)}
            onPointerDown={(e: PointerEvent) => e.button === 0 && change({ press: house })}
            onPointerUp={() => change({ press: null })}
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && hover(house)}
            onBlur={() => hover(null)}
            onClick={() => (open === house ? close(true) : show(house))}
            style={{ left: b.x * unit, top: b.y * unit, width: b.w * unit, height: b.h * unit }}
            className="absolute rounded-sm focus-visible:outline-offset-2"
          />
        );
      })}
      {says && (
        <Label plan={plan} width={width} house={says.house}>
          {says.text}
        </Label>
      )}
      <p role="status" className="sr-only">
        {word?.text}
      </p>
      <div
        className="absolute"
        style={{ left: box.x * unit, width: box.w * unit, bottom: height - box.y * unit - 50 }}
      >
        <PerchedPet size={unit} roam={0.5} />
        <PromptBox slim placeholder="What do you want to make?" />
      </div>
      {open &&
        page.current &&
        // Over the shelf as well: the street alone is too low for it in many windows.
        createPortal(<StreetPanel house={open} things={things} close={close} />, page.current)}
    </>
  );
}

interface HousesProps {
  plan: Plan;
  width: number;
  height: number;
  things: Thing[] | null;
  page: RefObject<HTMLElement | null>;
}

/** A few words on the pavement in front of a house. */
function Label({ plan, width, house, children }: LabelProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const b = plan.houses[house];
  const middle = (b.x + b.w / 2) * plan.unit;
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: other words are as wide as they are
  useLayoutEffect(() => {
    const half = (ref.current?.offsetWidth ?? 0) / 2;
    const at = Math.max(12 + half, Math.min(width - 12 - half, middle));
    setStyle({ left: Math.round(at - half), top: Math.round((plan.ground + 3) * plan.unit) });
  }, [children, middle, width, plan]);
  return (
    <span
      ref={ref}
      aria-hidden="true"
      style={style}
      className="pointer-events-none absolute z-10 rounded-sm bg-box px-2 py-0.5 whitespace-nowrap"
    >
      {children}
    </span>
  );
}
interface LabelProps {
  plan: Plan;
  width: number;
  house: House;
  children: ReactNode;
}

/** Above this many, windows are taken by newer things anyway. */
const MOST = 16;

/** Lights the windows, and celebrates what is new since the last visit, once. */
function useWindows(painter: React.RefObject<StreetPainter | null>, things: Thing[] | null) {
  const [word, setWord] = useState<{ house: House; text: string } | null>(null);
  /** Waits until somebody looks. */
  const party = useRef<(() => void) | null>(null);
  const waken = useCallback(() => {
    const go = party.current;
    party.current = null;
    go?.();
  }, []);
  useEffect(() => {
    if (!things) return;
    let gone = false;
    let timer = 0;
    // In the order they were begun, so that each keeps its window.
    const all = [...things]
      .sort((a, b) => a.project - b.project || a.key.localeCompare(b.key))
      .map((thing, at) => ({ thing, at }))
      .slice(-MOST);
    const offset = Math.max(0, things.length - MOST);
    const keys = things.map((t) => t.key);
    const fresh = new Set(freshOf(readSeen(), keys));
    const light = async () => {
      const panes: Pane[] = [];
      for (const { thing } of all) {
        const tile = thing.picture ? await pictureTile(thing.picture) : null;
        if (gone) return;
        panes.push({
          tile: tile ?? signTile(signFor(thing.name)),
          born: fresh.has(thing.key) ? Number.POSITIVE_INFINITY : undefined,
        });
      }
      painter.current?.setPanes(panes, offset);
      const born = all.flatMap(({ thing }, i) => (fresh.has(thing.key) ? [{ thing, i }] : []));
      const newest = born.at(-1);
      if (!newest) {
        writeSeen(keys);
        painter.current?.draw(now());
        return;
      }
      party.current = () => {
        const p = painter.current;
        if (!p) return;
        writeSeen(keys);
        const start = now() + 0.5;
        born.forEach(({ i }, n) => {
          const pane = panes[i];
          if (pane) pane.born = start + n * 0.25;
        });
        const at = start + (born.length - 1) * 0.25;
        p.setPanes(panes, offset);
        p.joy = { at, pane: newest.i + offset };
        // The cat is glad about it, too.
        const wait = p.moving ? (at - now()) * 1000 + 150 : 0;
        timer = window.setTimeout(() => {
          set({ petCheer: Date.now() });
          setWord({
            house: "yours",
            text:
              born.length > 1
                ? `${born.length} new lights in your house`
                : `${newest.thing.name} moved in!`,
          });
          timer = window.setTimeout(() => setWord(null), 4500);
        }, wait);
      };
      if (!document.hidden && document.hasFocus()) waken();
      painter.current?.draw(now());
    };
    void light();
    return () => {
      gone = true;
      clearTimeout(timer);
      setWord(null);
    };
  }, [things, painter, waken]);
  return { word, waken };
}
