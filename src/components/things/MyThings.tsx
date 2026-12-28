import { Copy, CopyPlus, ListX, PencilLine, Search, Send, Trash2 } from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../../lib/api";
import { isGame, has as named, type Thing, untried } from "../../lib/things";
import { changeDraft, newChat, openAnywhere, openStarter } from "../../state/actions";
import { useApp } from "../../state/store";
import { Menu, type MenuItem } from "../Menu";
import { usePlays } from "../play/usePlays";
import { linkStyle } from "../ui";
import { copyThing, deleteThing, renameThing } from "./change";
import { lined, openFresh, openThing, openToChange, ownItem, sending, starterItem } from "./items";
import { type Item, List, tipIfCut } from "./List";
import { Screen } from "./Screen";
import { type Chat, useChats } from "./useChats";
import { useRoom } from "./useRoom";
import { useMade, useThings } from "./useThings";
import "./things.css";

/** From so many things on they are looked for by name. */
const MANY = 6;
/** So many chats are in sight at first. */
const CHATS = 5;

/** Before there is a chat: what one could ask. A press only fills the box. */
const ASKS = [
  "What can I make in ten minutes?",
  "How does Snake know that it hit the wall?",
  "Give me ten names for a band",
];
const wonder = async (text: string) => {
  await newChat();
  changeDraft("new", { request: text });
};

/** Everything that was made, what could be next, and what was talked about. */
export function MyThings() {
  const root = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const room = useRoom(root);
  const things = useThings(useMade());
  const plays = usePlays();
  const opening = useApp((s) => s.opening);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ key: string; x: number; y: number } | null>(null);
  const [allChats, setAllChats] = useState(false);
  const chats = useChats(allChats || query ? 40 : CHATS);
  /** Whether the one with the menu can be deleted. Null until that is known. */
  const [removal, setRemoval] = useState<{ project: number; folder: boolean } | null>(null);
  /** The chosen row gets the keyboard once the list has changed. */
  const toRow = useRef(false);

  const all = useMemo(() => {
    if (!things) return null;
    return {
      own: things.map((t) => lined(ownItem(t, plays))),
      fresh: untried(things).map((s) => starterItem(s, undefined, plays)),
    };
  }, [things, plays]);
  const found = (items: Item[]) =>
    query ? items.filter((i) => named(query, i.name, i.line)) : items;
  const own = found(all?.own ?? []);
  const fresh = found(all?.fresh ?? []);
  const talks = query ? chats.filter((c) => named(query, c.name, c.answer)) : chats;
  const shown = [...own, ...fresh];
  // While nothing is found, the screen stays as it is.
  const every = all ? [...all.own, ...all.fresh] : [];
  const item =
    shown.find((i) => i.key === picked) ??
    shown[0] ??
    every.find((i) => i.key === picked) ??
    every[0];

  const thingOf = (key: string) => things?.find((t) => t.key === key);
  const opener = (key: string) => {
    const thing = thingOf(key);
    return thing ? () => openThing(thing) : () => openStarter(key.replace("new/", ""));
  };
  const run = async (what: () => Promise<unknown>) => {
    if (busy || opening) return;
    setBusy(true);
    try {
      await what();
    } finally {
      setBusy(false);
    }
  };
  const go = (key: string) => {
    setPicked(key);
    void run(opener(key));
  };
  const look = (project: number) =>
    api.canDeleteThing(project).then(
      (folder) => setRemoval({ project, folder }),
      () => setRemoval({ project, folder: false }),
    );
  const choose = (project: number | string) => {
    toRow.current = true;
    const at = things?.find((t) => t.project === project);
    setPicked(at?.key ?? String(project));
  };
  const remove = (thing: Thing, folder: boolean) =>
    run(async () => {
      // The one below takes its place, or else the one above.
      const at = own.findIndex((i) => i.key === thing.key);
      const next = own[at + 1] ?? own[at - 1];
      if (!(await deleteThing(thing, folder))) return;
      toRow.current = true;
      setPicked(next?.key ?? null);
    });
  const menuOf = (thing: Thing | undefined): MenuItem[] => {
    const send = thing && sending(thing);
    const starter = thing?.starter;
    return [
      ...(starter
        ? [
            {
              id: "fresh",
              label: isGame(starter) ? "Start a fresh one" : "Open a fresh one",
              icon: <CopyPlus size={16} strokeWidth={1.75} className="text-muted" />,
              run: () => run(() => openFresh(starter)),
            },
          ]
        : []),
      ...(send
        ? [
            {
              id: "send",
              label: "Send to a friend",
              icon: <Send size={16} strokeWidth={1.75} className="text-muted" />,
              run: send,
            },
          ]
        : []),
      ...(thing
        ? [
            {
              id: "rename",
              label: "Rename",
              icon: <PencilLine size={16} strokeWidth={1.75} className="text-muted" />,
              separated: !!(starter || send),
              run: () => run(() => renameThing(thing)),
            },
            {
              id: "copy",
              label: "Make a copy",
              icon: <Copy size={16} strokeWidth={1.75} className="text-muted" />,
              run: () =>
                run(async () => {
                  const made = await copyThing(thing);
                  if (made !== null) choose(made);
                }),
            },
          ]
        : []),
      ...(thing && removal?.project === thing.project
        ? [
            {
              id: "delete",
              label: removal.folder ? "Delete" : "Remove from the list",
              icon: removal.folder ? (
                <Trash2 size={16} strokeWidth={1.75} />
              ) : (
                <ListX size={16} strokeWidth={1.75} />
              ),
              danger: true,
              separated: true,
              run: () => remove(thing, removal.folder),
            },
          ]
        : []),
    ];
  };
  const showMenu = (key: string, x: number, y: number) => {
    setPicked(key);
    const thing = thingOf(key);
    if (thing) void look(thing.project);
    if (menuOf(thing).length) setOpen({ key, x, y });
  };
  const closeMenu = useCallback(() => setOpen(null), []);

  // After a copy or a deletion the keyboard is on the chosen one again.
  useEffect(() => {
    if (!toRow.current) return;
    const row = side.current?.querySelector<HTMLElement>("[aria-selected=true]");
    if (row && (!picked || row.dataset.key === picked || !things?.some((t) => t.key === picked))) {
      toRow.current = false;
      row.focus();
    }
  }, [picked, things]);

  // The arrows go through the list at once, unless somebody is somewhere already.
  const known = !!all;
  useEffect(() => {
    if (known && !document.activeElement?.closest("main, dialog"))
      side.current?.querySelector<HTMLElement>("[aria-selected=true]")?.focus();
  }, [known]);

  const inSearch = (e: KeyboardEvent) => {
    if (e.key === "Enter" && shown.length && item) go(item.key);
    else if (e.key === "ArrowDown") side.current?.querySelector<HTMLElement>("[data-row]")?.focus();
    else if (e.key === "Escape" && query) setQuery("");
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const thing = item && thingOf(item.key);
  const none = all !== null && !all.own.length;
  return (
    <div ref={root} className="things page h-full">
      <div className={`split ${room ? "" : "alone"}`}>
        <div className="side">
          <header>
            <h1 className="big-name font-pixel">My things</h1>
            {none && (
              <p className="mt-3 text-pretty text-muted">
                Nothing of yours yet. What you open here is yours to change.
              </p>
            )}
            {(all?.own.length ?? 0) >= MANY && (
              <label className="mt-4 flex h-8 items-center gap-2 rounded-md bg-raised px-3 focus-within:outline-2 focus-within:outline-track">
                <Search size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
                <input
                  type="search"
                  aria-label="Find something"
                  placeholder="Find something"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={inSearch}
                  className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
                />
              </label>
            )}
          </header>
          {all ? (
            <List
              ref={side}
              label="My things"
              sections={[
                { title: all.own.length === 1 ? "Yours" : undefined, items: own },
                { title: none ? "Start with one of these" : "Not tried yet", items: fresh },
              ]}
              chosen={shown.length ? item?.key : undefined}
              alone={!room}
              choose={setPicked}
              go={go}
              menu={(key, e) => {
                e.preventDefault();
                // From the keyboard it comes without a place.
                const at = e.currentTarget.getBoundingClientRect();
                showMenu(key, e.clientX || at.left + 24, e.clientY || at.bottom);
              }}
            >
              {query && !shown.length && !talks.length && (
                <p role="status" className="px-2 text-muted">
                  Nothing here is called that.
                </p>
              )}
              <Chats
                chats={allChats || query ? talks.slice(0, 40) : talks.slice(0, CHATS)}
                more={!allChats && !query && talks.length > CHATS ? talks.length : 0}
                showAll={() => setAllChats(true)}
                ask={!query && !chats.length}
              />
            </List>
          ) : (
            <div aria-hidden="true" className="list">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="thing-row">
                  <span className="thing-small pulse" />
                </div>
              ))}
            </div>
          )}
        </div>
        {room && item && (
          <Screen
            item={item}
            page
            busy={busy}
            go={() => go(item.key)}
            change={() => run(() => openToChange(opener(item.key)))}
            send={thing && sending(thing)}
            menu={
              menuOf(thing).length
                ? (e) => {
                    const at = e.currentTarget.getBoundingClientRect();
                    showMenu(item.key, at.left, at.bottom + 4);
                  }
                : undefined
            }
          />
        )}
      </div>
      {open &&
        createPortal(
          <Menu
            label="What to do with it"
            x={open.x}
            y={open.y}
            items={menuOf(thingOf(open.key))}
            close={closeMenu}
          />,
          document.body,
        )}
    </div>
  );
}

