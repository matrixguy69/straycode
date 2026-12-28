import type { Played } from "../../lib/api";
import type { Starter } from "../../lib/starters";
import { bareScore, capital, factsOf, isGame, lastAt, type Thing, when } from "../../lib/things";
import { focusComposer, openAnywhere, openRecent, openStarter } from "../../state/actions";
import { openPanel } from "../../state/panel";
import { set } from "../../state/store";
import { bestOf } from "../play/usePlays";
import type { Item } from "./List";

type Plays = Map<number, Played>;

/** Whether something made from a starter got a name of its own, not "Snake" or "Snake 2". */
const isOwn = ({ starter, name }: Thing) =>
  !!starter && !/^( \d+)?$/.test(name.replace(starter.title, ""));

/** Something the user has. */
export function ownItem(thing: Thing, plays: Plays): Item {
  const { starter, name } = thing;
  const played = plays.get(thing.project);
  const best = bestOf(played);
  const at = lastAt(thing, played);
  const then = at ? when(at) : "";
  // What it was made from is only news when it is called something else than "Snake 2".
  const from = starter && isOwn(thing) ? starter.title : "";
  return {
    key: thing.key,
    look: { name, picture: thing.picture, starter },
    name,
    line: [from, then].filter(Boolean).join(", ") || starter?.about || "",
    about: from ? [`Made from ${from}`, then].filter(Boolean).join(", ") : starter?.about || then,
    score: best && bareScore(best),
    facts: factsOf(played),
    word: "Go on",
    fresh: false,
  };
}
/** Only the first letter of a line is large. */
export const lined = (item: Item): Item => ({
  ...item,
  line: capital(item.line),
  about: capital(item.about),
});

/** A starter, with how its last copy went. */
export function starterItem(starter: Starter, copy: Thing | undefined, plays: Plays): Item {
  const played = copy && plays.get(copy.project);
  const best = bestOf(played);
  const at = copy && lastAt(copy, played);
  return {
    key: `new/${starter.id}`,
    look: { name: starter.title, picture: null, starter },
    name: starter.title,
    // Somebody may have made something of their own out of it.
    line:
      [copy && isOwn(copy) ? copy.name : "", at ? when(at) : ""].filter(Boolean).join(", ") ||
      starter.about,
    about: starter.about,
    score: best && bareScore(best),
    facts: [],
    word: isGame(starter) ? "Play" : "Open",
    fresh: !copy,
  };
}

/** Goes on with something the user has. */
export async function openThing({ project, task }: Thing) {
  if (task === null) return void (await openRecent(project));
  await openAnywhere(project, task);
  openPanel("live", task);
}

/** Opens it with the keyboard in the box, where a change is asked for. */
export async function openToChange(open: () => Promise<unknown>) {
  await open();
  focusComposer();
}

export const openFresh = (starter: Starter) => openStarter(starter.id, true);

/** Whether there is a page that can be sent, and how. */
export const sending = ({ project, task, page, name }: Thing) =>
  page === null ? undefined : () => set({ sending: { project, task, page, name } });
