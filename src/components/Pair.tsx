import { X } from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { taskName } from "../state/actions";
import { closeSlot, focusSlot, openBeside, PAIR_WIDTH, type Slot, TASK_DRAG } from "../state/pair";
import { useApp } from "../state/store";
import { Home } from "./Home";
import { Resizer } from "./Resizer";
import { Spinner } from "./RunSteps";
import { Thread } from "./Thread";
import { IconButton } from "./ui";

const HALF = { min: 0.3, max: 0.7 };
const nameOf = (id: Slot) => (id === null ? "new" : String(id));

/** The name of one of the two, and the way to close it. */
function Head({ id, on, choose }: { id: Slot; on: boolean; choose?: boolean }) {
  const task = useApp((s) => s.tasks.find((t) => t.id === id));
  const working = useApp((s) => id !== null && s.running.includes(id));
  const name = task ? taskName(task) : "New chat";
  return (
    <div
      className={`flex h-10 min-w-0 shrink-0 items-center gap-2 border-b pr-1 pl-4 ${choose ? "flex-1" : ""} ${on ? "border-edge" : "border-rule text-muted"}`}
    >
      {working && <Spinner />}
      {choose ? (
        <button
          type="button"
          aria-pressed={on}
          onClick={() => focusSlot(id)}
          data-tip={name}
          className="-ml-2 h-8 min-w-0 flex-1 truncate rounded-md px-2 text-left answers hover:text-text"
        >
          {name}
        </button>
      ) : (
        <h2 className="min-w-0 flex-1 truncate" data-tip={name}>
          {name}
        </h2>
      )}
      <IconButton label={`Close ${name}`} onClick={() => closeSlot(id)}>
        <X size={16} strokeWidth={1.75} />
      </IconButton>
    </div>
  );
}

function Conversation({ id }: { id: Slot }) {
  const task = useApp((s) => s.tasks.find((t) => t.id === id));
  return task ? <Thread task={task} /> : <Home />;
}

/** Two conversations at once. Without room for both, one is shown and both are named. */
export function Pair({ slots }: { slots: [Slot, Slot] }) {
  const box = useRef<HTMLDivElement>(null);
  const current = useApp((s) => s.task);
  const [width, setWidth] = useState(0);
  const [share, setShare] = useState(0.5);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWidth(el.offsetWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const both = width >= PAIR_WIDTH;
  const side = (id: Slot, i: number) => (
    <section
      key={nameOf(id)}
      aria-label={i ? "Right conversation" : "Left conversation"}
      data-in-use={id === current}
      // Whatever is clicked or reached by key belongs to the one in use.
      onPointerDownCapture={() => focusSlot(id)}
      onFocusCapture={() => focusSlot(id)}
      // The night scene stays behind a new chat, never behind what is being read.
      className={`@container relative flex h-full min-w-0 flex-col has-[[role=menu]]:z-30 ${id === null ? "" : "bg-stage"}`}
      style={{ flex: i ? 1 : `0 0 ${share * 100}%` }}
    >
      <Head id={id} on={id === current} />
      <div className="min-h-0 flex-1">
        <Conversation id={id} />
      </div>
    </section>
  );
  return (
    <div ref={box} className="flex h-full min-w-0">
      {width > 0 && both && (
        <>
          {side(slots[0], 0)}
          <Resizer
            label="Share of the left conversation"
            value={share}
            {...HALF}
            step={0.03}
            reset={0.5}
            toValue={(x) => {
              const at = box.current?.getBoundingClientRect();
              return at ? (x - at.left) / at.width : share;
            }}
            onChange={setShare}
            onDone={setShare}
          />
          {side(slots[1], 1)}
        </>
      )}
      {width > 0 && !both && (
        <section
          data-in-use="true"
          className={`@container flex h-full min-w-0 flex-1 flex-col ${current === null ? "" : "bg-stage"}`}
        >
          <div role="group" aria-label="Open conversations" className="flex">
            {slots.map((id) => (
              <Head key={nameOf(id)} id={id} on={id === current} choose />
            ))}
          </div>
          <div className="min-h-0 flex-1">
            <Conversation key={nameOf(current)} id={current} />
          </div>
        </section>
      )}
    </div>
  );
}

/** While a task is dragged from the sidebar: the half it would open in. */
export function DropBeside() {
  const [dragging, setDragging] = useState(false);
  const [side, setSide] = useState<"left" | "right" | null>(null);
  useEffect(() => {
    const start = (e: globalThis.DragEvent) => {
      // The drop area may only appear once the drag has really begun.
      if (e.dataTransfer?.types.includes(TASK_DRAG)) setTimeout(() => setDragging(true));
    };
    const end = () => {
      setDragging(false);
      setSide(null);
    };
    addEventListener("dragstart", start);
    addEventListener("dragend", end);
    addEventListener("drop", end);
    return () => {
      removeEventListener("dragstart", start);
      removeEventListener("dragend", end);
      removeEventListener("drop", end);
    };
  }, []);
  if (!dragging) return null;
  const half = (e: DragEvent) => {
    const at = e.currentTarget.getBoundingClientRect();
    return e.clientX < at.left + at.width / 2 ? "left" : "right";
  };
  return (
    <div
      aria-hidden="true"
      data-drop="task"
      className="absolute inset-0 z-40"
      onDragOver={(e) => {
        e.preventDefault();
        setSide(half(e));
      }}
      onDragLeave={() => setSide(null)}
      onDrop={(e) => {
        e.preventDefault();
        const id = Number(e.dataTransfer.getData(TASK_DRAG));
        if (id) openBeside(id, half(e));
      }}
    >
      {side && (
        <span
          className={`pointer-events-none absolute inset-y-2 grid w-[calc(50%-12px)] place-items-center rounded-lg border border-track bg-raised/90 ${side === "left" ? "left-2" : "right-2"}`}
        >
          Open it here
        </span>
      )}
    </div>
  );
}
