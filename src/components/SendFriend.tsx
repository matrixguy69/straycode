import { ArrowLeft, Check, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { api, toAppError } from "../lib/api";
import { askClip, type Film, ITCH, keepBadge, readBadge, shownPage } from "../lib/friend";
import { type State, set, useApp } from "../state/store";
import { surface, useModal } from "./Overlays";
import { Button, CopyButton, IconButton, Switch } from "./ui";
import { Numbered } from "./WayIn";

/** Whether a page works without the internet, and with everything of its own. */
type Alone = Awaited<ReturnType<typeof api.pageAlone>>;
type Sending = NonNullable<State["sending"]>;

const SECONDS = 5;
const READY = 3;

const close = () => set({ sending: null });

/** Saves something once, and then offers to show it where it lies. */
function useSaving(save: () => Promise<string | null>) {
  const [busy, setBusy] = useState(false);
  const [path, setPath] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const fail = (e: unknown) => setProblem(toAppError(e).message);
  return {
    busy,
    saved: path !== null,
    problem,
    forget: () => setPath(null),
    save: async () => {
      setBusy(true);
      setProblem("");
      try {
        const at = await save();
        // Closing Windows' own window is no answer, so nothing is said.
        if (at !== null) setPath(at);
      } catch (e) {
        fail(e);
      }
      setBusy(false);
    },
    show: () => path !== null && void api.showSaved(path).catch(fail),
  };
}
type Saving = ReturnType<typeof useSaving>;

/** Only the tick is seen: with the word the text beside it would be laid out again. */
const Saved = () => (
  <span role="status">
    <Check size={16} strokeWidth={1.75} aria-hidden="true" className="pop text-added" />
    <span className="sr-only">Saved</span>
  </span>
);

const Problem = ({ text }: { text: string }) =>
  text ? (
    <p role="alert" className="selectable mt-2 text-sm text-pretty break-words text-danger">
      {text}
    </p>
  ) : null;

/** The button that saves; afterwards a tick, and where it is. */
const SaveOrShow = ({
  saving: s,
  word,
  kind,
  disabled,
}: {
  saving: Saving;
  word: string;
  kind?: "primary";
  disabled?: boolean;
}) =>
  s.saved ? (
    <span className="flex shrink-0 items-center gap-2">
      <Saved />
      <Button onClick={s.show}>Show it</Button>
    </span>
  ) : (
    <Button kind={kind} busy={s.busy} disabled={disabled} onClick={s.save}>
      {word}
    </Button>
  );

/** One way to send it: what it is, one honest sentence, and its button. */
const Way = ({
  name,
  text,
  action,
  children,
}: {
  name: string;
  text: ReactNode;
  action: ReactNode;
  children?: ReactNode;
}) => (
  <li className="border-t border-rule py-4 first:border-0 first:pt-0 last:pb-0">
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-60">
        <h3 className="font-medium">{name}</h3>
        <p className="mt-1 text-sm text-pretty text-muted">{text}</p>
      </div>
      {action}
    </div>
    {children}
  </li>
);

/**
 * Whether the page in the preview has something to film. It is asked for one
 * second of film: without a drawing it says so at once. The countdown before a
 * real one is longer than that, so they never meet.
 */
function useCanvas() {
  const [has, setHas] = useState(true);
  useEffect(() => {
    const frame = shownPage();
    if (!frame) return setHas(false);
    const stop = new AbortController();
    void askClip(frame, 1, 2500, stop.signal).then((answer) => {
      if (!stop.signal.aborted) setHas(answer !== "none" && answer !== "failed");
    });
    return () => stop.abort();
  }, []);
  return has;
}

/** What a saved page can't do on its own, said before it is sent. */
const Missing = ({ page: p }: { page: Alone | null }) =>
  p && (p.online || !p.whole) ? (
    <p role="status" className="mt-3 text-sm text-pretty text-warn">
      {p.online && "It needs the internet: some of it is loaded from there."}
      {p.online && !p.whole && " "}
      {!p.whole && "Not everything could go into the one file. Try it before you send it."}
    </p>
  ) : null;

function Choose({
  file,
  page,
  film,
  phones,
}: {
  file: Saving;
  page: Alone | null;
  film: () => void;
  phones: () => void;
}) {
  const id = useId();
  const [badge, setBadge] = useState(readBadge);
  const canvas = useCanvas();
  return (
    <ul>
      {canvas && (
        <Way
          name="A short clip"
          text={`Play for ${SECONDS} seconds and get a small video to share. No sound.`}
          action={
            <Button kind="primary" onClick={film}>
              Make a clip
            </Button>
          }
        />
      )}
      <Way
        name="A file"
        text="Works on any PC. On an iPhone it opens but doesn't run."
        action={
          <SaveOrShow saving={file} word="Save the file" kind={canvas ? undefined : "primary"} />
        }
      >
        <label htmlFor={`${id}-b`} className="mt-3 flex items-center gap-3">
          <Switch
            id={`${id}-b`}
            checked={badge}
            onChange={(e) => {
              setBadge(e.target.checked);
              keepBadge(e.target.checked);
              // The saved one was made without this change.
              file.forget();
            }}
          />
          Say it was made with Straycode
        </label>
        <Missing page={page} />
        <Problem text={file.problem} />
      </Way>
      <Way
        name="A page for phones"
        text="A link that also works on phones, through itch.io. You need an account there, and it takes a few minutes."
        action={<Button onClick={phones}>See how</Button>}
      />
    </ul>
  );
}

/** What was filmed, to look at before it is saved. */
function Look({ film, name, again }: { film: Film; name: string; again: () => void }) {
  const [url, setUrl] = useState<string>();
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([film.data], { type: film.type }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [film]);
  const saving = useSaving(() => api.saveClip(film.data, film.type, name));
  return (
    <>
      {dark ? (
        <p className="rounded-md border border-rule bg-box p-4 text-pretty text-muted">
          The film is ready, but it can't be shown here. Save it to look at it.
        </p>
      ) : (
        <video
          src={url}
          autoPlay
          loop
          muted
          playsInline
          aria-label={`Clip of ${name}`}
          onError={() => url && setDark(true)}
          className="block max-h-[46vh] min-h-40 w-full rounded-md border border-rule bg-wing object-contain"
        />
      )}
      {film.type === "video/webm" && (
        <p className="mt-3 text-sm text-pretty text-muted">
          Some phones can't play this kind of film. On a PC and in most chats it works.
        </p>
      )}
      <Problem text={saving.problem} />
      <div className="mt-4 flex items-center justify-between gap-3">
        <Button kind="quiet" className="-ml-3" onClick={again}>
          Film it again
        </Button>
        <SaveOrShow saving={saving} word="Save the clip" kind="primary" />
      </div>
    </>
  );
}

/** The way over itch.io. We upload nothing: every step is the user's own. */
function Phones({ file }: { file: Saving }) {
  const [closed, setClosed] = useState(false);
  const open = () =>
    Promise.resolve()
      .then(() => api.openItch())
      .then(
        () => setClosed(false),
        () => setClosed(true),
      );
  return (
    <>
      <p className="mb-4 text-pretty text-muted">
        itch.io is a website for small games. To have an account there you must be 13 or older, and
        under 18 you need a parent's yes to publish.
      </p>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-rule bg-box px-4 py-3">
        <span>First, your game as a file</span>
        <SaveOrShow saving={file} word="Save the file" kind={file.saved ? undefined : "primary"} />
        {file.problem && (
          <div className="w-full">
            <Problem text={file.problem} />
          </div>
        )}
      </div>
      <ol className="grid gap-3">
        <Numbered n={1}>
          <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="min-w-0 flex-1 basis-52 text-pretty">
              Sign in, or make an account. It then asks about your new game.
            </span>
            <Button kind={file.saved ? "primary" : "plain"} onClick={open}>
              Open itch.io
            </Button>
          </span>
          {closed && (
            <span role="alert" className="mt-2 flex items-center gap-2 text-sm text-muted">
              <span className="min-w-0 text-pretty">
                Your browser didn't open. Go there yourself:{" "}
                <span className="selectable text-text">{ITCH}</span>
              </span>
              <CopyButton small text={ITCH} label="Copy the address" />
            </span>
          )}
        </Numbered>
        <Numbered n={2}>
          <span className="block text-pretty">
            As the kind of project choose HTML, then upload your file.
          </span>
        </Numbered>
        <Numbered n={3}>
          <span className="block text-pretty">
            Tick that it is played in the browser, and Mobile friendly. If it asks whether AI
            helped, say yes.
          </span>
        </Numbered>
        <Numbered n={4}>
          <span className="block text-pretty">
            Choose Unlisted: only people with the link see it. Save, and send them the link.
          </span>
        </Numbered>
      </ol>
      <p className="mt-4 text-sm text-muted">Straycode uploads nothing by itself.</p>
    </>
  );
}

/**
 * Counts down, then films. It is no window over the page: whoever is filmed has
 * to be able to play, so only a small sign stands above the game.
 */
function Filming({ done }: { done: (film: Film | null, problem?: string) => void }) {
  const [left, setLeft] = useState(READY + SECONDS);
  const [at] = useState(() => shownPage()?.getBoundingClientRect() ?? null);
  const finish = useRef(done);
  finish.current = done;
  useEffect(() => {
    const frame = shownPage();
    if (!frame) return finish.current(null, "The game is not on screen any more.");
    // The keys go to the game at once, without a click.
    frame.focus();
    frame.contentWindow?.focus();
    const stop = new AbortController();
    const from = Date.now();
    const clock = setInterval(() => {
      setLeft(Math.max(0, READY + SECONDS - Math.floor((Date.now() - from) / 1000)));
    }, 100);
    const start = setTimeout(async () => {
      const film = await askClip(frame, SECONDS, (SECONDS + 10) * 1000, stop.signal);
      if (stop.signal.aborted) return;
      if (film === null || film === "failed")
        finish.current(null, "That didn't work. Try it once more.");
      else if (film === "none") finish.current(null, "There is nothing to film in this one.");
      else finish.current(film);
    }, READY * 1000);
    return () => {
      stop.abort();
      clearTimeout(start);
      clearInterval(clock);
    };
  }, []);
  const filming = left <= SECONDS;
  return (
    <div
      className="pointer-events-none fixed z-40 flex -translate-x-1/2 justify-center"
      style={{ left: at ? at.left + at.width / 2 : "50%", top: (at?.top ?? 60) + 12 }}
    >
      <div className="float-in pointer-events-auto flex items-center gap-3 rounded-lg border border-rule bg-raised py-1 pr-1 pl-4 shadow-float">
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${filming ? "bg-danger" : "bg-edge"}`}
        />
        <span role="status">
          {filming ? (left ? "Filming. Play!" : "Making the film") : "Get ready to play"}
        </span>
        <span aria-hidden="true" className="w-4 text-center font-semibold tabular-nums">
          {(filming ? left : left - SECONDS) || ""}
        </span>
        <Button kind="quiet" onClick={() => done(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

type Step = "choose" | "look" | "phones";

function Window({
  step,
  back,
  title,
  children,
}: {
  step: Step;
  back: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useModal();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const before = useRef(step);
  useEffect(() => {
    if (before.current !== step) heading.current?.focus();
    before.current = step;
  }, [step]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      onCancel={(e) => {
        e.preventDefault();
        if (step === "choose") close();
        else back();
      }}
      className={`${surface} max-h-[92vh] w-[520px] max-w-[92vw] overflow-hidden`}
    >
      <div className="flex max-h-[92vh] flex-col">
        <header className="flex shrink-0 items-center gap-2 px-6 pt-5 pb-3">
          {step !== "choose" && (
            <IconButton label="Back" onClick={back} className="-ml-2">
              <ArrowLeft size={16} strokeWidth={1.75} />
            </IconButton>
          )}
          <h2
            ref={heading}
            id={`${id}-t`}
            tabIndex={-1}
            className="min-w-0 flex-1 truncate text-lg font-semibold outline-none"
            data-tip={title}
          >
            {title}
          </h2>
          <IconButton label="Close" onClick={close} className="-mr-2">
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        <div key={step} className="fade-in min-h-0 overflow-y-auto px-6 pt-1 pb-6">
          {children}
        </div>
      </div>
    </dialog>
  );
}

/** Shows a made thing to a friend: a file, a short clip, or a page on the web. */
export function SendFriend() {
  const sending = useApp((s) => s.sending);
  return sending ? (
    <Friend key={`${sending.project}/${sending.task}/${sending.page}`} sending={sending} />
  ) : null;
}

function Friend({ sending }: { sending: Sending }) {
  const [step, setStep] = useState<Step>("choose");
  const [filming, setFilming] = useState(false);
  const [film, setFilm] = useState<Film | null>(null);
  const [problem, setProblem] = useState("");
  const { project, task, page: path } = sending;
  // Asked when the window opens, so that it is said before anything is saved.
  const [page, setPage] = useState<Alone | null>(null);
  useEffect(() => {
    let gone = false;
    api.pageAlone(project, task, path).then(
      (alone) => !gone && setPage(alone),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [project, task, path]);
  const file = useSaving(() => api.savePage(project, task, path, readBadge()));
  const shoot = () => {
    setProblem("");
    setFilming(true);
  };
  if (filming)
    return (
      <Filming
        done={(made, why = "") => {
          setFilming(false);
          setProblem(why);
          if (!made) return setStep(film ? "look" : "choose");
          setFilm(made);
          setStep("look");
        }}
      />
    );
  return (
    <Window
      step={step}
      back={() => setStep("choose")}
      title={
        step === "phones" ? "A page for phones" : step === "look" ? "Your clip" : "Send to a friend"
      }
    >
      {problem && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-rule bg-box px-4 py-3 text-pretty text-muted"
        >
          {problem}
        </p>
      )}
      {step === "choose" && (
        <Choose
          file={file}
          page={page}
          film={shoot}
          phones={() => {
            setProblem("");
            setStep("phones");
          }}
        />
      )}
      {step === "look" && film && <Look film={film} name={sending.name} again={shoot} />}
      {step === "phones" && <Phones file={file} />}
    </Window>
  );
}
