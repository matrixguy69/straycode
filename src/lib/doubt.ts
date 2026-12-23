import type { ModelRecord } from "./api";

/** Runs before the app dares to say anything about a model. */
const ENOUGH = 4;

/** Billions of parameters, when the name says so: "qwen3:4b" is 4. */
export function sizeOf(name: string): number | null {
  const found = /(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)b(?![a-z0-9])/i.exec(name);
  return found ? Number(found[1]) : null;
}

/** Whether a request is a lot of work, going only by its words. */
export function isLarge(text: string): boolean {
  const words = text.trim().split(/\s+/).length;
  const wide =
    /\b(whole|entire|every file|all files|from scratch|rewrite|refactor|migrate|convert|redesign|full app|complete app)\b/i.test(
      text,
    );
  const parts = text.split("\n").filter((l) => /^\s*(?:[-*•]|\d+[.)])\s+\S/.test(l)).length;
  return words > 160 || parts >= 6 || (wide && words > 5);
}

/**
 * One honest sentence when a task may be too much for a model, or nothing. It
 * goes by what this model did on this PC before, then by its size. It never
 * promises that something will work.
 */
export function doubt(model: string, text: string, records: ModelRecord[]): string | null {
  const own = records.find((r) => r.model === model);
  if (own && own.runs >= ENOUGH && own.done / own.runs < 0.5) {
    return `This model finished ${own.done} of its last ${own.runs} runs here. Another one may do better.`;
  }
  const proven = own && own.runs >= ENOUGH && own.done / own.runs >= 0.75;
  const size = sizeOf(model);
  if (!proven && size !== null && size < 14 && isLarge(text)) {
    return "This looks like a big job for a small model. Smaller steps or a larger model work better.";
  }
  return null;
}
