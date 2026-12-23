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
import { STARTERS, type Starter } from "../lib/starters";
import { agoText, greeting } from "../lib/time";
import {
  changeDraft,
  focusComposer,
  getOllama,
  openSample,
  openServices,
  openStarter,
  openTask,
  taskName,
} from "../state/actions";
import { autoPlaces } from "../state/models";
import { set, useApp } from "../state/store";
import { unfinished } from "../state/taskGroups";
import { PerchedPet } from "./Pet";
import { MadeCard, useMade } from "./Places";
import { Poster } from "./Poster";
import { PromptBox } from "./PromptBox";
import { StatusDot, useStanding } from "./standing";
import { Button, linkStyle } from "./ui";

/** What anybody can ask, without a folder. */
const talks = [
  {
    title: "Make a small game",
    text: "Make a small game I can play with the arrow keys",
  },
  {
    title: "Help me revise",
    text: "Help me revise for a test. First ask me which subject and what is in it, then quiz me one question at a time.",
  },
  {
    title: "Explain something",
    text: "Explain this to me in simple words, with an example: ",
  },
  {
    title: "Give me ideas",
    text: "Give me five ideas for something fun I could build in an afternoon. I am a beginner.",
  },
  {
    title: "Fix my text",
    text: "Correct the spelling and grammar of this text and tell me what was wrong:\n\n",
  },
];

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

/** Shown until there is any model to use: the free way in comes first. */
function StartFree() {
  const ollama = useApp((s) => s.ollama);
  const services = useApp((s) => s.services);
  const hasModel = autoPlaces({ ollama, services }).length > 0 || !!services?.connected.length;
  if (!services || hasModel) return null;
  const link = linkStyle;
  return (
    <section
      aria-label="Start free"
      className="mt-4 grid gap-3 rounded-lg border border-edge bg-box p-4"
    >
      <div className="flex items-start gap-3">
        <Sparkles size={18} className="mt-0.5 shrink-0 text-text" aria-hidden />
        <div className="grid gap-1">
          <h2 className="font-semibold">Free models, no account needed</h2>
          <p className="text-pretty text-muted">
            Start right away with Kilo Gateway's free models: no key, no card. Or sign in to
            OpenRouter for more of them. Both are for people aged 18 or older and limit free use.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-[30px]">
        <Button kind="primary" onClick={() => set({ connecting: "kilo" })}>
          Start free
        </Button>
        <button type="button" className={link} onClick={() => set({ connecting: "openrouter" })}>
          Sign in with OpenRouter
        </button>
        <button type="button" className={link} onClick={openServices}>
          All services
        </button>
        <button type="button" className={link} onClick={getOllama}>
          Models on this PC
        </button>
      </div>
    </section>
  );
}

const Title = ({ text, more, onMore }: { text: string; more: string; onMore: () => void }) => (
  <div className="mb-2.5 flex items-baseline justify-between px-0.5">
    <h2 className="font-pixel text-3xl leading-none">{text}</h2>
    <button
      type="button"
      onClick={onMore}
      className="rounded-sm text-muted transition-colors hover:text-text"
    >
      {more}
    </button>
  </div>
);

/** A starter among the things that were made, as large as those. */
function Small({ starter: s }: { starter: Starter }) {
  const opening = useApp((st) => st.opening);
  return (
    <button
      type="button"
      disabled={opening}
      onClick={() => openStarter(s.id)}
      className="tile group block w-full overflow-hidden rounded-lg border border-rule bg-box text-left"
    >
      <span className="block aspect-[16/10] overflow-hidden border-b border-rule">
        <Poster id={s.id} className="transition-transform duration-300 group-hover:scale-[1.04]" />
      </span>
      <span className="block px-3 py-2.5">
        <span className="block truncate">{s.title}</span>
        <span className="block truncate text-sm text-muted">{s.about}</span>
      </span>
    </button>
  );
}

