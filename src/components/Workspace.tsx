import {
  AppWindow,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Eye,
  FileDiff,
  FileText,
  FileWarning,
  FolderTree,
  Globe,
  Laptop,
  ListTree,
  type LucideIcon,
  Maximize2,
  Minimize2,
  Orbit,
  Plus,
  ScrollText,
  SquareTerminal,
  X,
} from "lucide-react";
import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { api, toAppError } from "../lib/api";
import { outline } from "../lib/outline";
import { baseName, parentOf } from "../lib/paths";
import { ago } from "../lib/time";
import { closeTab, loadTab, notify, openFile, setMode } from "../state/actions";
import { buffers } from "../state/buffers";
import { closePanel, type Front, frontOf, openPanel } from "../state/panel";
import { set, type Tab, useApp } from "../state/store";
import { Background } from "./Background";
import { EnvironmentPanel } from "./Environment";
import { Explorer, ExplorerActions } from "./Explorer";
import { FileIcon } from "./FileIcon";
import { LiveMap } from "./LiveMap";
import { LivePreview } from "./LivePreview";
import { Menu, type MenuItem } from "./Menu";
import { PanelGrip } from "./PanelPlaces";
import { canPreview, isPicture, PictureFile, Preview } from "./Preview";
import { Review } from "./Review";
import { Button, IconButton, Keys, Message } from "./ui";

const EditorPane = lazy(() => import("./EditorPane"));
const Terminal = lazy(() => import("./Terminal"));

function TabButton({ tab, on, showFolder }: { tab: Tab; on: boolean; showFolder: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const name = baseName(tab.path);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [on]);
  return (
    <div
      ref={ref}
      className={`group relative flex h-8 shrink-0 items-center rounded-md ${
        on ? "bg-fill text-text" : "text-muted answers hover:text-text"
      }`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={on}
        data-tip={tab.path}
        onClick={() => openFile(tab.path)}
        onAuxClick={(e) => e.button === 1 && closeTab(tab.path)}
        className="flex h-full max-w-60 items-center gap-2 pr-8 pl-3"
      >
        <FileIcon name={name} />
        <span className={`truncate ${tab.dirty ? "italic" : ""}`}>{name}</span>
        {showFolder && (
          <span className="truncate text-xs text-muted">{parentOf(tab.path) || "top folder"}</span>
        )}
        {tab.dirty && <span className="sr-only">(unsaved)</span>}
      </button>
      <button
        type="button"
        aria-label={tab.dirty ? `Close ${name} (unsaved)` : `Close ${name}`}
        data-tip="Close"
        data-keys="Mod+W"
        onClick={() => closeTab(tab.path)}
        className="absolute right-1 grid size-6 place-items-center rounded-sm text-muted answers hover:text-text"
      >
        {tab.dirty && (
          <span className="size-2 rounded-full bg-text group-focus-within:hidden group-hover:hidden" />
        )}
        <X
          size={16}
          strokeWidth={1.75}
          className={
            tab.dirty
              ? "hidden group-focus-within:block group-hover:block"
              : on
                ? ""
                : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          }
        />
      </button>
    </div>
  );
}

/** A tab that is not a file. */
function PanelTab({ id, on, label, icon: Icon, keys, close }: PanelTabProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [on]);
  return (
    <div ref={ref} className="group relative flex shrink-0 items-center">
      <button
        type="button"
        role="tab"
        aria-selected={on}
        aria-label={label}
        data-tip={label}
        data-keys={keys}
        onClick={() => (id === "file" ? set({ front: id }) : openPanel(id))}
        className={`flex h-8 items-center gap-2 rounded-md px-3 whitespace-nowrap ${close ? "pr-8 [[data-compact]_&[aria-selected=false]]:pl-2" : "[[data-compact]_&[aria-selected=false]]:px-2"} ${on ? "bg-fill text-text" : "text-muted answers hover:text-text"}`}
      >
        <Icon size={16} strokeWidth={1.75} className="shrink-0" />
        <span className="[[data-compact]_[aria-selected=false]_&]:hidden">{label}</span>
      </button>
      {close && (
        <button
          type="button"
          aria-label={`Close ${label}`}
          onClick={close}
          className={`absolute right-1 grid size-6 place-items-center rounded-sm text-muted answers hover:text-text ${on ? "" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"}`}
        >
          <X size={16} strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}
interface PanelTabProps {
  id: Front;
  on: boolean;
  label: string;
  icon: LucideIcon;
  keys?: string;
  close?: () => void;
}

/** Opens one more tab. */
function AddTab() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const icon = { size: 16, strokeWidth: 1.75, className: "shrink-0 text-muted" };
  return (
    <>
      <IconButton
        label="Open a tab"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.bottom + 4 });
        }}
        className="mx-1 aria-expanded:bg-hover aria-expanded:text-text"
      >
        <Plus size={16} strokeWidth={1.75} />
      </IconButton>
      {at && (
        <Menu
          label="Open a tab"
          {...at}
          width={240}
          close={close}
          items={[
            {
              id: "file",
              label: "File",
              icon: <FileText {...icon} />,
              keys: "Mod+P",
              run: () => set({ palette: "files" }),
            },
            {
              id: "background",
              label: "Background tasks",
              icon: <ScrollText {...icon} />,
              run: () => openPanel("background"),
            },
            {
              id: "map",
              label: "Live map",
              icon: <Orbit {...icon} />,
              keys: "Mod+M",
              run: () => openPanel("map"),
            },
          ]}
        />
      )}
    </>
  );
}

