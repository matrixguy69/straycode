import {
  Brain,
  Check,
  ChevronDown,
  FileDiff,
  Folder,
  GitBranch,
  Laptop,
  type LucideIcon,
  NotebookText,
  Plug,
  Plus,
  ShieldCheck,
  Square,
  SquareTerminal,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import {
  api,
  type Connector,
  type Memory,
  type ProjectInstructions,
  type Step,
  toAppError,
} from "../lib/api";
import { CATALOG } from "../lib/connectorCatalog";
import { visits } from "../lib/journey";
import { baseName, parentOf } from "../lib/paths";
import { count } from "../lib/time";
import { changeSettings, notify, openFile, pickProject, refresh } from "../state/actions";
import { isActive, loadPrograms } from "../state/agent";
import { openPanel, togglePanel } from "../state/panel";
import { projectBusy, set, useApp } from "../state/store";
import { FileIcon } from "./FileIcon";
import { Mark } from "./Mark";
import { Plan } from "./RunSteps";
import { Switch } from "./ui";

const icon = { size: 16, strokeWidth: 1.75, className: "shrink-0 text-muted" };
const line =
  "group/line flex min-h-8 w-full items-center gap-3 rounded-md px-2.5 text-left transition-colors enabled:hover:bg-hover disabled:opacity-50";
/** On the right of a line: what a click does or what is set. */
const side = "shrink-0 text-sm text-muted transition-colors group-hover/line:text-text";
const none: Step[] = [];
const to = (page: string) => () => set({ view: "settings", settingsPage: page });

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="border-b border-rule px-2 py-3 last:border-0">
    <h2 className="px-2.5 pb-1.5 text-sm text-muted">{title}</h2>
    {children}
  </section>
);

function Flag({ icon: Icon, label, on, change }: FlagProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className="flex min-h-8 items-center gap-3 rounded-md px-2.5 transition-colors hover:bg-hover"
    >
      <Icon {...icon} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <Switch id={id} checked={on} onChange={(e) => change(e.target.checked)} />
    </label>
  );
}
interface FlagProps {
  icon: LucideIcon;
  label: string;
  on: boolean;
  change: (on: boolean) => void;
}

const More = ({ open, toggle }: { open: boolean; toggle: () => void }) => (
  <button
    type="button"
    aria-expanded={open}
    onClick={toggle}
    className="mt-0.5 h-8 w-full rounded-md px-2.5 text-left text-muted transition-colors hover:bg-hover hover:text-text"
  >
    {open ? "Show less" : "Show more"}
  </button>
);

/** The branches of the project: switch, or start a new one. */
function Branches({ now }: { now: string }) {
  const project = useApp((s) => s.project?.id);
  const busy = useApp(projectBusy);
  const [all, setAll] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new branch belongs in the list
  useEffect(() => {
    if (project !== undefined && open) api.branches(project).then(setAll, () => setAll([]));
  }, [project, open, now]);
  const go = async (branch: string, make: boolean) => {
    if (project === undefined) return;
    try {
      await api.switchBranch(project, branch, make);
      setOpen(false);
      setName("");
      notify(make ? `Started the branch ${branch}` : `Now on ${branch}`);
      await refresh();
    } catch (e) {
      notify(toAppError(e).message, "error");
    }
  };
  const others = all.filter((b) => b !== now).slice(0, 30);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={line}>
        <GitBranch {...icon} />
        <span className="min-w-0 flex-1 truncate">{now}</span>
        <span className="sr-only">Branch</span>
        <ChevronDown
          size={13}
          className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="fade-in mb-1 ml-[17px] border-l border-rule pl-3">
          <ul aria-label="Branches" className="max-h-40 overflow-y-auto">
            <li className="flex h-7 items-center gap-2 px-2">
              <Check size={13} className="shrink-0" />
              <span className="truncate">{now}</span>
            </li>
            {others.map((b) => (
              <li key={b}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => go(b, false)}
                  className="flex h-7 w-full items-center rounded-md pr-2 pl-[29px] text-left text-muted enabled:hover:bg-hover enabled:hover:text-text disabled:opacity-50"
                >
                  <span className="truncate">{b}</span>
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void go(name.trim(), true);
            }}
            className="flex h-8 items-center gap-2 px-2"
          >
            <Plus size={13} className="shrink-0 text-muted" />
            <input
              aria-label="Name of a new branch"
              placeholder="New branch"
              value={name}
              maxLength={100}
              disabled={busy}
              spellCheck={false}
              onChange={(e) => setName(e.target.value.replace(/\s+/g, "-"))}
              className="h-full min-w-0 flex-1 bg-transparent select-text placeholder:text-muted focus-visible:outline-none"
            />
          </form>
        </div>
      )}
    </>
  );
}

