import { ArrowLeft, SlidersHorizontal } from "lucide-react";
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
import type { OpenedProject, Run, Step } from "../lib/api";
import { current } from "../lib/conversation";
import { versions } from "../lib/finish";
import { isSound, overText } from "../lib/gameTalk";
import { isWriting } from "../lib/guard";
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
import { STARTERS, starterOf } from "../lib/starters";
import { chaptersOf, freshKnobs, inCard, pastOf, roomFor, seenIn, takenBack } from "../lib/story";
import { changeDraft, focusComposer, taskName } from "../state/actions";
import { isActive, loadHistory } from "../state/agent";
import { choices, useModels } from "../state/models";
import { set, useApp } from "../state/store";
import { ForeignPage } from "./ForeignPage";
import { pictureOf, useLivePage } from "./LivePreview";
import { PromptBox } from "./PromptBox";
import { Builder, Cheer, Sign } from "./play/Canvas";
import { FullBar, useFull, useKeyboard } from "./play/Stage";
import { useGame } from "./play/useGame";
import { useKnobs } from "./play/useKnobs";
import { Before } from "./story/Before";
import { Newest } from "./story/Chapter";
import { Feed, Ideas } from "./story/Column";
import { Controls, Fold } from "./story/Controls";
import { Headline } from "./story/Headline";
import { HowItCame } from "./story/HowItCame";
import { Rows } from "./story/Rows";
import { useAlone } from "./story/useAlone";
import "./story/story.css";
import { mayStepAside } from "./settings/usePanelAway";
import { Thread } from "./Thread";
import { Button, Logo, linkStyle } from "./ui";

const noRuns: Run[] = [];
const noSteps: Step[] = [];
const noIds: number[] = [];

/** What was ready before the app was opened needs no party. */
const began = Date.now();
/** Runs whose "it is ready" was seen. */
const seen = new Set<number>();
/** The project that was opened last and had its chance to fill the screen. Coming
 * back from the settings is not opening it. */
let greeted: OpenedProject | null = null;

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

