import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { api, type KnownService, type Service, toAppError } from "../lib/api";
import {
  backText,
  easyModel,
  guessPc,
  type Pc,
  resting,
  STRENGTH,
  strength,
  whenBack,
} from "../lib/thinking";
import {
  checkOllama,
  getOllama,
  loadServices,
  loadToday,
  notify,
  openServices,
} from "../state/actions";
import { leaveWish, sendWish } from "../state/agent";
import { useModels } from "../state/models";
import { set, useApp } from "../state/store";
import { Consent, connectWithoutKey, PlainFacts } from "./Connect";
import { surface, useModal } from "./Overlays";
import { Button, IconButton, linkStyle } from "./ui";

/** What this PC has, asked once: it does not change while the app is open. */
let asked: Promise<Pc | null> | null = null;
const askPc = () => {
  asked ??= Promise.resolve()
    .then(() => api.pcMemory())
    .catch(() => guessPc((navigator as { deviceMemory?: number }).deviceMemory));
  return asked;
};

/** Whether this PC can think by itself, or null while that is being looked up. */
export function useStrength() {
  const [pc, setPc] = useState<Pc | null | undefined>();
  useEffect(() => {
    void askPc().then(setPc);
  }, []);
  return pc === undefined ? null : strength(pc);
}

export const age = (k: KnownService | undefined) =>
  k?.minimum_age ? `${k.minimum_age} or older` : undefined;

/** One way to think: its name, for whom it is, and one honest sentence. */
export function Way({
  name,
  tag,
  text,
  open,
  disabled,
}: {
  name: string;
  tag?: string;
  text: ReactNode;
  open: () => void;
  disabled?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={open}
        className="group flex w-full items-center gap-3 rounded-md border border-rule bg-box px-4 py-3 text-left enabled:hover:border-edge enabled:hover:bg-fill enabled:active:scale-[0.99] disabled:opacity-60"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{name}</span>
            {tag && (
              <span className="rounded-sm bg-fill px-1.5 text-xs text-muted group-enabled:group-hover:bg-fill-hover">
                {tag}
              </span>
            )}
          </span>
          <span className="mt-1 block text-sm text-pretty text-muted">{text}</span>
        </span>
        <ChevronRight
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-muted"
        />
      </button>
    </li>
  );
}

export type Step = "free" | "here" | "account";

/** The three ways to give the cat something to think with, best first. */
export function Ways({ open, rest = [] }: { open: (step: Step) => void; rest?: Service[] }) {
  const services = useApp((s) => s.services);
  const strong = useStrength();
  const today = useApp((s) => s.today);
  const kilo = services?.known.find((k) => k.id === "kilo");
  const router = services?.known.find((k) => k.id === "openrouter");
  const off = !!services?.local_only;
  const OFF = "Switched off in Settings: only thinking on this PC is allowed.";
  const again = rest.some((s) => s.id === "kilo");
  const has = (id: string) => services?.connected.some((s) => s.id === id);
  const here = STRENGTH[strong ?? "unknown"];
  return (
    <ul className="grid gap-2">
      {kilo && (
        <Way
          name="Online, free"
          tag={again ? "Used up for now" : has("kilo") ? "Connected" : age(kilo)}
          text={
            off
              ? OFF
              : again
                ? `Its free amount is used up. ${backText(kilo.name, whenBack("kilo", today))}`
                : `No account. What you write goes to ${kilo.name}, and free use has a limit.`
          }
          disabled={off}
          open={() => open("free")}
        />
      )}
      <Way
        name="On this PC"
        tag={strong ? here.tag : undefined}
        text={`For any age, and nothing leaves your PC. ${here.text}`}
        open={() => open("here")}
      />
      <Way
        name="I have an account"
        tag={has("openrouter") ? "Connected" : age(router)}
        text={off ? OFF : "Sign in to OpenRouter, or use another service you know."}
        disabled={off}
        open={() => open("account")}
      />
    </ul>
  );
}

/** Ollama, step by step. It notices by itself when there is something to think with. */
export function OnThisPc() {
  const strong = useStrength();
  const ollama = useApp((s) => s.ollama);
  const running = ollama?.state === "running";
  // A new download in Ollama tells nobody, so it is looked for while this is open.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void checkOllama(true);
    }, 4000);
    return () => clearInterval(timer);
  }, []);
  const pick =
    strong === "small"
      ? "a small one, such as Qwen3.5 2B (1.3 GB)"
      : "for example Qwen3.5 9B (6.6 GB)";
  return (
    <div className="grid gap-4">
      <p className="text-pretty text-muted">
        {STRENGTH[strong ?? "unknown"].text} It is for any age, free, and nothing you write leaves
        your PC.
      </p>
      <ol className="grid gap-3">
        <Numbered n={1} done={running}>
          <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="min-w-0 flex-1 basis-52 text-pretty">
              {running
                ? "Ollama is running on this PC."
                : "Get Ollama, a free program that does the thinking, and start it."}
            </span>
            {!running && <Button onClick={getOllama}>Get Ollama</Button>}
          </span>
        </Numbered>
        <Numbered n={2}>
          <span className="block text-pretty">
            In Ollama, download something to think with, {pick}.
          </span>
        </Numbered>
      </ol>
      <p role="status" className="flex items-center gap-2 text-sm text-muted">
        <span aria-hidden="true" className="pulse size-2 shrink-0 rounded-full bg-track" />
        {ollama?.state === "unexpected"
          ? "Something else answers in Ollama's place on this PC."
          : running
            ? "Waiting for the download. This goes on by itself."
            : "Waiting for Ollama. This goes on by itself."}
      </p>
    </div>
  );
}

