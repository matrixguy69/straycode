import {
  BookOpen,
  Bug,
  ChevronRight,
  FileText,
  FlaskConical,
  Palette,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import type { Task } from "../lib/api";
import { agoText, greeting } from "../lib/time";
import { changeDraft, focusComposer, openTask, taskName } from "../state/actions";
import { useApp } from "../state/store";
import { unfinished } from "../state/taskGroups";
import { PerchedPet } from "./Pet";
import { PromptBox } from "./PromptBox";
import { StatusDot, useStanding } from "./standing";

const starters = [
  {
    title: "Build a small page",
    about: "You see it in the preview",
    icon: Sparkles,
    text: "Build a small, good-looking web page in this project. First ask me in one sentence what it should be about.",
  },
  {
    title: "Explain this project",
    about: "What it does, file by file",
    icon: BookOpen,
    text: "Explain what this project does and how its files fit together, for someone new to it.",
  },
  {
    title: "Find a bug",
    about: "And how to fix it",
    icon: Bug,
    text: "Look for a bug in this project. Explain it and how you would fix it before changing anything.",
  },
  {
    title: "Write tests",
    about: "For the code that matters",
    icon: FlaskConical,
    text: "Write tests for the most important code in this project, and run them.",
  },
  {
    title: "Make it look better",
    about: "Spacing, colours, small screens",
    icon: Palette,
    text: "Look at how this project looks on screen and make it better: spacing, colours, readable text and small screens. Keep what it does.",
  },
  {
    title: "Write a README",
    about: "So others can start",
    icon: FileText,
    text: "Write a short README for this project: what it is, how to start it and how it is built. Check the files first.",
  },
];

function Open({ task }: { task: Task }) {
  const { kind, text } = useStanding(task);
  return (
    <li>
      <button
        type="button"
        onClick={() => openTask(task.id)}
        className="group flex h-10 w-full items-center gap-3 rounded-md px-3 text-left transition-colors hover:bg-hover"
      >
        <StatusDot kind={kind} />
        <span className="min-w-0 flex-1 truncate">{taskName(task)}</span>
        <span className="shrink-0 text-sm text-muted">
          {text}, {agoText(task.updated)}
        </span>
        <ChevronRight
          size={14}
          className="shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </button>
    </li>
  );
}

/** A new task: one box, a few ways to begin, and what is still open. */
export function Home() {
  const project = useApp((s) => s.project?.name);
  const tasks = useApp((s) => s.tasks);
  const seen = useApp((s) => s.seen);
  const [hello] = useState(() => greeting(new Date().getHours()));
  const open = unfinished(tasks, seen);
  const recent = [...tasks]
    .filter((t) => !open.includes(t))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, Math.max(0, 4 - open.length));
  const ideas = useApp((s) => s.settings.starters);
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col justify-center px-6 pt-8 pb-[10vh]">
        <div className="px-1 pb-5 @min-[521px]:pr-28">
          <p className="text-lg text-muted">{hello}</p>
          <h1 className="text-2xl font-semibold text-balance break-words">
            What should we do in {project}?
          </h1>
        </div>
        <div className="@max-[520px]:hidden">
          <PerchedPet roam={0.25} />
        </div>
        <PromptBox
          below={
            <ul
              aria-label="Ways to start"
              className="mt-3 grid grid-cols-3 gap-2 @max-[640px]:grid-cols-2"
            >
              {(ideas ? starters : []).map((s) => (
                <li key={s.title}>
                  <button
                    type="button"
                    data-tip={s.text}
                    onClick={() => {
                      changeDraft("new", { request: s.text });
                      focusComposer();
                    }}
                    className="group flex h-full w-full items-start gap-2.5 rounded-lg border border-rule bg-box/60 px-3 py-2.5 text-left transition-colors hover:border-edge hover:bg-box"
                  >
                    <s.icon
                      size={15}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0 text-muted transition-colors group-hover:text-track"
                    />
                    <span className="min-w-0">
                      <span className="block truncate">{s.title}</span>
                      <span className="block truncate text-sm text-muted">{s.about}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          }
        />
        {open.length > 0 && (
          <section aria-label="Still open" className="mt-9">
            <h2 className="mb-1 px-3 text-sm text-muted">Still open</h2>
            <ul>
              {open.map((t) => (
                <Open key={t.id} task={t} />
              ))}
            </ul>
          </section>
        )}
        {recent.length > 0 && (
          <section aria-label="Lately" className="mt-9">
            <h2 className="mb-1 px-3 text-sm text-muted">Lately</h2>
            <ul>
              {recent.map((t) => (
                <Open key={t.id} task={t} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
