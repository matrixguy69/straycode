import { Check, ChevronDown, Pipette, Shuffle, SlidersHorizontal } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { Mood, MoodId } from "../../lib/api";
import { useRatio } from "../../lib/brand";
import {
  type Choice,
  INKS,
  type Knob,
  type KnobValue,
  places,
  type Range,
  shareOf,
  shortNumber,
} from "../../lib/playKnobs";
import type { Thing } from "../../lib/playSteps";
import {
  canSurprise,
  columnsOf,
  fitting,
  heightOf,
  inRows,
  moreText,
  standsAt,
  surprise,
} from "../../lib/story";
import { ART, drawingsOf } from "../../lib/storyArt";
import { Moods } from "../play/Moods";
import { Button, IconButton, linkStyle } from "../ui";

type Turn = (id: string, value: KnobValue) => void;

const NewMark = () => (
  <span className="rounded-sm bg-added-tint px-1.5 text-xs font-medium text-added">New</span>
);

/** A number as squares that fill up. A real slider lies over them. */
function Blocks({ knob: k, turn }: { knob: Range; turn: Turn }) {
  const all = places(k);
  // From nothing on, the first place is no square.
  const zero = k.min === 0;
  const n = all && (zero ? all - 1 : all);
  const on = Math.round((k.value - k.min) / k.step) + (zero ? 0 : 1);
  return (
    <span
      className="blocks"
      data-kind={n ? (zero ? "zero" : "one") : "bar"}
      style={{ "--n": n, "--p": shareOf(k) } as CSSProperties}
    >
      {n ? (
        // biome-ignore lint/suspicious/noArrayIndexKey: they are all alike
        Array.from({ length: n }, (_, i) => <i key={i} data-on={i < on} />)
      ) : (
        <i>
          <b />
        </i>
      )}
      <input
        type="range"
        aria-label={k.name}
        min={k.min}
        max={k.max}
        step={k.step}
        value={k.value}
        onChange={(e) => turn(k.id, Number(e.target.value))}
      />
    </span>
  );
}

function Drawing({ paint }: { paint: (c: CanvasRenderingContext2D) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ratio = useRatio();
  const unit = Math.max(1, Math.round(2 * ratio)) / ratio;
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (c) paint(c);
  }, [paint]);
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas takes no keyboard; the picture says nothing
    <canvas
      ref={ref}
      width={ART.w}
      height={ART.h}
      aria-hidden="true"
      style={{ width: ART.w * unit, height: ART.h * unit }}
    />
  );
}

function Choices({ knob: k, turn, starter, roomy }: ControlProps & { knob: Choice }) {
  const drawings = drawingsOf(starter, k);
  const { columns, bar } = columnsOf(k, !!drawings);
  const at = k.options.findIndex(([id]) => id === k.value);
  return (
    <div
      role="group"
      aria-label={k.name}
      className={drawings ? "picks" : bar ? "seg" : "seg many"}
      data-roomy={roomy}
      style={{ "--n": columns, "--at": Math.max(0, at) } as CSSProperties}
    >
      {bar && at >= 0 && <span className="thumb" />}
      {k.options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          className={drawings ? "pick" : undefined}
          aria-pressed={id === k.value}
          onClick={() => turn(k.id, id)}
        >
          {drawings?.[id] && (
            <span className="frame">
              <Drawing paint={drawings[id]} />
            </span>
          )}
          <span
            className={drawings ? "name" : "truncate"}
            data-tip={name.length > 10 ? name : undefined}
          >
            <span className="truncate">{name}</span>
            {drawings && roomy && columns < 4 && (
              <Check size={16} strokeWidth={1.75} aria-hidden="true" />
            )}
          </span>
        </button>
      ))}
    </div>
  );
}