/** A game or page of the user's, large, and beside it the story of how it became that. */
export function Playroom() {
  const live = useLivePage();
  const { project, task, place, server, pages, page, address, version, again } = live;
  const { reload, frame, pointing, setPointing, tellPage } = live;
  const history = useApp((s) => (s.task === null ? undefined : s.histories[s.task]));
  const called = useApp((s) => s.project?.name ?? "");
  // The folder still says what it was made from when the app was closed since.
  const starter = useApp((s) => STARTERS.find((x) => x.id === s.starter)) ?? starterOf(called);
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
  const { column, rail, roomy, ideas: most } = roomFor(size.w, size.h);
  const low = size.h < 600;
  const [closed, setClosed] = useState(false);
  const drawer = column === "drawer";
  const shut = drawer && closed;

  // ---------- The page ----------
  const knobs = useKnobs(project, place, version, tellPage, reload);
  const game = useGame({
    project,
    frame,
    // The pages of a server of its own don't listen.
    address: server ? null : address,
    again,
    tellPage,
    knobs: knobs.kept,
  });
  const { has, last } = useKeyboard(frame);
  const { full, enter, leave } = useFull(left);
  const [phone, setPhone] = useState(false);
  const [pageAway, setPageAway] = useState(false);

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
  const given = useApp((s) => s.projects.find((p) => p.id === s.project?.id)?.given);
  const unnamed = title || starter?.title || called || (task ? taskName(task) : "");
  const name = given || unnamed;
  const thing =
    starter?.group === "Pages"
      ? "page"
      : starter?.group === "Games" || (!starter && game.tells)
        ? "game"
        : // What a starter is does not change with what somebody wishes for in it.
          thingOf(starter ? "" : asked, unnamed);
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
  const chapters = useMemo(
    () => (task ? chaptersOf(runs, steps, shots.all, task.request) : []),
    [task, runs, steps, shots.all],
  );
  const newest = chapters.at(-1);
  // Another talk about the same thing may have changed it before this one.
  const untouched = useApp((s) => s.tasks.every((t) => t.id === s.task));
  const came = untouched ? starter?.id : undefined;
  const past = useMemo(
    () => pastOf(chapters, shots.all, shots.now, untouched ? "How it came" : "As it was before"),
    [chapters, shots, untouched],
  );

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

  // ---------- Playing ----------
  const aside = useApp(mayStepAside);
  const played = useAlone({
    frame,
    has,
    thing,
    told: game.now?.state ?? null,
    address: server ? null : address,
    pointing,
  });
  const { give } = played;
  const alone = played.alone && aside && !full && !ready && !pointing && !active;
  useEffect(() => {
    document.documentElement.dataset.playing = String(alone);
    return () => {
      delete document.documentElement.dataset.playing;
    };
  }, [alone]);
  // A game that is opened gets the keyboard at once. One that never says when it
  // is played does not: a click into it is all the app would hear of it.
  const wants = useRef(!active);
  const starts = useRef(false);
  const playAgain = useCallback(async () => {
    await knobs.flush();
    wants.current = true;
    starts.current = true;
    reload();
  }, [knobs.flush, reload]);
  const loaded = () => {
    // Before it begins, or the first round would go by without them.
    if (!server) game.loaded();
    const opens = wants.current && !writing() && (starts.current || !!starter || game.tells);
    if (opens || last.current) give(starts.current);
    // One press is enough: the game's own start button is pressed with it.
    if (starts.current && thing === "game" && !isWriting()) tellPage({ straycode: "play" });
    wants.current = false;
    starts.current = false;
  };

  // ---------- Filling the screen by itself ----------
  const opened = useApp((s) => s.project);
  const fills = useApp((s) => s.settings.gameFull) && thing === "game";
  // What it is, is only known with its conversation.
  const known = id === undefined || !!history;
  useEffect(() => {
    if (!opened || !running || !known || greeted === opened) return;
    greeted = opened;
    if (!fills || active || ready) return;
    enter();
    give();
  }, [opened, running, known, fills, active, ready, enter, give]);

  const play = () => {
    if (run) seen.add(run.id);
    setSeen((n) => n + 1);
    if (fills) enter();
    void playAgain();
  };
  const playKey = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ready && !writing()) playKey.current?.focus();
  }, [ready]);
  const said = own.findLast((s) => s.body.kind === "say")?.body;

  // ---------- The column ----------
  const [whole, setWhole] = useState(false);
  if (jump && task && !whole) setWhole(true);
  const [table, setTable] = useState<string | null>(null);
  const edited = knobs.knobs.find((k) => k.id === table);
  const waits = run?.state === "waiting";
  const key = task ? `reply-${task.id}` : "new";
  const points = useApp((s) => s.drafts[key]?.points?.length ?? 0);
  // What needs an answer must not stay behind a closed door.
  useEffect(() => {
    if (waits || points) setClosed(false);
  }, [waits, points]);

  const models = useModels();
  // Right after the start nobody knows yet, and nothing is claimed.
  const noAi = !!models.ollama && !!models.services && !choices(models).some((m) => m.usable);
  const seenNow = newest ? seenIn(newest.steps) : null;
  const taken = !!newest && takenBack(newest, shots.all, shots.now);
  const fresh = useMemo(() => {
    if (!newest || newest.before === null || active) return [];
    const ids = freshKnobs(newest.steps, knobs.knobs);
    // Many at once are no news, they are the controls.
    return ids.length <= 3 ? inCard(knobs.knobs).filter((k) => ids.includes(k.id)) : [];
  }, [newest, active, knobs.knobs]);
  const others = inCard(knobs.knobs).filter((k) => taken || !fresh.includes(k));
  const sound = knobs.knobs.find(isSound);
  // A wish comes first, unless there is nobody to wish something from.
  const [unfolded, setUnfolded] = useState<boolean | null>(null);
  const wished = active || (!!newest && !noAi);
  // Those of a first version were never seen before.
  const open = unfolded ?? (!wished || isFirst);
  const lacks = !active && !broken && seenNow ? plainFacts(seenNow).some((f) => !f.ok) : false;
  const ideas = active
    ? []
    : [
        ...(lacks ? ["Repair what does not work yet"] : []),
        ...(task ? nextIdeas(run, steps) : (starter?.ideas ?? [])),
        // Something made without them can still get them.
        ...(page && !knobs.knobs.length ? ["Add controls so I can change it myself"] : []),
      ];
  const hue = knobs.knobs.find((k) => k.kind === "colour")?.value;
  const high = column === "below" ? rail : size.h;
  const controls = others.length > 0 && !beginning && (
    <Controls
      knobs={others}
      moods={knobs.moods}
      mood={knobs.mood}
      setMood={knobs.setMood}
      turn={knobs.turn}
      edit={setTable}
      resting={active}
      thing={thing}
      starter={starter?.id}
      roomy={roomy}
      moved={knobs.moved}
      putBack={knobs.putBack}
      room={
        high -
        (roomy ? 325 : 190 + 32 * most) -
        // What stands above them.
        (newest ? 60 : roomy && came ? 216 : 0)
      }
    />
  );
  const card = `rounded-lg border border-rule bg-box ${roomy ? "p-4" : "p-3"}`;

  const nothing = !running && pages !== null && !page && !active;
  const show = !running && active;
  const hint = pageAway
    ? null
    : show
      ? "It appears here as soon as there is something to see"
      : !running
        ? null
        : active
          ? beginning && first === null && !starter
            ? // The page of a new one is there before there is anything to play.
              "The cat is at work"
            : "The cat is at work. You can play meanwhile"
          : thing === "game"
            ? (overText(game.now, game.best) ?? (has ? null : "Click the game to play"))
            : null;

  return (
    <main
      ref={yard}
      data-notices="bottom"
      data-column={column}
      data-closed={shut}
      data-alone={alone}
      aria-label={name}
      className={`story relative flex h-full min-w-0 flex-1 overflow-hidden ${column === "below" ? "flex-col" : ""}`}
      style={{ "--rail": `${rail}px`, ...(hue ? { "--hue": hue } : {}) } as CSSProperties}
      onPointerDown={(e) => {
        if (alone && !screen.current?.contains(e.target as Node)) played.leave();
      }}
    >
      <section
        ref={left}
        aria-label="It is running here"
        className={
          full
            ? "fixed inset-0 z-50 flex flex-col bg-wing"
            : "story-left flex min-h-0 min-w-0 flex-1 flex-col"
        }
      >
        {full ? (
          <FullBar name={name} leave={leave} />
        ) : (
          <header className="story-head shrink-0" inert={alone}>
            <Headline
              name={name}
              hint={hint}
              width={seenSize.w}
              roomy={roomy}
              restart={running ? (ready ? play : playAgain) : null}
              point={!running || server || ready ? null : () => setPointing(!pointing)}
              pointing={pointing}
              sound={running && sound?.kind === "switch" ? sound.value : null}
              setSound={(on) => sound && knobs.turn(sound.id, on)}
              phone={phone}
              // A game is played here; a page is also read on a phone.
              setPhone={running && thing !== "game" ? setPhone : null}
              full={
                running
                  ? () => {
                      enter();
                      give();
                    }
                  : null
              }
              send={
                running && !server && page && project !== undefined
                  ? () => set({ sending: { project, task: place, page, name } })
                  : null
              }
              column={drawer ? { open: !closed, toggle: () => setClosed(!closed) } : null}
            />
          </header>
        )}
        <div className={`min-h-0 flex-1 ${full ? "" : roomy ? "px-6 pb-6" : "px-2 pb-2"}`}>
          <div
            ref={screen}
            className={`story-screen size-full ${phone && running ? "grid place-items-center" : ""}`}
          >
            {running && (
              <ForeignPage
                address={address}
                again={again}
                reload={reload}
                frame={frame}
                title={name || "What you made"}
                thing={thing === "thing" ? "page" : thing}
                picture={pictureOf(steps)}
                inert={ready}
                onLoad={loaded}
                away={setPageAway}
                enter={() => {
                  give(true);
                  // The click itself did not arrive in the game.
                  if (thing === "game") tellPage({ straycode: "play" });
                }}
                className={`block border-0 bg-white transition-opacity duration-160 ${ready ? "opacity-30 blur-md" : ""} ${
                  phone ? "h-full max-h-[812px] w-[375px] max-w-full rounded-lg" : "size-full"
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
        </div>
      </section>
      {!shut && (
        <aside
          aria-label="Change it"
          inert={alone}
          className={`story-rail relative flex min-h-0 shrink-0 flex-col border-rule ${
            column === "below" ? "border-t" : "border-l"
          }`}
        >
          {whole && task ? (
            <>
              <div className="shrink-0 p-2">
                <Button kind="quiet" onClick={() => setWhole(false)}>
                  <ArrowLeft size={16} strokeWidth={1.75} />
                  Back
                </Button>
              </div>
              <div className="@container min-h-0 flex-1">
                <Thread key={task.id} task={task} />
              </div>
            </>
          ) : (
            <div className="mx-auto flex min-h-0 w-full max-w-[480px] flex-1 flex-col">
              <Feed roomy={roomy} follow={`${id}-${chapters.length}-${run?.state}-${taken}`}>
                {!task && roomy && came && <HowItCame starter={came} />}
                {task && <Before task={task.id} project={project} all={past} starter={came} />}
                {controls &&
                  (wished ? (
                    <Fold
                      knobs={others}
                      resting={active}
                      open={open}
                      toggle={() => setUnfolded(!open)}
                    >
                      {controls}
                    </Fold>
                  ) : (
                    <div
                      className={
                        roomy ? "grid grid-cols-[24px_minmax(0,1fr)] gap-3" : "grid grid-cols-1"
                      }
                    >
                      {roomy && (
                        <span className="mt-px">
                          <Logo />
                        </span>
                      )}
                      <div className="grid min-w-0 grid-cols-1 gap-3">
                        <p className="text-pretty">
                          {thing === "game"
                            ? "It's yours. Turn something, it changes while you look."
                            : "It's yours. Change something, and you see it at once."}
                        </p>
                        <div className={card}>{controls}</div>
                      </div>
                    </div>
                  ))}
                {!controls && !newest && (
                  <p className="text-pretty text-muted">
                    {page
                      ? "Say what should change. The cat does it, and you see it here."
                      : "Say what you want, and it appears here."}
                  </p>
                )}
                {task && newest && (
                  // Without an AI, and in a first version, the controls come first.
                  <div data-newest={noAi || isFirst ? undefined : ""}>
                    <Newest
                      key={newest.run?.id ?? 0}
                      task={task}
                      chapter={newest}
                      live={history?.live ?? null}
                      doing={done}
                      first={active ? beginning : isFirst}
                      seen={seenNow}
                      taken={taken}
                      back={back}
                      wentBack={wentBack}
                      fresh={fresh}
                      turn={knobs.turn}
                      edit={setTable}
                      starter={starter?.id}
                      thing={thing}
                      roomy={roomy}
                      whole={() => setWhole(true)}
                    />
                  </div>
                )}
              </Feed>
              <div className={`shrink-0 ${roomy ? "p-6 pt-2" : "px-4 pt-1 pb-4"}`}>
                <Ideas
                  all={ideas.slice(0, roomy ? most : noAi ? 0 : task ? 1 : most)}
                  label={
                    noAi ? (
                      <>
                        <button
                          type="button"
                          className={linkStyle}
                          onClick={() => set({ wayIn: true })}
                        >
                          Connect an AI
                        </button>{" "}
                        for bigger changes
                      </>
                    ) : roomy && ideas.length ? (
                      task ? (
                        "You could ask next"
                      ) : (
                        "Or let the cat build something in"
                      )
                    ) : null
                  }
                  pick={(text) => {
                    changeDraft(key, { request: text });
                    focusComposer();
                  }}
                />
                <PromptBox
                  slim
                  line
                  task={task}
                  run={run}
                  word="Change it"
                  placeholder={
                    !page ? "Say what you want" : task ? "What next?" : "What should change?"
                  }
                />
              </div>
            </div>
          )}
          {edited?.kind === "list" && !active && (
            <Rows key={edited.id} knob={edited} turn={knobs.turn} close={() => setTable(null)} />
          )}
        </aside>
      )}
      {/* A click beside the game, anywhere, does the same. */}
      <button
        type="button"
        inert={!alone}
        onClick={played.leave}
        className="story-rest absolute top-2 right-3 flex h-8 items-center gap-2 rounded-md bg-fill px-3 text-sm font-semibold hover:bg-fill-hover active:scale-95"
      >
        <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden />
        Change the game
      </button>
    </main>
  );
}