/**
 * When the names don't fit, the tabs that are not chosen show only their sign.
 * If that is still too much, a menu offers all of them by name.
 */
function useFit() {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const wide = () => el.scrollWidth > el.clientWidth + 1;
    const at = el.scrollLeft;
    el.removeAttribute("data-compact");
    el.toggleAttribute("data-compact", wide());
    setOver(wide());
    // Measuring must not move what the user has scrolled to.
    el.scrollLeft = at;
  }, []);
  // After every drawing: a tab may have come, gone or been chosen.
  useLayoutEffect(fit);
  useEffect(() => {
    if (!ref.current) return;
    const watch = new ResizeObserver(fit);
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [fit]);
  return { ref, over };
}

/** All tabs by name, for when there is no room for them. */
function MoreTabs({ items }: { items: () => MenuItem[] }) {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  return (
    <>
      <IconButton
        label="More tabs"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: box.right - 240, y: box.bottom + 4, items: items() });
        }}
        className="aria-expanded:bg-hover aria-expanded:text-text"
      >
        <ChevronDown size={16} strokeWidth={1.75} />
      </IconButton>
      {menu && <Menu label="Tabs" {...menu} width={240} close={close} />}
    </>
  );
}

function Tabs({ tabs, active, front }: { tabs: Tab[]; active: string | null; front: Front }) {
  const names = tabs.map((t) => baseName(t.path));
  const review = useApp((s) => s.review);
  const map = useApp((s) => s.map);
  const live = useApp((s) => s.live);
  const task = useApp((s) => s.task);
  const terminal = useApp((s) => s.terminal);
  const background = useApp((s) => s.background);
  const running = useApp((s) => s.programs.filter((p) => p.running).length);
  const { ref, over } = useFit();
  const panels: (Omit<PanelTabProps, "on"> | false)[] = [
    { id: "info", label: "This PC", icon: Laptop, keys: "Mod+E" },
    { id: "files", label: "Files", icon: FolderTree, keys: "Mod+Shift+E" },
    {
      id: "live",
      label: "Preview",
      icon: Globe,
      keys: "Mod+Shift+V",
      close: live ? () => closePanel("live") : undefined,
    },
    task !== null && {
      id: "changes",
      label: "Changes",
      icon: FileDiff,
      keys: "Mod+Shift+D",
      close: review !== null ? () => closePanel("changes") : undefined,
    },
    {
      id: "terminal",
      label: "Terminal",
      icon: SquareTerminal,
      keys: "Mod+`",
      close: terminal ? () => closePanel("terminal") : undefined,
    },
    map && {
      id: "map",
      label: "Live map",
      icon: Orbit,
      keys: "Mod+M",
      close: () => closePanel("map"),
    },
    background && {
      id: "background",
      label: running ? `Background tasks (${running})` : "Background tasks",
      icon: ScrollText,
      close: () => closePanel("background"),
    },
  ];
  const shown = panels.filter((p) => !!p);
  const all = (): MenuItem[] => [
    ...shown.map((p) => ({
      id: p.id,
      label: p.label,
      keys: p.keys,
      icon: <p.icon size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
      run: () => (p.id === "file" ? set({ front: p.id }) : openPanel(p.id)),
    })),
    ...tabs.map((t) => ({
      id: t.path,
      label: baseName(t.path),
      detail: parentOf(t.path) || undefined,
      icon: <FileIcon name={t.path} />,
      run: () => openFile(t.path),
    })),
  ];
  return (
    <>
      <div
        ref={ref}
        role="tablist"
        aria-label="Open tabs"
        className="flex h-10 min-w-0 flex-1 items-center gap-1 overflow-x-auto px-2 [scrollbar-width:none]"
        onWheel={(e) => {
          if (!e.shiftKey) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {shown.map((p) => (
          <PanelTab key={p.id} {...p} on={front === p.id} />
        ))}
        {tabs.map((t, i) => {
          const name = names[i] ?? "";
          return (
            <TabButton
              key={t.path}
              tab={t}
              on={front === "file" && t.path === active}
              showFolder={names.indexOf(name) !== names.lastIndexOf(name)}
            />
          );
        })}
      </div>
      {over && <MoreTabs items={all} />}
    </>
  );
}

/** Puts what is in front into a window of its own, for a second screen. */
function OwnWindowButton({ front }: { front: Front }) {
  const project = useApp((s) => s.project?.id);
  const task = useApp((s) => s.task);
  const can = front === "live" || front === "changes" || front === "map" || front === "background";
  if (!can || project === undefined) return null;
  return (
    <IconButton
      label="Open in a window of its own"
      onClick={async () => {
        try {
          await api.openPanel(front, project, task);
          closePanel(front);
        } catch (e) {
          notify(toAppError(e).message, "error");
        }
      }}
    >
      <AppWindow size={16} strokeWidth={1.75} />
    </IconButton>
  );
}

/** Makes the panel as wide as the window, and back. */
function FullWidth() {
  const mode = useApp((s) => s.settings.mode);
  const full = mode === "code";
  const Icon = full ? Minimize2 : Maximize2;
  return (
    <IconButton
      label={full ? "Show the conversation beside it" : "Full width"}
      keys={full ? "Mod+2" : "Mod+3"}
      onClick={() => setMode(full ? "split" : "code")}
      className="mr-2"
    >
      <Icon size={16} strokeWidth={1.75} />
    </IconButton>
  );
}

/** For files that can be looked at in two ways. */
function LookSwitch({ path }: { path: string }) {
  const looking = useApp((s) => !!s.previews[path]);
  const choose = (on: boolean) =>
    set((s) => {
      const { [path]: _, ...rest } = s.previews;
      return { previews: on ? { ...rest, [path]: true } : rest };
    });
  const ways = [
    { on: false, label: "Code", icon: CodeXml },
    { on: true, label: "Preview", icon: Eye },
  ];
  return (
    <div
      role="group"
      aria-label="How to show this file"
      className="flex h-8 shrink-0 rounded-md bg-fill/60 p-1"
    >
      {ways.map((w) => (
        <button
          key={w.label}
          type="button"
          aria-pressed={looking === w.on}
          onClick={() => choose(w.on)}
          className="flex h-6 items-center gap-1 rounded-sm px-2 text-sm text-muted answers hover:text-text aria-pressed:bg-fill-hover aria-pressed:text-text"
        >
          <w.icon size={16} strokeWidth={1.75} />
          {w.label}
        </button>
      ))}
    </div>
  );
}

/** The names in a file, to go straight to one. */
function Outline({ tab }: { tab: Tab }) {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const names = () =>
    outline(tab.path, (buffers.doc(tab.path) ?? tab.saved)?.toString() ?? "").map((n) => ({
      id: String(n.line),
      label: `${"\u2003".repeat(n.depth)}${n.name}`,
      run: () => dispatchEvent(new CustomEvent("show-line", { detail: n.line })),
    }));
  return (
    <>
      <IconButton
        label="Outline of this file"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const items = names();
          setMenu({
            x: box.right - 300,
            y: box.bottom + 4,
            items: items.length
              ? items
              : [{ id: "none", label: "Nothing with a name in it", disabled: true, run: close }],
          });
        }}
        className="shrink-0 aria-expanded:bg-hover aria-expanded:text-text"
      >
        <ListTree size={16} strokeWidth={1.75} />
      </IconButton>
      {menu && (
        <Menu
          label="Outline"
          {...menu}
          width={300}
          search={menu.items.length > 8 ? "Find a name" : undefined}
          close={close}
        />
      )}
    </>
  );
}

