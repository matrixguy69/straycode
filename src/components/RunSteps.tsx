import {
  ArrowDown,
  Bookmark,
  BookOpen,
  Brain,
  Check as CheckIcon,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleCheck,
  Ellipsis,
  Eye,
  FileDiff as FileDiffIcon,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GitFork,
  Globe,
  Info,
  ListTodo,
  type LucideIcon,
  Pencil,
  Play,
  Plug,
  Redo2,
  Search,
  Share2,
  Square,
  SquareTerminal,
  Undo2,
  X,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api, type Live, type Run, type Step, type ToolBody, toAppError } from "../lib/api";
import { type Fact, facts, ideas, takeApart } from "../lib/finish";
import { halfway } from "../lib/halfway";
import { readPaths } from "../lib/journey";
import { nextIdeas } from "../lib/nextIdeas";
import { baseName } from "../lib/paths";
import { plainAnswer, plainFacts, plainSteps } from "../lib/playSteps";
import { lessMotion, useSmoothText } from "../lib/smooth";
import { sources } from "../lib/sources";
import { useSteady } from "../lib/steady";
import { limitOf } from "../lib/thinking";
import { count, duration, short } from "../lib/time";
import {
  changeDraft,
  focusComposer,
  loadServices,
  notify,
  openServices,
  pickModel,
  settleChat,
  taskName,
} from "../state/actions";
import {
  answerStep,
  endCommand,
  forkMessage,
  forkTask,
  isActive,
  openFrom,
  startRun,
  undoRun,
} from "../state/agent";
import {
  AUTO,
  findModel,
  needsConnecting,
  needsTraining,
  offersAuto,
  placeOf,
  shortName,
  useModels,
} from "../state/models";
import { openPanel } from "../state/panel";
import { get, hasFolder, mayStart, set, settled, useApp } from "../state/store";
import { Diff, linesChanged, Stat } from "./Diff";
import { FileIcon } from "./FileIcon";
import { ASKS_KEY, KeyCard } from "./KeyCard";
import { Menu } from "./Menu";
import { Shot, Thumb } from "./Pictures";
import { ProgramCard, showsCard } from "./ProgramCard";
import { Prose } from "./Prose";
import { Exact, Exactly, PlainQuestion, Wider } from "./play/PlainQuestion";
import { Trouble } from "./play/Trouble";
import { Button, CopyButton, IconButton, linkStyle, MiniCat } from "./ui";

/** Counts up while something is going on. */
function Since({ at }: { at: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // Read out every second, this would drown everything else.
  return <span aria-hidden="true">{duration(Math.max(0, now - at))}</span>;
}

function Output({ text }: { text: string }) {
  const box = useRef<HTMLPreElement>(null);
  // The end of the output says how it went.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it follows the output
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={box}
      className="selectable max-h-[300px] overflow-auto px-3 py-2 font-mono text-sm leading-5 break-words whitespace-pre-wrap text-muted [font-variant-ligatures:none]"
    >
      {text.trim() || "No output"}
    </pre>
  );
}

const Panel = ({ children }: { children: ReactNode }) => (
  <div className="mt-1 mb-2 overflow-hidden rounded-md border border-rule bg-wing">{children}</div>
);