function Place() {
  const project = useApp((s) => s.project);
  const branch = useApp((s) => s.overview?.branch);
  const settings = useApp((s) => s.settings);
  const all = useApp((s) => s.programs);
  const programs = all.filter((p) => p.running);
  const [notes, setNotes] = useState<Memory[]>([]);
  const [rules, setRules] = useState<ProjectInstructions | null>(null);
  const id = project?.id;
  useEffect(() => {
    if (id === undefined) return;
    api.memories(id).then(setNotes, () => {});
    api.instructions(id).then(setRules, () => {});
  }, [id]);
  if (!project) return null;
  return (
    <Part title="Environment">
      <p className="flex min-h-8 items-center gap-3 px-2.5">
        <Laptop {...icon} />
        This PC
      </p>
      <button type="button" data-tip={project.path} onClick={() => pickProject()} className={line}>
        <Folder {...icon} />
        <span className="min-w-0 flex-1 truncate">
          {project.name} <span className="text-muted">{project.path.slice(0, 3)}</span>
        </span>
        <span className={side}>Change</span>
      </button>
      {branch ? (
        <Branches now={branch} />
      ) : (
        <button type="button" onClick={() => set({ committing: true })} className={line}>
          <GitBranch {...icon} />
          <span className="min-w-0 flex-1 truncate">No Git yet</span>
          <span className={side}>Set up</span>
        </button>
      )}
      <button type="button" onClick={to("agent")} className={line}>
        <NotebookText {...icon} />
        <span className="min-w-0 flex-1 truncate">Instructions</span>
        <span className={side}>
          {(rules?.use_file && rules.file) || (rules?.text ? "Yours" : "Add")}
        </span>
      </button>
      <button type="button" onClick={to("agent")} className={line}>
        <Brain {...icon} />
        <span className="min-w-0 flex-1 truncate">Memory</span>
        <span className={side}>{notes.length ? count(notes.length, "note") : "Empty"}</span>
      </button>
      <Flag
        icon={SquareTerminal}
        label="Run commands"
        on={settings.commands === "ask"}
        change={(yes) => changeSettings({ commands: yes ? "ask" : "never" })}
      />
      <Flag
        icon={ShieldCheck}
        label="Protected commands"
        on={settings.protectCommands}
        change={(yes) => changeSettings({ protectCommands: yes })}
      />
      {programs.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={async () => {
            await api.closeProgram(p.id).catch((e) => notify(toAppError(e).message, "error"));
            await loadPrograms();
          }}
          className={line}
        >
          <Square {...icon} size={12} className="mx-0.5 shrink-0 text-added" fill="currentColor" />
          <span className="min-w-0 flex-1 truncate font-mono text-sm">{p.command}</span>
          <span className={side}>Stop</span>
        </button>
      ))}
    </Part>
  );
}

function Connectors() {
  const [own, setOwn] = useState<Connector[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    api.connectors().then(setOwn, () => {});
  }, []);
  const flip = async (c: Connector) => {
    await api
      .enableConnector(c.id, !c.enabled)
      .catch((e) => notify(toAppError(e).message, "error"));
    setOwn(await api.connectors().catch(() => own));
  };
  const ready = CATALOG.filter((p) => !own.some((c) => c.command === p.command));
  const shown = open ? ready : ready.slice(0, Math.max(0, 4 - own.length));
  return (
    <Part title="Connectors">
      {own.map((c) => (
        <label
          key={c.id}
          htmlFor={`connector-${c.id}`}
          className="flex min-h-8 items-center gap-3 rounded-md px-2.5 transition-colors hover:bg-hover"
        >
          <Mark id={CATALOG.find((p) => p.name === c.name)?.id ?? "mcp"} name={c.name} small />
          <span className="min-w-0 flex-1 truncate">{c.name}</span>
          <Switch id={`connector-${c.id}`} checked={c.enabled} onChange={() => flip(c)} />
        </label>
      ))}
      {shown.map((p) => (
        <button
          key={p.id}
          type="button"
          data-tip={p.does}
          onClick={to("connectors")}
          className={line}
        >
          <Mark id={p.id} name={p.name} small />
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
          <span className="shrink-0 text-sm text-warn">Connect</span>
        </button>
      ))}
      {ready.length > shown.length || open ? (
        <More open={open} toggle={() => setOpen(!open)} />
      ) : (
        <button type="button" onClick={to("connectors")} className={line}>
          <Plug {...icon} />
          Add your own
        </button>
      )}
    </Part>
  );
}

