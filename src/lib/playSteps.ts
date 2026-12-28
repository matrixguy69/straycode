import type { Live, Looked, Run, Step, StepBody, ToolBody } from "./api";
import { facts, ideas, type Version } from "./finish";

/** What a file is for, in the words of somebody who only wants to play. */
type Part = "page" | "game" | "looks" | "knobs" | "picture" | "sound" | "other";

export function partOf(path: string): Part {
  if (/(^|\/)knobs\.js$/i.test(path)) return "knobs";
  if (/\.html?$/i.test(path)) return "page";
  if (/\.css$/i.test(path)) return "looks";
  if (/\.(m?js|jsx|tsx?|py)$/i.test(path)) return "game";
  if (/\.(png|jpe?g|gif|svg|webp|ico)$/i.test(path)) return "picture";
  if (/\.(mp3|wav|ogg|m4a)$/i.test(path)) return "sound";
  return "other";
}

export type Thing = "game" | "page" | "thing";

/** What it is called: only a word, so a wrong guess does no harm. */
export function thingOf(...texts: (string | null | undefined)[]): Thing {
  for (const t of texts) {
    if (!t) continue;
    if (
      /\b(games?|play\w*|snake|quiz\w*|pong|tetris|arcade|jump\w*|flappy|maze|puzzles?|pet|clicker|platformer|obby|racing|shooter|dodge\w*|tic[- ]tac[- ]toe|memory|breakout|minesweeper|pinball)\b/i.test(
        t,
      )
    )
      return "game";
    if (/\b(pages?|sites?|websites?|blog|portfolio|list|calendar|tracker|calculator)\b/i.test(t))
      return "page";
  }
  return "thing";
}

const wrote: Record<Part, [made: string, changed: string, now: string]> = {
  page: ["Built the page", "Changed the page", "Building the page"],
  game: ["Wrote how it works", "Changed how it works", "Writing how it works"],
  looks: ["Made it pretty", "Changed the looks", "Making it pretty"],
  knobs: ["Added things you can change", "Changed the controls", "Adding things you can change"],
  picture: ["Drew a picture", "Changed a picture", "Drawing a picture"],
  sound: ["Added a sound", "Changed a sound", "Adding a sound"],
  other: ["Prepared something", "Changed something small", "Preparing something"],
};

export interface Plain {
  text: string;
  /** What the exact thing was, for those who want to know. Only outside the made thing. */
  exact?: string;
  bad?: boolean;
}

const args = (b: ToolBody) => (b.call.args ?? {}) as Record<string, unknown>;
const connector = (b: ToolBody) =>
  b.call.name.startsWith("c_") || b.call.name === "use_connector_tool";

/** What the app lays before the model begins, see `base.rs`. */
const BASE = /^(index\.html|style\.css|pictures\.js|kit\.js|base\.css|README\.md)$/i;

/** A file of the base that the model never wrote says nothing to a beginner. */
export const quietFiles = (paths: string[], steps: Step[]) => {
  const wrote = new Set(
    steps.flatMap(({ body: b }) =>
      b.kind === "tool" && b.state === "done" ? (b.files ?? []).map((f) => f.path) : [],
    ),
  );
  return paths.filter((p) => !BASE.test(p) || wrote.has(p));
};

/** It wanted to write a file of the base and was told to leave it. */
const leftIt = (b: ToolBody) => !b.files?.length && /^Kept .+ as it is$/.test(b.title);