/** One step of a short list, with a tick when it is done. */
export const Numbered = ({
  n,
  done = false,
  children,
}: {
  n: number;
  done?: boolean;
  children: ReactNode;
}) => (
  <li className="flex gap-3">
    <span
      aria-hidden="true"
      className={`grid size-6 shrink-0 place-items-center rounded-full text-sm tabular-nums ${done ? "bg-added-tint text-added" : "bg-fill text-muted"}`}
    >
      {done ? "✓" : n}
    </span>
    <span className="min-w-0 flex-1 pt-0.5">{children}</span>
  </li>
);

/** Connects one service, after the user has said yes to its age and its terms. */
function ByService({
  service: k,
  connect,
  word,
  waiting,
  facts,
  children,
}: {
  service: KnownService;
  connect: (agreed: boolean, training: boolean) => Promise<Service>;
  word: string;
  /** What it means, in place of the long list. */
  facts?: ReactNode;
  /** Something is open in the browser, and can be given up. */
  waiting?: { text: string; stop: () => void };
  children?: ReactNode;
}) {
  const [agreed, setAgreed] = useState(false);
  const [training, setTraining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const start = async () => {
    setBusy(true);
    setProblem("");
    try {
      const done = await connect(agreed, training);
      await loadServices();
      // Usually this window is gone now. If not, there was nothing free.
      if (!done.models.some((m) => m.free === true && m.tools !== false))
        setProblem(
          `${done.name} answered, but has nothing free for the cat right now. Try another way.`,
        );
    } catch (e) {
      const error = toAppError(e);
      if (error.code !== "stopped") setProblem(error.message);
    }
    setBusy(false);
  };
  return (
    <div className="grid gap-4">
      {facts ?? <PlainFacts service={k} />}
      <div className="grid gap-2 rounded-md border border-rule p-3">
        <Consent
          service={k}
          agreed={agreed}
          setAgreed={setAgreed}
          training={training}
          setTraining={setTraining}
          openTerms={() =>
            api.openServicePage(k.id, true).catch((e) => setProblem(toAppError(e).message))
          }
        />
      </div>
      {!facts && k.minimum_age && !agreed && (
        <p className="text-sm text-pretty text-muted">
          If you are younger, go back and choose On this PC, or Not now.
        </p>
      )}
      {problem && (
        <p role="alert" className="selectable text-pretty break-words text-danger">
          {problem}
        </p>
      )}
      {busy && waiting && (
        <p role="status" className="text-sm text-pretty text-muted">
          {waiting.text}
        </p>
      )}
      {/* In a low window too it is seen that there is a next step. */}
      <div className="sticky -bottom-6 -mx-6 -mb-6 flex flex-wrap items-center gap-3 border-t border-rule bg-stage px-6 py-4">
        <Button kind="primary" big busy={busy} disabled={!agreed} onClick={start}>
          {word}
        </Button>
        {busy && waiting && <Button onClick={waiting.stop}>Cancel</Button>}
        {children}
      </div>
    </div>
  );
}

/** How the cat gets to think: asked once, when something was wished for. */
export function WayIn() {
  const ref = useModal();
  const id = useId();
  const models = useModels();
  const today = useApp((s) => s.today);
  const settings = useApp((s) => s.settings);
  /** Null is the page it opened with. */
  const [step, setStep] = useState<Step | "ways" | null>(null);
  const known = models.services?.known;
  const kilo = known?.find((k) => k.id === "kilo");
  const router = known?.find((k) => k.id === "openrouter");
  const { services } = models;
  // Nothing was ever connected: one question and one button instead of three ways.
  // Decided once, or the page would change while a sign-in is being tried.
  const asks = useRef<boolean | null>(null);
  if (services && asks.current === null)
    asks.current = !!kilo && !services.local_only && !services.connected.some((s) => !s.local);
  const trying = step === null && !!asks.current;
  const listing = step === "ways" || (step === null && !asks.current);
  const rest = resting(models, today);
  const ready = easyModel(models, today, settings) !== null;
  const sent = useRef(false);
  const send = (again = false) => {
    if (sent.current) return;
    sent.current = true;
    void sendWish(again);
  };
  // There is something to think with now, from here or from anywhere: once is enough.
  useEffect(() => {
    if (ready) send();
  });
  useEffect(() => {
    void loadServices();
    void loadToday();
  }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page begins at its title
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus();
  }, [step]);

  const notNow = () => {
    if (step === "account") void api.cancelSignIn().catch(() => {});
    leaveWish();
    notify(
      "No problem. Your idea is saved, and you can play and change games without any of this.",
    );
  };
  const back = () => {
    if (step === "account") void api.cancelSignIn().catch(() => {});
    setStep(asks.current && step !== "ways" ? "ways" : null);
  };
  const title =
    step === "free"
      ? "Online, free"
      : step === "here"
        ? "On this PC"
        : step === "account"
          ? "With your account"
          : trying
            ? "Want to try the AI now?"
            : "Pick a brain for the cat";
  const worn = rest.find((s) => s.id === "kilo");

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      onCancel={(e) => {
        e.preventDefault();
        if (step) back();
        else notNow();
      }}
      className={`${surface} max-h-[92vh] w-[520px] max-w-[92vw] overflow-hidden`}
    >
      <div className="flex max-h-[92vh] flex-col">
        <header className="flex shrink-0 items-center gap-2 px-6 pt-5 pb-1">
          {step && (
            <IconButton label="Back" onClick={back} className="-ml-2">
              <ArrowLeft size={16} strokeWidth={1.75} />
            </IconButton>
          )}
          <h2
            ref={heading}
            id={`${id}-t`}
            tabIndex={-1}
            className="min-w-0 flex-1 text-lg font-semibold outline-none"
          >
            {title}
          </h2>
          <IconButton label="Close" onClick={notNow} className="-mr-2">
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        <div key={step} className="fade-in min-h-0 overflow-y-auto px-6 pt-1 pb-6">
          {trying && kilo && (
            <ByService
              service={kilo}
              word="Try it now"
              connect={(agreed) => connectWithoutKey(kilo.id, agreed)}
              facts={
                <div className="grid gap-3 text-pretty text-muted">
                  <p>Free, no account. Your idea is saved, and the cat starts on it right away.</p>
                  <p>
                    What you write, the pictures you add and what is in your game go to {kilo.name}
                    {kilo.country ? ` (${kilo.country})` : ""}. The companies behind it may keep
                    that and learn from it, so write nothing private. Free use is limited, and{" "}
                    {kilo.name} doesn't say how much.
                  </p>
                  <p>
                    {kilo.minimum_age ? `Under ${kilo.minimum_age}? ` : ""}Playing and changing
                    games needs no AI, and one on this PC is for any age.{" "}
                    <button type="button" className={linkStyle} onClick={() => setStep("ways")}>
                      Other ways
                    </button>
                  </p>
                </div>
              }
            >
              <Button big onClick={notNow}>
                Not now
              </Button>
            </ByService>
          )}
          {listing && (
            <>
              <p className="mb-4 text-pretty text-muted">
                {rest.length
                  ? `The free amount at ${rest.map((s) => s.name).join(" and ")} is used up for now. ${rest.map((s) => backText(s.name, whenBack(s.id, today))).join(" ")} Your idea is saved, and it starts as soon as there is another way.`
                  : "The cat needs a brain to make this. Your idea is saved, and it starts as soon as there is one."}
              </p>
              <Ways open={(to) => setStep(to === "free" && asks.current ? null : to)} rest={rest} />
              <div className="mt-4 flex items-center justify-between gap-4">
                <p className="text-sm text-pretty text-muted">
                  {kilo?.minimum_age &&
                    `Under ${kilo.minimum_age}? Take On this PC, or play and change games now: that needs no brain at all.`}
                </p>
                <Button onClick={notNow}>Not now, just play</Button>
              </div>
            </>
          )}
          {step === "free" &&
            kilo &&
            (worn ? (
              <div className="grid gap-4">
                <p className="text-pretty text-muted">
                  The free amount is used up. {backText(kilo.name, whenBack(kilo.id, today))} You
                  can try again now. If it says no once more, what you wrote stays.
                </p>
                <div>
                  <Button kind="primary" big onClick={() => send(true)}>
                    Try again
                  </Button>
                </div>
              </div>
            ) : (
              <ByService
                service={kilo}
                word="Start"
                connect={(agreed) => connectWithoutKey(kilo.id, agreed)}
              />
            ))}
          {step === "here" && <OnThisPc />}
          {step === "account" && router && (
            <ByService
              service={router}
              word="Sign in with OpenRouter"
              connect={(agreed, training) => api.signInOpenRouter(agreed, training)}
              waiting={{
                text: "OpenRouter is open in your browser. Sign in there and allow Straycode, then come back.",
                stop: () => void api.cancelSignIn(),
              }}
            >
              <button
                type="button"
                className={linkStyle}
                onClick={() => {
                  void api.cancelSignIn().catch(() => {});
                  leaveWish();
                  openServices();
                  set({ wayIn: false });
                }}
              >
                Another service
              </button>
            </ByService>
          )}
        </div>
      </div>
    </dialog>
  );
}
