import { ArrowLeft, ChevronDown, ChevronUp } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Run, Step } from "../lib/api";
import { current } from "../lib/conversation";
import { versions } from "../lib/finish";
import { nextIdeas } from "../lib/nextIdeas";
import {
  brokenIn,
  finishesFirst,
  firstRun,
  laid,
  making,
  plainFacts,
  shortAnswer,
  thingOf,
  workedBefore,
  worthShowing,
} from "../lib/playSteps";
import { lessMotion } from "../lib/smooth";
import { STARTERS } from "../lib/starters";
import { changeDraft, focusComposer, taskName } from "../state/actions";
import { isActive, loadHistory } from "../state/agent";
import { set, useApp } from "../state/store";
import { FRAME, useLivePage } from "./LivePreview";
import { PerchedPet } from "./Pet";
import { PromptBox } from "./PromptBox";
import { Builder, Cheer, Sign } from "./play/Canvas";
import { Knobs, Table } from "./play/Knobs";
import { Shelf, shelfHeight } from "./play/Shelf";
import { Shots } from "./play/Shots";
import { FullBar, Strip, useFull, useKeyboard } from "./play/Stage";
import { Talk, TalkLine } from "./play/Talk";
import { useKnobs } from "./play/useKnobs";
import "./play/play.css";
import { Thread } from "./Thread";
import { Button } from "./ui";

const noRuns: Run[] = [];
const noSteps: Step[] = [];
const noIds: number[] = [];

/** What was ready before the app was opened needs no party. */
const began = Date.now();
/** Runs whose "it is ready" was seen. */
const seen = new Set<number>();

function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setSize((was) =>
        was.w === el.clientWidth && was.h === el.clientHeight
          ? was
          : { w: el.clientWidth, h: el.clientHeight },
      );
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return size;
}

/** Somebody is writing: the keyboard stays where it is. */
const writing = () => {
  const el = document.activeElement;
  return (
    (el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && el.type !== "range")) &&
    !!el.value
  );
};

/** Height of the button under what goes on below. */
const MORE = 32;

/**
 * The middle of the panel. When not all of it fits, it ends after a whole row,
 * so that no control is cut through, and a button leads on.
 */