function Inks({ id, name, value, turn }: { id: string; name: string; value: string; turn: Turn }) {
  const own = !INKS.some(([, c]) => c === value.toLowerCase());
  return (
    <div role="group" aria-label={name} className="inks">
      {INKS.map(([called, c]) => (
        <button
          key={c}
          type="button"
          aria-label={called}
          data-tip={called}
          aria-pressed={c === value.toLowerCase()}
          style={{ "--c": c } as CSSProperties}
          onClick={() => turn(id, c)}
        />
      ))}
      <label
        data-tip="Any other colour"
        data-on={own}
        className="grid place-items-center"
        style={{ "--c": own ? value : "var(--fill-hover)" } as CSSProperties}
      >
        {!own && <Pipette size={16} strokeWidth={1.75} className="text-muted" />}
        <input
          type="color"
          aria-label="Any other colour"
          value={value}
          onChange={(e) => turn(id, e.target.value)}
          className="absolute inset-0 size-full opacity-0"
        />
      </label>
    </div>
  );
}

/** Words somebody writes: as high as they are long, but always one line of text. */
const Words = ({ knob: k, turn }: { knob: Extract<Knob, { kind: "text" }>; turn: Turn }) => (
  <textarea
    aria-label={k.name}
    rows={1}
    value={k.value}
    maxLength={k.max}
    onKeyDown={(e) => {
      if (e.key === "Enter") e.preventDefault();
    }}
    onChange={(e) => turn(k.id, e.target.value.replace(/\s*\n\s*/g, " "))}
    className="slot field-sizing-content block min-h-8 w-full resize-none px-3 py-1.5"
  />
);

interface ControlProps {
  turn: Turn;
  edit: (id: string) => void;
  /** The starter it was made from, for the drawings of its choices. */
  starter: string | undefined;
  roomy: boolean;
}

/** One control with its name above it. */
function Control({
  knob: k,
  isNew = false,
  ...rest
}: ControlProps & { knob: Knob; isNew?: boolean }) {
  const { turn, edit } = rest;
  const name = (
    <span className="flex min-w-0 items-center gap-2">
      <span
        className={`min-w-0 ${isNew ? "text-base text-text" : "truncate"}`}
        data-tip={k.name.length > 20 ? k.name : undefined}
      >
        {k.name}
      </span>
      {isNew && <NewMark />}
    </span>
  );
  if (k.kind === "switch")
    return (
      <div className="flex min-w-0 items-center justify-between gap-3 text-sm text-muted">
        {name}
        <button
          type="button"
          role="switch"
          aria-checked={k.value}
          aria-label={k.name}
          onClick={() => turn(k.id, !k.value)}
          className="flip"
        >
          <span />
        </button>
      </div>
    );
  return (
    <div className="grid min-w-0 gap-1.5">
      <span
        aria-hidden="true"
        className="flex items-center justify-between gap-2 text-sm text-muted"
      >
        {name}
        {k.kind === "range" && (
          <span className="font-medium text-text tabular-nums">{shortNumber(k.value)}</span>
        )}
      </span>
      {k.kind === "range" && <Blocks knob={k} turn={turn} />}
      {k.kind === "choice" && <Choices knob={k} {...rest} />}
      {k.kind === "colour" && <Inks id={k.id} name={k.name} value={k.value} turn={turn} />}
      {k.kind === "text" && <Words knob={k} turn={turn} />}
      {k.kind === "list" && (
        <Button className="w-full" aria-label={`${k.name}: change`} onClick={() => edit(k.id)}>
          {k.value.length ? `Change all ${k.value.length}` : "Write the first one"}
        </Button>
      )}
    </div>
  );
}

export interface ControlsProps extends ControlProps {
  knobs: Knob[];
  moods: Mood[];
  mood: MoodId | null;
  setMood: (id: MoodId) => void;
  thing: Thing;
  /** The cat is at work on the same thing. */
  resting: boolean;
  /** Something stands elsewhere than when it was opened. */
  moved: boolean;
  putBack: () => void;
}

