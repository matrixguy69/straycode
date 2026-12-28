import { Search } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { Made } from "../lib/api";
import { type Best, scoreText } from "../lib/gameTalk";
import { FOR_CODERS, GROUPS, STARTERS, type Starter, starterOf, TAB_FROM } from "../lib/starters";
import { has } from "../lib/things";
import { agoText } from "../lib/time";
import { openAnywhere, openStarter } from "../state/actions";
import { openPanel } from "../state/panel";
import { set, useApp } from "../state/store";
import { firstPage } from "./LivePreview";
import { Shot } from "./Pictures";
import { Poster } from "./Poster";
import { bestOf, usePlays } from "./play/usePlays";
import { MyThings } from "./things/MyThings";
import { useMade } from "./things/useThings";
import { Button, linkStyle, MiniCat } from "./ui";

/** Every page of the app is built like this: a name, one sentence, then what is on it. */
export function Page({ title, about, tools, children }: PageProps) {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-8 pt-11 pb-14 @max-[640px]:px-5 @max-[640px]:pt-7">
      <h1 className="font-pixel text-4xl @max-[640px]:text-3xl">{title}</h1>
      <p className="mt-2 text-pretty text-muted">{about}</p>
      {tools && <div className="mt-5 flex flex-wrap items-center gap-2">{tools}</div>}
      <div className="mt-5">{children}</div>
    </div>
  );
}
interface PageProps {
  title: string;
  about: string;
  tools?: ReactNode;
  children: ReactNode;
}

function Find({ label, value, onChange }: FindProps) {
  return (
    <label className="ml-auto flex h-8 w-60 items-center gap-2 rounded-md bg-raised px-3 @max-[640px]:ml-0 @max-[640px]:w-full">
      <Search size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
      />
    </label>
  );
}
interface FindProps {
  label: string;
  value: string;
  onChange: (text: string) => void;
}

/** The best score as a card says it, or nothing. */
const bestText = (best: Best | null | undefined) => (best ? `Best: ${scoreText(best)}` : "");

function StarterCard({
  starter: s,
  big,
  best,
}: {
  starter: Starter;
  big: boolean;
  best?: Best | null;
}) {
  const opening = useApp((st) => st.opening);
  return (
    <button
      type="button"
      disabled={opening}
      onClick={() => openStarter(s.id)}
      className="tile group flex size-full flex-col overflow-hidden rounded-lg border border-rule bg-box text-left"
    >
      <span className={`block w-full overflow-hidden ${big ? "h-44" : "h-32"}`}>
        <Poster id={s.id} />
      </span>
      <span className="px-4 pt-3 pb-4">
        <span className="block font-pixel text-3xl leading-none">{s.title}</span>
        <span className="mt-2 block text-pretty text-muted">{s.about}</span>
        {best && <span className="mt-1 block truncate text-sm text-muted">{bestText(best)}</span>}
      </span>
    </button>
  );
}

