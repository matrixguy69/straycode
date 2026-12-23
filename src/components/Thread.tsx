import { ArrowDown, ChevronDown, ChevronRight, History } from "lucide-react";
import {
  type CSSProperties,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Run, Step, Task } from "../lib/api";
import { current, type Piece, parts } from "../lib/conversation";
import { selecting } from "../lib/selecting";
import { count } from "../lib/time";
import { NARROW } from "../state/actions";
import { isActive, loadHistory, startRun } from "../state/agent";
import { findModel, useModels } from "../state/models";
import { frontOf } from "../state/panel";
import { hasFolder, mayStart, set, useApp } from "../state/store";
import { OwnCopy } from "./OwnCopy";
import { Party } from "./Party";
import { PerchedPet } from "./Pet";
import { PromptBox } from "./PromptBox";
import { Plan, RunSteps, Said } from "./RunSteps";
import { useStanding } from "./standing";
import { Button } from "./ui";

/** Keeps the newest step in sight, unless the user has scrolled up to read. */
function useFollow(area: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>) {
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    // Only the user leaves the end: by wheel, touch, keys or the scroll bar.
    // Scrolling that the browser does by itself while the page changes must
    // not stop the conversation from following.
    let touched = 0;
    const mark = () => {
      touched = performance.now();
    };
    const onScroll = () => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      if (near) stick.current = true;
      else if (performance.now() - touched < 600) stick.current = false;
      setAway(!near && (!stick.current || selecting(el)));
    };
    // A click on something in the conversation, such as Allow, is no scrolling:
    // only the scroll bar, which belongs to the area itself, is.
    const onPress = (e: PointerEvent) => {
      if (e.target === el) mark();
    };
    const onKey = (e: KeyboardEvent) => {
      if (/^(Page|Arrow)(Up|Down)$|^(Home|End)$/.test(e.key)) mark();
    };
    const events = ["wheel", "touchmove"] as const;
    for (const e of events) el.addEventListener(e, mark, { passive: true });
    el.addEventListener("pointerdown", onPress, { passive: true });
    el.addEventListener("keydown", onKey, { passive: true });
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      for (const e of events) el.removeEventListener(e, mark);
      el.removeEventListener("pointerdown", onPress);
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("scroll", onScroll);
    };
  }, [area]);
  // Follows the end whenever the conversation grows, also while streamed text
  // is shown little by little. The browser reports the new size after laying it
  // out anyway, so reading it costs nothing extra.
  useEffect(() => {
    const el = area.current;
    const inner = content.current;
    if (!el || !inner) return;
    const watch = new ResizeObserver(() => {
      if (!stick.current) return;
      // What is being selected must not run away from the mouse.
      if (selecting(el)) setAway(el.scrollHeight - el.scrollTop - el.clientHeight >= 80);
      else el.scrollTop = el.scrollHeight;
    });
    // The conversation grows, or its window shrinks, for example when the
    // plan appears below it.
    watch.observe(inner);
    watch.observe(el);
    return () => watch.disconnect();
  }, [area, content]);
  const leave = useCallback(() => {
    stick.current = false;
    setAway(true);
  }, []);
  const follow = useCallback(() => {
    stick.current = true;
    setAway(false);
    const el = area.current;
    if (!el) return;
    if (selecting(el)) getSelection()?.removeAllRanges();
    el.scrollTop = el.scrollHeight;
  }, [area]);
  return { away, leave, follow };
}

/**
 * The plan of the task, kept in view above the message box while the agent
 * works, so the step it is on can be seen without scrolling up.
 */
function PlanDock({ steps, run }: { steps: Step[]; run: Run | undefined }) {
  const [open, setOpen] = useState(true);
  const active = isActive(run);
  let plan: { steps: string[]; done: number } | null = null;
  // Only a plan of the run going on now: an old one would say the wrong thing.
  for (let i = steps.length - 1; i >= 0 && steps[i]?.run === run?.id; i--) {
    const body = steps[i]?.body;
    if (body?.kind === "plan") {
      plan = body;
      break;
    }
  }
  // The column on the right shows it already.
  const beside = useApp(
    (s) =>
      s.settings.mode === "split" &&
      s.settings.panelSide !== "bottom" &&
      innerWidth >= NARROW &&
      frontOf(s) === "info",
  );
  if (!active || !plan || plan.done >= plan.steps.length || beside) return null;
  const now = plan.steps[plan.done] ?? "";
  return (
    <section aria-label="Plan" className="float-in mb-2 rounded-lg border border-rule bg-box p-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-muted answers hover:text-text"
      >
        <span className="font-medium text-text">Plan</span>
        <span className="tabular-nums">
          {plan.done} of {plan.steps.length}
        </span>
        {!open && <span className="min-w-0 flex-1 truncate">{now}</span>}
        <ChevronDown
          size={16}
          strokeWidth={1.75}
          className={`ml-auto shrink-0 transition-transform ${open ? "" : "-rotate-90"}`}
        />
      </button>
      {open && (
        <div className="max-h-44 overflow-y-auto px-2 pb-1 text-sm [&>div]:my-0 [&_p]:hidden">
          <Plan steps={plan.steps} done={plan.done} active />
        </div>
      )}
    </section>
  );
}

