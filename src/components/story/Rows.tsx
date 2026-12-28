import { Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { filled, type KnobValue, type List } from "../../lib/playKnobs";
import { count } from "../../lib/time";
import { Button, IconButton } from "../ui";

type Turn = (id: string, value: KnobValue) => void;

/** The small table of a knob with rows, over the column. */
export function Rows({ knob: k, turn, close }: { knob: List; turn: Turn; close: () => void }) {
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
      className="rise absolute inset-0 z-20 flex flex-col bg-stage p-4"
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
        <Button className="px-4" onClick={close}>
          Done
        </Button>
      </footer>
    </section>
  );
}
