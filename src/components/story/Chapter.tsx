import { Check, CircleAlert, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { Live, Looked, Run, Task } from "../../lib/api";
import type { Knob } from "../../lib/playKnobs";
import {
  brokenIn,
  type Making,
  patience,
  plainFacts,
  shortAnswer,
  type Thing,
} from "../../lib/playSteps";
import { type Chapter, changedIn } from "../../lib/story";
import { goToVersion, startRun } from "../../state/agent";
import { mayStart, settled, useApp } from "../../state/store";
import { Shot } from "../Pictures";
import { showsCard } from "../ProgramCard";
import { PlainQuestion } from "../play/PlainQuestion";
import { Trouble } from "../play/Trouble";
import { Button, Logo } from "../ui";
import { Fresh } from "./Controls";

/** How long something is going on, looked at every second. */
function useWaited(since: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, now - since);
}

const Tick = ({ ok = true }: { ok?: boolean }) => (
  <span className="grid size-4 shrink-0 place-items-center">
    {ok ? (
      <Check size={16} strokeWidth={1.75} className="pop text-added" aria-label="Works" />
    ) : (
      <CircleAlert size={16} strokeWidth={1.75} className="text-warn" aria-label="Not yet" />
    )}
  </span>
);

/** What is done and what is going on. Every line stands for something that really happened. */
function Doing({
  all,
  first,
  run,
  live,
}: {
  all: Making[];
  first: boolean;
  run: Run;
  live: Live | null;
}) {
  const waited = useWaited(run.started);
  const pause = live?.waits_until ? Math.ceil((live.waits_until - Date.now()) / 1000) : 0;
  const word = pause > 0 ? null : patience(waited, first);
  return (
    <div>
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
    </div>
  );
}

/** What the app itself saw. Nothing here comes from the model. */
const Checked = ({ seen, roomy }: { seen: Looked; roomy: boolean }) => (
  <ul
    aria-label="What the app checked"
    className={`text-sm text-muted ${roomy ? "grid gap-1.5" : "flex flex-wrap gap-x-4 gap-y-1"}`}
  >
    {plainFacts(seen).map((f) => (
      <li key={f.text} className="flex items-start gap-2">
        <Tick ok={f.ok} />
        {f.text}
      </li>
    ))}
  </ul>
);

const Wish = ({ text }: { text: string }) => (
  <p className="selectable line-clamp-4 max-w-[85%] justify-self-end rounded-lg rounded-br-sm bg-fill px-3 py-2 text-pretty break-words">
    {text}
  </p>
);

export interface ChapterProps {
  task: Task;
  chapter: Chapter;
  live: Live | null;
  /** What was done so far, for the list while it works. */
  doing: Making[];
  /** It is about the first version. */
  first: boolean;
  /** What the app saw after the last change. */
  seen: Looked | null;
  /** It was taken back. */
  taken: boolean;
  /** The version to go back to when the cat got stuck, and whether that was done. */
  back: number | null;
  wentBack: boolean;
  fresh: Knob[];
  turn: (id: string, value: Knob["value"]) => void;
  edit: (id: string) => void;
  starter: string | undefined;
  thing: Thing;
  roomy: boolean;
  /** Shows the whole conversation. */
  whole: () => void;
}

