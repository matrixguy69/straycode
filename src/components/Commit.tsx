import { ChevronRight, GitBranch, Upload, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { type Away, api, type FileDiff, type GitFile, type GitState, toAppError } from "../lib/api";
import { baseName, parentOf } from "../lib/paths";
import { agoText, count } from "../lib/time";
import { notify, refresh, taskName } from "../state/actions";
import { firstChoice } from "../state/git";
import { projectBusy, set, useApp } from "../state/store";
import { Diff } from "./Diff";
import { FileIcon } from "./FileIcon";
import { useModal } from "./Overlays";
import { Button, IconButton } from "./ui";

type Ready = Extract<GitState, { state: "ready" }>;

const does = { create: "New", edit: "", delete: "Deleted" };
const field =
  "w-full rounded-md border border-rule bg-wing px-3 select-text focus-visible:border-track";

function Row({
  file,
  mine,
  chosen,
  toggle,
}: {
  file: GitFile;
  /** The task on screen changed it. */
  mine: boolean;
  chosen: boolean;
  toggle: () => void;
}) {
  const project = useApp((s) => s.project?.id);
  const [open, setOpen] = useState(false);
  const [change, setChange] = useState<FileDiff | string | null>(null);
  const show = () => {
    setOpen(!open);
    if (change || project === undefined) return;
    api.gitChange(project, file.path).then(setChange, (e) => setChange(toAppError(e).message));
  };
  const folder = parentOf(file.path);
  return (
    <li className="border-b border-rule last:border-0">
      <div className="flex min-h-9 items-center gap-2.5 pr-3 pl-5">
        <input
          type="checkbox"
          aria-label={file.path}
          checked={chosen}
          onChange={toggle}
          className="accent-text"
        />
        <button
          type="button"
          aria-expanded={open}
          data-tip="See what changed"
          onClick={show}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left"
        >
          <FileIcon name={file.path} size={14} />
          <span className="min-w-0 truncate">
            {baseName(file.path)} <span className="text-sm text-muted">{folder}</span>
          </span>
          <span className="flex-1" />
          {file.secret && <span className="shrink-0 text-sm text-warn">May hold passwords</span>}
          {mine && <span className="shrink-0 text-sm text-muted">This task</span>}
          <span className="shrink-0 text-sm text-muted">{does[file.does]}</span>
          <ChevronRight
            size={14}
            className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`}
          />
        </button>
      </div>
      {open && (
        <div className="border-t border-rule bg-wing">
          {change === null && <span className="shuttle block" />}
          {typeof change === "string" && <p className="px-5 py-2 text-muted">{change}</p>}
          {change && typeof change === "object" && <Diff file={change} />}
        </div>
      )}
    </li>
  );
}

/** The way to GitHub and the like: only with a click, never by force. */
function Push({ project, version }: { project: number; version: string }) {
  const [plan, setPlan] = useState<Away | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const working = useApp(projectBusy);
  const load = useCallback(
    () =>
      api.gitAway(project).then(setPlan, () => {
        // The window says already what is wrong with this project.
        setPlan(null);
      }),
    [project],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: after a commit there is more to send
  useEffect(() => void load(), [load, version]);
  if (!plan?.branch || (plan.blocked && !plan.address)) return null;
  const act = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setProblem("");
    try {
      await work();
      if (done) notify(done);
      await load();
    } catch (e) {
      setProblem(toAppError(e).message);
    }
    setBusy(false);
  };
  const connect = () => act(() => api.gitConnect(project, address));
  const place = plan.address?.replace(/^(https:\/\/|ssh:\/\/)/, "").replace(/\.git$/, "");
  const nothing = plan.ahead === 0;
  return (
    <section aria-label="Send it online" className="grid gap-2 border-t border-rule px-5 py-4">
      {place ? (
        <div className="flex items-center gap-3">
          <Upload size={15} strokeWidth={1.75} className="shrink-0 text-muted" />
          <p className="min-w-0 flex-1">
            <span className="block truncate">{place}</span>
            <span className="block text-sm text-pretty text-muted">
              {plan.blocked ??
                (nothing
                  ? "Everything is there already."
                  : `${plan.ahead === null ? `The branch ${plan.branch}` : count(plan.ahead, "commit")} can be sent. Whoever may see that place can see it.`)}
            </span>
          </p>
          <Button
            disabled={busy || working || nothing || !!plan.blocked}
            onClick={() => act(() => api.gitPush(project, plan.address ?? ""), `Sent to ${place}`)}
          >
            {busy ? "Sending…" : "Push"}
          </Button>
        </div>
      ) : (
        // Not a form of its own: it stands inside the one for the commit.
        <div className="grid gap-2">
          <p className="text-pretty text-muted">
            To have it online as well, make an empty project on GitHub and put its address here.
          </p>
          <div className="flex gap-2">
            <input
              aria-label="Address of the online project"
              placeholder="https://github.com/you/project.git"
              spellCheck={false}
              autoComplete="off"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (address.trim() && !busy) void connect();
              }}
              className={`${field} h-9 min-w-0 flex-1`}
            />
            <Button className="h-9!" disabled={busy || !address.trim()} onClick={connect}>
              Connect
            </Button>
          </div>
        </div>
      )}
      {problem && (
        <p role="alert" className="selectable break-words text-danger">
          {problem}
        </p>
      )}
    </section>
  );
}

function Form({ git, project, close, load }: FormProps) {
  const task = useApp((s) => s.tasks.find((t) => t.id === s.task));
  const working = useApp(projectBusy);
  const tabs = useApp((s) => s.tabs);
  const [first] = useState(() => firstChoice(git.files, task?.changed ?? []));
  const [chosen, setChosen] = useState(() => new Set(first.paths));
  const [message, setMessage] = useState(() => (first.fromTask && task ? taskName(task) : ""));
  const [who, setWho] = useState({ name: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const named = git.who !== null || (!!who.name.trim() && !!who.email.trim());
  const can = !working && !busy && !git.blocked && named && chosen.size > 0 && !!message.trim();
  const unsaved = tabs.filter((t) => t.dirty && chosen.has(t.path)).map((t) => baseName(t.path));

  const toggle = (path: string) =>
    setChosen((old) => {
      const next = new Set(old);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  const commit = async () => {
    if (!can) return;
    setBusy(true);
    setProblem("");
    try {
      const id = await api.gitCommit(project, message, [...chosen], git.who ? null : who);
      notify(`Committed ${count(chosen.size, "file")} to ${git.branch} (${id})`);
      void refresh();
      // Sending it is the next step, if there is somewhere to send it.
      const plan = await api.gitAway(project).catch(() => null);
      if (!plan?.address || plan.blocked) return close();
      await load();
    } catch (e) {
      setProblem(toAppError(e).message);
      setBusy(false);
    }
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void commit();
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        {git.files.length === 0 ? (
          <p className="px-5 py-4 text-muted">Nothing has changed since the last commit.</p>
        ) : (
          <>
            <label className="flex h-9 items-center gap-2.5 border-b border-rule px-5 text-muted">
              <input
                type="checkbox"
                className="accent-text"
                checked={chosen.size === git.files.length}
                ref={(el) => {
                  if (el) el.indeterminate = chosen.size > 0 && chosen.size < git.files.length;
                }}
                onChange={() =>
                  setChosen(chosen.size ? new Set() : new Set(firstChoice(git.files, []).paths))
                }
              />
              {chosen.size} of {count(git.files.length, "file")} chosen
            </label>
            <ul aria-label="Changed files">
              {git.files.map((f) => (
                <Row
                  key={f.path}
                  file={f}
                  mine={!!task?.changed.includes(f.path)}
                  chosen={chosen.has(f.path)}
                  toggle={() => toggle(f.path)}
                />
              ))}
            </ul>
          </>
        )}
        {git.more && (
          <p className="border-t border-rule px-5 py-2 text-warn">
            There are more changed files than this list can show. Folders with downloaded packages
            or built files usually belong in a file called .gitignore.
          </p>
        )}
        {git.skipped > 0 && (
          <p className="border-t border-rule px-5 py-2 text-muted">
            {count(git.skipped, "change")} can't be committed here: another Git project inside this
            one, or a name Windows can't use.
          </p>
        )}
        {git.recent.length > 0 && (
          <section aria-label="Last commits" className="border-t border-rule px-5 py-3">
            <h3 className="mb-1 text-sm text-muted">Last commits</h3>
            <ul>
              {git.recent.map((c) => (
                <li key={c.id} className="flex h-7 items-center gap-3">
                  <span className="selectable shrink-0 font-mono text-sm text-muted">{c.id}</span>
                  <span className="min-w-0 flex-1 truncate" data-tip={`By ${c.author}`}>
                    {c.subject}
                  </span>
                  <span className="shrink-0 text-sm text-muted">{agoText(c.at)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {git.recent.length > 0 && <Push project={project} version={git.recent[0]?.id ?? ""} />}
      </div>
      {git.files.length > 0 && (
        <div className="grid shrink-0 gap-3 border-t border-rule p-5">
          <textarea
            data-first=""
            aria-label="Commit message"
            placeholder="What changed, and why?"
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void commit();
              }
            }}
            className={`${field} max-h-40 min-h-16 resize-none py-2 [field-sizing:content]`}
          />
          {!git.who && (
            <div className="grid gap-2">
              <p className="text-muted">
                Git writes a name and an email into every commit. Everyone who gets this project can
                see both. They are saved for this project only.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(["name", "email"] as const).map((key) => (
                  <input
                    key={key}
                    aria-label={key === "name" ? "Your name" : "Your email"}
                    placeholder={key === "name" ? "Your name" : "Your email"}
                    spellCheck={false}
                    autoComplete="off"
                    value={who[key]}
                    onChange={(e) => setWho({ ...who, [key]: e.target.value })}
                    className={`${field} h-9`}
                  />
                ))}
              </div>
            </div>
          )}
          {git.blocked && <p className="text-warn">{git.blocked}</p>}
          {working && <p className="text-warn">The agent is working. Commit when it is done.</p>}
          {unsaved.length > 0 && (
            <p className="text-warn">
              Not saved yet, so your last edits are not in this commit: {unsaved.join(", ")}
            </p>
          )}
          {problem && (
            <p role="alert" className="selectable break-words text-danger">
              {problem}
            </p>
          )}
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-sm text-muted">
              Stays on this PC. Nothing is uploaded.
              {git.hooks && " This project's own Git scripts (hooks) are not run."}
            </p>
            <Button kind="primary" type="submit" disabled={!can}>
              {busy ? "Committing…" : `Commit ${chosen.size ? count(chosen.size, "file") : ""}`}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}

interface FormProps {
  git: Ready;
  project: number;
  close: () => void;
  /** Looks at the project again. */
  load: () => Promise<void>;
}

/** What changed since the last commit, and a new commit of the chosen files. */
export function Commit() {
  const project = useApp((s) => s.project?.id);
  const ref = useModal();
  const [git, setGit] = useState<GitState | string | null>(null);
  const close = () => set({ committing: false });
  const load = useCallback(async () => {
    if (project === undefined) return;
    await api.gitState(project).then(setGit, (e) => setGit(toAppError(e).message));
  }, [project]);
  useEffect(() => {
    void load();
  }, [load]);
  // The message box exists only once the changes are known.
  useEffect(() => {
    if (git) ref.current?.querySelector<HTMLElement>("[data-first]")?.focus();
  }, [git, ref]);
  const ready = git !== null && typeof git === "object" && git.state === "ready" ? git : null;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape and the button close it too
    <dialog
      ref={ref}
      aria-labelledby="commit"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === ref.current && close()}
      className="float-in m-auto max-h-[84vh] w-[680px] max-w-[92vw] overflow-hidden rounded-lg border border-rule bg-stage p-0 text-text shadow-float outline-none"
    >
      <div className="flex max-h-[84vh] flex-col">
        <header className="flex min-h-13 shrink-0 items-center gap-3 border-b border-rule py-2 pr-3 pl-5">
          <h2 id="commit" className="text-md font-semibold">
            Commit changes
          </h2>
          {ready?.branch && (
            <span className="flex min-w-0 items-center gap-1.5 text-muted">
              <GitBranch size={13} strokeWidth={1.75} className="shrink-0" aria-label="Branch" />
              <span className="truncate">{ready.branch}</span>
            </span>
          )}
          <span className="flex-1" />
          <IconButton label="Close" onClick={close}>
            <X size={15} />
          </IconButton>
        </header>
        {git === null && (
          <p role="status" className="px-5 py-4 text-muted">
            Looking for changes…
          </p>
        )}
        {typeof git === "string" && (
          <p role="alert" className="selectable px-5 py-4 break-words text-danger">
            {git}
          </p>
        )}
        {ready && project !== undefined && (
          <Form
            key={ready.recent[0]?.id ?? ""}
            git={ready}
            project={project}
            close={close}
            load={load}
          />
        )}
        {git !== null && typeof git === "object" && git.state !== "ready" && (
          <div className="px-5 py-4">
            {git.state === "missing" && (
              <p>
                Git is not installed on this PC. Get it from git-scm.com, then open this window
                again. The agent's own undo works without it.
              </p>
            )}
            {git.state === "inside" && (
              <p>
                This folder is part of a bigger Git project. Open that folder to commit:{" "}
                <span className="selectable font-mono text-sm break-all">{git.folder}</span>
              </p>
            )}
            {git.state === "none" && (
              <>
                <p>
                  This project has no history yet. Git can keep one: each commit is a point you can
                  return to. It adds a hidden folder called .git here and changes nothing else.
                </p>
                <Button
                  kind="primary"
                  className="mt-4"
                  data-first=""
                  onClick={async () => {
                    if (project === undefined) return;
                    try {
                      await api.gitInit(project);
                    } catch (e) {
                      notify(toAppError(e).message, "error");
                    }
                    await load();
                    void refresh();
                  }}
                >
                  Start tracking with Git
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
