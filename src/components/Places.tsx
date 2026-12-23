import { MessageCircle, Search } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { api, type Made, type ProjectRow } from "../lib/api";
import { GROUPS, STARTERS, type Starter } from "../lib/starters";
import { agoText } from "../lib/time";
import { openAnywhere, openRecent, openStarter, taskName } from "../state/actions";
import { openPanel } from "../state/panel";
import { set, useApp } from "../state/store";
import { Shot } from "./Pictures";
import { Poster } from "./Poster";
import { SignPicture } from "./street/Sign";
import { Button, MiniCat } from "./ui";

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

const has = (query: string, ...texts: string[]) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .every((w) => texts.some((t) => t.toLowerCase().includes(w)));

function StarterCard({ starter: s, big }: { starter: Starter; big: boolean }) {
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
  const all = coder ? STARTERS : STARTERS.filter((s) => s.group !== "Bots");
  const shown = all.filter(
    (s) => (group === "All" || s.group === group) && has(query, s.title, s.about, s.group),
  );
  const full = shown.length === all.length;
  return (
    <Page
      title="Starters"
      about="Small things that already work. Play one, then tell the cat what to change."
      tools={
        <>
          <div role="group" aria-label="Kind" className="flex flex-wrap gap-2">
            {GROUPS.filter((g) => coder || g !== "Bots").map((g) => (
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
              className={`@max-[640px]:col-span-12 ${
                !full
                  ? "col-span-4 @max-[860px]:col-span-6"
                  : i === 0
                    ? "col-span-8"
                    : i === 1
                      ? "col-span-4"
                      : "col-span-3 @max-[860px]:col-span-6"
              }`}
            >
              <StarterCard starter={s} big={full && i < 2} />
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

export function MadeCard({ made }: { made: Made }) {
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
        <span className="block truncate text-sm text-muted">
          {made.title && made.title !== made.name ? `${made.name}, ` : ""}
          {agoText(made.at)}
        </span>
      </span>
    </button>
  );
}

/** What was made here, read again whenever a run ends. */
export function useMade(): Made[] | null {
  const [made, setMade] = useState<Made[] | null>(null);
  const running = useApp((s) => s.running);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a run that ends may have made something
  useEffect(() => {
    api.library().then(setMade, () => setMade([]));
  }, [running]);
  return made;
}

/** Something the user has: a page with its picture, or only its name. */
export interface Thing {
  /** The same as long as it exists, see `freshOf`. */
  key: string;
  project: number;
  name: string;
  made: boolean;
  picture: string | null;
  at: number | null;
  open: () => Promise<unknown>;
}

/** A starter nobody asked to change yet has the name of its folder, "taco-shop-2". */
const called = (name: string) =>
  STARTERS.find((s) => new RegExp(`^${s.id}(-\\d+)?$`).test(name))?.title ?? name;

/** Everything that was made, what was used last first. */
function thingsOf(made: Made[], projects: ProjectRow[]): Thing[] {
  const place = new Map(projects.map((p, i) => [p.id, i]));
  const rank = (t: Thing) => place.get(t.project) ?? projects.length;
  const pictured = new Set(made.map((m) => m.project));
  return [
    ...made.map(
      (m): Thing => ({
        key: `${m.project}/${m.page}`,
        project: m.project,
        name: m.title || m.name,
        made: true,
        picture: m.picture || null,
        at: m.at,
        open: () => openMade(m),
      }),
    ),
    ...projects
      .filter((p) => p.available && !pictured.has(p.id))
      .map(
        (p): Thing => ({
          key: String(p.id),
          project: p.id,
          name: called(p.name),
          made: false,
          picture: null,
          at: null,
          open: () => openRecent(p.id),
        }),
      ),
  ].sort((a, b) => rank(a) - rank(b) || (b.at ?? 0) - (a.at ?? 0));
}

/** The same, from the list as `useMade` has it. Null until that is known. */
export function useThings(made: Made[] | null): Thing[] | null {
  const projects = useApp((s) => s.projects);
  return useMemo(() => made && thingsOf(made, projects), [made, projects]);
}

/** Something that has only a name yet. */
function PlainCard({ thing }: { thing: Thing }) {
  const opening = useApp((s) => s.opening);
  return (
    <button
      type="button"
      disabled={opening}
      onClick={thing.open}
      className="tile group block w-full overflow-hidden rounded-lg border border-rule bg-box text-left"
    >
      <SignPicture name={thing.name} size={6} className="aspect-[16/10] border-b border-rule" />
      <span className="block px-3 py-2">
        <span className="block truncate" data-tip={thing.name}>
          {thing.name}
        </span>
        <span className="block truncate text-sm text-muted">Ready to change</span>
      </span>
    </button>
  );
}

/** From so many things on they are looked for by name. */
const MANY = 8;

/** What was only talked about. Beginners have no list on the left to find it in. */
function Talks({ query }: { query: string }) {
  const everywhere = useApp((s) => s.everywhere);
  const talks = everywhere
    .filter((a) => a.chat && has(query, taskName(a.task)))
    .sort((a, b) => b.task.updated - a.task.updated)
    .slice(0, 30);
  if (!talks.length) return null;
  return (
    <section aria-label="Talks" className="mt-10 max-w-[680px]">
      <h2 className="mb-2 font-pixel text-pixel">Talks</h2>
      <ul>
        {talks.map(({ project, task }) => (
          <li key={task.id}>
            <button
              type="button"
              onClick={() => openAnywhere(project, task.id)}
              className="-mx-3 flex h-10 w-[calc(100%+24px)] items-center gap-3 rounded-md px-3 text-left answers"
            >
              <MessageCircle size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate" data-tip={taskName(task)}>
                {taskName(task)}
              </span>
              <span className="shrink-0 text-sm text-muted">{agoText(task.updated)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Everything that was made, as pictures. */
export function Library() {
  const made = useMade();
  const coder = useApp((s) => s.settings.coder);
  const things = useThings(made);
  const [query, setQuery] = useState("");
  const shown = useMemo(
    () => (made ?? []).filter((m) => has(query, m.title, m.name, m.page)),
    [made, query],
  );
  // Without files and folders in sight, everything the user has is here.
  const plain = useMemo(
    () => (coder ? [] : (things ?? []).filter((t) => !t.made && has(query, t.name))),
    [coder, things, query],
  );
  const many = coder ? !!made?.length : (things?.length ?? 0) >= MANY;
  return (
    <Page
      title={coder ? "Library" : "My things"}
      about="Everything you made here. Click one to see it and go on with it."
      tools={many && <Find label="Find something you made" value={query} onChange={setQuery} />}
    >
      {made === null ? (
        <ul aria-hidden="true" className="grid grid-cols-3 gap-4 @max-[640px]:grid-cols-2">
          {[0, 1, 2].map((n) => (
            <li key={n} className="pulse h-48 rounded-lg bg-raised" />
          ))}
        </ul>
      ) : shown.length + plain.length ? (
        <ul className="grid grid-cols-3 gap-4 @min-[900px]:grid-cols-4 @max-[640px]:grid-cols-2">
          {shown.map((m) => (
            <li key={`${m.project}/${m.page}`} className="later">
              <MadeCard made={m} />
            </li>
          ))}
          {plain.map((t) => (
            <li key={t.key} className="later">
              <PlainCard thing={t} />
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
      {!coder && <Talks query={query} />}
    </Page>
  );
}
