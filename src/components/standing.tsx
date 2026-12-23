import type { RunState, Task } from "../lib/api";
import { AUTO, findModel, type Models, splitModel, useModels } from "../state/models";

export interface Standing {
  kind: "quiet" | "working" | "waiting" | "failed" | "on";
  /** Always in words too, so colour is never the only sign. */
  text: string;
}

const ran: Record<RunState, Standing> = {
  working: { kind: "working", text: "Working" },
  waiting: { kind: "waiting", text: "Needs your OK" },
  done: { kind: "quiet", text: "Done" },
  stopped: { kind: "quiet", text: "Stopped" },
  failed: { kind: "failed", text: "Didn't work" },
  stuck: { kind: "failed", text: "Got stuck" },
  interrupted: { kind: "failed", text: "Interrupted" },
};

/** Where a task stands. */
export function standingOf(task: Task, models: Models): Standing {
  if (task.state) return ran[task.state];
  const quiet = (text: string): Standing => ({ kind: "quiet", text });
  if (!task.model) return quiet("Needs a model");
  if (task.model === AUTO) {
    return quiet(findModel(models, AUTO)?.usable ? "Not started" : "No free model ready");
  }
  const inOllama = splitModel(task.model).service === null;
  if (inOllama ? !models.ollama : !models.services) return quiet("Checking model");
  if (inOllama && models.ollama?.state !== "running") return quiet("Ollama is off");
  return quiet(findModel(models, task.model) ? "Not started" : "Model is gone");
}

export const useStanding = (task: Task): Standing => standingOf(task, useModels());

const colours = {
  quiet: "bg-edge",
  working: "pulse bg-track",
  waiting: "bg-warn",
  failed: "bg-danger",
  on: "bg-added",
};

export const StatusDot = ({ kind }: { kind: Standing["kind"] }) => (
  <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${colours[kind]}`} />
);
