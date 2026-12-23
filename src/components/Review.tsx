import { Columns2, FileDiff as FileIconDiff, Rows2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type DiffLine, type NetChange, toAppError } from "../lib/api";
import { baseName, parentOf } from "../lib/paths";
import { count } from "../lib/time";
import { changeSettings, notify, refresh, taskName } from "../state/actions";
import { openFrom, reloadTasks, undoTask } from "../state/agent";
import { closePanel } from "../state/panel";
import { set, settled, useApp } from "../state/store";
import { DiffLines, Stat } from "./Diff";
import { FileIcon } from "./FileIcon";
import { Button, Message } from "./ui";

type Cell = DiffLine | null;

const moved = (lines: DiffLine[]) =>
  lines.reduce((n, [sign]) => n + (sign === "-" ? 1 : sign === "+" ? -1 : 0), 0);

/**
 * Puts removed and added lines next to each other, as far as they go. `shift`
 * is how many more lines were removed than added before this part: unchanged
 * lines carry their new number, and the old one follows from it.
 */
export function pairs(lines: DiffLine[], shift = 0): [Cell, Cell][] {
  const out: [Cell, Cell][] = [];
  let removed: DiffLine[] = [];
  let added: DiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      out.push([removed[i] ?? null, added[i] ?? null]);
    }
    shift += removed.length - added.length;
    removed = [];
    added = [];
  };
  for (const line of lines) {
    const [sign, n, text] = line;
    if (sign === "-") removed.push(line);
    else if (sign === "+") added.push(line);
    else {
      flush();
      out.push([[" ", n + shift, text], line]);
    }
  }
  flush();
  return out;
}

function Side({ cell, kind }: { cell: Cell; kind: "+" | "-" }) {
  const changed = cell?.[0] === kind;
  return (
    <span
      className={`flex min-w-0 ${
        !cell ? "bg-hover" : changed ? (kind === "+" ? "bg-added-tint" : "bg-removed-tint") : ""
      }`}
    >
      <span aria-hidden="true" className="w-11 shrink-0 pr-2.5 text-right text-muted select-none">
        {cell?.[1]}
      </span>
      <span
        className={`w-4 shrink-0 ${kind === "+" ? "text-added" : "text-removed"}`}
        aria-hidden={!changed}
      >
        {changed ? kind : ""}
      </span>
      <span className="min-w-0 flex-1 pr-3 break-words whitespace-pre-wrap">{cell?.[2]}</span>
    </span>
  );
}

const SideBySide = ({ lines, shift }: { lines: DiffLine[]; shift: number }) => (
  <div className="selectable py-1.5 font-mono text-sm leading-5 [font-variant-ligatures:none]">
    {pairs(lines, shift).map(([left, right]) => (
      <div
        key={`${left?.[0]}${left?.[1]}|${right?.[0]}${right?.[1]}`}
        className="grid grid-cols-2 divide-x divide-rule"
      >
        <Side cell={left} kind="-" />
        <Side cell={right} kind="+" />
      </div>
    ))}
  </div>
);

const does = { create: "New file", edit: "", delete: "Deleted" };

function FileReview({
  change,
  split,
  idle,
  task,
  reload,
}: {
  change: NetChange;
  split: boolean;
  idle: boolean;
  task: number;
  reload: () => Promise<void>;
}) {
  const project = useApp((s) => s.project?.id);
  const { file, version, untouched, mixed } = change;
  const { hunks, cut } = file.diff;
  const parts = file.does === "edit" && !cut && untouched && version !== null;
  const drop = async (part: number) => {
    if (project === undefined || version === null) return;
    try {
      await api.dropPart(project, task, file.path, version, part);
      notify(`Took that part of ${baseName(file.path)} back`);
    } catch (e) {
      notify(toAppError(e).message, "error");
    }
    await Promise.all([reload(), reloadTasks(), refresh()]);
  };
  return (
    <section
      aria-label={file.path}
      data-file={file.path}
      className="mb-5 scroll-mt-4 overflow-hidden rounded-lg border border-rule bg-wing"
    >
      <header className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule bg-stage py-2 pr-2 pl-4">
        <FileIcon name={file.path} />
        <h2 className="min-w-0 truncate font-mono text-sm" data-tip={file.path}>
          {file.path}
        </h2>
        <Stat files={[file]} />
        <span className="text-muted">{does[file.does]}</span>
        <span className="flex-1" />
        {file.does !== "delete" && (
          <Button
            kind="quiet"
            onClick={() => {
              openFrom(task, file.path);
            }}
          >
            Open
          </Button>
        )}
        <Button
          kind="quiet"
          disabled={!idle}
          onClick={async () => {
            await undoTask(task, file.path);
            await reload();
          }}
        >
          <Undo2 size={16} strokeWidth={1.75} /> Undo file
        </Button>
      </header>
      {!untouched && (
        <p className="border-b border-rule px-3.5 py-2 text-warn">
          This file was changed again after the task, so undo leaves it alone.
        </p>
      )}
      {mixed && (
        <p className="border-b border-rule px-3.5 py-2 text-muted">
          Someone else changed it in between, so some of these lines may be yours.
        </p>
      )}
      {!hunks.length && <p className="px-3.5 py-3 text-muted">Nothing to show as text.</p>}
      {hunks.map((lines, i) => (
        <div
          key={`${lines[0]?.[0]}${lines[0]?.[1]}`}
          className="group/part relative border-b border-rule last:border-0"
        >
          {split && file.does === "edit" ? (
            <SideBySide lines={lines} shift={moved(hunks.slice(0, i).flat())} />
          ) : (
            <DiffLines lines={lines} path={file.path} />
          )}
          {parts && (
            <button
              type="button"
              disabled={!idle}
              onClick={() => drop(i)}
              className="absolute top-1 right-2 h-6 rounded-sm border border-rule bg-raised px-2 text-sm text-muted opacity-0 transition-opacity group-hover/part:opacity-100 hover:bg-fill-hover hover:text-text focus-visible:opacity-100 active:scale-[0.97] disabled:hidden"
            >
              Undo this part
            </button>
          )}
        </div>
      ))}
      {cut && (
        <p className="px-3.5 py-2 text-muted">There is more than fits here. Open the file.</p>
      )}
    </section>
  );
}

