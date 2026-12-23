import { Pipette, Plus, X } from "lucide-react";
import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import {
  type Choice,
  filled,
  INKS,
  type Knob,
  type KnobValue,
  type List,
  places,
  type Range,
  shareOf,
  shortNumber,
} from "../../lib/playKnobs";
import { count } from "../../lib/time";
import { Button, IconButton } from "../ui";

type Turn = (id: string, value: KnobValue) => void;

function Fader({ knob: k, turn }: { knob: Range; turn: Turn }) {
  const n = places(k);
  const text = shortNumber(k.value);
  return (
    <div className="fader" style={{ "--p": shareOf(k) } as CSSProperties}>
      <div className="groove">
        <div className="rail">
          <i />
        </div>
        {n > 0 && (
          <div className="dots">
            {Array.from({ length: n }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: they are all alike
              <i key={i} />
            ))}
          </div>
        )}
      </div>
      <input
        type="range"
        aria-label={k.name}
        min={k.min}
        max={k.max}
        step={k.step}
        value={k.value}
        onChange={(e) => turn(k.id, Number(e.target.value))}
      />
      <div className="rail">
        <b>
          <span className={text.length > 3 ? "text-xs" : "font-pixel text-pixel"}>{text}</span>
        </b>
      </div>
    </div>
  );
}

function Choices({ knob: k, turn }: { knob: Choice; turn: Turn }) {
  const letters = k.options.reduce((n, [, name]) => Math.max(n, name.length), 0);
  const all = k.options.length;
  // One row with a sliding cap if all of them can be read there.
  const inRow = all <= 4 && letters * all <= 30;
  const n = inRow ? all : letters > 11 ? 2 : 3;
  const at = k.options.findIndex(([id]) => id === k.value);
  return (
    <div
      role="group"
      aria-label={k.name}
      className={`seg ${inRow ? "" : "many"}`}
      style={{ "--n": n, "--at": Math.max(0, at) } as CSSProperties}
    >
      {inRow && at >= 0 && <span className="thumb" />}
      {k.options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === k.value}
          data-tip={name.length > 14 ? name : undefined}
          onClick={() => turn(k.id, id)}
        >
          <span className="truncate" data-tip={name}>
            {name}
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
        style={{ "--c": own ? value : "var(--well)" } as CSSProperties}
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

function Control({ knob: k, turn, edit }: { knob: Knob; turn: Turn; edit: (id: string) => void }) {
  switch (k.kind) {
    case "range":
      return <Fader knob={k} turn={turn} />;
    case "choice":
      return <Choices knob={k} turn={turn} />;
    case "colour":
      return <Inks id={k.id} name={k.name} value={k.value} turn={turn} />;
    case "switch":
      return (
        <button
          type="button"
          role="switch"
          aria-checked={k.value}
          aria-label={k.name}
          onClick={() => turn(k.id, !k.value)}
          className="flip block"
        >
          <span />
        </button>
      );
    case "text":
      return (
        <input
          aria-label={k.name}
          value={k.value}
          maxLength={k.max}
          onChange={(e) => turn(k.id, e.target.value)}
          className="slot h-8 w-full px-3"
        />
      );
    case "list":
      return (
        <Button className="w-full" onClick={() => edit(k.id)}>
          {k.value.length ? `Change all ${k.value.length}` : "Write the first one"}
        </Button>
      );
  }
}

/** The small table of a knob with rows, over the panel. */
export function Table({ knob: k, turn, close }: { knob: List; turn: Turn; close: () => void }) {
  const wide = k.columns.length;
  const empty = () => Array<string>(wide).fill("");
  const id = useRef(0);
  const row = (cells: string[]) => ({ id: ++id.current, cells });
  const [rows, setRows] = useState(() => (k.value.length ? k.value : [empty()]).map(row));
  const box = useRef<HTMLElement>(null);
  const title = useId();
  useEffect(() => box.current?.querySelector("input")?.focus(), []);
  const change = (next: typeof rows) => {
    setRows(next);
    turn(k.id, filled(next.map((r) => r.cells)));
  };
  const add = () => {
    if (rows.length >= k.max) return;
    setRows([...rows, row(empty())]);
    requestAnimationFrame(() => {
      const all = box.current?.querySelectorAll<HTMLElement>("tbody tr");
      all?.[all.length - 1]?.querySelector("input")?.focus();
    });
  };
  return (
    <section
      ref={box}
      role="dialog"
      aria-labelledby={title}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      className="over absolute inset-0 z-20 flex flex-col rounded-lg bg-stage"
    >
      <header className="flex h-10 shrink-0 items-center gap-2">
        <h2 id={title} className="min-w-0 truncate text-lg font-semibold">
          {k.name}
        </h2>
        <span className="shrink-0 text-sm text-muted">
          {count(rows.length, "row")}
          {rows.length >= k.max && ", more do not fit"}
        </span>
      </header>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <table className="w-full table-fixed border-separate border-spacing-y-1">
          <thead className="sticky top-0 z-10 bg-stage text-left text-sm text-muted">
            <tr>
              {k.columns.map((c) => (
                <th key={c} className="truncate pb-1 pl-1 font-normal">
                  {c}
                </th>
              ))}
              <th className="w-8">
                <span className="sr-only">Take away</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, y) => (
              <tr key={r.id}>
                {k.columns.map((c, x) => (
                  <td key={c} className="pr-1">
                    <input
                      aria-label={`${c}, row ${y + 1}`}
                      value={r.cells[x] ?? ""}
                      maxLength={500}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        if (y === rows.length - 1) add();
                      }}
                      onChange={(e) =>
                        change(
                          rows.map((o) =>
                            o === r
                              ? {
                                  ...o,
                                  cells: k.columns.map((_, i) =>
                                    i === x ? e.target.value : (o.cells[i] ?? ""),
                                  ),
                                }
                              : o,
                          ),
                        )
                      }
                      className="slot h-8 w-full px-2"
                    />
                  </td>
                ))}
                <td>
                  <IconButton
                    label={`Take away row ${y + 1}`}
                    onClick={() => change(rows.filter((o) => o !== r))}
                  >
                    <X size={16} strokeWidth={1.75} />
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-2 pt-3">
        <Button disabled={rows.length >= k.max} onClick={add}>
          <Plus size={16} strokeWidth={1.75} />
          Add a row
        </Button>
        <button type="button" onClick={close} className="cap-key h-8 rounded-md px-4 font-semibold">
          Done
        </button>
      </footer>
    </section>
  );
}