/** What was only talked about, or what one could ask. */
function Chats({ chats, more, showAll, ask }: ChatsProps) {
  if (!chats.length && !ask) return null;
  const row = "block w-full rounded-md p-2 text-left answers";
  return (
    <section aria-label={ask ? "Or just ask something" : "Chats"} className="mt-4">
      <p className="mb-1 px-2 text-sm text-muted">{ask ? "Or just ask something" : "Chats"}</p>
      {ask &&
        ASKS.map((text) => (
          <button
            key={text}
            type="button"
            data-row=""
            onClick={() => void wonder(text)}
            className={row}
          >
            <span className="block truncate" onPointerEnter={tipIfCut}>
              {text}
            </span>
          </button>
        ))}
      {chats.map((c) => (
        <button
          key={c.task}
          type="button"
          data-row=""
          onClick={() => void openAnywhere(c.project, c.task)}
          className={row}
        >
          <span className="block truncate font-medium" onPointerEnter={tipIfCut}>
            {c.name}
          </span>
          {c.answer && <span className="block truncate text-sm text-muted">{c.answer}</span>}
        </button>
      ))}
      {more > 0 && (
        <button type="button" onClick={showAll} className={`${linkStyle} mt-1 ml-2`}>
          Show all {more}
        </button>
      )}
    </section>
  );
}
interface ChatsProps {
  chats: Chat[];
  /** How many there are, if not all are here. */
  more: number;
  showAll: () => void;
  /** There is none yet. */
  ask: boolean;
}
