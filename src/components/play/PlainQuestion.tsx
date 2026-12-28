import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { ToolBody } from "../../lib/api";
import { partOf } from "../../lib/playSteps";
import { answerStep } from "../../state/agent";
import { Diff } from "../Diff";
import { ASKS_KEY, KeyCard } from "../KeyCard";
import { ProgramCard, showsCard } from "../ProgramCard";
import { Button } from "../ui";

/** What is behind a sentence, word for word. */
export function Exactly({ open = false, children }: { open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group/exact mt-2">
      <summary className="-mx-2 flex min-h-8 w-fit list-none items-center gap-1 rounded-md px-2 text-sm text-muted answers hover:text-text">
        Show exactly what
        <ChevronRight
          size={16}
          strokeWidth={1.75}
          className="transition-transform group-open/exact:rotate-90"
        />
      </summary>
      <div className="mt-1 overflow-hidden rounded-md bg-wing">{children}</div>
    </details>
  );
}
export const Exact = ({ text }: { text: string }) => (
  <pre className="selectable max-h-40 overflow-auto px-3 py-2 font-mono text-sm break-words whitespace-pre-wrap [font-variant-ligatures:none]">
    {text}
  </pre>
);

const args = (b: ToolBody) => (b.call.args ?? {}) as Record<string, unknown>;
const isConnector = (b: ToolBody) =>
  b.call.name.startsWith("c_") || b.call.name === "use_connector_tool";

/**
 * What is asked, in a plain sentence, and what it means exactly. Only a change
 * of the user's own thing may keep that folded: all else is always in sight.
 */
export function wordsFor(b: ToolBody): { ask: string; exact: string | null; outside: boolean } {
  if (b.command)
    return {
      ask:
        b.call.name === "start_program"
          ? "May the cat start something on your PC and keep it running?"
          : "May the cat run something on your PC?",
      exact: b.command,
      outside: true,
    };
  if (isConnector(b))
    return {
      ask: `May the cat use ${b.title.split(" / ")[0]}?`,
      exact: `${b.title}\n${JSON.stringify(b.call.args ?? {}, null, 2)}`,
      outside: true,
    };
  if (b.call.name === "read_web_page")
    return {
      ask: "May the cat read this page on the internet?",
      exact: String(args(b).url ?? ""),
      outside: true,
    };
  if (b.call.name === "remember")
    return {
      ask: "May the cat remember this?",
      exact: String(args(b).note ?? ""),
      outside: true,
    };
  if (b.helper)
    return {
      ask: "May another cat have a look first?",
      exact: String(args(b).job ?? ""),
      outside: true,
    };
  const files = b.files ?? [];
  const first = files[0];
  if (first) {
    if (first.does === "delete")
      return { ask: "May the cat delete something?", exact: first.path, outside: true };
    // Two names: the old one belongs to what is exactly meant.
    if (b.call.name === "rename_file")
      return {
        ask: "May the cat give something another name?",
        exact: files.map((f) => f.path).join("\n"),
        outside: true,
      };
    const odd = partOf(first.path) === "other";
    return {
      ask: odd ? "May the cat change this?" : "May the cat make this change?",
      exact: odd ? files.map((f) => f.path).join("\n") : null,
      outside: odd,
    };
  }
  return { ask: "May the cat read this?", exact: String(args(b).path ?? b.title), outside: true };
}

/** Exactly what the two wider answers to a command would cover, before they are given. */
export function Wider({ question }: { question: NonNullable<ToolBody["question"]> }) {
  const { alike, together = [] } = question;
  const part = (title: string, lines: string[]) => (
    <div className="border-t border-rule px-4 py-2">
      <p className="text-sm text-pretty text-muted">{title}</p>
      <ul className="mt-1 grid gap-1">
        {lines.map((l) => (
          <li key={l} className="selectable font-mono text-sm break-all">
            {l}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <>
      {alike &&
        part("For files like these: only what stands in < > may differ, nothing is overwritten.", [
          alike,
        ])}
      {together.length > 0 &&
        part(
          "All steps together: these lines, only in this run, and installing only once.",
          together,
        )}
    </>
  );
}

interface Asked {
  task: number;
  step: number;
  body: ToolBody;
}

/** A question for permission, for somebody who has never seen a command. */
export const PlainQuestion = (asked: Asked) => {
  const { body } = asked;
  if (showsCard(body)) return <ProgramCard task={asked.task} step={asked.step} body={body} />;
  return body.call.name === ASKS_KEY ? <KeyCard {...asked} plain /> : <Permission {...asked} />;
};

function Permission({ task, step, body }: Asked) {
  // Which answer is on its way.
  const [sent, setSent] = useState<string | null>(null);
  const reply = async (answer: Parameters<typeof answerStep>[2]) => {
    setSent(answer.answer);
    if (!(await answerStep(task, step, answer))) setSent(null);
  };
  const { ask, exact, outside } = wordsFor(body);
  const shown = body.call.name === "rename_file" ? [] : (body.files ?? []);
  return (
    <section
      aria-label="The cat asks for permission"
      className="rise my-3 rounded-lg border border-rule bg-raised p-4"
    >
      <h2 className="text-base font-semibold text-pretty">{ask}</h2>
      {body.question?.why && (
        <p className="mt-1 text-sm text-pretty text-muted">{body.question.why}</p>
      )}
      {/* A change with a reason to ask, such as a file with passwords, is no ordinary one. */}
      <Exactly open={outside || !!body.question?.why}>
        {exact && <Exact text={exact} />}
        {shown.map((f) => (
          <div key={f.path} className="max-h-60 overflow-auto border-t border-rule first:border-0">
            <p className="px-3 pt-2 font-mono text-sm break-all">{f.path}</p>
            <Diff file={f} />
          </div>
        ))}
        {body.question && <Wider question={body.question} />}
      </Exactly>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          kind="primary"
          busy={sent === "yes"}
          disabled={!!sent}
          onClick={() => reply({ answer: "yes" })}
        >
          Yes, go on
        </Button>
        <Button
          busy={sent === "no"}
          disabled={!!sent}
          onClick={() => reply({ answer: "no", reason: "" })}
        >
          No
        </Button>
        {body.question?.alike && (
          <Button
            busy={sent === "alike"}
            disabled={!!sent}
            onClick={() => reply({ answer: "alike" })}
          >
            Yes to files like these
          </Button>
        )}
        {!!body.question?.together?.length && (
          <Button
            busy={sent === "together"}
            disabled={!!sent}
            onClick={() => reply({ answer: "together" })}
          >
            Yes to all {body.question.together.length} steps
          </Button>
        )}
        {body.question?.always && (
          <Button
            kind="quiet"
            busy={sent === "always"}
            disabled={!!sent}
            onClick={() => reply({ answer: "always" })}
          >
            {body.command
              ? "Always allow exactly this"
              : isConnector(body)
                ? "Always allow this here"
                : "Yes to all changes this time"}
          </Button>
        )}
      </div>
    </section>
  );
}