/** Everything that can be changed by hand. Many of them stand closer together. */
export function Knobs({ knobs, turn, edit, resting, dense }: KnobsProps) {
  const close = dense || knobs.length > 4;
  return (
    <div
      data-tip={resting ? "The cat is changing it. These work again when it is done" : undefined}
      className={resting ? "opacity-45" : ""}
    >
      <ul
        inert={resting}
        aria-label="What you can change"
        className={close ? "grid gap-1" : "grid gap-5"}
      >
        {knobs.map((k) => (
          <li
            key={k.id}
            data-row
            className={
              close
                ? "grid min-h-10 grid-cols-[minmax(0,2fr)_minmax(0,5fr)] items-center gap-3"
                : k.kind === "switch"
                  ? "flex items-center justify-between gap-3"
                  : ""
            }
          >
            <span
              aria-hidden="true"
              data-tip={close && k.name.length > 13 ? k.name : undefined}
              className={`block text-muted ${close ? "line-clamp-2 text-sm" : k.kind === "switch" ? "" : "mb-2"}`}
            >
              {k.name}
            </span>
            <Control knob={k} turn={turn} edit={edit} />
          </li>
        ))}
      </ul>
    </div>
  );
}
interface KnobsProps {
  knobs: Knob[];
  turn: Turn;
  edit: (id: string) => void;
  /** The cat is at work on the same thing. */
  resting: boolean;
  dense: boolean;
}
