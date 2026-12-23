import { BookOpen } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import { api, type Prompt, type Run, type Skill, type Task } from "../lib/api";
import { search } from "../lib/fuzzy";
import { baseName, parentOf } from "../lib/paths";
import { changeDraft, chooseWay, newTask } from "../state/actions";
import { copyConversation, makeRoom, undoRun } from "../state/agent";
import { openPanel } from "../state/panel";
import { set, useApp } from "../state/store";
import { FileIcon } from "./FileIcon";

interface Hit {
  id: string;
  title: string;
  detail: string;
  icon?: ReactNode;
  run: () => unknown;
}

const INIT =
  "Look at this project and write an AGENTS.md at the top of it, for coding agents that work here later. Keep it under 60 lines: what the project is, how its folders are organised, how to run and test it, and the rules its code follows. Only write what you have seen in the files.";

const openSettings = (page: string) => set({ view: "settings", settingsPage: page });

/** What can be done from the message box. Only offers what is possible right now. */
function slashCommands(
  task?: Task,
  run?: Run,
): { name: string; detail: string; run: () => unknown }[] {
  const idle = task && run && run.ended !== null;
  return [
    ...(idle
      ? [
          {
            name: "compact",
            detail: "Shrink the conversation, so there is room again",
            run: () => makeRoom(task.id),
          },
          {
            name: "review",
            detail: "See everything this chat changed",
            run: () => openPanel("changes", task.id),
          },
          {
            name: "undo",
            detail: "Undo what the last run changed",
            run: () => undoRun(task.id, run.id, false),
          },
          {
            name: "copy",
            detail: "Copy the whole conversation",
            run: () => copyConversation(task.id),
          },
          {
            name: "context",
            detail: "See exactly what the model gets",
            run: () => set({ modelView: task.id }),
          },
        ]
      : []),
    {
      name: "plan",
      detail: "Plan first: it proposes, and changes nothing",
      run: () => chooseWay("plan"),
    },
    {
      name: "init",
      detail: "Write an AGENTS.md that explains the project to agents",
      run: () => {
        newTask();
        changeDraft("new", { request: INIT });
      },
    },
    {
      name: "commit",
      detail: "Commit changes with Git",
      run: () => set({ committing: true }),
    },
    { name: "new", detail: "Start a new chat", run: newTask },
    { name: "usage", detail: "Tokens, time and changes so far", run: () => openSettings("usage") },
    {
      name: "memory",
      detail: "See and change the notes kept for this project",
      run: () => openSettings("agent"),
    },
    {
      name: "instructions",
      detail: "Tell the agent how to work",
      run: () => openSettings("agent"),
    },
    { name: "settings", detail: "Open the settings", run: () => openSettings("general") },
  ];
}

/** One command for each name: the project's own first, then those for all, then files. */
export function ownCommands(all: Prompt[]): Prompt[] {
  const seen = new Set<string>();
  return all.filter((p) => !seen.has(p.name) && seen.add(p.name));
}

/** The word before the cursor, if it starts with @, or the whole text if it starts with /. */
export function trigger(text: string, at: number) {
  const before = text.slice(0, at);
  const file = /(?:^|\s)@([^\s@]*)$/.exec(before);
  if (file)
    return { kind: "file" as const, word: file[1] ?? "", from: at - (file[1] ?? "").length - 1 };
  const command = /^\/([a-z0-9-]*)$/.exec(before);
  return command && text.length === at
    ? { kind: "command" as const, word: command[1] ?? "", from: 0 }
    : null;
}

/**
 * A list above the message box: files after "@", commands after "/". Returns the
 * list and a key handler; the handler says whether it used the key.
 */