/** Files the task on screen made or changed, the newest first. */
function Outputs({ steps }: { steps: Step[] }) {
  const [open, setOpen] = useState(false);
  const files = useMemo(
    () =>
      visits(steps)
        .filter((v) => v.did === "changed")
        .reverse(),
    [steps],
  );
  if (!files.length) return null;
  return (
    <Part title="Outputs">
      {files.slice(0, open ? 40 : 5).map((v) => (
        <button key={v.path} type="button" onClick={() => openFile(v.path)} className={line}>
          <FileIcon name={v.path} size={16} />
          <span className="min-w-0 truncate">{baseName(v.path)}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-muted">{parentOf(v.path)}</span>
        </button>
      ))}
      {files.length > 5 && <More open={open} toggle={() => setOpen(!open)} />}
    </Part>
  );
}

function Changes({ steps }: { steps: Step[] }) {
  const task = useApp((s) => s.tasks.find((t) => t.id === s.task));
  const branch = useApp((s) => s.overview?.branch);
  const lines = useMemo(() => {
    let [added, removed] = [0, 0];
    for (const { body } of steps)
      if (body.kind === "tool" && body.state === "done")
        for (const f of body.files ?? []) {
          added += f.diff.added;
          removed += f.diff.removed;
        }
    return { added, removed };
  }, [steps]);
  const button =
    "h-8 rounded-md bg-fill px-3 text-sm font-medium transition-colors hover:bg-fill-hover";
  return (
    <Part title="Changes">
      <div className="flex min-h-9 flex-wrap items-center gap-2 px-2.5">
        <FileDiff {...icon} />
        {task?.changed.length ? (
          <span className="flex-1 font-mono text-sm">
            <span className="text-added">+{lines.added}</span>{" "}
            <span className="text-removed">-{lines.removed}</span>
          </span>
        ) : (
          <span className="flex-1 text-muted">Nothing changed here yet</span>
        )}
        {!!task?.changed.length && (
          <button type="button" onClick={() => openPanel("changes")} className={button}>
            See all
          </button>
        )}
        <button type="button" onClick={() => set({ committing: true })} className={button}>
          {branch ? "Commit changes" : "Track with Git"}
        </button>
      </div>
    </Part>
  );
}

/** What the agent is going to do, while it does it. */
function PlanPart({ steps }: { steps: Step[] }) {
  const run = useApp((s) => (s.task ? s.histories[s.task]?.runs.at(-1) : undefined));
  const plan = steps.findLast((s) => s.run === run?.id && s.body.kind === "plan")?.body;
  if (plan?.kind !== "plan") return null;
  return (
    <section aria-label="Plan" className="border-b border-rule px-4.5 py-2">
      <Plan steps={plan.steps} done={plan.done} active={isActive(run)} />
    </section>
  );
}

/** Where the agent works, what it may use, and what came out of it. */
export function EnvironmentPanel() {
  const steps = useApp((s) => (s.task ? s.histories[s.task]?.steps : undefined)) ?? none;
  return (
    <div className="fade-in min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[520px]">
        <PlanPart steps={steps} />
        <Changes steps={steps} />
        <Outputs steps={steps} />
        <Place />
        <Connectors />
      </div>
    </div>
  );
}

/** Below the message box: where it works. Opens the panel with the rest. */
export function Environment() {
  const project = useApp((s) => s.project?.name);
  const branch = useApp((s) => s.overview?.branch);
  return (
    <button
      type="button"
      aria-label={`Environment: ${project}${branch ? `, branch ${branch}` : ""}`}
      data-tip="Environment"
      data-keys="Mod+E"
      onClick={() => togglePanel("info")}
      className="flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-sm text-muted transition-colors hover:bg-hover hover:text-text"
    >
      <Laptop size={14} strokeWidth={1.75} className="shrink-0" />
      <span className="shrink-0">This PC</span>
      {branch && (
        <>
          <GitBranch size={13} strokeWidth={1.75} className="ml-1.5 shrink-0" />
          <span className="truncate">{branch}</span>
        </>
      )}
    </button>
  );
}