/** Everything that can be changed by hand. What does not fit is one press away. */
export function Controls({
  knobs,
  moods,
  mood,
  setMood,
  thing,
  resting,
  moved,
  putBack,
  room,
  ...rest
}: ControlsProps & { room: number }) {
  const [all, setAll] = useState(false);
  const { roomy, turn, starter } = rest;
  const ranges = knobs.filter((k) => k.kind === "range").length;
  const rows = inRows(knobs, roomy || ranges > 2);
  const gap = roomy ? 16 : 12;
  const heights = rows.map((r) =>
    heightOf(r, r[0]?.kind === "choice" && !!drawingsOf(starter, r[0]), roomy),
  );
  const left = room - (moods.length ? 40 + gap : 0);
  const fit = fitting(heights, gap, left);
  // The line that shows the rest needs its place too.
  const n = fit < rows.length ? fitting(heights, gap, left - 20 - gap) : fit;
  const hidden = rows.slice(n).flat().length;
  const chance = canSurprise(knobs, thing);
  const another = () => {
    for (const { id, value } of surprise(knobs)) turn(id, value);
  };
  return (
    <div
      data-tip={resting ? "The cat is changing it. These work again when it is done" : undefined}
    >
      <div
        inert={resting}
        className={`grid ${roomy ? "gap-4" : "gap-3"} ${resting ? "opacity-45" : ""}`}
      >
        {(moods.length > 0 || chance) && (
          <div className="flex gap-2">
            <Moods moods={moods} mood={mood} choose={setMood} />
            {chance &&
              (moods.length ? (
                <IconButton
                  label="Surprise me: other looks"
                  onClick={another}
                  className="size-10 bg-fill hover:bg-fill-hover"
                >
                  <Shuffle size={16} strokeWidth={1.75} />
                </IconButton>
              ) : (
                <Button onClick={another}>
                  <Shuffle size={16} strokeWidth={1.75} />
                  Surprise me
                </Button>
              ))}
          </div>
        )}
        <ul aria-label="What you can change" className={`grid ${roomy ? "gap-4" : "gap-3"}`}>
          {(all ? rows : rows.slice(0, n)).map((row) => (
            <li
              key={row[0]?.id}
              className={row.length > 1 ? `grid grid-cols-2 ${roomy ? "gap-4" : "gap-3"}` : ""}
            >
              {row.map((k) => (
                <Control key={k.id} knob={k} {...rest} />
              ))}
            </li>
          ))}
        </ul>
        {(hidden > 0 || moved) && (
          <div className="flex min-h-5 items-center justify-between gap-3 text-sm">
            {hidden > 0 ? (
              <button
                type="button"
                aria-expanded={all}
                onClick={() => setAll(!all)}
                className={linkStyle}
              >
                {all ? "Fewer controls" : moreText(hidden)}
              </button>
            ) : (
              <span />
            )}
            {moved && (
              <button type="button" onClick={putBack} className={`fade-in ${linkStyle}`}>
                Back to how it was
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The controls as one card that folds, for when a wish comes first. */
export function Fold({
  knobs,
  resting,
  open,
  toggle,
  children,
}: {
  knobs: Knob[];
  resting: boolean;
  open: boolean;
  toggle: () => void;
  children: ReactNode;
}) {
  const line = resting ? "They rest while the cat is at work" : standsAt(knobs);
  return (
    <section aria-label="The controls" className="rounded-lg border border-rule bg-box">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left answers"
      >
        <SlidersHorizontal size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">The controls</span>
          <span
            className="block truncate text-sm text-muted"
            data-tip={line.length > 34 ? line : undefined}
          >
            {line}
          </span>
        </span>
        <ChevronDown
          size={16}
          strokeWidth={1.75}
          className={`shrink-0 text-muted transition-transform duration-160 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <div className="fade-in px-4 pt-2 pb-4">{children}</div>}
    </section>
  );
}

/** What the cat has just built in, right under its answer. */
export const Fresh = ({
  knobs,
  resting,
  ...rest
}: ControlProps & { knobs: Knob[]; resting: boolean }) => (
  <ul
    aria-label="New controls"
    inert={resting}
    className={`grid gap-4 rounded-lg border border-rule bg-box ${rest.roomy ? "p-4" : "p-3"}`}
  >
    {knobs.map((k) => (
      <li key={k.id}>
        <Control knob={k} isNew {...rest} />
      </li>
    ))}
  </ul>
);
