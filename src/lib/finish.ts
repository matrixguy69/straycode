import type { Looked, Run, Step } from "./api";

/** A finished run, taken apart for the screen. */
export interface Finished {
  /** What the user said first, and what must stay in sight. */
  head: Step[];
  /** Everything it did on the way: one line that opens. */
  work: Step[];
  /** The answer. Never folded. */
  end: Step | null;
}

const isWork = ({ body: b }: Step) => b.kind === "tool" || b.kind === "plan" || b.kind === "note";

/**
 * The parts of a run that is over, or null when there is nothing to fold:
 * an answer in a conversation is simply an answer.
 */
export function takeApart(run: Run, steps: Step[]): Finished | null {
  if (!steps.some(isWork)) return null;
  const lastWork = steps.findLastIndex(isWork);
  const at = steps.findLastIndex((s) => s.body.kind === "say");
  // When it is done, the last words are the answer, also when the app looked at
  // the result or ran a check after them.
  const end = run.state === "done" || at > lastWork ? (steps[at] ?? null) : null;
  const first = steps.findIndex((s) => s.body.kind !== "user");
  const head: Step[] = [];
  const work: Step[] = [];
  steps.forEach((s, i) => {
    if (s === end) return;
    const stays =
      i < first ||
      s.body.kind === "offer" ||
      // A plan that was asked for is the answer.
      (run.mode === "plan" && s.body.kind === "plan");
    (stays ? head : work).push(s);
  });
  return work.length ? { head, work, end } : null;
}

/** No idea for the thing itself, but a hint for somebody who has no app like this one. */
const CHORE = /\bindex\.html\b|\bin (a|your) browser\b|^(open|run|test|check|try|confirm|play)\b/i;
const idea = (n: string) => {
  const plain = n.replace(/(?<![.!?])\.$/, "");
  return plain.charAt(0).toUpperCase() + plain.slice(1);
};

/** Ideas the model wrote as "Next: ..." at the end, taken out of the text. */
export function ideas(text: string): { text: string; next: string[] } {
  const lines = text.trimEnd().split("\n");
  const next: string[] = [];
  while (lines.length) {
    const line = (lines.at(-1) ?? "").trim();
    const found = /^(?:[-*]\s+|\d+[.)]\s+)?\**next\**:\**\s*(.+)$/i.exec(line);
    if (found?.[1]) next.unshift(found[1].replace(/\*+$/, "").trim());
    else if (line || !next.length) break;
    lines.pop();
  }
  return {
    text: lines.join("\n").trimEnd(),
    next: next
      .filter((n) => n.length <= 160 && !CHORE.test(n))
      .slice(0, 3)
      .map(idea),
  };
}

export interface Fact {
  ok: boolean;
  text: string;
  detail?: string;
}

/** What playing it for a moment showed. Nothing where there is nothing to say. */
function playedFacts({ controls = [], empty, still, scrolls, odd = [] }: Looked): Fact[] {
  const out: Fact[] = [];
  const say = (text: string, detail?: string) => out.push({ ok: false, text, detail });
  if (controls.length) {
    const names = new Intl.ListFormat("en-GB").format(controls.slice(0, 3));
    say(
      controls.length === 1
        ? `${names} is also a control inside the page`
        : `${names} are also controls inside the page`,
    );
  }
  // A picture of one colour never changes either: said once.
  if (empty) say("The game shows only one colour");
  else if (still) say("Nothing in it ever moves");
  if (scrolls) say("It does not fit its window");
  if (odd.length)
    say(
      odd.some((o) => o.startsWith("There is no picture called"))
        ? "A picture in it is missing"
        : "Something in it is not quite right",
      odd.join("\n"),
    );
  return out;
}

/** What the app itself saw on the page. Nothing here comes from the model. */
export function facts(seen: Looked): Fact[] {
  const { errors, buttons, dead, phone, blank } = seen;
  const out: Fact[] = [];
  if (blank) out.push({ ok: false, text: "The page is empty" });
  out.push(
    errors.length
      ? {
          ok: false,
          text: errors.length === 1 ? "Opens with an error" : `Opens with ${errors.length} errors`,
          detail: errors.join("\n"),
        }
      : { ok: true, text: "Opens without errors" },
  );
  if (buttons && !dead.length)
    out.push({
      ok: true,
      text: buttons === 1 ? "Its button does something" : `All ${buttons} buttons do something`,
    });
  if (dead.length)
    out.push({
      ok: false,
      text:
        dead.length === 1
          ? `"${dead[0]}" does nothing yet`
          : `${dead.length} buttons do nothing yet`,
      detail: dead.join(", "),
    });
  out.push(
    phone ? { ok: true, text: "Fits on a phone" } : { ok: false, text: "Too wide for a phone" },
  );
  return [...out, ...playedFacts(seen)];
}

export interface Version {
  /** The run that made it; 0 is before the first. */
  run: number;
  name: string;
  picture: string | null;
}

/**
 * How the project looked after each run of a conversation, and which one it
 * is now. Runs that changed nothing are left out.
 */
export function versions(
  runs: Run[],
  steps: Step[],
  undoable: number[],
  undone: number[],
): { all: Version[]; now: number } {
  const all: Version[] = [];
  let wish = "";
  for (const run of runs) {
    // One that simply went on belongs to the wish before it.
    const said = steps.find((s) => s.run === run.id && s.body.kind === "user")?.body;
    if (said?.kind === "user") wish = said.text.split("\n")[0] ?? "";
    if (!undoable.includes(run.id) && !undone.includes(run.id)) continue;
    const own = steps.filter((s) => s.run === run.id);
    // All of it was replaced by a changed message.
    if (!own.length) continue;
    const shot = own.findLast((s) => s.body.kind === "tool" && s.body.looked?.picture)?.body;
    all.push({
      run: run.id,
      name: wish || "Version",
      picture: (shot?.kind === "tool" && shot.looked?.picture) || null,
    });
  }
  const now = all.findLast((v) => undoable.includes(v.run))?.run ?? 0;
  return { all: all.length ? [{ run: 0, name: "Before", picture: null }, ...all] : [], now };
}
