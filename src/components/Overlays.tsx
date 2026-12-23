import {
  Bot,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  MessageSquare,
  Search,
  User,
  X,
} from "lucide-react";
import {
  type FormEvent,
  Fragment,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api, type FoundMessage } from "../lib/api";
import { search } from "../lib/fuzzy";
import { baseName, parentOf } from "../lib/paths";
import { attachFile, dismiss, openFile, openTask, taskName } from "../state/actions";
import { commands } from "../state/commands";
import { type DialogRequest, set, useApp } from "../state/store";
import { FileIcon } from "./FileIcon";
import { Button, IconButton, Keys } from "./ui";

export const surface =
  "float-in m-auto rounded-lg border border-rule bg-stage p-0 text-text shadow-float outline-none";

/** The native dialog element traps focus, handles Escape and restores focus. */
export function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-first]")?.focus();
    // Removing an open dialog would lose the keyboard position; closing it returns focus.
    return () => dialog.close();
  }, []);
  return ref;
}

function Dialog({ request }: { request: DialogRequest }) {
  const ref = useModal();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { title, body, actions, resolve } = request;
  const main = actions.find((a) => a.kind === "primary") ?? actions.at(-1)!;

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    const dot = el.value.lastIndexOf(".");
    el.setSelectionRange(0, request.input?.selectStem && dot > 0 ? dot : el.value.length);
  }, [request]);

  const finish = (action: string) => {
    const value = input.current?.value ?? "";
    if (request.input && !value.trim()) return input.current?.focus();
    resolve({ action, value });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    finish(main.id);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      aria-describedby={body ? `${id}-b` : undefined}
      className={`${surface} w-[480px] max-w-[92vw]`}
      onCancel={(e) => {
        e.preventDefault();
        resolve(null);
      }}
    >
      <form onSubmit={submit} className="grid gap-3 p-5">
        <h2 id={`${id}-t`} className="text-md font-semibold break-words">
          {title}
        </h2>
        {body && (
          <p id={`${id}-b`} className="text-muted break-words">
            {body}
          </p>
        )}
        {request.input && (
          <input
            ref={input}
            aria-label={request.input.label}
            defaultValue={request.input.value}
            spellCheck={false}
            autoComplete="off"
            className="mt-1 h-9 rounded-md border border-rule bg-wing px-3 text-md select-text focus-visible:border-track"
          />
        )}
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {/* Cancel has focus first when an action is destructive. */}
          <Button
            kind="quiet"
            className="mr-auto -ml-3"
            data-first={!request.input && main.kind !== "primary" ? "" : undefined}
            onClick={() => resolve(null)}
          >
            Cancel
          </Button>
          {actions.map((a) => (
            <Button
              key={a.id}
              kind={a.kind === "danger" && actions.length > 1 ? "plain" : (a.kind ?? "plain")}
              className={a.kind === "danger" && actions.length > 1 ? "text-danger" : ""}
              type={a === main && a.kind === "primary" ? "submit" : "button"}
              data-first={!request.input && a === main && a.kind === "primary" ? "" : undefined}
              onClick={a === main && a.kind === "primary" ? undefined : () => finish(a.id)}
            >
              {a.label}
            </Button>
          ))}
        </div>
      </form>
    </dialog>
  );
}

interface Item {
  id: string;
  title: string;
  /** Shown instead of the title: a piece of a message with the found words marked. */
  pieces?: FoundMessage["text"];
  detail?: string;
  keys?: string;
  icon: ReactNode;
  group: string;
  run: () => unknown;
}

