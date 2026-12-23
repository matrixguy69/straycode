import {
  Cloud,
  Columns2,
  Copy,
  Cpu,
  Ellipsis,
  FileSearch,
  Pencil,
  Pin,
  PinOff,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Task } from "../lib/api";
import { ago, count } from "../lib/time";
import {
  deleteTask,
  newTask,
  openModels,
  openTask,
  pinTask,
  renameTask,
  taskName,
} from "../state/actions";
import { copyConversation } from "../state/agent";
import { openBeside, TASK_DRAG } from "../state/pair";
import { set, useApp } from "../state/store";
import { groupTasks, isUnread } from "../state/taskGroups";
import { Explorer, ExplorerActions } from "./Explorer";
import { hasLogo, LogoOf } from "./Mark";
import { Menu } from "./Menu";
import { leftText, MeterBar } from "./Meter";
import { Pet } from "./Pet";
import { Programs } from "./Programs";
import { Spinner } from "./RunSteps";
import { useStanding } from "./standing";
import { IconButton, Keys, linkStyle } from "./ui";

function TaskRow({ task, on, unread }: { task: Task; on: boolean; unread: boolean }) {
  // Beside the one in use.
  const shown = useApp((s) => !on && !!s.pair?.includes(task.id));
  const ref = useRef<HTMLButtonElement>(null);
  const { kind, text } = useStanding(task);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const icon = { size: 14, strokeWidth: 1.75, className: "shrink-0 text-muted" };
  const short = useApp((s) => s.settings.taskRows === "one");
  // Keeps the row in view when tasks are switched from the keyboard.
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: "nearest" });
  }, [on]);
  return (
    <li
      className="group relative"
      onContextMenu={(e) => {
        e.preventDefault();
        setAt({ x: e.clientX, y: e.clientY });
      }}
    >
      <button
        ref={ref}
        type="button"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(TASK_DRAG, String(task.id));
          e.dataTransfer.effectAllowed = "move";
        }}
        aria-current={on ? "page" : undefined}
        data-tip={short ? `${text}, ${ago(task.updated)}` : undefined}
        onClick={(e) => (e.altKey ? openBeside(task.id) : openTask(task.id))}
        className={`flex w-full items-center gap-2 rounded-md px-2.5 text-left transition-colors ${short ? "h-[30px]" : "py-1"} ${
          on ? "bg-raised" : shown ? "bg-raised/50 hover:bg-hover" : "hover:bg-hover"
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span
              className={`min-w-0 truncate ${unread ? "font-semibold" : on ? "font-medium" : ""}`}
            >
              {taskName(task)}
            </span>
            {task.pinned && <Pin size={11} className="shrink-0 text-muted" aria-label="Pinned" />}
          </span>
          <span
            className={`text-sm ${
              kind === "waiting" ? "text-warn" : kind === "failed" ? "text-danger" : "text-muted"
            } ${short ? "sr-only" : "block truncate"}`}
          >
            {[
              text,
              task.copy ? "own copy" : null,
              task.changed.length ? count(task.changed.length, "file") : null,
              ago(task.updated),
            ]
              .filter(Boolean)
              .join(", ")}
          </span>
        </span>
        <span className="flex min-w-4 shrink-0 justify-end text-xs text-muted tabular-nums group-focus-within:invisible group-hover:invisible">
          {unread && <span className="sr-only">New since you last looked</span>}
          {kind === "working" ? (
            <Spinner />
          ) : kind === "waiting" ? (
            <span aria-hidden="true" className="size-2 rounded-full bg-warn" />
          ) : unread ? (
            <span aria-hidden="true" className="size-2 rounded-full bg-track" />
          ) : kind === "failed" ? (
            <span aria-hidden="true" className="size-2 rounded-full bg-danger" />
          ) : short ? (
            ago(task.updated)
          ) : null}
        </span>
      </button>
      <IconButton
        label="Task menu"
        aria-haspopup="menu"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt({ x: box.left, y: box.bottom + 2 });
        }}
        className="absolute top-1/2 right-1 size-6! -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <Ellipsis size={14} />
      </IconButton>
      {at && (
        <Menu
          label="Task menu"
          {...at}
          close={close}
          items={[
            {
              id: "pin",
              label: task.pinned ? "Unpin" : "Pin to the top",
              icon: task.pinned ? <PinOff {...icon} /> : <Pin {...icon} />,
              run: () => pinTask(task),
            },
            {
              id: "beside",
              label: "Open beside",
              icon: <Columns2 {...icon} />,
              disabled: on || shown,
              run: () => openBeside(task.id),
            },
            {
              id: "rename",
              label: "Rename",
              icon: <Pencil {...icon} />,
              run: () => renameTask(task),
            },
            {
              id: "copy",
              label: "Copy conversation",
              icon: <Copy {...icon} />,
              run: () => copyConversation(task.id),
            },
            {
              id: "delete",
              label: "Delete task",
              danger: true,
              separated: true,
              icon: <Trash2 size={14} strokeWidth={1.75} className="shrink-0" />,
              run: () => deleteTask(task.id),
            },
          ]}
        />
      )}
    </li>
  );
}

/** Where models run, and what is left of each free amount today. */
function Places() {
  const ollama = useApp((s) => s.ollama);
  const services = useApp((s) => s.services);
  const today = useApp((s) => s.today);
  const here = ollama?.state === "running" ? ollama.models.filter((m) => !m.remote).length : 0;
  const local = `${here} ${here === 1 ? "model" : "models"}`;
  const connected = (services?.connected ?? []).filter((c) => !c.local).slice(0, 3);
  const row =
    "flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm transition-colors hover:bg-hover";
  return (
    <section aria-label="Where models run" className="shrink-0 border-t border-rule p-2">
      {!here && !connected.length && services && ollama && (
        <button type="button" onClick={() => set({ connecting: "kilo" })} className={row}>
          <Sparkles size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
          Get a free model
        </button>
      )}
      {here > 0 && (
        <button
          type="button"
          aria-label={`Ollama: ${local}`}
          data-tip="Models on this PC"
          onClick={openModels}
          className={row}
        >
          <Cpu size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">Ollama</span>
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-added" />
          <span className="shrink-0 text-muted tabular-nums">{local}</span>
        </button>
      )}
      {connected.map((c) => {
        const meter = today.find((t) => t.service === c.id)?.meter ?? null;
        return (
          <button
            key={c.id}
            type="button"
            aria-label={`${c.name}: ${meter ? leftText(meter) : "connected"}`}
            data-tip="Free use today"
            onClick={() => set({ view: "settings", settingsPage: "usage" })}
            className={`${row} ${meter ? "h-auto flex-wrap gap-y-1 py-1.5" : ""}`}
          >
            {hasLogo(c.id) ? (
              <LogoOf id={c.id} size={14} />
            ) : (
              <Cloud size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
            )}
            <span className="min-w-0 flex-1 truncate">{c.name}</span>
            <span className="shrink-0 text-muted tabular-nums">
              {meter ? leftText(meter) : "Connected"}
            </span>
            {meter && (
              <span className="w-full pl-6">
                <MeterBar meter={meter} />
              </span>
            )}
          </button>
        );
      })}
    </section>
  );
}

/** Folded: only what is needed to get back to work. */
export function Rail() {
  return (
    <nav aria-label="Tasks" className="flex h-full w-12 flex-col items-center gap-1 bg-wing py-2">
      <IconButton label="New task" keys="Mod+N" onClick={newTask} className="size-8!">
        <SquarePen size={15} strokeWidth={1.75} />
      </IconButton>
      <IconButton
        label="Go to file"
        keys="Mod+P"
        onClick={() => set({ palette: "files" })}
        className="size-8!"
      >
        <FileSearch size={15} strokeWidth={1.75} />
      </IconButton>
      <span className="flex-1" />
      <IconButton
        label="Settings"
        keys="Mod+,"
        onClick={() => set({ view: "settings" })}
        className="size-8!"
      >
        <Settings size={15} strokeWidth={1.75} />
      </IconButton>
    </nav>
  );
}

/** Tasks above, files below. */
export function Sidebar() {
  const tasks = useApp((s) => s.tasks);
  const current = useApp((s) => s.task);
  const seen = useApp((s) => s.seen);
  const pair = useApp((s) => s.pair);
  // Beside the editor the files belong in sight. In a conversation they can wait.
  const editing = useApp((s) => s.settings.mode !== "task");
  const filesOpen = editing;
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  // Only what changes after the user has looked counts as new: tasks seen for
  // the first time, and the open one, are marked as seen as they are.
  useEffect(() => {
    const next = { ...seen };
    let changed = false;
    for (const t of tasks) {
      if (
        next[t.id] === undefined ||
        ((t.id === current || pair?.includes(t.id)) && next[t.id] !== t.updated)
      ) {
        next[t.id] = t.updated;
        changed = true;
      }
    }
    if (changed) set({ seen: next });
  }, [tasks, current, seen, pair]);
  const groups = useMemo(() => groupTasks(tasks, taskName, query), [tasks, query]);
  const stopFinding = () => {
    setFinding(false);
    setQuery("");
  };
  return (
    <div className="flex h-full min-w-0 flex-col bg-wing">
      <nav
        aria-label="Tasks"
        className={`flex min-h-0 flex-col p-2 ${filesOpen ? "max-h-[55%]" : "flex-1"}`}
      >
        <button
          type="button"
          aria-current={current === null ? "page" : undefined}
          onClick={newTask}
          className={`flex h-8 w-full shrink-0 items-center gap-2 rounded-md pr-1.5 pl-2 text-left transition-colors ${
            current === null ? "bg-raised" : "hover:bg-hover"
          }`}
        >
          <SquarePen size={14} strokeWidth={1.75} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">New task</span>
          <Keys keys="Mod+N" />
        </button>
        {tasks.length > 0 && (
          <div className="mt-1 flex h-8 shrink-0 items-center gap-1">
            {finding ? (
              <label className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md bg-fill px-2">
                <Search size={13} strokeWidth={1.75} className="shrink-0 text-muted" />
                <input
                  // biome-ignore lint/a11y/noAutofocus: it appears because the user asked for it
                  autoFocus
                  aria-label="Find a task"
                  placeholder="Find a task"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && stopFinding()}
                  className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
                />
                <button type="button" aria-label="Stop finding" onClick={stopFinding}>
                  <X size={13} className="text-muted hover:text-text" />
                </button>
              </label>
            ) : (
              <>
                <span className="flex-1 px-2.5 text-sm text-muted">Your tasks</span>
                <IconButton
                  label="Find a task"
                  onClick={() => setFinding(true)}
                  className="size-7!"
                >
                  <Search size={14} strokeWidth={1.75} />
                </IconButton>
              </>
            )}
          </div>
        )}
        {tasks.length > 0 && (
          <div data-tasks="" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
            {groups.map((g) => (
              <section key={g.title} aria-label={g.title} className="mt-3 first:mt-0">
                <h3 className="flex h-6 items-center px-2.5 text-xs text-muted">{g.title}</h3>
                <ul className="flex flex-col gap-0.5">
                  {g.tasks.map((t) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      on={t.id === current}
                      unread={isUnread(t, seen, current)}
                    />
                  ))}
                </ul>
              </section>
            ))}
            {groups.length === 0 && (
              <p className="px-2.5 py-2 text-sm text-muted">
                No task has this name.{" "}
                <button type="button" onClick={() => set({ palette: "all" })} className={linkStyle}>
                  Search inside tasks
                </button>
              </p>
            )}
          </div>
        )}
      </nav>
      {filesOpen && (
        <section
          aria-label="Project files"
          className="flex min-h-0 flex-1 flex-col border-t border-rule"
        >
          <header className="flex h-9 shrink-0 items-center px-2">
            <h3 className="flex-1 px-2.5 text-sm text-muted">Files</h3>
            <ExplorerActions />
          </header>
          <Explorer />
        </section>
      )}
      <Programs />
      <Pet />
      <Places />
      <div className="shrink-0 border-t border-rule p-2">
        <button
          type="button"
          aria-label="Settings"
          onClick={() => set({ view: "settings" })}
          className="flex h-8 w-full items-center gap-2 rounded-md pr-1.5 pl-2 text-left transition-colors hover:bg-hover"
        >
          <Settings size={14} strokeWidth={1.75} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">Settings</span>
          <Keys keys="Mod+," />
        </button>
      </div>
    </div>
  );
}
