import { type FormEvent, useRef, useState } from "react";
import { api, type ToolBody, toAppError } from "../lib/api";
import { answerStep } from "../state/agent";
import { get } from "../state/store";
import { SecretField } from "./SecretField";
import { Button } from "./ui";

/** The tool with which the model asks for a key. It says a name, never a value. */
export const ASKS_KEY = "ask_for_key";

/**
 * A field for a key of the project, such as a bot's token. What is typed goes
 * straight into the project's `.env`. It is kept nowhere else: not in the
 * state of the app, the chat or a draft, and it is gone from the field at once.
 */
export function KeyCard({
  task,
  step,
  body,
  plain = false,
}: {
  task: number;
  step: number;
  body: ToolBody;
  /** For somebody who has never seen a command. */
  plain?: boolean;
}) {
  const box = useRef<HTMLInputElement>(null);
  const [filled, setFilled] = useState(false);
  const [sent, setSent] = useState<"yes" | "no" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const args = (body.call.args ?? {}) as Record<string, unknown>;
  const name = String(args.name ?? "");
  const folder = String(args.folder ?? "");
  const file = folder ? `${folder}/.env` : ".env";
  const reply = async (answer: "yes" | "no") => {
    setSent(answer);
    const said = answer === "yes" ? { answer } : { answer, reason: "" };
    if (!(await answerStep(task, step, said))) setSent(null);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const typed = box.current;
    const project = get().project?.id;
    if (!typed?.value.trim() || project === undefined) return;
    setSent("yes");
    setProblem(null);
    try {
      await api.saveProjectKey(project, task, folder, name, typed.value);
    } catch (e) {
      setProblem(toAppError(e).message);
      setSent(null);
      return;
    }
    typed.value = "";
    setFilled(false);
    await reply("yes");
  };
  const label = `key-${step}`;
  return (
    <form
      onSubmit={save}
      aria-label={plain ? "The cat asks for a key" : "The agent asks for a key"}
      className={`rise my-3 rounded-lg border border-rule p-4 ${plain ? "bg-raised" : "bg-box"}`}
    >
      <label htmlFor={label} className="text-base font-semibold text-pretty">
        {plain ? "The cat needs a key for this" : "A key is needed"}
      </label>
      <p className="mt-1 text-sm text-pretty text-muted">
        <code className="font-mono break-all text-text">{name}</code>
        {body.question?.why && `: ${body.question.why}`}
      </p>
      <SecretField
        ref={box}
        id={label}
        maxLength={4200}
        placeholder="Paste it here"
        aria-describedby={`${label}-about`}
        aria-invalid={!!problem}
        disabled={!!sent}
        onChange={(e) => setFilled(!!e.target.value.trim())}
        className="mt-3"
      />
      {problem && (
        <p role="alert" className="mt-2 text-sm text-pretty text-danger">
          {problem}
        </p>
      )}
      <p id={`${label}-about`} className="mt-2 text-sm text-pretty text-muted">
        It is saved in {file} in your project, on this PC. The AI is told that it is there, not what
        it is. Never paste a key into the chat.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          kind="primary"
          busy={sent === "yes"}
          disabled={!!sent || !filled || !name}
        >
          Save the key
        </Button>
        <Button
          kind="quiet"
          busy={sent === "no"}
          disabled={!!sent}
          onClick={() => void reply("no")}
        >
          Not now
        </Button>
      </div>
    </form>
  );
}