function Palette({
  mode,
  attachTo,
  projectId,
}: {
  mode: "all" | "files";
  attachTo?: string;
  projectId?: number;
}) {
  const ref = useModal();
  const id = useId();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [files, setFiles] = useState<string[] | null>(projectId === undefined ? [] : null);
  const [note, setNote] = useState("");
  const tasks = useApp((s) => s.tasks);
  const [said, setSaid] = useState<FoundMessage[]>([]);
  useEffect(() => {
    if (mode !== "all" || projectId === undefined || query.trim().length < 2) return setSaid([]);
    let stale = false;
    // Not with every letter, only when the typing pauses for a moment.
    const timer = setTimeout(() => {
      api.searchMessages(projectId, query).then(
        (found) => !stale && setSaid(found),
        () => !stale && setSaid([]),
      );
    }, 90);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [mode, projectId, query]);
  const close = () => set({ palette: null });

  useEffect(() => {
    if (projectId === undefined) return;
    let stale = false;
    api.indexFiles(projectId).then(
      (r) => {
        if (stale) return;
        setFiles(r.files);
        if (r.truncated) setNote("Large project: only the first 20,000 files are searched.");
      },
      (e: Error) => {
        if (stale) return;
        setFiles([]);
        setNote(e.message);
      },
    );
    return () => {
      stale = true;
    };
  }, [projectId]);

  const items = useMemo<Item[]>(() => {
    const all = mode === "all";
    const typed = !!query.trim();
    const found: Item[] = [];
    if (all) {
      for (const t of search(query, tasks, taskName, typed ? 6 : 3)) {
        found.push({
          id: `task-${t.id}`,
          group: "Tasks",
          title: taskName(t),
          icon: <MessageSquare size={15} strokeWidth={1.75} className="shrink-0 text-muted" />,
          run: () => openTask(t.id),
        });
      }
    }
    for (const m of said) {
      const task = tasks.find((t) => t.id === m.task);
      if (!task) continue;
      found.push({
        id: `said-${m.step}`,
        group: "In conversations",
        title: "",
        pieces: m.text,
        detail: taskName(task),
        icon: m.by_user ? (
          <User size={15} strokeWidth={1.75} className="shrink-0 text-muted" aria-label="You" />
        ) : (
          <Bot size={15} strokeWidth={1.75} className="shrink-0 text-muted" aria-label="Agent" />
        ),
        run: () => {
          openTask(m.task);
          set({ jump: { task: m.task, step: m.step } });
        },
      });
    }
    if (!all || typed) {
      for (const f of search(query, files ?? [], (f) => f, all ? 6 : 50)) {
        found.push({
          id: `file-${f}`,
          group: "Files",
          title: baseName(f),
          detail: parentOf(f),
          icon: <FileIcon name={f} />,
          run: () => (attachTo ? attachFile(f, attachTo) : openFile(f)),
        });
      }
    }
    if (all) {
      const usable = commands.filter((c) => c.id !== "palette" && (c.enabled?.() ?? true));
      for (const c of search(query, usable, (c) => c.title, 50)) {
        found.push({
          ...c,
          group: "Commands",
          icon: <ChevronRight size={15} className="shrink-0 text-muted" />,
        });
      }
    }
    return found;
  }, [mode, query, files, attachTo, tasks, said]);

  const choose = (item?: Item) => {
    if (!item) return;
    close();
    void item.run();
  };

  useEffect(() => {
    document.getElementById(`${id}-${index}`)?.scrollIntoView({ block: "nearest" });
  }, [id, index]);

  const placeholder = attachTo
    ? "Add a file to the task"
    : mode === "files"
      ? "Type part of a file name"
      : "Search tasks, messages, files and commands";
  return (
    <dialog
      ref={ref}
      aria-label={mode === "files" ? "Find a file" : "Search"}
      className={`${surface} mt-[10vh] w-[600px] max-w-[92vw] overflow-hidden`}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === ref.current && close()}
    >
      <div className="flex h-12 items-center gap-3 border-b border-rule px-4">
        <Search size={16} className="shrink-0 text-muted" aria-hidden="true" />
        <input
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={items[index] ? `${id}-${index}` : undefined}
          aria-label={placeholder}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              if (items.length) setIndex((i) => (i + step + items.length) % items.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(items[index]);
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-md select-text focus-visible:outline-none"
        />
      </div>
      <div
        id={`${id}-list`}
        role="listbox"
        aria-label="Results"
        className="max-h-[50vh] overflow-y-auto p-1.5"
      >
        {items.map((item, i) => (
          <Fragment key={item.id}>
            {mode === "all" && item.group !== items[i - 1]?.group && (
              <p role="presentation" className="px-3 pt-2.5 pb-1 text-sm text-muted">
                {item.group}
              </p>
            )}
            <div
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === index}
              onMouseMove={() => setIndex(i)}
              onClick={() => choose(item)}
              className={`flex h-9 items-center gap-3 rounded-md px-3 ${i === index ? "bg-raised" : ""}`}
            >
              {item.icon}
              <span className="max-w-[70%] shrink-0 truncate">
                {item.pieces?.map(([text, hit], n) =>
                  hit ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the same words can come twice
                    <mark key={n} className="bg-transparent font-semibold text-text">
                      {text}
                    </mark>
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the same words can come twice
                    <span key={n} className="text-muted">
                      {text}
                    </span>
                  ),
                ) ?? item.title}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm text-muted">{item.detail}</span>
              {item.keys && <Keys keys={item.keys} />}
            </div>
          </Fragment>
        ))}
      </div>
      {(items.length === 0 || note) && (
        <p role="status" className="px-4 pt-1 pb-4 text-muted">
          {files === null
            ? "Reading the project's files…"
            : items.length === 0 && !note
              ? "Nothing matches. Try fewer letters."
              : note}
        </p>
      )}
    </dialog>
  );
}

export function Overlays() {
  const dialog = useApp((s) => s.dialog);
  const palette = useApp((s) => s.palette);
  const projectId = useApp((s) => s.project?.id);
  const notices = useApp((s) => s.notices);
  return (
    <>
      {palette &&
        (typeof palette === "string" ? (
          <Palette key={palette} mode={palette} projectId={projectId} />
        ) : (
          <Palette key="attach" mode="files" attachTo={palette.attach} projectId={projectId} />
        ))}
      {dialog && <Dialog key={dialog.title} request={dialog} />}
      <div className="pointer-events-none fixed top-[60px] left-1/2 z-40 flex w-[420px] max-w-[80vw] -translate-x-1/2 flex-col items-center gap-2">
        {notices.map((n) => (
          <div
            key={n.id}
            role={n.kind === "error" ? "alert" : "status"}
            className="float-in pointer-events-auto flex max-w-full items-start gap-2 rounded-lg border border-rule bg-raised py-1.5 pr-1.5 pl-3 shadow-float"
          >
            {n.kind === "error" ? (
              <CircleAlert size={16} className="mt-1.5 shrink-0 text-danger" aria-hidden="true" />
            ) : (
              <CircleCheck size={16} className="mt-1.5 shrink-0 text-text" aria-hidden="true" />
            )}
            <p className="selectable min-w-0 flex-1 py-1 break-words">{n.text}</p>
            <IconButton label="Dismiss" onClick={() => dismiss(n.id)}>
              <X size={14} />
            </IconButton>
          </div>
        ))}
      </div>
    </>
  );
}