/** Everything a task changed, in one place. */
export function Review({ task }: { task: number }) {
  const project = useApp((s) => s.project?.id);
  const found = useApp((s) => s.tasks.find((t) => t.id === task));
  const changed = useApp((s) => s.tasks.find((t) => t.id === task)?.changed.join("\n"));
  const overview = useApp((s) => s.overview);
  const idle = useApp((s) => settled(s, task));
  const split = useApp((s) => s.settings.review === "split");
  const [all, setAll] = useState<NetChange[] | string | null>(null);
  const reload = useCallback(async () => {
    if (project === undefined) return;
    await api.taskChanges(project, task).then(setAll, (e) => setAll(toAppError(e).message));
  }, [project, task]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: files on disk or the list of changes are different now
  useEffect(() => {
    void reload();
  }, [reload, changed, overview]);
  const close = () => closePanel("changes");
  // It shares the window with the conversation, so its own width counts.
  const outer = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWide(el.offsetWidth > 860));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const files = Array.isArray(all) ? all : [];
  return (
    <section
      ref={outer}
      aria-label="Changes"
      className="@container flex min-h-0 min-w-0 flex-1 flex-col bg-stage"
    >
      <header className="flex min-h-12 shrink-0 items-center gap-3 border-b border-rule px-4">
        <h1
          className="min-w-0 flex-1 truncate font-semibold"
          data-tip={found ? taskName(found) : undefined}
        >
          Changes in "{found ? taskName(found) : "this task"}"
        </h1>
        {files.length > 0 && (
          <span className="flex shrink-0 items-center gap-2 text-muted @max-[560px]:hidden">
            {count(files.length, "file")} <Stat files={files.map((f) => f.file)} />
          </span>
        )}
        <div
          role="group"
          aria-label="How changes are shown"
          className="flex h-8 rounded-md bg-fill/60 p-1"
        >
          {(
            [
              ["split", "Side by side", Columns2],
              ["unified", "One below the other", Rows2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-label={label}
              data-tip={label}
              aria-pressed={split === (id === "split")}
              onClick={() => changeSettings({ review: id })}
              className="grid h-6 w-8 place-items-center rounded-sm text-muted answers hover:text-text aria-pressed:bg-fill-hover aria-pressed:text-text"
            >
              <Icon size={16} strokeWidth={1.75} />
            </button>
          ))}
        </div>
        <Button
          disabled={!idle || !files.length}
          onClick={async () => {
            await undoTask(task);
            await reload();
          }}
        >
          <Undo2 size={16} strokeWidth={1.75} /> Undo all
        </Button>
        <Button
          disabled={!idle || !files.length || found?.copy}
          onClick={() => set({ committing: true })}
        >
          Commit
        </Button>
      </header>
      {all === null && <span className="shuttle block" />}
      {typeof all === "string" && (
        <Message role="alert" title="The changes can't be shown">
          <p className="mt-1 text-muted">{all}</p>
        </Message>
      )}
      {Array.isArray(all) && !files.length && (
        <Message icon={<FileIconDiff size={20} strokeWidth={1.75} />} title="No changes">
          <p className="mt-1 mb-4 text-muted">
            This task has not changed any files, or everything was undone.
          </p>
          <Button onClick={close}>Back</Button>
        </Message>
      )}
      {files.length > 0 && (
        <div className="flex min-h-0 flex-1">
          {files.length > 1 && (
            <nav
              aria-label="Changed files"
              className="w-60 shrink-0 overflow-y-auto border-r border-rule p-2 @max-[860px]:hidden"
            >
              {files.map(({ file }) => (
                <button
                  key={file.path}
                  type="button"
                  data-tip={file.path}
                  onClick={() =>
                    document
                      .querySelector(`[data-file="${CSS.escape(file.path)}"]`)
                      ?.scrollIntoView({ block: "start" })
                  }
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left answers"
                >
                  <FileIcon name={file.path} />
                  <span className="min-w-0 flex-1 truncate">
                    {baseName(file.path)}{" "}
                    <span className="text-sm text-muted">{parentOf(file.path)}</span>
                  </span>
                  <Stat files={[file]} />
                </button>
              ))}
            </nav>
          )}
          <div className="min-w-0 flex-1 overflow-y-auto p-5">
            {files.map((c) => (
              <FileReview
                key={c.file.path}
                change={c}
                split={split && wide}
                idle={idle}
                task={task}
                reload={reload}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