function PathBar({ path }: { path: string }) {
  const parts = path.split("/");
  return (
    <p
      data-tip={path}
      className="selectable flex min-w-0 items-center gap-1 overflow-hidden text-sm text-muted"
    >
      {parts.map((part, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: folder names can repeat in one path
        <Fragment key={i}>
          {i > 0 && <ChevronRight size={12} className="shrink-0 text-edge" aria-label="/" />}
          <span className={i === parts.length - 1 ? "shrink-0 text-text" : "truncate"}>{part}</span>
        </Fragment>
      ))}
    </p>
  );
}

/** Nothing open yet: offer the files that changed last. */
function NoFile() {
  const recent = useApp((s) => s.overview?.recent);
  return (
    <div className="m-auto w-full max-w-80 p-6">
      <h2 className="mb-3 px-3 font-semibold">Changed last</h2>
      <ul>
        {recent?.slice(0, 5).map((f) => (
          <li key={f.path}>
            <button
              type="button"
              data-tip={f.path}
              onClick={() => openFile(f.path)}
              className="flex h-8 w-full items-center gap-3 rounded-md px-3 text-left answers"
            >
              <FileIcon name={f.path} />
              <span className="min-w-0 flex-1 truncate">{baseName(f.path)}</span>
              <span className="text-sm text-muted">{ago(f.modified)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-2 px-3 text-muted">
        Or find one by name <Keys keys="Mod+P" />
      </p>
    </div>
  );
}

/** The folder of the project, beside the open file when there is room. */
const Tree = ({ alone }: { alone: boolean }) => (
  <section
    aria-label="Project files"
    className={`flex min-h-0 flex-col border-rule ${
      alone ? "w-full @min-[560px]:w-60 @min-[560px]:border-r" : "w-52 border-r @max-[660px]:hidden"
    }`}
  >
    <header className="flex h-10 shrink-0 items-center justify-end px-2">
      <ExplorerActions />
    </header>
    <Explorer />
  </section>
);

export function Workspace() {
  const tabs = useApp((s) => s.tabs);
  // Alone on screen it has no edge to go to.
  const narrow = useApp((s) => s.settings.mode === "code");
  const active = useApp((s) => s.active);
  const front = useApp(frontOf);
  const review = useApp((s) => s.review);
  const tab = front === "file" ? tabs.find((t) => t.path === active) : undefined;
  const looking = useApp((s) => !!tab && !!s.previews[tab.path] && canPreview(tab.path));
  const picture = tab?.status === "error" && isPicture(tab.path);
  const twoWays = tab?.status === "ready" && canPreview(tab.path);

  const files = front === "files" || front === "file";
  return (
    <section aria-label="Editor" className="@container flex h-full min-w-0 flex-col bg-wing">
      <div className="flex shrink-0 items-center border-b border-rule">
        <Tabs tabs={tabs} active={active} front={front} />
        <AddTab />
        <OwnWindowButton front={front} />
        {narrow || <PanelGrip />}
        <FullWidth />
      </div>
      {front === "info" && <EnvironmentPanel />}
      {front === "live" && <LivePreview />}
      {front === "changes" && review !== null && <Review key={review} task={review} />}
      {front === "map" && <LiveMap />}
      {front === "terminal" && (
        <Suspense fallback={<div className="flex-1" />}>
          <Terminal />
        </Suspense>
      )}
      {front === "background" && <Background />}
      {files && (
        <div className="flex min-h-0 flex-1">
          <Tree alone={!tab} />
          <div className={`flex min-w-0 flex-1 flex-col ${tab ? "" : "@max-[560px]:hidden"}`}>
            {!tab && <NoFile />}
            {tab && !picture && (
              <div className="flex h-10 shrink-0 items-center gap-2 pr-2 pl-4">
                <PathBar path={tab.path} />
                <span className="flex-1" />
                {twoWays && <LookSwitch path={tab.path} />}
                {tab.status === "ready" && !tab.path.endsWith(".svg") && <Outline tab={tab} />}
              </div>
            )}
            {tab && picture && <PictureFile key={tab.path} path={tab.path} />}
            {tab && (tab.status === "loading" || tab.status === "unloaded") && (
              <p role="status">
                <span className="sr-only">Opening {baseName(tab.path)}…</span>
                <span className="shuttle block" />
              </p>
            )}
            {tab?.status === "error" && !picture && (
              <Message
                role="alert"
                icon={<FileWarning size={20} strokeWidth={1.75} />}
                title={`${baseName(tab.path)} can't be opened`}
              >
                <p className="mt-1 text-muted">{tab.error} The file was not changed.</p>
                <div className="mt-4 flex gap-2">
                  <Button onClick={() => loadTab(tab.path)}>Try again</Button>
                  <Button kind="quiet" onClick={() => closeTab(tab.path)}>
                    Close
                  </Button>
                </div>
              </Message>
            )}
            {tab?.status === "ready" && looking && <Preview key={tab.path} tab={tab} />}
            {tab?.status === "ready" && !looking && (
              <Suspense fallback={<div className="flex-1" />}>
                <EditorPane tab={tab} />
              </Suspense>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
