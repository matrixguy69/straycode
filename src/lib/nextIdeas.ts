import type { Run, Step } from "./api";
import { ideas } from "./finish";

const none: string[] = [];

/** What the answer of a run that is done offers to do next. `steps` may hold other runs too. */
export function nextIdeas(run: Run | undefined, steps: Step[]): string[] {
  if (run?.state !== "done") return none;
  const last = steps.findLast((s) => s.run === run.id && s.body.kind === "say")?.body;
  return last?.kind === "say" ? ideas(last.text).next : none;
}