export function useSuggest({
  text,
  at,
  task,
  run,
  insert,
}: {
  text: string;
  /** Where the cursor is, or null when the box does not have the keyboard. */
  at: number | null;
  task?: Task;
  run?: Run;
  /** Puts something in the place of the typed word. */
  insert: (from: number, to: number, value: string, file?: string) => void;
}) {
  const project = useApp((s) => s.project?.id);
  const found = at === null ? null : trigger(text, at);
  const kind = found?.kind;
  const [files, setFiles] = useState<string[]>([]);
  const [own, setOwn] = useState<Prompt[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const chosen = useApp((s) => s.settings.skills);
  const [index, setIndex] = useState(0);
  const [closed, setClosed] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== "file" || project === undefined) return;
    api.indexFiles(project).then(
      (i) => setFiles(i.files),
      () => {},
    );
  }, [kind, project]);
  useEffect(() => {
    if (kind !== "command" || project === undefined) return;
    api.prompts(project).then(setOwn, () => {});
    api.skills(project, chosen).then(
      (all) => setSkills(all.filter((s) => s.on)),
      () => {},
    );
  }, [kind, project, chosen]);
  const key = found ? `${found.kind}${found.from}${found.word}` : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new word starts at the top again
  useEffect(() => setIndex(0), [key]);

  const hits = useMemo<Hit[]>(() => {
    if (!found || at === null) return [];
    if (found.kind === "file") {
      return search(found.word, files, (f) => f, 7).map((f) => ({
        id: f,
        title: baseName(f),
        detail: parentOf(f),
        icon: <FileIcon name={f} />,
        run: () => insert(found.from, at, `${f} `, f),
      }));
    }
    const apps = slashCommands(task, run)
      .filter((c) => c.name.startsWith(found.word))
      .map((c) => ({
        id: c.name,
        title: `/${c.name}`,
        detail: c.detail,
        run: () => {
          insert(0, at, "");
          return c.run();
        },
      }));
    // The user's own: they only fill the box, to be read and sent.
    const mine = ownCommands(own)
      .filter((c) => c.name.startsWith(found.word))
      .map((c) => ({
        id: `own-${c.name}`,
        title: `/${c.name}`,
        detail: c.detail,
        run: () => insert(0, at, c.text),
      }));
    const taken = new Set([...mine, ...apps].map((h) => h.title));
    const jobs = skills
      .filter((s) => s.name.startsWith(found.word) && !taken.has(`/${s.name}`))
      .map((s) => ({
        id: `skill-${s.name}`,
        title: `/${s.name}`,
        detail: s.detail,
        icon: <BookOpen size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
        run: () => insert(0, at, `Use the skill ${s.name}. `),
      }));
    return [...mine, ...apps, ...jobs];
  }, [found, at, files, own, skills, task, run, insert]);

  const open = hits.length > 0 && closed !== key;
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) setIndex((index + step + hits.length) % hits.length);
    else if (e.key === "Enter" || e.key === "Tab") void hits[index]?.run();
    else if (e.key === "Escape") setClosed(key);
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  const list = open && (
    <div
      role="listbox"
      aria-label={kind === "file" ? "Files" : "Commands"}
      className="float-in absolute inset-x-0 bottom-full z-20 mb-2 max-h-[min(26rem,55vh)] overflow-y-auto rounded-lg border border-rule bg-raised p-1 shadow-float"
    >
      {hits.map((h, i) => (
        <button
          key={h.id}
          role="option"
          aria-selected={i === index}
          ref={i === index ? (e) => e?.scrollIntoView({ block: "nearest" }) : undefined}
          type="button"
          tabIndex={-1}
          // Pressing the mouse must not take the keyboard from the message box.
          onMouseDown={(e) => e.preventDefault()}
          // Not "enter": the list may open under a mouse that is resting.
          onMouseMove={() => setIndex(i)}
          onClick={() => h.run()}
          className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left active:bg-press ${i === index ? "bg-hover" : ""}`}
        >
          {h.icon}
          <span className="shrink-0">{h.title}</span>
          <span className="min-w-0 flex-1 truncate text-muted">{h.detail}</span>
        </button>
      ))}
    </div>
  );
  return { list, onKeyDown };
}
