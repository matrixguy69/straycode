import { LoaderCircle } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { api, type Card, type StepBody, type ToolBody, toAppError } from "../lib/api";
import { answerStep } from "../state/agent";
import { useApp } from "../state/store";
import { SecretField } from "./SecretField";
import { Button, Checkbox } from "./ui";

/** The same words as `FOR_THE_BROWSER` in the core: they bring the base for a small game. */
export const FOR_THE_BROWSER = "Make it as a game for the browser instead.";

/** A step that shows this card: it asks, or a program is being waited for. */
export const showsCard = (b: StepBody): b is ToolBody & { card: Card } =>
  b.kind === "tool" &&
  !!b.card &&
  (b.state === "waiting" || (b.state === "running" && b.card.card === "connect"));

type Search = Extract<Card, { card: "search" }>;
type Program = Exclude<Card, Search>;
interface Asked<C = Card> {
  task: number;
  step: number;
  body: ToolBody & { card: C };
}

/** The card of a step, see `showsCard`. */
export function ProgramCard({ task, step, body }: Asked) {
  const { card } = body;
  return card.card === "search" ? (
    <SearchCard task={task} step={step} body={{ ...body, card }} />
  ) : (
    <OfProgram task={task} step={step} body={{ ...body, card }} />
  );
}

/** Searching the web, asked for once: where the words go, and who may say yes. */
function SearchCard({ task, step, body: { card } }: Asked<Search>) {
  const [confirmed, setConfirmed] = useState(false);
  const [sent, setSent] = useState<"yes" | "no" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const label = `search-${step}`;
  const failed = (e: unknown) => {
    setProblem(toAppError(e).message);
    setSent(null);
  };
  const no = async () => {
    setSent("no");
    if (!(await answerStep(task, step, { answer: "no", reason: "" }))) setSent(null);
  };
  const go = async (e: FormEvent) => {
    e.preventDefault();
    setSent("yes");
    setProblem(null);
    try {
      await api.agreeToSearch(confirmed);
    } catch (e) {
      failed(e);
      return;
    }
    if (!(await answerStep(task, step, { answer: "yes" }))) setSent(null);
  };
  return (
    <form
      onSubmit={go}
      aria-labelledby={label}
      className="rise my-3 rounded-lg border border-rule bg-box p-4"
    >
      <h2 id={label} className="text-base font-semibold text-pretty">
        Search the web?
      </h2>
      <p className="mt-1 text-sm text-pretty text-muted">{card.may}</p>
      <p className="mt-3 text-sm font-medium">It would search for this first:</p>
      <p className="selectable mt-1 rounded-md bg-wing px-3 py-2 text-sm break-words">
        {card.query}
      </p>
      <label className="mt-3 flex items-start gap-2 text-sm text-pretty">
        <Checkbox
          checked={confirmed}
          disabled={!!sent}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>
          I am 18 or older, or a parent or guardian said yes, and I accept {card.name}'s terms.
        </span>
      </label>
      <p className="mt-2 text-sm text-pretty text-muted">
        After this it searches without asking again. You can switch it off in Settings, Connectors.
      </p>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-pretty text-danger">
          {problem}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="submit" kind="primary" busy={sent === "yes"} disabled={!!sent || !confirmed}>
          Yes, search
        </Button>
        <Button
          type="button"
          disabled={!!sent}
          onClick={() => api.openProgramPage("search").catch(failed)}
        >
          Read the terms
        </Button>
        <Button
          type="button"
          kind="quiet"
          busy={sent === "no"}
          disabled={!!sent}
          onClick={() => void no()}
        >
          No
        </Button>
      </div>
    </form>
  );
}

/**
 * Connecting or installing a program of this PC: what it is, exactly what a yes
 * allows, and what only the person can do. The same card for everybody.
 */