/** One thing it did, as a sentence. Null when it is not worth one. */
export function plainStep(body: StepBody, thing: Thing = "thing"): Plain | null {
  if (body.kind === "thought") return { text: "Thought about it" };
  if (body.kind !== "tool" || leftIt(body)) return null;
  const now = body.state === "running";
  const name = body.call.name;
  if (body.command) {
    const did =
      body.state === "refused"
        ? "You did not let it run something on your PC"
        : now
          ? "Running something on your PC"
          : "Ran something on your PC";
    const bad = body.state === "failed" || (!!body.outcome && body.outcome.exit !== 0);
    return { text: bad ? `${did}, and it did not work` : did, exact: body.command, bad };
  }
  if (body.card) {
    const { name: program, card } = body.card;
    if (body.state === "refused") return { text: `Goes on without ${program}` };
    if (body.state === "failed") return { text: `${program} is not ready`, bad: true };
    if (now) return { text: `Waiting for ${program}` };
    return { text: `${program} is ${card === "connect" ? "connected" : "here now"}` };
  }
  if (body.state === "refused") return { text: "You said no to one step" };
  if (name === "read_web_page")
    return {
      text: now ? "Reading a page on the internet" : "Read a page on the internet",
      exact: String(args(body).url ?? ""),
    };
  if (connector(body))
    return {
      text: `${now ? "Using" : "Used"} ${body.title.split(" / ")[0]}`,
      exact: `${body.title}\n${JSON.stringify(body.call.args ?? {}, null, 2)}`,
    };
  if (body.state === "failed") return { text: "Tried something that did not work", bad: true };
  if (body.looked) {
    const bad = facts(body.looked).some((f) => !f.ok);
    return { text: bad ? "Tried it out and found something to repair" : "Tried it out" };
  }
  const file = body.files?.[0];
  if (file) {
    if (file.does === "delete") return { text: "Took something away" };
    const part = partOf(file.path);
    const words = wrote[part][now ? 2 : file.does === "create" ? 0 : 1];
    return {
      text: part === "game" && thing === "game" ? words.replace("how it works", "the game") : words,
    };
  }
  if (name === "remember") return { text: "Remembered something for later" };
  if (body.helper) return { text: now ? "Another cat is looking" : "Another cat had a look" };
  return { text: now ? "Looking at what is there" : "Looked at what is there" };
}

/** Sentences for a list of steps: the same one twice in a row is said once. */
export function plainSteps(steps: Step[], thing: Thing = "thing"): (Plain & { id: number })[] {
  const out: (Plain & { id: number })[] = [];
  for (const { id, body } of steps) {
    const p = plainStep(body, thing);
    if (!p) continue;
    const last = out.at(-1);
    if (last && last.text === p.text && !p.exact && !last.exact) continue;
    out.push({ ...p, id });
  }
  return out;
}

export interface Making {
  id: "think" | "page" | "game" | "looks" | "knobs" | "try" | "other";
  text: string;
  done: boolean;
}

/**
 * What has been done of a first version, and what is going on now. Only what
 * really happened stands here: nothing that is still to come is promised.
 */
export function making(
  steps: Step[],
  live: Live | null,
  active: boolean,
  thing: Thing,
  /** It is about the first version, not about a change. */
  first = true,
): Making[] {
  const out: Making[] = [];
  const did = (id: Making["id"], text: string) => {
    const old = out.find((m) => m.id === id);
    if (!old) out.push({ id, text, done: true });
  };
  let now: string | null = null;
  for (const { body } of steps) {
    if (body.kind === "thought" || body.kind === "plan") {
      did("think", "Thought it through");
      continue;
    }
    if (body.kind !== "tool") continue;
    const plain = plainStep(body, thing);
    if (body.state === "running" || body.state === "waiting") {
      now = plain?.text ?? null;
      continue;
    }
    if (body.state !== "done") continue;
    if (body.looked) {
      did("try", plain?.text ?? "Tried it out");
      continue;
    }
    for (const f of body.files ?? []) {
      if (f.does === "delete") continue;
      const part = partOf(f.path);
      if (part === "picture" || part === "sound" || part === "other") continue;
      const [made] = wrote[part];
      did(
        part,
        part === "game" && thing === "game" ? made.replace("how it works", "the game") : made,
      );
    }
  }
  if (!active) return out;
  const empty = out.length === 0;
  const begun = out.some((m) => m.id !== "think" && m.id !== "try");
  const text =
    now ??
    (live?.phase === "writing"
      ? begun
        ? "Writing the next part"
        : first
          ? "Writing the first part"
          : "Writing the change"
      : live?.phase === "acting"
        ? "Putting it in its place"
        : empty
          ? "Thinking it through"
          : "Thinking about what comes next");
  out.push({ id: "other", text, done: false });
  return out;
}

/** How much of a first version is there, for the floor the cat lays. */
export function laid(all: Making[]): number {
  const worth: Record<string, number> = { think: 0.2, page: 0.3, game: 0.3, looks: 0.2 };
  const sum = all.reduce((n, m) => n + (m.done ? (worth[m.id] ?? 0.15) : 0), 0);
  return Math.min(1, sum);
}

/** An honest word for whoever has waited a while. */
export function patience(ms: number, first = true): string | null {
  if (ms >= 120_000)
    return "This one takes long, but it is still going. You can wait, or stop and wish for something smaller.";
  if (first) return ms >= 5_000 ? "This often takes a few minutes." : null;
  return ms >= 30_000 ? "Still at it. It is not done yet." : null;
}

