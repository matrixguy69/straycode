import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRatio } from "../../lib/brand";
import { lessMotion } from "../../lib/smooth";
import { StreetPainter } from "../../lib/streetPaint";
import { type Plan, planStreet } from "../../lib/streetPlan";
import { useApp } from "../../state/store";
import { PetSprite } from "../Pet";
import { Poster } from "../Poster";
import { Query } from "../settingsUi";
import { useStreetLight } from "../street/useStreetLight";

/**
 * The real street, small. Each of its pixels is two points large, and it is
 * never narrower than a street can be: what is too much is cut at both sides.
 */
export function pictureOf(width: number, ratio: number): { plan: Plan; shown: number } | null {
  const shown = Math.max(1, Math.round(2 * ratio)) / ratio;
  const unit = Math.round(3 * ratio) / ratio;
  const w = Math.max(240, Math.ceil(width / shown));
  const plan = planStreet(w * unit, 142 * unit, ratio);
  return plan && { plan, shown };
}

/** The first screen as it will look: its light, its weather, the pet and the size of the words. */
export function StreetPicture() {
  const query = useContext(Query);
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // It is no setting, so a search does not find it.
  if (query) return null;
  return (
    <div
      ref={frame}
      role="img"
      aria-label="How the street looks now"
      className="mb-8 overflow-hidden rounded-lg border border-rule bg-stage"
    >
      {width > 0 && <Painted width={width} />}
    </div>
  );
}

function Painted({ width }: { width: number }) {
  const ratio = useRatio();
  const canvas = useRef<HTMLCanvasElement>(null);
  const { day, top } = useStreetLight();
  const { streetWeather: weather, motion, pet, chatSize } = useApp((s) => s.settings);
  const [picture, setPicture] = useState(() => pictureOf(width, ratio));
  useLayoutEffect(() => setPicture(pictureOf(width, ratio)), [width, ratio]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the setting for movement is read by lessMotion
  useEffect(() => {
    if (!canvas.current || !picture) return;
    const painter = new StreetPainter(canvas.current);
    painter.setStreet(picture.plan, day, top);
    painter.weather = weather;
    painter.moving = !lessMotion();
    const draw = () => painter.draw(performance.now() / 1000);
    draw();
    if (!painter.moving) return;
    const timer = setInterval(
      () => {
        if (!document.hidden && document.hasFocus()) draw();
      },
      weather === "clear" ? 170 : 85,
    );
    return () => clearInterval(timer);
  }, [picture, day, top, weather, motion]);
  if (!picture) return null;
  const { plan, shown } = picture;
  const left = Math.round(((width - plan.w * shown) / 2) * ratio) / ratio;
  const box = plan.box;
  return (
    <div className="relative" style={{ height: plan.h * shown }}>
      <canvas
        ref={canvas}
        width={plan.w}
        height={plan.h}
        style={{ left, width: plan.w * shown, height: plan.h * shown }}
        className="absolute top-0 max-w-none [image-rendering:pixelated]"
      />
      <div
        className="absolute flex h-8 items-center rounded-lg border border-rule bg-box px-3"
        style={{ left: left + box.x * shown, width: box.w * shown, top: box.y * shown }}
      >
        <span className="truncate" style={{ fontSize: chatSize }}>
          Make the snake faster
        </span>
        {pet !== "none" && (
          // One row of it, the paws, lies over the edge.
          <span className="absolute right-2 bottom-full" style={{ marginBottom: -shown }}>
            <PetSprite kind={pet} mood="idle" size={2} />
          </span>
        )}
      </div>
    </div>
  );
}

/** A game with the panel beside it, or with all the room for itself. */
export function GamePicture() {
  const query = useContext(Query);
  const away = useApp((s) => s.settings.panelAway);
  if (query) return null;
  return (
    <div
      role="img"
      aria-label={away ? "While you play: only the game" : "While you play: the game and its panel"}
      className="mb-8 flex h-60 gap-3 rounded-lg border border-rule bg-wing p-3"
    >
      <span className="block min-w-0 flex-1 overflow-hidden rounded-md outline-2 outline-switch">
        <Poster id="snake" />
      </span>
      {!away && (
        <span className="grid w-1/3 content-start gap-3 rounded-md bg-box p-3">
          <span className="block h-2 w-2/3 rounded-full bg-text" />
          {[70, 40, 55].map((n) => (
            <span key={n} className="grid gap-2">
              <span className="block h-1 w-1/2 rounded-full bg-muted" />
              <span className="block h-3 overflow-hidden rounded-sm bg-fill-hover">
                <span className="block h-full bg-switch" style={{ width: `${n}%` }} />
              </span>
            </span>
          ))}
          <span className="mt-1 block h-8 rounded-md border border-rule bg-stage" />
        </span>
      )}
    </div>
  );
}