/** Small things that already work. */
export function Starters() {
  const coder = useApp((s) => s.settings.coder);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [query, setQuery] = useState("");
  // A bot needs a terminal and a server of one's own.
  const all = coder ? FOR_CODERS : STARTERS.filter((s) => s.group !== "Code");
  const shown = all.filter(
    (s) => (group === "All" || s.group === group) && has(query, s.title, s.about, s.group),
  );
  const full = shown.length === all.length;
  const tabs = GROUPS.filter(
    (g) => g === "All" || all.filter((s) => s.group === g).length >= TAB_FROM,
  );
  // Of these there is a copy already, and pressing the card goes back to it.
  const projects = useApp((s) => s.projects);
  const opening = useApp((s) => s.opening);
  const copies = projects.filter((p) => p.available && starterOf(p.name));
  const had = new Set(copies.map((p) => starterOf(p.name)?.id));
  const plays = usePlays();
  // Of several copies the one used last: it is what the card opens.
  const best = (id: string) =>
    bestOf(plays.get(copies.find((p) => starterOf(p.name)?.id === id)?.id ?? -1));
  return (
    <Page
      title="Starters"
      about="Small things that already work. Play one, then tell the cat what to change."
      tools={
        <>
          <div role="group" aria-label="Kind" className="flex flex-wrap gap-2">
            {tabs.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={group === g}
                onClick={() => setGroup(g)}
                className="h-8 rounded-md px-3 text-muted answers hover:text-text active:scale-[0.97] aria-pressed:bg-fill aria-pressed:text-text"
              >
                {g}
              </button>
            ))}
          </div>
          <Find label="Find a starter" value={query} onChange={setQuery} />
        </>
      }
    >
      {shown.length ? (
        <ul className="grid grid-cols-12 gap-4">
          {shown.map((s, i) => (
            <li
              key={s.id}
              className={`flex flex-col @max-[640px]:col-span-12 ${
                !full
                  ? "col-span-4 @max-[860px]:col-span-6"
                  : i === 0
                    ? "col-span-8"
                    : i === 1
                      ? "col-span-4"
                      : "col-span-3 @max-[860px]:col-span-6"
              }`}
            >
              <div className="flex-1">
                <StarterCard starter={s} big={full && i < 2} best={best(s.id)} />
              </div>
              {had.has(s.id) && (
                <button
                  type="button"
                  disabled={opening}
                  aria-label={`Start a fresh ${s.title}`}
                  onClick={() => openStarter(s.id, true)}
                  className={`${linkStyle} mt-1 self-start`}
                >
                  Start fresh
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">Nothing like that here yet. Ask for it in a chat instead.</p>
      )}
    </Page>
  );
}

/** Opens what was made: its project, the conversation about it, and the page. */
export async function openMade(made: Made) {
  await openAnywhere(made.project, made.task);
  openPanel("live", made.task);
}

export function MadeCard({ made, best }: { made: Made; best?: Best | null }) {
  const about = [
    bestText(best),
    made.title && made.title !== made.name ? made.name : "",
    agoText(made.at),
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      onClick={() => openMade(made)}
      className="tile group block w-full overflow-hidden rounded-lg border border-rule bg-box text-left"
    >
      <Shot name={made.picture} label="" className="border-b border-rule" />
      <span className="block px-3 py-2">
        <span className="block truncate" data-tip={made.title || made.name}>
          {made.title || made.name}
        </span>
        <span className="block truncate text-sm text-muted" data-tip={best ? about : undefined}>
          {about}
        </span>
      </span>
    </button>
  );
}

/** Everything that was made: for beginners on one large screen, for coders as pictures. */
export const Library = () => (useApp((s) => s.settings.coder) ? <Pictures /> : <MyThings />);

function Pictures() {
  const made = useMade();
  const plays = usePlays();
  // The scores belong to a project. Of several pages in it, one is the game.
  const scored = useMemo(() => {
    const pages = new Map<number, string[]>();
    for (const m of made ?? []) pages.set(m.project, [...(pages.get(m.project) ?? []), m.page]);
    return new Map([...pages].map(([id, all]) => [id, firstPage(all) ?? all[0]]));
  }, [made]);
  const [query, setQuery] = useState("");
  const shown = useMemo(
    () => (made ?? []).filter((m) => has(query, m.title, m.name, m.page)),
    [made, query],
  );
  return (
    <Page
      title="Library"
      about="Everything you made here. Click one to see it and go on with it."
      tools={
        !!made?.length && <Find label="Find something you made" value={query} onChange={setQuery} />
      }
    >
      {made === null ? (
        <ul aria-hidden="true" className="grid grid-cols-3 gap-4 @max-[640px]:grid-cols-2">
          {[0, 1, 2].map((n) => (
            <li key={n} className="pulse h-48 rounded-lg bg-raised" />
          ))}
        </ul>
      ) : shown.length ? (
        <ul className="grid grid-cols-3 gap-4 @min-[900px]:grid-cols-4 @max-[640px]:grid-cols-2">
          {shown.map((m) => (
            <li key={`${m.project}/${m.page}`} className="later">
              <MadeCard
                made={m}
                best={scored.get(m.project) === m.page ? bestOf(plays.get(m.project)) : null}
              />
            </li>
          ))}
        </ul>
      ) : query ? (
        <p className="text-muted">Nothing here has this name.</p>
      ) : (
        <div className="flex max-w-[460px] items-start gap-5 rounded-lg border border-rule bg-box p-5">
          <MiniCat coat="scout" size={3} />
          <div>
            <h2 className="font-semibold">Nothing here yet</h2>
            <p className="mt-1 text-pretty text-muted">
              Pages and games you build show up here with a picture. The quickest way to the first
              one is a starter.
            </p>
            <Button kind="primary" className="mt-4" onClick={() => set({ view: "starters" })}>
              Look at the starters
            </Button>
          </div>
        </div>
      )}
    </Page>
  );
}
