import {
  ChevronRight,
  Cloud,
  Columns2,
  Copy,
  Cpu,
  Ellipsis,
  Folder,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  type LucideIcon,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  Plug,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Trash2,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Anywhere, ProjectRow, Task } from "../lib/api";
import { ago, count } from "../lib/time";
import {
  deleteTask,
  newChat,
  newTask,
  openAnywhere,
  openModels,
  openRecent,
  pickProject,
  pinTask,
  renameTask,
  startProject,
  taskName,
} from "../state/actions";
import { copyConversation } from "../state/agent";
import { openBeside, TASK_DRAG } from "../state/pair";
import { set, useApp } from "../state/store";
import { isUnread } from "../state/taskGroups";
import { hasLogo, LogoOf } from "./Mark";
import { Menu } from "./Menu";
import { leftText, MeterBar } from "./Meter";
import { Pet } from "./Pet";
import { Programs } from "./Programs";
import { Spinner } from "./RunSteps";
import { useStanding } from "./standing";
import { IconButton, Keys, Logo } from "./ui";

/** One conversation, of this project or of any other. */
function TaskRow({ at: project, task, on, unread, deep = false }: TaskRowProps) {
  // Beside the one in use.
  const shown = useApp((s) => !on && !!s.pair?.includes(task.id));
  const ref = useRef<HTMLButtonElement>(null);
  const { kind, text } = useStanding(task);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const here = useApp((s) => s.project?.id === project);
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
        draggable={here}
        onDragStart={(e) => {
          e.dataTransfer.setData(TASK_DRAG, String(task.id));
          e.dataTransfer.effectAllowed = "move";
        }}
        aria-current={on ? "page" : undefined}
        data-tip={short ? `${text}, ${ago(task.updated)}` : undefined}
        onClick={(e) => (e.altKey && here ? openBeside(task.id) : openAnywhere(project, task.id))}
        className={`flex w-full items-center gap-2 rounded-md pr-2.5 text-left transition-colors ${deep ? "pl-[34px]" : "pl-2.5"} ${short ? "h-[30px]" : "py-1"} ${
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
        label="Chat menu"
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
          label="Chat menu"
          {...at}
          close={close}
          items={[
            {
              id: "pin",
              label: task.pinned ? "Unpin" : "Pin to the top",
              icon: task.pinned ? <PinOff {...icon} /> : <Pin {...icon} />,
              run: () => pinTask(task, project),
            },
            {
              id: "beside",
              label: "Open beside",
              icon: <Columns2 {...icon} />,
              disabled: on || shown || !here,
              run: () => openBeside(task.id),
            },
            {
              id: "rename",
              label: "Rename",
              icon: <Pencil {...icon} />,
              run: () => renameTask(task, project),
            },
            {
              id: "copy",
              label: "Copy conversation",
              icon: <Copy {...icon} />,
              disabled: !here,
              run: () => copyConversation(task.id),
            },
            {
              id: "delete",
              label: "Delete chat",
              danger: true,
              separated: true,
              icon: <Trash2 size={14} strokeWidth={1.75} className="shrink-0" />,
              run: () => deleteTask(task, project),
            },
          ]}
        />
      )}
    </li>
  );
}

interface TaskRowProps {
  /** The project it belongs to. */
  at: number;
  task: Task;
  on: boolean;
  unread: boolean;
  /** Below a folder. */
  deep?: boolean;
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

const row =
  "flex h-8 w-full shrink-0 items-center gap-2.5 rounded-md px-2.5 text-left transition-colors hover:bg-hover aria-[current=page]:bg-raised";

/** A place in the app. */
function Place({ icon: Icon, label, keys, on, onClick }: PlaceProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-current={on ? "page" : undefined}
      onClick={onClick}
      className={row}
    >
      <Icon size={15} strokeWidth={1.75} className="shrink-0 text-muted" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {keys && <Keys keys={keys} />}
    </button>
  );
}
interface PlaceProps {
  icon: LucideIcon;
  label: string;
  keys?: string;
  on?: boolean;
  onClick: () => void;
}

/** The places of the app, the same in the sidebar and when it is folded. */
function usePlaces(): PlaceProps[] {
  const view = useApp((s) => s.view);
  const page = useApp((s) => s.settingsPage);
  const fresh = useApp((s) => s.view === "agent" && s.task === null);
  return [
    { icon: SquarePen, label: "New chat", keys: "Mod+N", on: fresh, onClick: newTask },
    { icon: Search, label: "Search", keys: "Mod+K", onClick: () => set({ palette: "all" }) },
    {
      icon: LayoutGrid,
      label: "Library",
      on: view === "library",
      onClick: () => set({ view: "library" }),
    },
    {
      icon: Sparkles,
      label: "Starters",
      on: view === "starters",
      onClick: () => set({ view: "starters" }),
    },
    {
      icon: Plug,
      label: "Connectors",
      on: view === "settings" && page === "connectors",
      onClick: () => set({ view: "settings", settingsPage: "connectors" }),
    },
  ];
}

/** Folded: only what is needed to get back to work. */
export function Rail() {
  const places = usePlaces();
  return (
    <nav aria-label="Tasks" className="flex h-full w-12 flex-col items-center gap-1 bg-wing py-2">
      {places.map(({ icon: Icon, label, keys, on, onClick }) => (
        <IconButton
          key={label}
          label={label}
          keys={keys}
          aria-current={on ? "page" : undefined}
          onClick={onClick}
          className="size-8! aria-[current=page]:bg-raised aria-[current=page]:text-text"
        >
          <Icon size={15} strokeWidth={1.75} />
        </IconButton>
      ))}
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

const Heading = ({ title, children }: { title: string; children?: ReactNode }) => (
  <h3 className="flex h-7 items-center gap-1 pl-2.5 text-xs text-muted">
    <span className="min-w-0 flex-1">{title}</span>
    {children}
  </h3>
);

/** Shown at first; the rest comes with a click. */
const FEW = 5;
const MANY_CHATS = 12;

function More({ hidden, show }: { hidden: number; show: () => void }) {
  if (hidden <= 0) return null;
  return (
    <button
      type="button"
      onClick={show}
      className="h-7 w-full rounded-md px-2.5 text-left text-sm text-muted transition-colors hover:bg-hover hover:text-text"
    >
      Show {hidden} more
    </button>
  );
}

type Row = (e: Anywhere, deep?: boolean) => ReactNode;

/** A project with its conversations, folded like a folder. */
function ProjectFolder({ project, chats, above, row: show }: ProjectFolderProps) {
  const here = useApp((s) => s.project?.id === project.id);
  const open = useApp((s) => s.unfolded[project.id] ?? here);
  const [all, setAll] = useState(false);
  const Icon = open ? FolderOpen : Folder;
  // The one in use folds and unfolds; any other is opened, which shows its chats.
  const choose = () => {
    set((s) => ({ unfolded: { ...s.unfolded, [project.id]: here ? !open : true } }));
    if (!here && project.available) void openRecent(project.id);
  };
  return (
    <li>
      <div className="group/folder relative">
        <button
          type="button"
          aria-expanded={open}
          data-tip={project.available ? project.path : "Folder not found"}
          onClick={choose}
          className={`${row} ${here ? "font-medium" : ""} ${project.available ? "" : "opacity-50"}`}
        >
          <Icon size={15} strokeWidth={1.75} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">{project.name}</span>
          <ChevronRight
            size={13}
            className={`shrink-0 text-muted transition-transform group-hover/folder:invisible ${open ? "rotate-90" : ""}`}
          />
        </button>
        <IconButton
          label={`New chat in ${project.name}`}
          disabled={!project.available}
          onClick={() => (here ? newTask() : openRecent(project.id, true))}
          className="absolute top-1 right-1 size-6! opacity-0 group-hover/folder:opacity-100 focus-visible:opacity-100"
        >
          <SquarePen size={13} strokeWidth={1.75} />
        </IconButton>
      </div>
      {open && (
        <ul className="flex flex-col gap-0.5">
          {chats.slice(0, all ? undefined : FEW).map((e) => show(e, true))}
          {!chats.length && !above && (
            <li className="py-1 pl-[34px] text-sm text-muted">No chats here yet</li>
          )}
          {!all && (
            <li className="pl-6">
              <More hidden={chats.length - FEW} show={() => setAll(true)} />
            </li>
          )}
        </ul>
      )}
    </li>
  );
}
interface ProjectFolderProps {
  project: ProjectRow;
  chats: Anywhere[];
  /** Some of its chats are pinned or wait for the user, so they are further up. */
  above: boolean;
  row: Row;
}

/** Every conversation of every project, and the places of the app. */
export function Sidebar() {
  const tasks = useApp((s) => s.tasks);
  const project = useApp((s) => s.project);
  const projects = useApp((s) => s.projects);
  const others = useApp((s) => s.everywhere);
  const current = useApp((s) => (s.view === "agent" ? s.task : null));
  const seen = useApp((s) => s.seen);
  const pair = useApp((s) => s.pair);
  const places = usePlaces();
  const [allChats, setAllChats] = useState(false);
  const [allProjects, setAllProjects] = useState(false);
  // Those of the project in use are the newest; the rest was loaded a moment ago.
  const all = useMemo<Anywhere[]>(
    () =>
      [
        ...(project
          ? tasks.map((task) => ({ project: project.id, chat: project.chats, task }))
          : []),
        ...others.filter((e) => e.project !== project?.id),
      ].sort((a, b) => b.task.updated - a.task.updated),
    [tasks, others, project],
  );
  // Only what changes after the user has looked counts as new: tasks seen for
  // the first time, and the open one, are marked as seen as they are.
  useEffect(() => {
    const next = { ...seen };
    let changed = false;
    for (const { task: t } of all) {
      if (
        next[t.id] === undefined ||
        ((t.id === current || pair?.includes(t.id)) && next[t.id] !== t.updated)
      ) {
        next[t.id] = t.updated;
        changed = true;
      }
    }
    if (changed) set({ seen: next });
  }, [all, current, seen, pair]);
  const groups = useMemo(() => {
    const needs = all.filter((e) => e.task.state === "waiting");
    const rest = all.filter((e) => e.task.state !== "waiting");
    return {
      needs,
      pinned: rest.filter((e) => e.task.pinned),
      chats: rest.filter((e) => e.chat && !e.task.pinned),
      of: (id: number) => rest.filter((e) => e.project === id && !e.task.pinned),
    };
  }, [all]);
  const show: Row = (e, deep) => (
    <TaskRow
      key={e.task.id}
      at={e.project}
      task={e.task}
      on={e.task.id === current}
      unread={isUnread(e.task, seen, current)}
      deep={deep}
    />
  );
  const list = (title: string, items: Anywhere[]) =>
    items.length > 0 && (
      <section aria-label={title} className="mt-3">
        <Heading title={title} />
        <ul className="flex flex-col gap-0.5">{items.map((e) => show(e))}</ul>
      </section>
    );
  const shownProjects = allProjects ? projects : projects.slice(0, 8);
  return (
    <div className="flex h-full min-w-0 flex-col bg-wing">
      <nav aria-label="Tasks" className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 px-2 pt-2.5">
          <p className="flex h-9 items-center gap-2.5 px-2.5 pb-1.5">
            <Logo size={2} />
            <span className="font-pixel text-3xl leading-none">Straycode</span>
          </p>
          {places.map((p) => (
            <Place key={p.label} {...p} />
          ))}
        </div>
        <div
          data-tasks=""
          className="mt-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pb-3"
        >
          {list("Needs you", groups.needs)}
          {list("Pinned", groups.pinned)}
          <section aria-label="Projects" className="group/projects mt-3">
            <Heading title="Projects">
              <IconButton
                label="Open a folder"
                keys="Mod+O"
                onClick={pickProject}
                className="size-6!"
              >
                <FolderOpen size={13} strokeWidth={1.75} />
              </IconButton>
              <IconButton label="New project" onClick={startProject} className="size-6!">
                <FolderPlus size={13} strokeWidth={1.75} />
              </IconButton>
            </Heading>
            <ul className="flex flex-col gap-0.5">
              {shownProjects.map((p) => (
                <ProjectFolder
                  key={p.id}
                  project={p}
                  chats={groups.of(p.id)}
                  above={[...groups.needs, ...groups.pinned].some((e) => e.project === p.id)}
                  row={show}
                />
              ))}
            </ul>
            {!projects.length && (
              <p className="px-2.5 py-1 text-sm text-pretty text-muted">
                What you build gets a folder here.
              </p>
            )}
            {!allProjects && (
              <More hidden={projects.length - 8} show={() => setAllProjects(true)} />
            )}
          </section>
          <section aria-label="Chats" className="mt-3">
            <Heading title="Chats">
              <IconButton label="New chat without a folder" onClick={newChat} className="size-6!">
                <MessageCircle size={13} strokeWidth={1.75} />
              </IconButton>
            </Heading>
            <ul className="flex flex-col gap-0.5">
              {groups.chats.slice(0, allChats ? undefined : MANY_CHATS).map((e) => show(e))}
            </ul>
            {!groups.chats.length && (
              <p className="px-2.5 py-1 text-sm text-pretty text-muted">
                Ask anything. No folder needed.
              </p>
            )}
            {!allChats && (
              <More hidden={groups.chats.length - MANY_CHATS} show={() => setAllChats(true)} />
            )}
          </section>
        </div>
      </nav>
      <Programs />
      <Pet />
      <Places />
      <div className="shrink-0 border-t border-rule p-2">
        <button
          type="button"
          aria-label="Settings"
          onClick={() => set({ view: "settings" })}
          className={row}
        >
          <Settings size={15} strokeWidth={1.75} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">Settings</span>
          <Keys keys="Mod+," />
        </button>
      </div>
    </div>
  );
}