/** One thing the agent did, on one line. What is behind it opens below. */
function Action({
  icon: Icon,
  verb,
  target,
  plain,
  aside,
  failed,
  open = false,
  children,
}: {
  icon: LucideIcon;
  verb: string;
  target?: string;
  /** The target is a sentence, not a name or a command. */
  plain?: boolean;
  aside?: ReactNode;
  failed?: boolean;
  open?: boolean;
  children?: ReactNode;
}) {
  const [shown, setShown] = useState(open);
  return (
    <div>
      <button
        type="button"
        aria-expanded={children ? shown : undefined}
        disabled={!children}
        onClick={() => setShown(!shown)}
        className="group -mx-2 flex min-h-8 w-[calc(100%+16px)] items-center gap-2 rounded-md px-2 text-left text-muted answers"
      >
        <Icon size={16} strokeWidth={1.75} className={`shrink-0 ${failed ? "text-danger" : ""}`} />
        <span className={target ? "shrink-0" : "min-w-0 truncate"}>{verb}</span>
        {target && (
          <span
            data-tip={target.length > 50 ? target : undefined}
            className={`truncate text-text ${plain ? "" : "font-mono text-sm"}`}
          >
            {target}
          </span>
        )}
        {children && (
          <ChevronRight
            size={16}
            strokeWidth={1.75}
            className={`shrink-0 transition-transform ${shown ? "rotate-90" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}
          />
        )}
        <span className="min-w-0 flex-1" />
        {aside}
      </button>
      {shown && children}
    </div>
  );
}

const helperName = { scout: "Scout", reviewer: "Reviewer" };

/** A helper cat: where it is while it looks, and its report when it is back. */
function HelperCat({ body, helper }: { body: ToolBody; helper: NonNullable<ToolBody["helper"]> }) {
  const [open, setOpen] = useState(false);
  const out = body.state === "running";
  const job = String(args(body).job ?? "");
  const seen = count(helper.looked.length, "place");
  const report = body.result.replace(/^The helper reports\.[^\n]*\n/, "");
  return (
    <div className="my-2">
      <button
        type="button"
        aria-expanded={out ? undefined : open}
        disabled={out}
        onClick={() => setOpen(!open)}
        className="group -mx-2 flex min-h-8 w-[calc(100%+16px)] items-center gap-2 rounded-md px-2 text-left text-muted answers"
      >
        <span className={out ? "hops" : ""}>
          <MiniCat coat={helper.kind} />
        </span>
        <span className="shrink-0 text-text">{helperName[helper.kind]}</span>
        <span className="min-w-0 flex-1 truncate">
          {out
            ? (helper.looked.at(-1) ?? "on its way")
            : body.state === "failed"
              ? "came back without a report"
              : job}
        </span>
        {helper.looked.length > 0 && <span className="shrink-0 text-sm">{seen}</span>}
        {!out && (
          <ChevronRight
            size={16}
            strokeWidth={1.75}
            className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
          />
        )}
      </button>
      {open && (
        <div className="fade-in ml-2 border-l border-rule pl-4">
          <Prose text={report} />
          {helper.looked.length > 0 && (
            <p className="mt-1 mb-2 text-sm break-words text-muted">
              Looked at {helper.looked.join(", ")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const args = (b: ToolBody) => (b.call.args ?? {}) as Record<string, unknown>;

function fileVerb(b: ToolBody, done: boolean): [string, string] {
  const [first, second] = b.files ?? [];
  const path = first?.path ?? "";
  if (b.call.name === "rename_file") {
    return [done ? "Renamed" : "Rename", `${second?.path} to ${path}`];
  }
  if (first?.does === "delete") return [done ? "Deleted" : "Delete", path];
  return first?.does === "create"
    ? [done ? "Created" : "Create", path]
    : [done ? "Edited" : "Edit", path];
}

function Edited({ body, task }: { body: ToolBody; task: number }) {
  // Written line by line when it happens before the user's eyes, not when read later.
  const [writes] = useState(() => get().running.includes(task));
  const files = body.files ?? [];
  const shown = body.call.name === "rename_file" ? [] : files;
  const [verb, target] = fileVerb(body, true);
  const size = linesChanged(files);
  const wish = useApp((s) => s.settings.diffs);
  const first = files[0];
  return (
    <Action
      icon={Pencil}
      verb={verb}
      target={target}
      open={wish === "all" || (wish === "small" && size <= 40 && first?.does !== "delete")}
      aside={shown.length > 0 && <Stat files={files} />}
    >
      {shown.length > 0 && (
        <Panel>
          {!!body.left_out && (
            <p className="border-b border-rule px-3 py-2 text-sm text-muted">
              You left out {count(body.left_out, "part")} of this change.
            </p>
          )}
          {shown.map((f) => (
            <div key={f.path} className="relative">
              {f.does !== "delete" && (
                <button
                  type="button"
                  onClick={() => openFrom(task, f.path)}
                  className="absolute top-1 right-1 z-10 h-6 rounded-sm bg-fill px-2 text-sm hover:bg-fill-hover active:scale-[0.97]"
                >
                  Open file
                </button>
              )}
              <Diff file={f} writes={writes} />
            </div>
          ))}
        </Panel>
      )}
    </Action>
  );
}

function Ran({ task, body, live }: { task: number; body: ToolBody; live: Live | null }) {
  const { outcome } = body;
  const running = body.state === "running";
  const [ending, setEnding] = useState(false);
  const end = async () => {
    const project = get().project?.id;
    if (project === undefined) return;
    setEnding(true);
    if (!(await endCommand(project, task))) setEnding(false);
  };
  const ok = outcome?.ending === "finished" && outcome.exit === 0;
  const result = running ? (
    <span className="text-sm">
      <Since at={live?.since ?? Date.now()} />
    </span>
  ) : ok ? (
    <span className="shrink-0 text-sm">{duration(outcome.ms)}</span>
  ) : (
    <span className="shrink-0 text-sm text-danger">
      {outcome?.ending === "timed_out"
        ? `Ended after ${duration(outcome.ms)}`
        : outcome?.ending === "stopped" || outcome?.output.includes("[The user ended this command.")
          ? "Stopped"
          : `Failed, exit code ${outcome?.exit ?? "unknown"}`}
    </span>
  );
  return (
    <Action
      // A finished command folds by itself, a failed one stays open.
      key={running ? "running" : "ended"}
      icon={SquareTerminal}
      verb={running ? "Running" : "Ran"}
      target={body.command}
      failed={!running && !ok}
      open={running || !ok}
      aside={result}
    >
      <Panel>
        <Output text={running ? (live?.output ?? "") : (outcome?.output ?? body.result)} />
        {running && (
          <div className="border-t border-rule p-1">
            <Button kind="quiet" busy={ending} onClick={end}>
              <Square size={12} strokeWidth={1.75} fill="currentColor" /> Stop only this command
            </Button>
          </div>
        )}
        {!!body.touched?.length && (
          <p className="border-t border-rule px-3 py-2 text-sm text-muted">
            This command changed {body.touched.join(", ")}. Undo does not cover that.
          </p>
        )}
      </Panel>
    </Action>
  );
}

/** A tool of one of the user's connectors (MCP); the app's own never start so. */
const isConnector = (b: ToolBody) =>
  b.call.name.startsWith("c_") || b.call.name === "use_connector_tool";

/** What the connector's tool is given, without the name of the tool around it. */
function given(b: ToolBody): Record<string, unknown> {
  const all = args(b);
  if (b.call.name !== "use_connector_tool") return all;
  return all.input && typeof all.input === "object" ? (all.input as Record<string, unknown>) : {};
}

/** What a search connector looks for, or null for any other tool. */
function searched(b: ToolBody): string | null {
  const { query } = given(b);
  return isConnector(b) && /search/i.test(b.title) && typeof query === "string" ? query : null;
}

/** The pages a search came back with. Nothing is opened from here, only copied. */
function Sources({ text }: { text: string }) {
  const found = useMemo(() => sources(text), [text]);
  if (!found.length) return null;
  return (
    <ul aria-label="Sources" className="border-b border-rule py-1 pr-1 pl-3">
      {found.map((s) => (
        <li key={s.url} className="flex min-h-8 items-center gap-2">
          <Globe size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
          <span data-tip={s.url} className="min-w-0 truncate">
            {s.title}
          </span>
          <span className="shrink-0 text-sm text-muted">{s.host}</span>
          <span className="flex-1" />
          <CopyButton text={s.url} label="Copy the address" small />
        </li>
      ))}
    </ul>
  );
}

function look(b: ToolBody): { icon: LucideIcon; verb: string; target: string; plain?: boolean } {
  const a = args(b);
  const path = String(a.path ?? "");
  switch (b.call.name) {
    case "read_file":
      return { icon: FileText, verb: "Read", target: path };
    case "read_files": {
      const all = readPaths(b);
      return {
        icon: FileText,
        verb: "Read",
        target: all.length > 3 ? count(all.length, "file") : all.join(", "),
      };
    }
    case "use_skill":
      return { icon: BookOpen, verb: "Read the skill", target: String(a.name ?? "") };
    // The second name is from before 0.3.1.
    case "find_tools":
    case "find_connector_tools":
      return {
        icon: Plug,
        verb: "Looked for tools:",
        target: String(a.what ?? a.words ?? ""),
        plain: true,
      };
    case "connect_program":
    case "install_program":
      return { icon: Plug, verb: b.title, target: "" };
    case "read_web_page":
      return { icon: Globe, verb: "Read", target: String(a.url ?? "") };
    case "remember":
      return {
        icon: Bookmark,
        verb: b.state === "done" ? "Remembered" : "Remembering",
        target: String(a.note ?? ""),
        plain: true,
      };
    case "check_programs":
      return { icon: SquareTerminal, verb: b.title, target: "" };
    case "stop_program":
      return { icon: SquareTerminal, verb: b.title, target: "" };
    case "list_files":
      return { icon: Search, verb: "Listed files", target: path === "." ? "" : path };
    default:
      if (searched(b) !== null)
        return {
          icon: Globe,
          verb: b.state === "done" ? "Searched the web" : "Searching the web",
          target: searched(b) ?? "",
          plain: true,
        };
      if (isConnector(b))
        return { icon: Plug, verb: b.state === "done" ? "Used" : "Using", target: b.title };
      return { icon: Search, verb: "Searched", target: String(a.query ?? a.name ?? "") };
  }
}

/** What the agent wants to do, and the answer it waits for. */
function Question({ task, step, body }: { task: number; step: number; body: ToolBody }) {
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  // Which answer is on its way.
  const [sent, setSent] = useState<string | null>(null);
  const question = body.question ?? { why: "", always: false };
  const only = body.files?.length === 1 ? body.files[0] : undefined;
  const parts = only?.does === "edit" && !only.diff.cut ? only.diff.hunks.length : 1;
  const [chosen, setChosen] = useState(() => Array<boolean>(parts).fill(true));
  const wanted = chosen.filter(Boolean).length;
  const reply = async (answer: Parameters<typeof answerStep>[2]) => {
    setSent(answer.answer);
    if (!(await answerStep(task, step, answer))) setSent(null);
  };
  const [verb, target] = body.command
    ? [body.call.name === "start_program" ? "Start and keep running" : "Run", body.command]
    : body.helper
      ? [
          body.helper.kind === "scout" ? "Send out a scout" : "Ask a reviewer",
          String(args(body).job ?? ""),
        ]
      : body.files
        ? fileVerb(body, false)
        : body.call.name === "remember"
          ? ["Remember", String(args(body).note ?? "")]
          : searched(body) !== null
            ? ["Search the web", searched(body) ?? ""]
            : isConnector(body)
              ? ["Use the connector tool", body.title]
              : body.call.name === "read_web_page"
                ? ["Read the web page", String(args(body).url ?? "")]
                : ["Read", String(args(body).path ?? "")];
  const shown = body.call.name === "rename_file" ? [] : (body.files ?? []);
  return (
    <div
      role="group"
      aria-label="The agent asks for permission"
      className="my-3 overflow-hidden rounded-lg border border-rule bg-box"
    >
      <div className="flex items-baseline gap-2 px-4 pt-3 pb-2">
        <span className="shrink-0 font-semibold">{verb}</span>
        {body.helper && <MiniCat coat={body.helper.kind} />}
        {body.call.name === "remember" || body.helper ? (
          <span className="selectable min-w-0 break-words">{target}</span>
        ) : (
          <code className="selectable min-w-0 font-mono text-sm break-all">{target}</code>
        )}
        <span className="flex-1" />
        {shown.length > 0 && <Stat files={shown} />}
      </div>
      {shown.map((f) => (
        <div key={f.path} className="border-t border-rule bg-wing">
          <Diff
            file={f}
            chosen={parts > 1 ? chosen : undefined}
            toggle={(part) => setChosen(chosen.map((on, i) => (i === part ? !on : on)))}
          />
        </div>
      ))}
      {searched(body) !== null && (
        <p className="border-t border-rule px-4 py-2 text-muted">
          These words go to {body.title.split(" / ")[0]}.
        </p>
      )}
      {/* A plain search has nothing more to show. Anything else that is sent is shown. */}
      {isConnector(body) && !(searched(body) !== null && Object.keys(given(body)).length === 1) && (
        <pre className="selectable max-h-48 overflow-auto border-t border-rule bg-wing px-4 py-2 font-mono text-sm break-words whitespace-pre-wrap">
          {JSON.stringify(given(body), null, 2)}
        </pre>
      )}
      {question.why && <p className="border-t border-rule px-4 py-2 text-muted">{question.why}</p>}
      <Wider question={question} />
      <div className="border-t border-rule p-2">
        {refusing ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void reply({ answer: "no", reason });
            }}
          >
            <input
              // biome-ignore lint/a11y/noAutofocus: it appears because the user asked for it
              autoFocus
              aria-label="Tell it what to do instead"
              placeholder="What should it do instead? You can leave this empty"
              value={reason}
              maxLength={2000}
              onChange={(e) => setReason(e.target.value)}
              className="h-8 min-w-0 flex-1 rounded-md border border-edge bg-stage px-2 select-text placeholder:text-muted"
            />
            <Button kind="quiet" onClick={() => setRefusing(false)}>
              Back
            </Button>
            <Button type="submit" busy={sent === "no"} disabled={!!sent}>
              Deny
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              kind="primary"
              busy={sent === "yes" || sent === "parts"}
              disabled={!!sent || wanted === 0}
              onClick={() =>
                reply(
                  wanted === parts
                    ? { answer: "yes" }
                    : { answer: "parts", parts: chosen.flatMap((on, i) => (on ? [i] : [])) },
                )
              }
            >
              {wanted === parts ? "Allow" : `Allow ${wanted} of ${parts} parts`}
            </Button>
            {question.always && wanted === parts && (
              <Button
                busy={sent === "always"}
                disabled={!!sent}
                onClick={() => reply({ answer: "always" })}
              >
                {body.command
                  ? "Always allow this command"
                  : isConnector(body)
                    ? "Always allow this tool here"
                    : "Allow all edits in this run"}
              </Button>
            )}
            {question.alike && (
              <Button
                busy={sent === "alike"}
                disabled={!!sent}
                onClick={() => reply({ answer: "alike" })}
              >
                Always for files like these
              </Button>
            )}
            {!!question.together?.length && (
              <Button
                busy={sent === "together"}
                disabled={!!sent}
                onClick={() => reply({ answer: "together" })}
              >
                Allow all {question.together.length} steps
              </Button>
            )}
            <Button kind="quiet" disabled={!!sent} onClick={() => setRefusing(true)}>
              Deny
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** A mark that moves while the agent works. Still when less motion is wanted. */
export function Spinner() {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (lessMotion()) return;
    const timer = setInterval(() => setAt((n) => (n + 1) % SPIN.length), 120);
    return () => clearInterval(timer);
  }, []);
  return (
    <span aria-hidden="true" className="inline-block w-4 shrink-0 text-center text-track">
      {SPIN[at]}
    </span>
  );
}
const SPIN = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"];

export function Plan({ steps, done, active }: { steps: string[]; done: number; active?: boolean }) {
  return (
    <div className="my-2">
      <p className="flex min-h-8 items-center gap-2 font-medium">
        Plan
        {done > 0 && (
          <span className="font-normal text-muted">
            {done} of {steps.length}
          </span>
        )}
      </p>
      <ol className="grid gap-1">
        {steps.map((step, i) => (
          <li key={step} className="flex items-start gap-2">
            {i < done ? (
              <CheckIcon
                size={16}
                strokeWidth={1.75}
                className="mt-0.5 shrink-0 text-added"
                aria-label="Done"
              />
            ) : i === done && active ? (
              <span className="flex w-4 shrink-0 justify-center">
                <Spinner />
                <span className="sr-only">Now: </span>
              </span>
            ) : (
              <Circle
                size={16}
                strokeWidth={1.75}
                className="mt-0.5 shrink-0 text-edge"
                aria-hidden="true"
              />
            )}
            <span
              className={
                i < done
                  ? "text-muted line-through decoration-edge"
                  : i === done && active
                    ? "font-medium"
                    : ""
              }
            >
              {step}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The service asked for a pause; the app goes on by itself. */
function Pause({ until, reason }: { until: number; reason: string | null }) {
  const [left, setLeft] = useState(() => Math.max(0, until - Date.now()));
  useEffect(() => {
    const timer = setInterval(() => setLeft(Math.max(0, until - Date.now())), 500);
    return () => clearInterval(timer);
  }, [until]);
  const seconds = Math.ceil(left / 1000);
  if (reason) return <>{`${reason}. Asking again in ${seconds} s`}</>;
  return <>Too many requests. The service asked for a pause of {seconds} s</>;
}

/** Says when another model goes on with the task. */
function NowWith({ model }: { model: string }) {
  const services = useApp((s) => s.services);
  return (
    <p className="my-4 flex items-center gap-3 text-sm text-muted">
      <span className="h-px flex-1 bg-rule" />
      <span className="min-w-0 truncate">
        {shortName(model, services)} at {placeOf(model, services)} goes on
      </span>
      <span className="h-px flex-1 bg-rule" />
    </p>
  );
}

const choicesOf = (steps: Step[]) =>
  steps.flatMap(({ body }) => (body.kind === "chosen" ? [body] : []));

/** Which model Free Auto took, in one sentence. Null when it did not choose. */
function useChosen(steps: Step[]): string | null {
  const services = useApp((s) => s.services);
  const all = choicesOf(steps);
  const now = all.at(-1);
  if (!now) return null;
  const others = all.length - 1;
  return `Free Auto chose ${shortName(now.model, services)} at ${placeOf(now.model, services)}${
    others ? `, after ${count(others, "other")} could not answer` : ""
  }`;
}

/** That sentence, why it was this model, and which ones could not go on. */
function Chosen({ steps }: { steps: Step[] }) {
  const services = useApp((s) => s.services);
  const words = useChosen(steps);
  const all = choicesOf(steps);
  if (!words) return null;
  const rules = all.filter((c) => c.why.includes("under your rules")).length;
  return (
    <div className="my-2 ml-2 border-l border-rule pl-4 text-sm text-muted">
      <p>{words}</p>
      <ul className="mt-1 grid gap-1">
        {all.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list only grows
          <li key={i} className="break-words">
            <span className="text-text">{shortName(c.model, services)}</span>. {c.why}
          </li>
        ))}
        {rules > 0 && (
          <li>
            {count(rules, "model")} would only answer if you allow companies that may learn from
            your text.{" "}
            <button type="button" className={linkStyle} onClick={openServices}>
              Look at that setting
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** What the model thinks while it thinks: folded, and always at its newest line. */
function Thoughts({ live, words, since, task, steps }: ThoughtsProps) {
  const chosen = useChosen(steps);
  const [asked, setAsked] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    setAsked(false);
    if (live.phase !== "thinking") return;
    const timer = setTimeout(() => setLong(true), Math.max(0, live.since + 15_000 - Date.now()));
    return () => clearTimeout(timer);
  }, [live.phase, live.since]);
  const wish = useApp((s) => s.settings.thinking);
  const [open, setOpen] = useState(wish === "open");
  const box = useRef<HTMLDivElement>(null);
  const some = wish !== "hide" && live.phase === "thinking" && !!live.thinking.trim();
  // biome-ignore lint/correctness/useExhaustiveDependencies: it follows the text
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [live.thinking, open]);
  return (
    <>
      <div className="flex min-h-8 items-center gap-2">
        {/* The tip is not on the button: one that is disabled never gets the mouse. */}
        <span data-tip={chosen ?? undefined} className="-ml-2">
          <button
            type="button"
            aria-expanded={some ? open : undefined}
            disabled={!some}
            onClick={() => setOpen(!open)}
            className="flex min-h-8 items-center gap-2 rounded-md px-2 text-left text-muted answers"
          >
            <Spinner />
            <span className="shimmer">{words}</span>
            <span className="text-sm tabular-nums">
              <Since at={since} />
            </span>
            {some && (
              <ChevronRight
                size={16}
                strokeWidth={1.75}
                className={`transition-transform ${open ? "rotate-90" : ""}`}
              />
            )}
          </button>
        </span>
        {long && (
          <Button
            busy={asked}
            data-tip="Ends the thinking and asks for the answer"
            onClick={() => {
              setAsked(true);
              api.hurryRun(task).catch(() => setAsked(false));
            }}
            className="fade-in"
          >
            Answer now
          </Button>
        )}
      </div>
      {some && open && (
        <div
          ref={box}
          className="mt-1 mb-2 ml-2 max-h-44 overflow-y-auto border-l border-rule pl-4 text-sm break-words whitespace-pre-wrap text-muted"
        >
          {live.thinking.trim()}
        </div>
      )}
      {some && open && chosen && <Chosen steps={steps} />}
    </>
  );
}

interface ThoughtsProps {
  live: Live;
  words: string;
  steps: Step[];
  /** When the run began: how long all of it takes is what people want to know. */
  since: number;
  task: number;
}

/** What is happening this second, in words, with a mark that moves and a timer. */
function Now({ live, run, steps, plan, task }: NowProps) {
  const { model } = run;
  const text = useSmoothText(live.text);
  const services = useApp((s) => s.services);
  const words = {
    reading: `Asking ${shortName(model, services)}`,
    thinking: "Thinking",
    writing: "Writing",
    acting: "Working",
  }[live.phase];
  const step =
    plan && plan.done < plan.steps.length ? `, step ${plan.done + 1} of ${plan.steps.length}` : "";
  // A pause is told at once, and so is what comes after it.
  const pause = live.waits_until ? 0 : undefined;
  const steady = useSteady(`${words}${step}`, pause, pause);
  return (
    <div>
      {text && <Prose text={halfway(text)} />}
      {live.waits_until ? (
        <p className="flex min-h-8 items-center gap-2 text-muted">
          <Spinner />
          <Pause until={live.waits_until} reason={live.wait_reason} />
        </p>
      ) : (
        <Thoughts live={live} words={steady} since={run.started} task={task} steps={steps} />
      )}
    </div>
  );
}
interface NowProps {
  live: Live;
  run: Run;
  steps: Step[];
  plan: { steps: string[]; done: number } | null;
  task: number;
}

const endings: Record<string, string> = {
  stopped: "Stopped",
  failed: "It didn't work",
  stuck: "It got stuck",
  interrupted: "Interrupted",
};

/** The end of a run. Every fact was measured by the app, not told by the model. */
function Ending({
  task,
  run,
  steps,
  can,
  undone,
  newest,
  folded,
}: {
  task: number;
  run: Run;
  steps: Step[];
  can: boolean;
  undone: boolean;
  newest: boolean;
  /** The line above says how long it took already. */
  folded: boolean;
}) {
  const idle = useApp((s) => mayStart(s, task));
  const still = useApp((s) => settled(s, task));
  const diffs = steps.flatMap(({ body }) =>
    body.kind === "tool" && body.state === "done" ? (body.files ?? []) : [],
  );
  const paths = [...new Set(diffs.map((f) => f.path))];
  const { check } = run;
  const last = steps.at(-1)?.id;
  // The newest answer shows what can be done with it. Older ones stay quiet
  // until the mouse or the keyboard is there.
  const calm = newest
    ? ""
    : "opacity-0 transition-opacity group-focus-within/end:opacity-100 group-hover/end:opacity-100";
  const written = run.tokens_written ?? 0;
  const took = (run.ended ?? run.started) - run.started;
  const showFacts = useApp((s) => s.settings.runFacts);
  // A quick answer needs no clock below it. A long one says how long it took.
  const timed = showFacts && took >= 10_000 && (!folded || !newest);
  const chosen = useChosen(steps);
  const numbers = [
    `Took ${duration(took)}`,
    ...(run.tokens_read === null ? [] : [`${short(run.tokens_read + written)} tokens`]),
    ...(run.write_ms && written
      ? [`${(written / (run.write_ms / 1000)).toFixed(1)} tokens per second`]
      : []),
  ];
  const about = [...(showFacts ? [numbers.join(", ")] : []), ...(chosen ? [chosen] : [])];
  const [told, setTold] = useState(false);
  const looked = steps.findLast((s) => s.body.kind === "tool" && s.body.looked)?.body;
  const seen = looked?.kind === "tool" ? looked.looked : undefined;
  const changed = useApp((s) => s.tasks.find((t) => t.id === task)?.changed);
  const [listed, setListed] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const name = useApp((s) => {
    const t = s.tasks.find((t) => t.id === task);
    return t ? taskName(t) : "";
  });
  const router = useApp((s) => s.services?.connected.find((c) => c.router));
  const canAuto = !!findModel(useModels(), AUTO)?.usable;
  const today = useApp((s) => s.today);
  const limit = limitOf(run, today);
  return (
    <div className="mt-1">
      {run.state !== "done" && (
        <div className="my-2 rounded-lg border border-rule px-4 py-3">
          <h2 className="font-semibold">{endings[run.state]}</h2>
          {run.note && <p className="selectable mt-0.5 text-muted">{run.note}</p>}
          {newest && (
            <div className="mt-2 flex flex-wrap gap-2">
              {limit && (
                <Button kind="primary" onClick={() => set({ limit: { task, ...limit } })}>
                  See the ways on
                </Button>
              )}
              {needsConnecting(run) && (
                <Button
                  kind="primary"
                  onClick={() => set({ connecting: run.model.split("::")[0] ?? null })}
                >
                  Connect again
                </Button>
              )}
              {needsTraining(run, router) && router && (
                <Button
                  kind="primary"
                  disabled={!idle}
                  onClick={async () => {
                    await api
                      .serviceRules(router.id, router.paid, true)
                      .catch((e) => notify(toAppError(e).message, "error"));
                    await loadServices();
                    await startRun(task);
                  }}
                >
                  Allow and continue
                </Button>
              )}
              {offersAuto(run) && canAuto && (
                <Button
                  kind={needsTraining(run, router) && router ? "plain" : "primary"}
                  disabled={!idle}
                  onClick={async () => {
                    await pickModel(String(task), AUTO);
                    await startRun(task);
                  }}
                >
                  Use Free Auto
                </Button>
              )}
              <Button disabled={!idle} onClick={() => startRun(task)}>
                Continue
              </Button>
            </div>
          )}
        </div>
      )}
      {run.state === "done" && run.mode === "plan" && newest && (
        <div className="my-3 rounded-lg border border-rule bg-box p-3">
          <p className="mb-2">
            This is only a plan. Nothing was changed. Carry it out, or write what should be
            different.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              kind="primary"
              disabled={!idle}
              onClick={() => startRun(task, "Carry out your plan.", "ask")}
            >
              Carry it out, ask before edits
            </Button>
            <Button
              disabled={!idle}
              onClick={() => startRun(task, "Carry out your plan.", "edits")}
            >
              Carry it out, edit automatically
            </Button>
          </div>
        </div>
      )}
      {newest && seen && paths.length > 0 && (
        <section
          aria-label="What came out"
          className="float-in my-4 flex overflow-hidden rounded-lg border border-rule bg-box @max-[430px]:flex-col"
        >
          {seen.picture && (
            <button
              type="button"
              aria-label="Open the preview"
              onClick={() => openPanel("live")}
              className="group/shot w-2/5 max-w-52 shrink-0 overflow-hidden border-r border-rule @max-[430px]:w-full @max-[430px]:border-r-0"
            >
              <Shot
                name={seen.picture}
                label={`Picture of ${seen.title || seen.page}`}
                className="h-full transition-transform duration-200 group-hover/shot:scale-[1.03]"
              />
            </button>
          )}
          <div className="grid min-w-0 flex-1 content-center gap-1.5 px-4 py-3">
            <h2 className="truncate font-semibold">{seen.title || baseName(seen.page)}</h2>
            <ul className="grid gap-1">
              {facts(seen).map((f) => (
                <FactLine key={f.text} fact={f} />
              ))}
            </ul>
          </div>
        </section>
      )}
      <div className="group/end flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        {run.state === "done" && <h2 className="sr-only">Done</h2>}
        {check.result === "passed" && (
          <span className="flex items-center gap-1.5">
            <CircleCheck size={16} strokeWidth={1.75} className="text-added" />
            {check.command} passed
          </span>
        )}
        {check.result === "failed" && (
          <span className="flex items-center gap-1.5 text-danger">
            <CircleAlert size={16} strokeWidth={1.75} />
            {check.command} failed
          </span>
        )}
        {check.result === "not_run" && !seen && (
          <span className="flex items-center gap-1.5">
            <CircleAlert size={16} strokeWidth={1.75} />
            Not tested
          </span>
        )}
        {paths.length > 0 && (
          <button
            type="button"
            aria-expanded={listed}
            onClick={() => setListed(!listed)}
            className="-mx-2 flex h-8 items-center gap-2 rounded-md px-2 answers hover:text-text"
          >
            {paths.length === 1 ? baseName(paths[0] ?? "") : count(paths.length, "file")} changed
            <Stat files={diffs} />
            <ChevronRight
              size={16}
              strokeWidth={1.75}
              className={`transition-transform ${listed ? "rotate-90" : ""}`}
            />
          </button>
        )}
        {timed && <span className={calm}>{duration(took)}</span>}
        <div className={`ml-auto flex flex-wrap items-center justify-end gap-1 ${calm}`}>
          {about.length > 0 && (
            <IconButton
              label="About this answer"
              data-tip={about.join(". ")}
              aria-expanded={told}
              onClick={() => setTold(!told)}
              className="aria-expanded:bg-hover aria-expanded:text-text"
            >
              <Info size={16} strokeWidth={1.75} />
            </IconButton>
          )}
          <IconButton
            label="More"
            aria-haspopup="menu"
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              setMenu(menu ? null : { x: box.right - 240, y: box.bottom + 4 });
            }}
          >
            <Ellipsis size={16} strokeWidth={1.75} />
          </IconButton>
          {menu && (
            <Menu
              label="More"
              {...menu}
              width={240}
              close={closeMenu}
              items={[
                {
                  id: "fork",
                  label: "Go on from here in a new task",
                  icon: <GitFork size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
                  disabled: last === undefined,
                  run: () => forkTask(task, (last ?? 0) + 1),
                },
                ...(newest && paths.length
                  ? [
                      {
                        id: "replay",
                        label: "Replay the changes",
                        icon: <Play size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
                        run: () => set({ replay: task }),
                      },
                    ]
                  : []),
                ...(newest && run.state === "done" && paths.length
                  ? [
                      {
                        id: "share",
                        label: "Share as a picture",
                        icon: (
                          <Share2 size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
                        ),
                        run: () =>
                          set({
                            share: {
                              title: name,
                              added: diffs.reduce((n, f) => n + f.diff.added, 0),
                              removed: diffs.reduce((n, f) => n + f.diff.removed, 0),
                              files: paths.length,
                              ms: (run.ended ?? run.started) - run.started,
                              tokens: (run.tokens_read ?? 0) + (run.tokens_written ?? 0),
                              passed: check.result === "passed",
                            },
                          }),
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {can && (
            <button
              type="button"
              disabled={!still}
              onClick={() => undoRun(task, run.id, false)}
              className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 whitespace-nowrap answers hover:text-text active:scale-[0.97] disabled:opacity-40"
            >
              <Undo2 size={16} strokeWidth={1.75} /> Undo changes
            </button>
          )}
          {newest && paths.some((p) => /\.(html?|css|m?js)$/i.test(p)) && (
            <button
              type="button"
              onClick={() => openPanel("live")}
              className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 whitespace-nowrap answers hover:text-text active:scale-[0.97]"
            >
              <Globe size={16} strokeWidth={1.75} /> Preview
            </button>
          )}
          {can && newest && (
            <button
              type="button"
              onClick={() => openPanel("changes", task)}
              className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 whitespace-nowrap answers hover:text-text active:scale-[0.97]"
            >
              <FileDiffIcon size={16} strokeWidth={1.75} /> Review
            </button>
          )}
          {undone && (
            <button
              type="button"
              disabled={!still}
              onClick={() => undoRun(task, run.id, true)}
              className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 whitespace-nowrap answers hover:text-text active:scale-[0.97] disabled:opacity-40"
            >
              <Redo2 size={16} strokeWidth={1.75} /> Redo changes
            </button>
          )}
        </div>
      </div>
      {told && about.length > 0 && (
        <div className="fade-in">
          {showFacts && (
            <p className="my-2 ml-2 border-l border-rule pl-4 text-sm text-muted">
              {numbers.join(", ")}
            </p>
          )}
          <Chosen steps={steps} />
        </div>
      )}
      {listed && (
        <ul aria-label="Changed files" className="mt-1 rounded-md border border-rule">
          {paths.map((path) => (
            <li
              key={path}
              className="flex h-8 items-center gap-3 border-b border-rule pr-1 pl-3 last:border-0"
            >
              <FileIcon name={path} size={16} />
              <span data-tip={path} className="min-w-0 flex-1 truncate">
                {path}
              </span>
              <Stat files={diffs.filter((f) => f.path === path)} />
              <button
                type="button"
                onClick={() => openFrom(task, path)}
                className="h-6 rounded-sm px-2 text-sm text-muted answers hover:text-text"
              >
                Open
              </button>
              {can && changed?.includes(path) && (
                <button
                  type="button"
                  disabled={!still}
                  onClick={() => undoRun(task, run.id, false, path)}
                  className="h-6 rounded-sm px-2 text-sm text-muted answers hover:text-text disabled:opacity-40"
                >
                  Undo
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Appears when the mouse or the keyboard is near. */
const Copy = ({ text, className = "" }: { text: string; className?: string }) => (
  <CopyButton small text={text} className={`${nearby} ${className}`} />
);
const nearby = "opacity-0 group-hover/said:opacity-100 focus-visible:opacity-100";

// One formatter for all: making one is slow, and every message shows a time.
const dateTime = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const timeOf = (at: number) => dateTime.format(at);

export const Said = ({
  step,
  text,
  files,
  pictures,
  at,
  children,
}: {
  /** So a search can find its way here. */
  step?: number;
  text: string;
  files?: string[];
  pictures?: string[];
  at?: number;
  /** More buttons below it. */
  children?: ReactNode;
}) => (
  <div data-step={step} className="group/said mt-6 mb-2 flex flex-col items-end first:mt-0">
    <div className="w-fit max-w-[85%] rounded-lg bg-raised px-4 py-2">
      {!!pictures?.length && (
        <div className="mb-2 flex flex-wrap justify-end gap-2">
          {pictures.map((p, i) => (
            <Thumb key={p} name={p} label={`Picture ${i + 1}`} size={120} />
          ))}
        </div>
      )}
      <p className="selectable text-md break-words whitespace-pre-wrap">{text}</p>
      {!!files?.length && (
        <p className="mt-1 truncate text-sm text-muted">{files.map(baseName).join(", ")}</p>
      )}
    </div>
    <div className="flex h-6 items-center gap-0.5">
      {at !== undefined && (
        <span className="pr-1 text-sm text-muted opacity-0 group-hover/said:opacity-100">
          {timeOf(at)}
        </span>
      )}
      <Copy text={text} />
      {children}
    </div>
  </div>
);

/** A sent message, being changed right where it stands. */
function Rewrite({ task, step, close }: { task: number; step: Step; close: () => void }) {
  const said = step.body.kind === "user" ? step.body : { text: "", pictures: undefined };
  const [text, setText] = useState(said.text);
  const [sent, setSent] = useState<"undo" | "send" | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const choice = useRef<HTMLDivElement>(null);
  const idle = useApp((s) => mayStart(s, task));
  const sendKey = useApp((s) => s.settings.sendKey);
  // Files changed since then: the user says what happens to them, nothing is assumed.
  const changed = useApp((s) => !!s.histories[task]?.undoable.some((run) => run >= step.run));
  const coder = useApp((s) => s.settings.coder);
  const ready = idle && !sent && !!text.trim();
  useEffect(() => {
    const el = box.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const send = async (undo: boolean) => {
    if (!ready) return;
    setSent(undo ? "undo" : "send");
    const rewind = { step: step.id, undo };
    if (await startRun(task, text.trim(), undefined, said.pictures, rewind)) close();
    else setSent(null);
  };
  return (
    <form
      aria-label="Change this message"
      onSubmit={(e) => {
        e.preventDefault();
        if (!changed) void send(false);
      }}
      onKeyDown={(e) => {
        // A held Enter key must not go from the text straight through a choice.
        if (e.repeat && e.target instanceof HTMLButtonElement) e.preventDefault();
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
      }}
      className="mt-6 mb-2 rounded-lg border border-edge bg-box first:mt-0"
    >
      {!!said.pictures?.length && (
        <div className="flex flex-wrap gap-2 px-4 pt-3">
          {said.pictures.map((p, i) => (
            <Thumb key={p} name={p} label={`Picture ${i + 1}`} size={64} />
          ))}
        </div>
      )}
      <textarea
        ref={box}
        aria-label="Your message"
        value={text}
        maxLength={50_000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          const mod = e.ctrlKey || e.metaKey;
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          if (sendKey !== "enter" && !mod) return;
          e.preventDefault();
          if (e.repeat) return;
          if (changed) choice.current?.querySelector("button")?.focus();
          else void send(false);
        }}
        className="field-sizing-content block max-h-[40vh] w-full resize-none bg-transparent px-4 pt-3 pb-2 text-md select-text focus-visible:outline-none"
      />
      <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
        <p className="min-w-40 flex-1 px-1.5 text-sm text-muted">
          {changed
            ? coder
              ? "The agent changed files after this message."
              : "The cat changed things after this."
            : "What came after this message is set aside, not deleted."}
        </p>
        <Button kind="quiet" onClick={close}>
          Cancel
        </Button>
        {changed ? (
          <div ref={choice} className="flex flex-wrap gap-2">
            <Button busy={sent === "undo"} disabled={!ready} onClick={() => send(true)}>
              Undo changes and send
            </Button>
            <Button busy={sent === "send"} disabled={!ready} onClick={() => send(false)}>
              Keep changes and send
            </Button>
          </div>
        ) : (
          <Button kind="primary" type="submit" busy={!!sent} disabled={!ready}>
            Send
          </Button>
        )}
      </div>
    </form>
  );
}

/** A message in the conversation, and what can still be done with it. */
function Message({ task, step, files, aside }: MessageProps) {
  const [writing, setWriting] = useState(false);
  const coder = useApp((s) => s.settings.coder);
  const idle = useApp((s) => mayStart(s, task));
  if (step.body.kind !== "user") return null;
  const { text, pictures } = step.body;
  if (writing) return <Rewrite task={task} step={step} close={() => setWriting(false)} />;
  // Said while the agent worked, it is no point to go back to: its text goes to the box.
  const inPlace = idle && !aside && step.turn === 0;
  return (
    <Said step={step.id} text={text} files={files} pictures={pictures} at={step.created}>
      <IconButton
        label={inPlace ? "Edit" : "Write it again"}
        onClick={() => {
          if (inPlace) return setWriting(true);
          changeDraft(`reply-${task}`, { request: text });
          focusComposer();
        }}
        small
        className={nearby}
      >
        <Pencil size={16} strokeWidth={1.75} />
      </IconButton>
      {coder && (
        <IconButton
          label="Fork: try it differently in a new task"
          onClick={() => forkMessage(task, step)}
          small
          className={nearby}
        >
          <GitFork size={16} strokeWidth={1.75} />
        </IconButton>
      )}
    </Said>
  );
}
interface MessageProps {
  task: number;
  step: Step;
  files: string[];
  aside: boolean;
}

const FactLine = ({ fact }: { fact: Fact }) => (
  <li className="flex min-w-0 items-start gap-2" data-tip={fact.detail}>
    {fact.ok ? (
      <CheckIcon
        size={16}
        strokeWidth={1.75}
        className="mt-0.5 shrink-0 text-added"
        aria-label="Yes"
      />
    ) : (
      <CircleAlert
        size={16}
        strokeWidth={1.75}
        className="mt-0.5 shrink-0 text-warn"
        aria-label="Not yet"
      />
    )}
    <span className="min-w-0 break-words">{fact.text}</span>
  </li>
);

/** The app opened a page and says what it saw. */
function LookedAt({ body }: { body: ToolBody }) {
  const seen = body.looked;
  if (!seen) return null;
  const all = facts(seen);
  const bad = all.filter((f) => !f.ok).length;
  return (
    <Action
      icon={Eye}
      verb="Opened"
      target={seen.page}
      aside={
        <span className={`shrink-0 text-sm ${bad ? "text-warn" : ""}`}>
          {bad ? `${count(bad, "thing")} to fix` : "Looks fine"}
        </span>
      }
    >
      <Panel>
        <ul className="grid gap-1 px-3 py-2 text-sm">
          {all.map((f) => (
            <FactLine key={f.text} fact={f} />
          ))}
          {[...seen.errors, ...(seen.odd ?? [])].map((e) => (
            <li key={e} className="selectable pl-6 font-mono break-words text-muted">
              {e}
            </li>
          ))}
        </ul>
      </Panel>
    </Action>
  );
}

/** Everything a finished run did on its way, in one line. */
function Worked({ run, steps, open: wish, children }: WorkedProps) {
  const [open, setOpen] = useState(wish);
  const diffs = steps.flatMap(({ body: b }) =>
    b.kind === "tool" && b.state === "done" ? (b.files ?? []) : [],
  );
  const files = new Set(diffs.map((f) => f.path)).size;
  return (
    <div className="my-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-mx-2 flex min-h-8 items-center gap-2 rounded-md px-2 text-left text-muted answers hover:text-text"
      >
        <span>
          Worked for {duration((run.ended ?? run.started) - run.started)}
          {files > 0 && `, ${count(files, "file")}`}
        </span>
        {files > 0 && <Stat files={diffs} />}
        <ChevronRight
          size={16}
          strokeWidth={1.75}
          className={`transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && <div className="fade-in mt-1 ml-2 border-l border-rule pl-4">{children}</div>}
    </div>
  );
}
interface WorkedProps {
  run: Run;
  steps: Step[];
  open: boolean;
  children: ReactNode;
}

/** What could come next. A click only fills the box. */
function NextSteps({ task, next }: { task: number; next: string[] }) {
  return (
    <section aria-label="What could come next" className="mt-4">
      <h2 className="mb-2 text-sm text-muted">Next, maybe</h2>
      <ul className="grid justify-items-start gap-2">
        {next.map((n) => (
          <li key={n} className="max-w-full">
            <button
              type="button"
              onClick={() => {
                changeDraft(`reply-${task}`, { request: n });
                focusComposer();
              }}
              className="flex min-h-8 max-w-full items-center gap-2 rounded-md bg-fill py-1 pr-2 pl-3 text-left hover:bg-fill-hover active:scale-[0.97]"
            >
              <span className="min-w-0 break-words">{n}</span>
              <ArrowDown size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Offers taken without a question, so that one that failed is not tried forever. */
const taken = new Set<number>();
/** Only what was wished for just now: an old offer in an old chat stays one. */
const JUST_NOW = 60_000;

/** What it is to build needs files: a folder is made with one click. */
function Offer({ task, name, ended }: { task: number; name: string; ended: number | null }) {
  const coder = useApp((s) => s.settings.coder);
  const chats = useApp((s) => !!s.project?.chats);
  const idle = useApp((s) => mayStart(s, task));
  const projects = useApp((s) => s.projects);
  const place = useApp((s) => s.project?.name);
  const [busy, setBusy] = useState<"new" | "mine" | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const go = async (to: Parameters<typeof settleChat>[1]) => {
    setBusy(typeof to === "object" && "name" in to ? "new" : "mine");
    if (await settleChat(task, to)) await startRun(task);
    else setBusy(null);
  };
  // Without "I can code" nobody is asked for a folder: the wish leads straight to the thing.
  const byItself = !coder && chats && idle && ended !== null && Date.now() - ended < JUST_NOW;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as soon as it may
  useEffect(() => {
    if (!byItself || taken.has(task)) return;
    taken.add(task);
    void go({ name: name || "My game" });
  }, [byItself, task]);
  if (!coder)
    return chats ? (
      <section aria-label="Make it" className="float-in my-4 flex min-h-10 items-center gap-3">
        <h2 className="font-pixel text-3xl leading-none">Let's build it</h2>
        {!busy && !(byItself && !taken.has(task)) && (
          <Button kind="primary" disabled={!idle} onClick={() => go({ name: name || "My game" })}>
            Start
          </Button>
        )}
        {busy && <Spinner />}
      </section>
    ) : null;
  if (!chats)
    return (
      <p className="my-2 flex items-center gap-2 text-muted">
        <FolderPlus size={16} strokeWidth={1.75} className="shrink-0" />
        Went on in the project {place}
      </p>
    );
  return (
    <section
      aria-label="Make a project"
      className="float-in my-4 rounded-lg border border-rule bg-box p-4"
    >
      <h2 className="font-pixel text-3xl leading-none">Let's build it</h2>
      <p className="mt-2 text-pretty text-muted">
        It needs a folder for its files. I make a new one in Documents, Straycode, and start right
        away.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          kind="primary"
          busy={busy === "new"}
          disabled={!idle || !!busy}
          onClick={() => go({ name })}
        >
          <FolderPlus size={16} strokeWidth={1.75} />
          Make {name || "a project"}
        </Button>
        <Button
          busy={busy === "mine"}
          disabled={!idle || !!busy}
          aria-haspopup="menu"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setAt(at ? null : { x: box.left, y: box.bottom + 4 });
          }}
        >
          Use a folder I have
        </Button>
        <Button
          kind="quiet"
          disabled={!idle || !!busy}
          onClick={() => startRun(task, "Just tell me about it here. No project for now.")}
        >
          Only talk about it
        </Button>
      </div>
      {at && (
        <Menu
          label="Folder"
          {...at}
          width={280}
          close={close}
          items={[
            ...projects.slice(0, 6).map((p) => ({
              id: String(p.id),
              label: p.name,
              disabled: !p.available,
              icon: <Folder size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
              run: () => go({ project: p.id }),
            })),
            {
              id: "pick",
              label: "Choose another folder",
              separated: projects.length > 0,
              icon: <FolderOpen size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
              run: () => go("pick"),
            },
          ]}
        />
      )}
    </section>
  );
}

type PlanBody = Extract<Step["body"], { kind: "plan" }>;
const none: string[] = [];

/**
 * One step. Drawn again only when something about this step changes: while an
 * answer streams in, everything above it stays untouched.
 */
const StepView = memo(function StepView({
  step,
  task,
  files,
  plan,
  live,
  aside,
}: {
  step: Step;
  /** It was replaced by a changed message. */
  aside: boolean;
  task: number;
  files: string[];
  /** Only for the step that shows the plan. */
  plan: (PlanBody & { active?: boolean }) | null;
  /** Only for the step that is being carried out. */
  live: Live | null;
}) {
  const thinking = useApp((s) => s.settings.thinking);
  const { id, body } = step;
  switch (body.kind) {
    case "user":
      return <Message task={task} step={step} files={files} aside={aside} />;
    case "rewound":
      return body.kept?.length ? (
        <p className="mt-2 text-sm break-words text-muted">
          Kept what the earlier version changed: {body.kept.join(", ")}
        </p>
      ) : null;
    case "say":
      return (
        <div data-step={id} className="group/said relative my-3">
          <Prose text={ideas(body.text).text} />
          {body.cut && <p className="mt-1 text-muted">It was cut off here.</p>}
          <Copy text={body.text} className="absolute top-0 -right-6" />
        </div>
      );
    case "thought":
      return thinking === "hide" ? null : (
        <Action icon={Brain} verb={`Thought for ${duration(body.ms)}`} open={thinking === "open"}>
          <p className="selectable mt-1 mb-2 ml-2 max-h-[360px] overflow-y-auto border-l border-rule pl-4 break-words whitespace-pre-wrap text-muted">
            {body.text}
          </p>
        </Action>
      );
    case "plan":
      if (!plan) return null;
      // While it works, the plan itself stays in view above the message box.
      if (plan.active && plan.done < plan.steps.length)
        return (
          <p className="flex min-h-8 items-center gap-2 text-muted">
            <ListTodo size={16} strokeWidth={1.75} className="shrink-0" />
            Made a plan with {count(plan.steps.length, "step")}
          </p>
        );
      return <Plan steps={plan.steps} done={plan.done} active={plan.active} />;
    // Told in the details of the run.
    case "chosen":
      return null;
    case "offer":
      return <Offer task={task} name={body.name} ended={null} />;
    case "note":
      return <p className="my-1 text-sm text-muted">{body.title}</p>;
    case "condensed":
      return body.story ? (
        <Action icon={Brain} verb="Compacted: the model summed up everything above">
          <p className="selectable mt-1 mb-2 ml-2 border-l border-rule pl-4 break-words whitespace-pre-wrap text-muted">
            {body.story}
          </p>
          <p className="mb-2 ml-2 pl-4 text-sm text-muted">
            The app's own summary of what really happened goes with it, and counts where they
            differ.
          </p>
        </Action>
      ) : (
        <p className="my-1 text-sm text-muted">
          Compacted: the model now gets a summary of everything above. It was written by the app
          from what really happened.
        </p>
      );
    case "trimmed":
      return (
        <p className="my-1 text-sm text-muted">
          Compacted: {count(body.count, "older result")} no longer go to the model
        </p>
      );
    case "tool":
      if (showsCard(body)) return <ProgramCard task={task} step={id} body={body} />;
      if (body.state === "waiting" && body.call.name === ASKS_KEY)
        return <KeyCard task={task} step={id} body={body} />;
      if (body.state === "waiting") return <Question task={task} step={id} body={body} />;
      if (body.helper && body.state !== "refused")
        return <HelperCat body={body} helper={body.helper} />;
      if (body.command && (body.outcome || body.state === "running")) {
        return <Ran task={task} body={body} live={live} />;
      }
      if (body.call.name === "start_program" && body.state !== "refused") {
        const failed = body.state === "failed";
        return (
          <Action
            icon={SquareTerminal}
            verb={
              failed ? "Could not keep running" : body.state === "running" ? "Starting" : "Started"
            }
            target={body.command}
            failed={failed}
            open={failed}
          >
            <Panel>
              <Output text={body.result} />
            </Panel>
          </Action>
        );
      }
      if (body.state === "refused" || body.state === "failed") {
        const denied = body.state === "refused";
        return (
          <Action
            icon={denied ? X : CircleAlert}
            verb={denied ? "You denied:" : body.title}
            target={denied ? (body.command ?? body.title) : undefined}
            failed={!denied}
          >
            <Panel>
              <Output text={body.result} />
            </Panel>
          </Action>
        );
      }
      if (body.looked) return <LookedAt body={body} />;
      if (body.files?.length) return <Edited body={body} task={task} />;
      return (
        <Action {...look(body)}>
          <Panel>
            {searched(body) !== null && <Sources text={body.result} />}
            {!!body.pictures?.length && (
              <div className="flex flex-wrap gap-2 border-b border-rule p-3">
                {body.pictures.map((name, i) => (
                  <Shot
                    key={name}
                    name={name}
                    label={`Picture ${i + 1} from ${body.title}`}
                    className="w-60 max-w-full rounded-md"
                  />
                ))}
              </div>
            )}
            <Output text={body.result} />
          </Panel>
        </Action>
      );
  }
});

/** Looking around and thinking: worth one line when it is over, not ten. */
const isQuiet = ({ body }: Step) =>
  body.kind === "thought" ||
  (body.kind === "tool" &&
    body.state === "done" &&
    !body.files?.length &&
    !body.command &&
    !body.helper &&
    body.call.name !== "remember");

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** "Read 3 files, searched twice" */
export function summary(steps: Step[]): string {
  const names = steps.flatMap(({ body }) => (body.kind === "tool" ? [body.call.name] : []));
  const read = steps.flatMap(({ body }) => (body.kind === "tool" ? readPaths(body) : []));
  const files = new Set(read).size;
  const listed = names.filter((n) => n === "list_files").length;
  const reads = names.filter((n) => n === "read_file" || n === "read_files").length;
  const searched = names.length - reads - listed;
  const thought = steps.reduce((n, { body }) => n + (body.kind === "thought" ? body.ms : 0), 0);
  const all = [
    files > 0 && `read ${count(files, "file")}`,
    searched > 0 && `searched ${times(searched)}`,
    listed > 0 && "looked at the folders",
    thought > 0 && `thought for ${duration(thought)}`,
  ].filter((t): t is string => !!t);
  const text = all.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Steps as they are shown: alone, or several quiet ones together. */
export function bundles(steps: Step[], active: boolean): Step[][] {
  const out: Step[][] = [];
  for (const s of steps) {
    const last = out.at(-1);
    if (last && isQuiet(s) && last.every(isQuiet)) last.push(s);
    else out.push([s]);
  }
  // What is going on right now stays in sight.
  const now = active ? out.at(-1) : undefined;
  return out.flatMap((b) => (b.length < 3 || b === now ? b.map((s) => [s]) : [b]));
}

interface RunStepsProps {
  task: number;
  run: Run;
  steps: Step[];
  /** Its end was replaced by a changed message, so none is shown. */
  cut?: boolean;
  /** All of it was replaced. */
  aside?: boolean;
  /** The model of the run before this one. */
  before?: string;
  /** Steps before this id are folded away. */
  from: number;
  live: Live | null;
  /** Whether its changes can be undone, and whether some were. */
  can: boolean;
  undone: boolean;
  newest: boolean;
  /** Files the user attached, shown with the first message. */
  files: string[];
}

/** What it did between two things it said, in plain sentences. */
function Did({ steps, active }: { steps: Step[]; active: boolean }) {
  const all = plainSteps(steps);
  if (!all.length) return null;
  const list = (
    <ul className="my-2 grid gap-1 text-muted">
      {all.map((p) => (
        <li key={p.id}>
          {p.text}
          {p.exact && (
            <Exactly>
              <Exact text={p.exact} />
            </Exactly>
          )}
        </li>
      ))}
    </ul>
  );
  return active || all.length < 3 ? list : <Folded>{list}</Folded>;
}
function Folded({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="my-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-mx-2 flex min-h-8 items-center gap-2 rounded-md px-2 text-left text-muted answers hover:text-text"
      >
        What the cat did
        <ChevronRight
          size={16}
          strokeWidth={1.75}
          className={`transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && <div className="fade-in ml-2 border-l border-rule pl-4">{children}</div>}
    </div>
  );
}

/** What is happening this second, for somebody who does not care by whom. */
function PlainNow({ live, run, task }: { live: Live; run: Run; task: number }) {
  const folder = useApp(hasFolder);
  const text = useSmoothText(live.text);
  const steady = useSteady(
    { reading: "Thinking", thinking: "Thinking", writing: "Writing", acting: "Working" }[
      live.phase
    ],
  );
  const [asked, setAsked] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    setAsked(false);
    if (live.phase !== "thinking") return;
    const timer = setTimeout(() => setLong(true), Math.max(0, live.since + 15_000 - Date.now()));
    return () => clearTimeout(timer);
  }, [live.phase, live.since]);
  return (
    <div>
      {text && <Prose text={folder ? plainAnswer(halfway(text)) : halfway(text)} />}
      <p className="flex min-h-8 items-center gap-2 text-muted">
        <Spinner />
        {live.waits_until ? (
          <ShortBreak until={live.waits_until} />
        ) : (
          <>
            <span className="shimmer">{steady}</span>
            <span className="text-sm tabular-nums">
              <Since at={run.started} />
            </span>
          </>
        )}
        {long && !live.waits_until && (
          <Button
            busy={asked}
            data-tip="Ends the thinking and asks for the answer"
            onClick={() => {
              setAsked(true);
              api.hurryRun(task).catch(() => setAsked(false));
            }}
            className="fade-in"
          >
            Answer now
          </Button>
        )}
      </p>
    </div>
  );
}

/** What it thinks with asked for a pause; the app goes on by itself. */
export function ShortBreak({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return <>A short break. It goes on in {Math.max(0, Math.ceil((until - now) / 1000))} s</>;
}

/** A run without files, code, numbers and names of models. */
function PlainRun({ task, run, steps, from, live, files, newest, cut, aside }: RunStepsProps) {
  const folder = useApp(hasFolder);
  const active = isActive(run);
  const next = newest ? nextIdeas(run, steps) : none;
  const firstSaid = steps.find((s) => s.body.kind === "user")?.id;
  const out: ReactNode[] = [];
  let did: Step[] = [];
  const flush = () => {
    if (did.length) out.push(<Did key={`did-${did[0]?.id}`} steps={did} active={active} />);
    did = [];
  };
  for (const s of steps) {
    if (s.id < from) continue;
    const b = s.body;
    if (b.kind === "tool" && (b.state === "waiting" || showsCard(b))) {
      flush();
      out.push(<PlainQuestion key={s.id} task={task} step={s.id} body={b} />);
    } else if (b.kind === "tool" || b.kind === "thought") {
      // That it thought is only worth a word where it also did something.
      if (b.kind === "tool") did.push(s);
    } else if (b.kind === "user") {
      flush();
      out.push(
        <Message
          key={s.id}
          task={task}
          step={s}
          files={s.id === firstSaid ? files : none}
          aside={!!aside}
        />,
      );
    } else if (b.kind === "say") {
      flush();
      const text = folder ? plainAnswer(b.text) : ideas(b.text).text;
      if (text)
        out.push(
          <div key={s.id} data-step={s.id} className="group/said relative my-3">
            <Prose text={text} />
            {b.cut && <p className="mt-1 text-muted">It was cut off here.</p>}
            <Copy text={text} className="absolute top-0 -right-6" />
          </div>,
        );
    } else if (b.kind === "offer") {
      flush();
      out.push(
        <Offer key={s.id} task={task} name={b.name} ended={newest && !active ? run.ended : null} />,
      );
    }
  }
  flush();
  const acting = steps.some((s) => s.body.kind === "tool" && s.body.state === "waiting");
  const made = steps.some((s) => s.body.kind === "tool" && s.body.files?.length);
  const looked = steps.findLast((s) => s.body.kind === "tool" && s.body.looked)?.body;
  const seen = looked?.kind === "tool" ? looked.looked : undefined;
  return (
    <>
      {out}
      {live && active && newest && !acting && <PlainNow live={live} run={run} task={task} />}
      {newest && !active && made && seen && (
        <ul aria-label="What came out" className="my-3 grid gap-1">
          {plainFacts(seen).map((f) => (
            <FactLine key={f.text} fact={f} />
          ))}
        </ul>
      )}
      {newest && !active && !cut && run.state !== "done" && <Trouble task={task} run={run} />}
      {next.length > 0 && <NextSteps task={task} next={next} />}
    </>
  );
}

export const RunSteps = memo(function RunSteps(props: RunStepsProps) {
  const coder = useApp((s) => s.settings.coder);
  return coder ? <FullRun {...props} /> : <PlainRun {...props} />;
});

function FullRun({
  task,
  run,
  steps,
  from,
  live: now,
  can,
  undone,
  newest,
  files,
  before,
  cut = false,
  aside = false,
}: RunStepsProps) {
  const active = isActive(run);
  const live = newest && active ? now : null;
  // One plan, where it was first made, always as it stands now.
  const plans = steps.filter((s) => s.body.kind === "plan");
  const plan = (plans.at(-1)?.body ?? null) as PlanBody | null;
  const chosen = steps.some((s) => s.body.kind === "chosen");
  const firstSaid = steps.find((s) => s.body.kind === "user")?.id;
  // Worked out again only when steps come or go, not with every word that arrives.
  const shown = useMemo(
    () =>
      bundles(
        // Which model was taken is told in the details of the run.
        steps.filter((s) => s.id >= from && s.body.kind !== "chosen"),
        active,
      ),
    [steps, from, active],
  );
  const wish = useApp((s) => s.settings.finished);
  const apart = useMemo(
    () => (active || cut || aside || wish === "open" ? null : takeApart(run, shown.flat())),
    [active, cut, aside, wish, run, shown],
  );
  const next = newest ? nextIdeas(run, steps) : none;
  const acting = steps.some(
    (s) => s.body.kind === "tool" && (s.body.state === "waiting" || s.body.state === "running"),
  );
  const draw = (some: Step[][]) =>
    some.map((bundle) => {
      const all = bundle.map((s) => (
        <StepView
          key={s.id}
          step={s}
          task={task}
          files={s.id === firstSaid ? files : none}
          plan={s.id === plans[0]?.id && plan ? { ...plan, active } : null}
          live={s.body.kind === "tool" && s.body.state === "running" ? live : null}
          aside={aside}
        />
      ));
      return bundle.length === 1 ? (
        all
      ) : (
        <Action key={`b${bundle[0]?.id}`} icon={Search} verb={summary(bundle)}>
          <div className="ml-2 border-l border-rule pl-4">{all}</div>
        </Action>
      );
    });
  return (
    <>
      {before !== undefined && before !== run.model && !chosen && <NowWith model={run.model} />}
      {apart ? (
        <>
          {draw(apart.head.map((s) => [s]))}
          <Worked run={run} steps={apart.work} open={false}>
            {draw(bundles(apart.work, false))}
          </Worked>
          {apart.end && draw([[apart.end]])}
        </>
      ) : (
        draw(shown)
      )}
      {live && !acting && <Now live={live} run={run} steps={steps} plan={plan} task={task} />}
      {!active && !cut && (
        <Ending
          task={task}
          run={run}
          steps={steps}
          can={can}
          undone={undone}
          newest={newest}
          folded={!!apart}
        />
      )}
      {next.length > 0 && <NextSteps task={task} next={next} />}
    </>
  );
}