const FILE =
  /(?:\b(?:the|your|an?)\s+)?(?:file\s+)?[`"']?(?:[\w-]+\/)*[\w-]+\.(html?|css|m?js|jsx|tsx?|json|md|txt|py|toml)[`"']?(?:\s+file\b)?/gi;

/** An answer without code and without the names of files. */
export function plainAnswer(text: string): string {
  const named = (whole: string, end: string) => {
    const part = partOf(`x.${end}`);
    const word =
      /knobs/i.test(whole) || part === "knobs"
        ? "the controls"
        : part === "page"
          ? "the page"
          : part === "looks"
            ? "the looks"
            : part === "game"
              ? "the inner workings"
              : "a note";
    return /^[A-Z]/.test(whole) && /^(The|Your|An?|File)\s/.test(whole)
      ? word.charAt(0).toUpperCase() + word.slice(1)
      : word;
  };
  return ideas(text)
    .text.replace(/```[\s\S]*?(```|$)/g, "")
    .replace(FILE, named)
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The first sentences of an answer, as many as fit in a glance. */
export function shortAnswer(text: string, most = 200): string {
  // A sentence about files says nothing to whoever only sees the game.
  const about = new RegExp(FILE.source, "i");
  const rest = ideas(text)
    .text.replace(/```[\s\S]*?(```|$)/g, "")
    .split(/(?<=[.!?])(?=\s)/)
    .filter((s) => !about.test(s))
    .join("");
  const all = plainAnswer(rest.trim() ? rest : text)
    .replace(/\*\*/g, "")
    .replace(/^#+\s*/gm, "")
    .split(/\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^([-*+]|\d+[.)])\s/.test(l))
    .join(" ")
    // The app has said already that it is ready.
    .replace(/^(all )?(done|finished|ready|complete)[.!]\s+(?=\S)/i, "");
  if (all.length <= most) return all;
  const ends = [...all.matchAll(/[.!?](?=\s|$)/g)].map((m) => m.index + 1);
  const end = ends.findLast((i) => i <= most) ?? ends.find((i) => i <= most * 1.4);
  if (end) return all.slice(0, end);
  return `${all.slice(0, all.lastIndexOf(" ", most))} …`;
}

/** What the app saw, without the messages of a programming language. */
export const plainFacts = (seen: Looked) =>
  facts(seen).map(({ ok, text }) => ({
    ok,
    text: text.startsWith("Opens with")
      ? ok
        ? "It opens"
        : "Something in it is broken"
      : text === "Fits on a phone"
        ? "It fits on a phone"
        : text === "Too wide for a phone"
          ? "It is too wide for a phone"
          : text
              .replace("Its button does something", "The button works")
              .replace("All 2 buttons", "Both buttons")
              .replace(/buttons do something$/, "buttons work"),
  }));

export interface Broken {
  /** It opens badly, not only with a button that does nothing yet. */
  badly: boolean;
  /** What was found, in a sentence without its full stop. */
  what: string;
}

/** What the app saw to be broken when it looked last in this run. */
export function brokenIn(steps: Step[], run: number | undefined): Broken | null {
  const body = steps.findLast(
    (s) => s.run === run && s.body.kind === "tool" && s.body.looked,
  )?.body;
  const seen = body?.kind === "tool" ? body.looked : undefined;
  if (!seen) return null;
  // Where it stands in which file says nothing to the user, and the cat has read it.
  const errors = seen.errors.map((e) =>
    e
      .replace(/^\S+\.\w+(:\d+)*:?\s+/, "")
      .replace(/[\s.]+$/, "")
      .slice(0, 160),
  );
  const what = [
    ...(seen.blank ? ["nothing can be seen"] : []),
    ...errors.slice(0, 3),
    ...seen.dead.slice(0, 3).map((d) => `"${d}" does nothing`),
  ].filter(Boolean);
  if (!what.length) return null;
  return { badly: seen.blank || errors.length > 0, what: [...new Set(what)].join(", ") };
}

const changedBy = (steps: Step[], run: number) =>
  steps.some(
    ({ run: r, body: b }) =>
      r === run && b.kind === "tool" && b.state === "done" && !!b.files?.length,
  );