function Scrolls({ children }: { children: ReactNode }) {
  const room = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  /** How high it may be. Null when all of it fits. */
  const [high, setHigh] = useState<number | null>(null);
  const [at, setAt] = useState({ top: true, end: true });
  const look = useCallback(() => {
    const el = area.current;
    if (!el) return;
    const top = el.scrollTop < 4;
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    setAt((was) => (was.top === top && was.end === end ? was : { top, end }));
  }, []);
  useLayoutEffect(() => {
    const measure = () => {
      const [all, el] = [room.current, inner.current];
      if (!all || !el) return;
      if (el.offsetHeight <= all.clientHeight) return setHigh(null);
      const most = all.clientHeight - MORE;
      const from = el.getBoundingClientRect().top;
      const ends = [...el.querySelectorAll("[data-row], [data-end]")]
        .map((r) => Math.ceil(r.getBoundingClientRect().bottom - from) + 4)
        .filter((b) => b <= most);
      const last = Math.max(0, ...ends);
      // Something very tall may be cut, or half of the room would stay empty.
      setHigh(most - last < 72 ? last : most);
    };
    measure();
    const watch = new ResizeObserver(measure);
    for (const el of [room.current, inner.current]) if (el) watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another height shows another part of it
  useLayoutEffect(look, [look, high]);
  const go = () => {
    const el = area.current;
    el?.scrollTo({
      top: at.end ? 0 : el.scrollTop + el.clientHeight,
      behavior: lessMotion() ? "auto" : "smooth",
    });
  };
  const Icon = at.end ? ChevronUp : ChevronDown;
  return (
    <div ref={room} className="-mx-2 flex min-h-0 flex-1 flex-col">
      <div
        ref={area}
        onScroll={look}
        style={{ maxHeight: high ?? undefined }}
        className={`min-h-0 overflow-x-hidden overflow-y-auto px-2 [scrollbar-width:none] ${
          high !== null && !at.top ? "fades" : ""
        }`}
        data-above={!at.top}
        data-below={!at.end}
      >
        <div ref={inner} className="pb-2">
          {children}
        </div>
      </div>
      {high !== null && (
        <button
          type="button"
          onClick={go}
          className="mx-2 flex h-8 shrink-0 items-center justify-center gap-1 rounded-md text-sm text-muted answers hover:text-text"
        >
          <Icon size={16} strokeWidth={1.75} />
          {at.end ? "Back to the top" : "More"}
        </button>
      )}
    </div>
  );
}

/** What the user could wish for next. A click only fills the box. */
function Ideas({ all, draft }: { all: string[]; draft: string }) {
  if (!all.length) return null;
  return (
    <ul aria-label="Ideas" className="mt-2 flex flex-wrap gap-2">
      {all.map((text) => (
        <li key={text} className="max-w-full">
          <button
            type="button"
            data-tip={text.length > 44 ? text : undefined}
            onClick={() => {
              changeDraft(draft, { request: text });
              focusComposer();
            }}
            className="block h-8 max-w-full truncate rounded-md bg-hover px-3 text-muted hover:bg-press hover:text-text active:scale-[0.97]"
          >
            {text}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A game or page of the user's, large, with what can be changed beside it. */
export function Playroom() {
  const live = useLivePage();
  const { project, task, place, server, pages, page, address, version, again } = live;
  const { reload, frame, pointing, setPointing, tellPage } = live;
  const history = useApp((s) => (s.task === null ? undefined : s.histories[s.task]));
  const starter = useApp((s) => STARTERS.find((x) => x.id === s.starter));
  const called = useApp((s) => s.project?.name ?? "");
  const jump = useApp((s) => s.jump !== null);
  const runs = history?.runs ?? noRuns;
  const all = history?.steps ?? noSteps;
  const steps = useMemo(() => current(all), [all]);
  const run = runs.at(-1);
  const active = isActive(run);
  const id = task?.id;
  useEffect(() => {
    if (id !== undefined) void loadHistory(id);
  }, [id]);

  // ---------- Room ----------
  const yard = useRef<HTMLElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLElement>(null);
  const size = useSize(yard);
  const seenSize = useSize(screen);
  const small = size.w < 860;
  const low = size.h < 600;
  const [tab, setTab] = useState<"play" | "change">("change");
  const alone = small && tab === "play";

  // ---------- The page ----------
  const knobs = useKnobs(project, place, version, tellPage, reload);
  const { has, last } = useKeyboard(frame);
  const { full, enter, leave } = useFull(left);
  const [phone, setPhone] = useState(false);
  // A game that is opened gets the keyboard at once.
  const wants = useRef(!active);
  const starts = useRef(false);
  const playAgain = useCallback(async () => {
    await knobs.flush();
    wants.current = true;
    starts.current = true;
    reload();
  }, [knobs.flush, reload]);
  const loaded = () => {
    if ((wants.current && !writing()) || last.current) frame.current?.focus();
    // One press is enough: the game's own start button is pressed with it.
    if (starts.current && thing === "game") tellPage({ straycode: "play" });
    wants.current = false;
    starts.current = false;
  };

  // ---------- What was made ----------
  const first = useMemo(() => firstRun(runs, steps), [runs, steps]);
  const shots = useMemo(() => {
    const v = versions(runs, steps, history?.undoable ?? noIds, history?.undone ?? noIds);
    return { all: worthShowing(v.all, first), now: v.now };
  }, [runs, steps, history?.undoable, history?.undone, first]);
  const wish = steps.find((s) => s.body.kind === "user")?.body;
  const asked = wish?.kind === "user" ? wish.text : task?.request;
  const looked = steps.findLast((s) => s.body.kind === "tool" && s.body.looked)?.body;
  const title = looked?.kind === "tool" ? looked.looked?.title : undefined;
  const name = title || starter?.title || called || (task ? taskName(task) : "");
  const thing =
    starter?.group === "Pages"
      ? "page"
      : thingOf(asked, name, starter?.group === "Games" ? "game" : "");
  const isFirst = !!run && !!first && finishesFirst(runs, steps, run);
  // Nothing was finished yet: the show belongs to the first version only.
  const unfinished = active && !starter && !runs.some((r) => r.state === "done" && r.id === first);
  const beginning =
    unfinished && !shots.all.some((v) => v.run === 0) && (first === null || first === run?.id);
  const own = useMemo(() => steps.filter((s) => s.run === run?.id), [steps, run?.id]);
  const done = useMemo(
    () => making(beginning ? steps : own, history?.live ?? null, active, thing, beginning),
    [beginning, steps, own, history?.live, active, thing],
  );
  const back = run?.state === "stuck" ? workedBefore(shots.all, steps, run.id) : null;
  const wentBack = back !== null && shots.now === back;
  const broken = useMemo(() => (active ? null : brokenIn(own, run?.id)), [active, own, run?.id]);
  const running = !!address && (!!page || !!live.running);

  // ---------- It is ready ----------
  const [, setSeen] = useState(0);
  const ready =
    isFirst &&
    running &&
    !broken &&
    !!run &&
    (run.ended ?? 0) > began &&
    !seen.has(run.id) &&
    !active;
  const play = () => {
    if (run) seen.add(run.id);
    setSeen((n) => n + 1);
    void playAgain();
  };
  const playKey = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ready && !writing()) playKey.current?.focus();
  }, [ready]);
  const said = own.findLast((s) => s.body.kind === "say")?.body;

  // ---------- The panel ----------
  const [whole, setWhole] = useState(false);
  if (jump && task && !whole) setWhole(true);
  const [table, setTable] = useState<string | null>(null);
  const edited = knobs.knobs.find((k) => k.id === table);
  const waits = run?.state === "waiting";
  // What needs an answer must not hide behind the game.
  useEffect(() => {
    if (waits) setTab("change");
  }, [waits]);
  const key = task ? `reply-${task.id}` : "new";
  const points = useApp((s) => s.drafts[key]?.points?.length ?? 0);
  useEffect(() => {
    if (points) setTab("change");
  }, [points]);
  const lacks =
    !active && !broken && looked?.kind === "tool" && looked.looked
      ? plainFacts(looked.looked).some((f) => !f.ok)
      : false;
  const ideas = active
    ? []
    : task
      ? [...(lacks ? ["Repair what does not work yet"] : []), ...nextIdeas(run, steps)].slice(0, 3)
      : (starter?.ideas ?? []);
  const hasKnobs = knobs.knobs.length > 0;
  const hue = knobs.knobs.find((k) => k.kind === "colour")?.value;

  // ---------- The shelf ----------
  const fresh = !!starter && !task;
  const [away, setAway] = useState<string | null>(null);
  const before = useRef<string | null>(null);
  useEffect(() => {
    const was = before.current;
    before.current = fresh ? starter.id : null;
    if (!was || fresh) return;
    setAway(was);
    const timer = setTimeout(() => setAway(null), 240);
    return () => clearTimeout(timer);
  }, [fresh, starter]);

  const nothing = !running && pages !== null && !page && !active;
  const show = !running && active;
  const petHere = !fresh && !show && !ready && !low;
  const talk = task && (
    <Talk
      task={task}
      run={run}
      steps={steps}
      live={history?.live ?? null}
      all={done}
      first={beginning || isFirst}
      back={back}
      wentBack={wentBack}
      thing={thing}
      more={() => setWhole(true)}
    />
  );
  // While it makes the first version there is nothing to turn yet, and what
  // needs an answer comes before everything else.
  const onlyTalk = !!talk && (beginning || waits || (run?.state === "stuck" && !wentBack));
  // Where the knobs need the room, the finished talk is one line that is always
  // in sight, and what is going on or was opened stands above them.
  const tight = low || (knobs.knobs.length > 5 && size.h < 900);
  const [unfolded, setUnfolded] = useState<number | null>(null);
  const changed = own.some(
    ({ body: b }) => b.kind === "tool" && b.state === "done" && !!b.files?.length,
  );
  const folds = tight && !!talk && hasKnobs && !onlyTalk && run?.state === "done" && changed;
  const open = !folds || unfolded === run.id;
  const heading = beginning
    ? `Making your ${thing}`
    : waits
      ? "One question"
      : hasKnobs
        ? "Change it"
        : page
          ? "What should change?"
          : "What will it be?";
  const box = (
    <div className={`shrink-0 ${hasKnobs || onlyTalk ? "" : "mb-4"}`}>
      {(hasKnobs || petHere) && (
        <p
          className={`flex items-end pb-2 text-muted ${petHere ? "h-11" : low ? "sr-only" : "h-8"} ${onlyTalk || !hasKnobs || active ? "invisible" : ""}`}
        >
          Or say what should change
        </p>
      )}
      {petHere && <PerchedPet size={2} />}
      <PromptBox
        slim
        task={task}
        run={run}
        word="Change it"
        placeholder={
          !page
            ? "Say what you want"
            : thing === "game"
              ? "Make it harder"
              : "Make it more colourful"
        }
      />
      <Ideas all={low ? ideas.slice(0, 1) : ideas} draft={key} />
    </div>
  );

  return (
    <main
      ref={yard}
      data-notices="bottom"
      aria-label={name}
      className="yard relative h-full min-w-0 flex-1 overflow-hidden"
      style={hue ? ({ "--hue": hue } as CSSProperties) : undefined}
    >
      <div
        className={`toy absolute flex ${full ? "z-40" : "z-10"} ${small || low ? "gap-4 p-2" : "gap-8 p-4"}`}
        style={
          {
            top: small || low ? 2 : 4,
            left: small ? 8 : 24,
            right: small ? 8 : 24,
            bottom: fresh ? shelfHeight(low) + (low ? 0 : 8) : small || low ? 12 : 24,
            ...(hue ? { "--hue": hue } : {}),
          } as CSSProperties
        }
      >
        <section
          ref={left}
          aria-label="It is running here"
          className={
            full
              ? "toy fixed inset-0 z-50 flex flex-col rounded-none"
              : `flex min-w-0 flex-1 flex-col ${low ? "gap-1" : "gap-2"}`
          }
        >
          {full && <FullBar name={name} leave={leave} />}
          <div
            ref={screen}
            data-keys={has && !full}
            className={`toy-screen min-h-0 flex-1 ${phone && running ? "grid place-items-center" : ""}`}
          >
            {running && (
              <iframe
                key={`${address}-${again}`}
                ref={frame}
                title={name || "What you made"}
                src={address}
                inert={ready}
                onLoad={loaded}
                {...FRAME}
                className={`block border-0 bg-white transition-opacity duration-160 ${ready ? "opacity-30 blur-md" : ""} ${
                  phone ? "h-full max-h-[812px] w-[375px] max-w-full" : "size-full"
                }`}
              />
            )}
            {show && seenSize.w > 0 && (
              <Builder
                share={laid(done)}
                since={run?.started ?? began}
                does={
                  waits
                    ? "rests"
                    : history?.live?.phase === "writing" || history?.live?.phase === "acting"
                      ? "builds"
                      : "thinks"
                }
                width={seenSize.w}
                height={seenSize.h}
              />
            )}
            {nothing && (
              <div className="grid size-full place-content-center justify-items-center gap-2 p-6 text-center">
                <h2 className="font-pixel text-3xl">Nothing to see yet</h2>
                <p className="max-w-80 text-pretty text-muted">
                  {starter
                    ? "This one works outside the app. Ask the cat how to start it."
                    : "Say what you want, and it appears here."}
                </p>
              </div>
            )}
            {ready && (
              <div className="absolute inset-0 grid place-content-center justify-items-center">
                <Cheer width={seenSize.w} />
                <div
                  className={`rise relative -mt-1 rounded-lg bg-raised text-center shadow-float ${low ? "p-4" : "p-6"}`}
                  style={{ width: Math.min(400, seenSize.w - 24) }}
                >
                  <h2 className="font-pixel text-3xl">Your {thing} is ready</h2>
                  <p
                    className={`mt-2 text-pretty text-muted ${low ? "line-clamp-1" : "line-clamp-2"}`}
                  >
                    {(said?.kind === "say" && shortAnswer(said.text, low ? 40 : 90)) ||
                      "Have a go."}
                  </p>
                  <button
                    ref={playKey}
                    type="button"
                    onClick={play}
                    className="lamp mt-4 inline-flex h-10 min-w-32 items-center justify-center gap-2 rounded-md px-6 font-semibold focus-visible:outline-offset-4"
                  >
                    <Sign name="play" />
                    {thing === "game" ? "Play" : "Look at it"}
                  </button>
                </div>
              </div>
            )}
          </div>
          {!full && (
            <>
              {small && (
                <div
                  role="tablist"
                  aria-label="What is shown"
                  className="seg shrink-0"
                  style={{ "--n": 2, "--at": tab === "play" ? 0 : 1 } as CSSProperties}
                >
                  <span className="thumb" />
                  {(["play", "change"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={tab === t}
                      onClick={() => {
                        setTab(t);
                        if (t === "play") frame.current?.focus();
                      }}
                    >
                      {t === "play" ? "Play" : "Change"}
                    </button>
                  ))}
                </div>
              )}
              <Strip
                name={name}
                hint={
                  show
                    ? "It appears here as soon as there is something to see"
                    : !running
                      ? null
                      : active
                        ? "The cat is at work. You can play meanwhile"
                        : has
                          ? thing === "game"
                            ? "You're playing"
                            : null
                          : thing === "game"
                            ? "Click the game to play"
                            : null
                }
                running={running}
                width={seenSize.w}
                restart={ready ? play : playAgain}
                point={server || ready ? null : () => setPointing(!pointing)}
                pointing={pointing}
                phone={phone}
                setPhone={setPhone}
                full={() => {
                  enter();
                  frame.current?.focus();
                }}
                send={
                  !server && page && project !== undefined
                    ? () => set({ sending: { project, task: place, page, name } })
                    : null
                }
              />
              {id !== undefined && shots.all.length > 1 && (!low || alone) && (
                <Shots task={id} all={shots.all} now={shots.now} low={low} />
              )}
            </>
          )}
        </section>
        {!alone && (
          <aside
            aria-label="Change it"
            className={`@container relative flex min-h-0 shrink-0 flex-col ${
              size.w >= 1200 ? "w-[368px]" : small ? "w-[300px]" : "w-[320px]"
            }`}
          >
            {whole && task ? (
              <>
                <div className="-ml-2 shrink-0">
                  <Button kind="quiet" onClick={() => setWhole(false)}>
                    <ArrowLeft size={16} strokeWidth={1.75} />
                    Back
                  </Button>
                </div>
                <div className="min-h-0 flex-1">
                  <Thread key={task.id} task={task} />
                </div>
              </>
            ) : (
              <>
                <header
                  className={`flex shrink-0 items-center justify-between gap-2 ${low ? "h-8" : "mb-3 h-10"}`}
                >
                  <h2 className={`truncate ${low ? "font-semibold" : "font-pixel text-3xl"}`}>
                    {heading}
                  </h2>
                  {hasKnobs && knobs.moved && !onlyTalk && !active && (
                    <Button
                      kind="quiet"
                      onClick={knobs.putBack}
                      className="fade-in -mr-2 px-2 font-normal"
                    >
                      Back to how it was
                    </Button>
                  )}
                </header>
                {!hasKnobs && !onlyTalk && box}
                {/* What comes first changes with it, so it starts at the top again. */}
                <Scrolls key={tight ? `${open}-${active}` : "all"}>
                  {/* Below many knobs nobody would see the talk. */}
                  <div className={`flex gap-4 ${tight ? "flex-col-reverse" : "flex-col"}`}>
                    {hasKnobs && !onlyTalk && (
                      <Knobs
                        knobs={knobs.knobs}
                        turn={knobs.turn}
                        edit={setTable}
                        resting={active}
                        dense={low || !!talk || size.h < 720}
                      />
                    )}
                    {talk && open && hasKnobs && !onlyTalk && <hr className="border-rule" />}
                    {open && talk}
                  </div>
                </Scrolls>
                {folds && (
                  <TalkLine
                    task={task}
                    run={run}
                    steps={steps}
                    first={isFirst}
                    thing={thing}
                    open={open}
                    toggle={() => setUnfolded(open ? null : run.id)}
                  />
                )}
                {(hasKnobs || onlyTalk) && box}
                {edited?.kind === "list" && !active && (
                  <Table
                    key={edited.id}
                    knob={edited}
                    turn={knobs.turn}
                    close={() => setTable(null)}
                  />
                )}
              </>
            )}
          </aside>
        )}
      </div>
      {starter && fresh && <Shelf current={starter.id} width={size.w} low={low} away={false} />}
      {!fresh && away && <Shelf current={away} width={size.w} low={low} away />}
    </main>
  );
}