/** Saved earlier but never sent to the agent. */
function NotStarted({ task }: { task: Task }) {
  const coder = useApp((s) => s.settings.coder);
  const models = useModels();
  const free = useApp((s) => mayStart(s, task.id));
  const ready = !!findModel(models, task.model)?.usable;
  return (
    <>
      <Said text={task.request} files={task.files} />
      <div className="flex items-center justify-end gap-3">
        <span className="text-muted">
          {ready || !coder ? "Not started yet" : "Choose a model below to start"}
        </span>
        <Button
          kind="primary"
          disabled={(!ready && coder) || !free}
          onClick={() => startRun(task.id)}
        >
          Start
        </Button>
      </div>
    </>
  );
}

/** What a changed message replaced. Kept to look at, but the model no longer gets it. */
function Aside({ task, pieces, undoable, undone, wanted }: AsideProps) {
  const [open, setOpen] = useState(false);
  const coder = useApp((s) => s.settings.coder);
  if (wanted && !open) setOpen(true);
  const said = pieces.flatMap((p) => p.steps).filter((s) => s.body.kind === "user").length;
  return (
    <section aria-label="Earlier version" className="mt-6 first:mt-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-mx-2 flex min-h-8 items-center gap-2 rounded-md px-2 text-left text-muted answers hover:text-text"
      >
        <History size={16} strokeWidth={1.75} className="shrink-0" />
        Earlier version, {count(said, "message")}
        <ChevronRight
          size={16}
          strokeWidth={1.75}
          className={`transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div className="mt-2 ml-2 border-l border-rule pl-4">
          <p className="mb-4 text-sm text-muted">
            The message below was changed, so the {coder ? "agent" : "cat"} no longer sees this
            part.
          </p>
          {pieces.map(({ run, steps }, i) => (
            <RunSteps
              key={run.id}
              task={task}
              run={run}
              steps={steps}
              from={0}
              live={null}
              can={undoable.includes(run.id)}
              undone={undone.includes(run.id)}
              files={none}
              newest={false}
              before={pieces[i - 1]?.run.model}
              aside
            />
          ))}
        </div>
      )}
    </section>
  );
}
interface AsideProps {
  task: number;
  pieces: Piece[];
  undoable: number[];
  undone: number[];
  /** A search leads to something in here. */
  wanted: boolean;
}

/** Steps shown at first, and added with each click. */
const STEP = 150;
const none: string[] = [];
const noSteps: Step[] = [];
const noRuns: Run[] = [];

/** A task is a conversation: what was asked, what the agent did, and what comes next. */
export function Thread({ task }: { task: Task }) {
  const history = useApp((s) => s.histories[task.id]);
  const { text } = useStanding(task);
  // One cat, however many conversations.
  const inUse = useApp((s) => s.task === task.id);
  const folder = useApp(hasFolder);
  const coder = useApp((s) => s.settings.coder);
  const area = useRef<HTMLDivElement>(null);
  const runs = history?.runs ?? noRuns;
  const last = runs.at(-1);
  const content = useRef<HTMLElement>(null);
  const { away, leave, follow } = useFollow(area, content);
  const wide = useApp((s) => s.settings.chatWidth === "wide");
  const size = useApp((s) => s.settings.chatSize);
  const queued = useApp((s) => s.queued[task.id]);
  const width = wide ? "max-w-[1040px]" : "max-w-[760px]";
  const all = history?.steps ?? noSteps;
  // What was replaced takes one line, so it does not count as something to draw.
  const steps = useMemo(() => current(all), [all]);
  const shown = useMemo(() => parts(runs, all), [runs, all]);
  // How many steps came while the user was reading further up.
  const [read, setRead] = useState(steps.length);
  if (!away && read !== steps.length) setRead(steps.length);
  const fresh = Math.max(0, steps.length - read);
  const counting = shown.flatMap((p) => (p.aside ? [] : [p.piece.run]));
  // Drawing thousands of steps makes the window slow, so old ones wait for a click.
  const [hidden, setHidden] = useState(0);
  const counted = useRef(false);
  if (steps.length && (!counted.current || (!away && steps.length - hidden > 3 * STEP))) {
    counted.current = true;
    const next = Math.max(0, steps.length - STEP);
    if (next !== hidden) setHidden(next);
  }
  // With nothing folded away, also what was replaced before the first step is shown.
  const from = hidden > 0 ? (steps[hidden]?.id ?? 0) : 0;
  // Whoever sends something wants to see what comes back.
  const lastSaid = steps.findLast((s) => s.body.kind === "user")?.id;
  useEffect(() => {
    if (lastSaid !== undefined) follow();
  }, [lastSaid, follow]);
  // A message that was searched for: made visible first if it is far up.
  const jump = useApp((s) => (s.jump?.task === task.id ? s.jump.step : undefined));
  useEffect(() => {
    if (jump === undefined || !all.length) return;
    leave();
    // One more, because a replaced message stands between two that count.
    const at = Math.max(0, steps.findIndex((s) => s.id >= jump) - 1);
    if (at < hidden) return setHidden(at);
    const el = area.current?.querySelector<HTMLElement>(`[data-step="${jump}"]`);
    if (el) {
      el.scrollIntoView({ block: "center" });
      el.classList.add("found");
      setTimeout(() => el.classList.remove("found"), 2000);
    }
    set({ jump: null });
  }, [jump, all, steps, hidden, leave]);
  const bottom = useRef<number | null>(null);
  const showEarlier = () => {
    const el = area.current;
    // What is being read stays where it is when more appears above.
    bottom.current = el ? el.scrollHeight - el.scrollTop : null;
    setHidden(Math.max(0, hidden - STEP));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: right after earlier steps were added
  useLayoutEffect(() => {
    const el = area.current;
    if (el && bottom.current !== null) el.scrollTop = el.scrollHeight - bottom.current;
    bottom.current = null;
  }, [hidden]);
  useEffect(() => {
    void loadHistory(task.id);
  }, [task.id]);
  return (
    <div className="flex h-full flex-col">
      <p role="status" className="sr-only">
        {text}
      </p>
      <div
        ref={area}
        className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable_both-edges]"
      >
        <article
          ref={content}
          style={{ "--chat": `${size}px` } as CSSProperties}
          className={`chat mx-auto w-full ${width} ${coder ? "px-6" : "px-6 @max-[440px]:px-2"} pt-8 pb-14`}
        >
          {hidden > 0 && (
            <div className="mb-6 flex justify-center">
              <Button kind="quiet" onClick={showEarlier}>
                Show {count(Math.min(hidden, STEP), "earlier step")}
              </Button>
            </div>
          )}
          {last
            ? shown.map((part) => {
                if (part.aside) {
                  const ids = part.pieces.flatMap((p) => p.steps.map((s) => s.id));
                  if ((ids.at(-1) ?? from) < from) return null;
                  return (
                    <Aside
                      key={`aside-${ids[0]}`}
                      task={task.id}
                      pieces={part.pieces}
                      undoable={history?.undoable ?? []}
                      undone={history?.undone ?? []}
                      wanted={jump !== undefined && ids.includes(jump)}
                    />
                  );
                }
                const { run, steps: own, cut } = part.piece;
                if ((own.at(-1)?.id ?? from) < from) return null;
                return (
                  <RunSteps
                    key={run.id}
                    task={task.id}
                    run={run}
                    steps={own}
                    from={from}
                    live={run === last ? (history?.live ?? null) : null}
                    can={!!history?.undoable.includes(run.id)}
                    undone={!!history?.undone.includes(run.id)}
                    files={run === counting[0] ? task.files : none}
                    newest={run === last}
                    before={counting[counting.indexOf(run) - 1]?.model}
                    cut={cut}
                  />
                );
              })
            : // Started before but not loaded yet: "Not started" would be wrong.
              !task.state && <NotStarted task={task} />}
          {queued?.map((text) => (
            <div key={text} className="opacity-60">
              <Said text={text} />
              <p className="-mt-2 text-right text-sm text-muted">
                It reads this after the step it is on
              </p>
            </div>
          ))}
        </article>
      </div>
      <div
        data-dock
        className={`relative mx-auto w-full ${width} shrink-0 ${coder ? "px-6" : "px-6 @max-[440px]:px-0"} pb-4`}
      >
        {/* Always there, so that it can also leave softly. */}
        <button
          type="button"
          aria-label="Go to the newest step"
          data-tip="Go to the newest step"
          onClick={follow}
          className={`absolute -top-10 left-1/2 z-10 flex h-8 min-w-8 -translate-x-1/2 items-center justify-center gap-1 rounded-full border border-rule bg-raised px-2 text-sm text-muted shadow-float transition-[opacity,scale,visibility] duration-120 hover:bg-fill-hover hover:text-text ${away ? "active:scale-95" : "invisible scale-90 opacity-0"}`}
        >
          <ArrowDown size={16} strokeWidth={1.75} className="shrink-0" />
          {fresh > 0 && <span className="pr-1 tabular-nums">{fresh} new</span>}
        </button>
        {coder && <PlanDock steps={steps} run={last} />}
        <Party task={task.id} />
        {/* Further up it would sit on what is being read. */}
        <div className={`transition-opacity ${away || !inUse ? "invisible opacity-0" : ""}`}>
          <PerchedPet size={2} />
        </div>
        {task.copy && <OwnCopy key={task.id} task={task.id} />}
        <PromptBox
          task={task}
          run={last}
          word={folder ? "Change it" : "Say it"}
          placeholder={folder ? undefined : "Answer, or say what you want to make"}
        />
      </div>
    </div>
  );
}