function OfProgram({ task, step, body }: Asked<Program>) {
  const { card } = body;
  const waits = body.state === "running";
  const box = useRef<HTMLInputElement>(null);
  const [filled, setFilled] = useState(false);
  const [sent, setSent] = useState<"yes" | "no" | "browser" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const why = useApp((s) => (waits ? s.histories[task]?.live?.output : ""));
  const connect = card.card === "connect";
  const engine = connect || card.engine;
  const key = connect ? card.key : undefined;
  const byHand = card.card === "install" && !card.commands.length;
  const lines = connect ? (waits ? [] : [card.command]) : card.commands;
  const tell = async (kind: "yes" | "no" | "browser") => {
    setSent(kind);
    const said =
      kind === "yes"
        ? { answer: "yes" as const }
        : { answer: "no" as const, reason: kind === "browser" ? FOR_THE_BROWSER : "" };
    const heard = await answerStep(task, step, said);
    // After a yes the same card goes on to say what it waits for.
    if (!heard || kind === "yes") setSent(null);
  };
  const go = async (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    const typed = box.current;
    if (key && typed) {
      setSent("yes");
      try {
        await api.saveProgramKey(card.program, typed.value);
      } catch (e) {
        setProblem(toAppError(e).message);
        setSent(null);
        return;
      }
      typed.value = "";
      setFilled(false);
    }
    await tell("yes");
  };
  const point = async () => {
    setProblem(null);
    try {
      if (await api.pointToProgram(card.program)) await tell("yes");
    } catch (e) {
      setProblem(toAppError(e).message);
    }
  };
  const label = `program-${step}`;
  const title = waits
    ? `Waiting for ${card.name}`
    : connect
      ? `Use ${card.name} for this?`
      : byHand
        ? `${card.name} is missing`
        : `Install ${card.name}?`;
  return (
    <form
      onSubmit={go}
      aria-labelledby={label}
      className="rise my-3 rounded-lg border border-rule bg-box p-4"
    >
      <h2 id={label} className="flex items-center gap-2 text-base font-semibold text-pretty">
        {waits && (
          <LoaderCircle size={16} strokeWidth={1.75} aria-hidden="true" className="animate-spin" />
        )}
        {title}
      </h2>
      {connect ? (
        <>
          {!waits && <p className="mt-1 text-sm text-pretty text-muted">{card.may}</p>}
          <p className="mt-3 text-sm font-medium">
            {waits ? "It goes on by itself once this is done:" : "What you do there, once:"}
          </p>
          <ol className="mt-1 grid list-decimal gap-1 pl-5 text-sm text-pretty marker:text-muted">
            {card.steps.map((s) => (
              <li key={s} className="pl-1">
                {s}
              </li>
            ))}
          </ol>
          {waits && why && (
            <p role="status" className="mt-2 text-sm text-pretty text-muted">
              {why}
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-sm text-pretty text-muted">
          {byHand
            ? "Get it from its official page, then come back here. Straycode does not download it for you."
            : `It comes from ${card.source}. The terms of its maker apply. A yes covers exactly this:`}
        </p>
      )}
      {lines.map((c) => (
        <pre
          key={c}
          className="selectable mt-2 rounded-md bg-wing px-3 py-2 font-mono text-sm break-all whitespace-pre-wrap [font-variant-ligatures:none]"
        >
          {c}
        </pre>
      ))}
      {key && !waits && (
        <label className="mt-3 grid gap-1 text-sm">
          <span className="text-pretty text-muted">
            Access key. {key} It is encrypted on this PC and goes only to {card.name}.
          </span>
          <SecretField
            ref={box}
            aria-label={`Access key for ${card.name}`}
            maxLength={500}
            disabled={!!sent}
            onChange={(e) => setFilled(!!e.target.value.trim())}
          />
        </label>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-sm text-pretty text-danger">
          {problem}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!waits && (
          <Button
            type="submit"
            kind="primary"
            busy={sent === "yes"}
            disabled={!!sent || (!!key && !filled)}
          >
            {connect ? "Yes, use it" : byHand ? "It is installed now" : "Install it"}
          </Button>
        )}
        {card.card === "install" && (
          <Button
            type="button"
            disabled={!!sent}
            onClick={() =>
              api.openProgramPage(card.program).catch((e) => setProblem(toAppError(e).message))
            }
          >
            Official page
          </Button>
        )}
        {card.card === "install" && (byHand || card.loose) && (
          <Button type="button" disabled={!!sent} onClick={point}>
            I have it: show where
          </Button>
        )}
        {engine && (
          <Button
            type="button"
            kind="quiet"
            busy={sent === "browser"}
            disabled={!!sent}
            onClick={() => void tell("browser")}
          >
            Make it for the browser
          </Button>
        )}
        <Button
          type="button"
          kind="quiet"
          busy={sent === "no"}
          disabled={!!sent}
          onClick={() => void tell("no")}
        >
          {waits ? "Go on without it" : "No"}
        </Button>
      </div>
    </form>
  );
}