/**
 * The run that made the first version: a page nobody had before, or the game
 * of a base, whose page is there before it. Runs that only made other new
 * files are on the way there.
 */
export function firstRun(runs: Run[], steps: Step[]): number | null {
  for (const run of runs) {
    if (!changedBy(steps, run.id)) continue;
    const files = steps.flatMap(({ run: r, body: b }) =>
      r === run.id && b.kind === "tool" && b.state === "done" ? (b.files ?? []) : [],
    );
    const main = files.some(
      (f) => f.does === "create" && (partOf(f.path) === "page" || f.path === "game.js"),
    );
    if (main) return run.id;
    if (!files.every((f) => f.does === "create")) return null;
  }
  return null;
}

/**
 * This run brought the first version to its end: it is ready. Runs before it may
 * have made parts of it, but none of them came to an end.
 */
export function finishesFirst(runs: Run[], steps: Step[], run: Run): boolean {
  const first = firstRun(runs, steps);
  if (run.state !== "done" || first === null || run.id < first || !changedBy(steps, run.id))
    return false;
  return !runs.some(
    (r) => r.id >= first && r.id < run.id && r.state === "done" && changedBy(steps, r.id),
  );
}

/** The versions worth a picture. Before the first there was only an empty place. */
export const worthShowing = (all: Version[], first: number | null) =>
  first === null ? all : all.filter((v) => v.run !== 0);

/**
 * Where to go back to when a run could not repair what it broke: the newest
 * version before it that opened well, or simply the one before.
 */
export function workedBefore(all: Version[], steps: Step[], run: number): number | null {
  const at = all.findIndex((v) => v.run === run);
  const before = at < 0 ? [] : all.slice(0, at);
  const fine = before.findLast((v) => {
    const seen = steps.findLast(
      (s) => s.run === v.run && s.body.kind === "tool" && s.body.looked,
    )?.body;
    return seen?.kind === "tool" && seen.looked && !seen.looked.errors.length && !seen.looked.blank;
  });
  return (fine ?? before.at(-1))?.run ?? null;
}

/** Why a run ended badly, for somebody who knows nothing of keys and models. */
export function plainTrouble(run: Pick<Run, "state" | "note">): { title: string; text: string } {
  const note = run.note ?? "";
  if (run.state === "stopped")
    return { title: "Stopped", text: "Nothing is lost. It goes on whenever you want." };
  if (run.state === "interrupted")
    return { title: "It was cut off", text: "The app was closed while the cat was at work." };
  if (run.state === "stuck") {
    if (/still doesn't work/.test(note))
      return {
        title: "The cat could not repair it",
        text: "It tried twice, and it still does not work. Your last good version is safe.",
      };
    // The engine gives a plain reason when it could not repair something.
    const plain = note && !/\b(models?|agent|rounds|files?|command|steps)\b/i.test(note);
    return {
      title: "The cat got stuck",
      text: plain
        ? plainAnswer(note)
        : /rounds/.test(note)
          ? "It worked for a long time and is still not done. Look at it, then let it go on."
          : "It tried a few times and could not get it to work.",
    };
  }
  if (
    /no longer accepts your key|doesn't accept the key|not connected any more|not signed in to/.test(
      note,
    )
  )
    return {
      title: "The cat can't think right now",
      text: "It has to be connected again to what it thinks with.",
    };
  if (/internet connection|can't be reached/i.test(note))
    return { title: "No answer", text: "Is this PC on the internet? Try it again in a moment." };
  if (/no longer fits/.test(note))
    return {
      title: "That got too long",
      text: "The cat can't keep all of this in its head. Wish for one small thing at a time.",
    };
  if (/usage limit is reached/.test(note))
    return {
      title: "The cat needs a break",
      text: "The plan it thinks with has reached its limit. Nothing is lost.",
    };
  if (/too many requests|used up|overloaded|No free model/i.test(note)) {
    const when = /in about (\d+ (?:second|minute|hour)s?)/.exec(note)?.[1];
    return {
      title: "The cat needs a break",
      text: `What it thinks with is ${/used up/.test(note) ? "used up for now" : "busy"}. ${
        when ? `Try again in about ${when}.` : "Try again in a while."
      } Nothing is lost.`,
    };
  }
  if (/memory/i.test(note))
    return {
      title: "This PC is too full right now",
      text: "Close something big, then let it go on.",
    };
  return { title: "That did not work", text: "Something went wrong on the way. Nothing is lost." };
}
