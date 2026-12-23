import { Check, ChevronDown, CircleAlert } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { Live, Run, Step, Task } from "../../lib/api";
import {
  type Broken,
  brokenIn,
  type Making,
  patience,
  plainFacts,
  shortAnswer,
  type Thing,
} from "../../lib/playSteps";
import { startRun } from "../../state/agent";
import { mayStart, useApp } from "../../state/store";
import { Button, Logo, linkStyle } from "../ui";
import { PlainQuestion } from "./PlainQuestion";
import { Trouble } from "./Trouble";

/** How long something is going on, looked at every second. */
function useWaited(since: number | undefined): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (since === undefined) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return since === undefined ? 0 : Math.max(0, now - since);
}

const Tick = ({ ok = true }: { ok?: boolean }) => (
  <span className="grid size-4 shrink-0 place-items-center">
    {ok ? (
      <Check size={16} strokeWidth={2.25} className="pop text-added" aria-label="Done" />
    ) : (
      <CircleAlert size={16} strokeWidth={1.75} className="text-warn" aria-label="Not yet" />
    )}
  </span>
);

/** What is done and what is going on. Every line stands for something that really happened. */
function Steps({ all, first, run, live }: StepsProps) {
  const waited = useWaited(run.started);
  const pause = live?.waits_until ? Math.ceil((live.waits_until - Date.now()) / 1000) : 0;
  const word = pause > 0 ? null : patience(waited, first);
  return (
    <>
      <ul aria-live="polite" className="grid">
        {all.map((m) => (
          <li
            key={`${m.id}-${m.text}`}
            className={`rise flex min-h-8 items-center gap-3 ${m.done ? "text-muted" : ""}`}
          >
            {m.done ? (
              <Tick />
            ) : (
              <span className="grid size-4 shrink-0 place-items-center">
                <span className="beat" />
              </span>
            )}
            {m.text}
          </li>
        ))}
      </ul>
      {pause > 0 && (
        <p className="mt-1 text-sm text-pretty text-muted">
          The cat needs a short break. It goes on in {pause} s.
        </p>
      )}
      {word && <p className="rise mt-1 text-sm text-pretty text-muted">{word}</p>}
    </>
  );
}
interface StepsProps {
  all: Making[];
  first: boolean;
  run: Run;
  live: Live | null;
}

/** How it came out, in a few words. */
const outcome = (broken: Broken | null, first: boolean, thing: Thing) =>
  broken
    ? `${first ? `Your ${thing} is here` : "Changed"}, but something ${broken.badly ? "broke" : "does not work yet"}`
    : first
      ? `Your ${thing} is ready`
      : "Changed";

function Outcome({
  broken,
  first,
  thing,
}: {
  broken: Broken | null;
  first: boolean;
  thing: Thing;
}) {
  return (
    <>
      {broken ? (
        <CircleAlert size={16} strokeWidth={1.75} className="shrink-0 text-warn" />
      ) : (
        <Logo />
      )}
      {outcome(broken, first, thing)}
    </>
  );
}

function Repair({ task, what }: { task: number; what: string }) {
  const free = useApp((s) => mayStart(s, task));
  return (
    <Button
      disabled={!free}
      onClick={() => startRun(task, `Something in it is broken: ${what}. Repair it.`)}
    >
      Repair it
    </Button>
  );
}

/** All of it in one line, for a low window: the knobs need the room. */
export function TalkLine({ task, run, steps, first, thing, open, toggle }: TalkLineProps) {
  const broken = brokenIn(steps, run.id);
  return (
    <div className="flex min-h-8 shrink-0 items-center gap-2 py-1 text-sm">
      <span className="flex min-w-0 flex-1 items-center gap-2 leading-tight font-semibold">
        <Outcome broken={broken} first={first} thing={thing} />
      </span>
      {broken && !open && <Repair task={task.id} what={broken.what} />}
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Close what the cat said" : "Show what the cat said"}
        data-tip={open ? "Close what the cat said" : "Show what the cat said"}
        onClick={toggle}
        className="grid size-8 shrink-0 place-items-center rounded-md text-muted answers hover:text-text"
      >
        <ChevronDown size={16} strokeWidth={1.75} className={open ? "" : "rotate-180"} />
      </button>
    </div>
  );
}
interface TalkLineProps {
  task: Task;
  run: Run;
  steps: Step[];
  first: boolean;
  thing: Thing;
  open: boolean;
  toggle: () => void;
}