/** The newest wish, what the cat made of it, and what can be done with that. */
export function Newest(props: ChapterProps) {
  const { task, chapter, live, doing, first, seen, taken, back, wentBack, fresh, thing } = props;
  const { roomy, whole } = props;
  const { run, wishes, steps, version, before } = chapter;
  const may = useApp((s) => mayStart(s, task.id));
  const free = useApp((s) => settled(s, task.id));
  const queued = useApp((s) => s.queued[task.id]);
  const [going, setGoing] = useState(false);
  const go = async (to: number) => {
    setGoing(true);
    await goToVersion(task.id, to);
    setGoing(false);
  };
  const active = run?.state === "working" || run?.state === "waiting";
  const asks =
    active &&
    steps.findLast(
      (s) => s.body.kind === "tool" && (s.body.state === "waiting" || showsCard(s.body)),
    );
  const end = steps.findLast((s) => s.body.kind === "say")?.body;
  const answer = end?.kind === "say" ? shortAnswer(end.text) : "";
  const done = run?.state === "done";
  const broken =
    seen && brokenIn(steps, steps.findLast((s) => s.body.kind === "tool" && s.body.looked)?.run);
  const changed = changedIn(steps);
  const how = !changed ? null : first ? `Your ${thing} is ${broken ? "here" : "ready"}` : "Changed";
  const but = broken ? `, but something ${broken.badly ? "broke" : "does not work yet"}` : "";
  const takes = !active && !!version && !taken && before !== null && !(back !== null && !wentBack);

  return (
    <section aria-label="What you said, and what came of it" className="grid grid-cols-1 gap-3">
      {wishes.map((text) => (
        <Wish key={text} text={text} />
      ))}
      <div className={roomy ? "grid grid-cols-[24px_minmax(0,1fr)] gap-3" : "grid grid-cols-1"}>
        {roomy && (
          <span className="mt-px">
            <Logo />
          </span>
        )}
        <div className="grid min-w-0 grid-cols-1 gap-3 [&>section]:my-0">
          {asks && asks.body.kind === "tool" ? (
            <PlainQuestion key={asks.id} task={task.id} step={asks.id} body={asks.body} />
          ) : active && run ? (
            <>
              <Doing key={run.id} all={doing} first={first} run={run} live={live} />
              {queued?.map((text) => (
                <p key={text} className="text-sm text-muted">
                  It reads this next: {text}
                </p>
              ))}
            </>
          ) : taken && !wentBack ? (
            <p className="text-pretty text-muted">
              Taken back. Your {thing} is as it was before this.
            </p>
          ) : done ? (
            <div className="rise grid gap-3">
              {seen?.picture && (
                <Shot
                  name={seen.picture}
                  label={`Your ${thing} after this change`}
                  className={`w-full rounded-lg ring-1 ring-rule ring-inset ${roomy ? "" : "h-26"}`}
                />
              )}
              {(how || answer) && (
                <p className="selectable text-pretty break-words">
                  {how && (
                    <strong className="font-semibold">
                      {how}
                      {but}.{" "}
                    </strong>
                  )}
                  {answer}
                </p>
              )}
              {seen && changed && <Checked seen={seen} roomy={roomy} />}
            </div>
          ) : wentBack ? (
            <p className="text-pretty">
              You are back at the version that worked. Say it in other words, and the cat tries
              again.
            </p>
          ) : run ? (
            <Trouble task={task.id} run={run} back={back} />
          ) : (
            !task.state && (
              <div className="flex items-center justify-between gap-3 text-muted">
                Not started yet
                <Button kind="primary" disabled={!may} onClick={() => startRun(task.id)}>
                  Start
                </Button>
              </div>
            )
          )}
          {!active && !taken && fresh.length > 0 && (
            <Fresh
              knobs={fresh}
              resting={false}
              turn={props.turn}
              edit={props.edit}
              starter={props.starter}
              roomy={roomy}
            />
          )}
          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            {done && broken && !taken && (
              <Button
                disabled={!may}
                onClick={() =>
                  startRun(task.id, `Something in it is broken: ${broken.what}. Repair it.`)
                }
              >
                Repair it
              </Button>
            )}
            {takes && (
              <Button busy={going} disabled={!free} onClick={() => go(before)}>
                <Undo2 size={16} strokeWidth={1.75} />
                Take it back
              </Button>
            )}
            {taken && version && !active && (
              <Button busy={going} disabled={!free} onClick={() => go(version.run)}>
                Bring it back
              </Button>
            )}
            {steps.some((s) => s.body.kind === "say") && (
              <Button kind="quiet" className="font-normal" onClick={whole}>
                Whole chat
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