/** What was made lately, or what could be made first: never an empty page. */
function Lately() {
  const made = useMade();
  if (made === null) return null;
  const grid = "grid grid-cols-4 gap-3 @max-[760px]:grid-cols-2";
  if (made.length)
    return (
      <section aria-label="Made lately" className="mt-9">
        <Title text="Made lately" more="Open library" onMore={() => set({ view: "library" })} />
        <ul className={grid}>
          {made.slice(0, 4).map((m) => (
            <li key={`${m.project}/${m.page}`}>
              <MadeCard made={m} />
            </li>
          ))}
          {STARTERS.slice(0, Math.max(0, 4 - made.length)).map((s) => (
            <li key={s.id}>
              <Small starter={s} />
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <section aria-label="Play one of these" className="mt-9">
      <Title
        text="Play one, then change it"
        more="All starters"
        onMore={() => set({ view: "starters" })}
      />
      <ul className={grid}>
        {STARTERS.slice(0, 4).map((s) => (
          <li key={s.id}>
            <Small starter={s} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const fill = (text: string) => {
  changeDraft("new", { request: text });
  focusComposer();
};

const chip =
  "flex h-8 items-center gap-2 rounded-md bg-raised px-3 text-left transition-[background-color,transform] hover:bg-fill-hover active:scale-[0.98]";

/** Something new: one box, a few ways to begin, and what is still open. */
export function Home() {
  const project = useApp((s) => s.project);
  const tasks = useApp((s) => s.tasks);
  const seen = useApp((s) => s.seen);
  const [hello] = useState(() => greeting(new Date().getHours()));
  const open = unfinished(tasks, seen);
  const recent = [...tasks]
    .filter((t) => !open.includes(t))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, Math.max(0, 4 - open.length));
  const ideas = useApp((s) => s.settings.starters);
  const first = useApp((s) => s.projects.length === 0);
  const chats = !!project?.chats;
  // Just made from a starter: what could be different about it?
  const starter = useApp((s) => STARTERS.find((x) => x.id === s.starter));
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[800px] flex-col px-6 pt-[clamp(28px,15vh,132px)] pb-10">
        <h1 className="pb-5 pl-0.5 font-pixel text-4xl text-balance break-words @min-[521px]:pr-28 @max-[640px]:text-3xl">
          {chats
            ? `${hello}${hello.endsWith("?") ? "" : "."} What's up?`
            : starter
              ? "Play it. Then change it."
              : `What should we do in ${project?.name}?`}
        </h1>
        <div className="@max-[520px]:hidden">
          <PerchedPet roam={0.25} size={4} />
        </div>
        <PromptBox
          below={
            <>
              <StartFree />
              {ideas && (
                <ul aria-label="Ways to start" className="mt-4 flex flex-wrap items-center gap-2">
                  {starter?.ideas.map((text) => (
                    <li key={text}>
                      <button type="button" onClick={() => fill(text)} className={chip}>
                        {text}
                      </button>
                    </li>
                  ))}
                  {starter
                    ? null
                    : chats
                      ? talks.map((s) => (
                          <li key={s.title}>
                            <button
                              type="button"
                              data-tip={s.text.trim()}
                              onClick={() => fill(s.text)}
                              className={chip}
                            >
                              {s.title}
                            </button>
                          </li>
                        ))
                      : starters.map((s) => (
                          <li key={s.title}>
                            <button
                              type="button"
                              data-tip={s.about}
                              onClick={() => fill(s.text)}
                              className={chip}
                            >
                              <s.icon
                                size={14}
                                strokeWidth={1.75}
                                className="shrink-0 text-muted"
                              />
                              {s.title}
                            </button>
                          </li>
                        ))}
                  {chats && first && (
                    <li>
                      <button
                        type="button"
                        data-tip="A small web page to play with"
                        onClick={openSample}
                        className={chip}
                      >
                        <FlaskConical
                          size={14}
                          strokeWidth={1.75}
                          className="shrink-0 text-muted"
                        />
                        Try the sample project
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </>
          }
        />
        {open.length > 0 && !chats && (
          <section aria-label="Still open" className="mt-9">
            <h2 className="mb-1.5 pl-0.5 font-pixel text-3xl">Still open</h2>
            <ul className="-mx-2.5">
              {open.map((t) => (
                <Open key={t.id} task={t} />
              ))}
            </ul>
          </section>
        )}
        {chats && <Lately />}
        {recent.length > 0 && !chats && (
          <section aria-label="Lately" className="mt-9">
            <h2 className="mb-1.5 pl-0.5 font-pixel text-3xl">Lately</h2>
            <ul className="-mx-2.5">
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