/** What was wished for last, and what came of it. The rest is one click away. */
export function Talk({
  task,
  run,
  steps,
  live,
  all,
  first,
  back,
  wentBack,
  thing,
  more,
}: TalkProps) {
  const free = useApp((s) => mayStart(s, task.id));
  const queued = useApp((s) => s.queued[task.id]);
  const said = steps.findLast((s) => s.body.kind === "user")?.body;
  const wish = said?.kind === "user" ? said.text : task.request;
  const own = run ? steps.filter((s) => s.run === run.id) : [];
  const active = run?.state === "working" || run?.state === "waiting";
  const asks = own.findLast((s) => s.body.kind === "tool" && s.body.state === "waiting");
  const end = own.findLast((s) => s.body.kind === "say")?.body;
  const answer = !active && end?.kind === "say" ? shortAnswer(end.text) : "";
  const changed = own.some(
    ({ body: b }) => b.kind === "tool" && b.state === "done" && !!b.files?.length,
  );
  const looked = own.findLast((s) => s.body.kind === "tool" && s.body.looked)?.body;
  const seen = looked?.kind === "tool" ? looked.looked : undefined;
  const broken = brokenIn(own, run?.id);
  return (
    <section aria-label="What you said, and what came of it" className="grid gap-3">
      <Wish>{wish.split("\n\nPointed at in ")[0]}</Wish>
      {asks?.body.kind === "tool" ? (
        <PlainQuestion key={asks.id} task={task.id} step={asks.id} body={asks.body} />
      ) : active && run ? (
        <div>
          <Steps all={all} first={first} run={run} live={live} />
          {queued?.map((text) => (
            <p key={text} className="mt-2 text-sm text-muted">
              It reads this next: {text}
            </p>
          ))}
        </div>
      ) : run ? (
        <div>
          {run.state === "done" && changed && (
            <div data-end className="rise mb-1 flex min-h-8 items-center gap-2">
              <p className="flex min-w-0 flex-1 items-center gap-2 font-semibold">
                <Outcome broken={broken} first={first} thing={thing} />
              </p>
              {broken && <Repair task={task.id} what={broken.what} />}
            </div>
          )}
          {answer && run.state === "done" && (
            <p data-end className="selectable text-pretty break-words">
              {answer}
            </p>
          )}
          {seen && changed && run.state === "done" && (
            <ul aria-label="What came out" className="mt-2 grid gap-1 text-sm text-muted">
              {plainFacts(seen).map((f) => (
                <li key={f.text} data-end className="flex items-start gap-2">
                  <Tick ok={f.ok} />
                  {f.text}
                </li>
              ))}
            </ul>
          )}
          {run.state !== "done" &&
            (wentBack ? (
              <p className="text-pretty">
                You are back at the version that worked. Say it in other words, and the cat tries
                again.
              </p>
            ) : (
              <Trouble task={task.id} run={run} back={back} />
            ))}
        </div>
      ) : (
        !task.state && (
          <div className="flex items-center justify-between gap-3 text-muted">
            Not started yet
            <Button kind="primary" disabled={!free} onClick={() => startRun(task.id)}>
              Start
            </Button>
          </div>
        )
      )}
      {steps.some((s) => s.body.kind === "say") && (
        <button type="button" onClick={more} className={`${linkStyle} justify-self-start text-sm`}>
          Show the whole chat
        </button>
      )}
    </section>
  );
}
interface TalkProps {
  task: Task;
  run: Run | undefined;
  steps: Step[];
  live: Live | null;
  /** What was done so far, for the list while it works. */
  all: Making[];
  /** It is about the first version. */
  first: boolean;
  /** The version to go back to when it got stuck. */
  back: number | null;
  /** That was done. */
  wentBack: boolean;
  thing: Thing;
  /** Shows the whole conversation. */
  more: () => void;
}

const Wish = ({ children }: { children: ReactNode }) => (
  <p
    data-end
    className="selectable line-clamp-3 max-w-[92%] justify-self-end rounded-lg rounded-br-sm bg-fill px-3 py-2 text-pretty break-words"
  >
    {children}
  </p>
);
