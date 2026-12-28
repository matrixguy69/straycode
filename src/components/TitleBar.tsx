import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Check,
  ChevronDown,
  Copy,
  Folder,
  FolderOpen,
  GitBranch,
  MessageCircle,
  Minus,
  PanelLeft,
  PanelRight,
  Settings,
  Square,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { HOUSE, HOUSE_INK, HOUSE_PANES, inked, paths, sharp, useRatio } from "../lib/brand";
import { shortPath } from "../lib/paths";
import { shownName } from "../lib/things";
import {
  changeSettings,
  chooseFace,
  closeProject,
  newChat,
  openRecent,
  pickProject,
  setMode,
} from "../state/actions";
import { openSide } from "../state/panel";
import { hasFolder, set, useApp } from "../state/store";
import { Menu, type MenuItem } from "./Menu";
import { useMade, useThings } from "./things/useThings";
import { IconButton, Logo, PixelArt } from "./ui";

function ProjectMenu() {
  const project = useApp((s) => s.project);
  const projects = useApp((s) => s.projects);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  if (!project) return null;

  const icon = <Folder size={16} strokeWidth={1.75} className="shrink-0 text-muted" />;
  const items: MenuItem[] = [
    ...projects.slice(0, 8).map((p) => ({
      id: String(p.id),
      label: p.given || p.name,
      detail: p.available ? shortPath(p.path, 40) : "Folder not found",
      disabled: !p.available,
      icon:
        p.id === project.id ? (
          <Check size={16} strokeWidth={1.75} className="shrink-0 text-text" />
        ) : (
          icon
        ),
      run: () => p.id !== project.id && openRecent(p.id),
    })),
    {
      id: "open",
      label: "Open another folder",
      keys: "Mod+O",
      separated: true,
      icon: <FolderOpen size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
      run: pickProject,
    },
    {
      id: "home",
      label: "No folder, only chats",
      icon: project.chats ? (
        <Check size={16} strokeWidth={1.75} className="shrink-0 text-text" />
      ) : (
        <MessageCircle size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
      ),
      run: () => !project.chats && closeProject(),
    },
  ];
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        data-tip={at || project.chats ? undefined : project.path}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.bottom + 4 });
        }}
        className="flex h-8 min-w-0 max-w-60 items-center gap-2 rounded-md px-2 font-semibold answers aria-expanded:bg-hover"
      >
        <span className="truncate">
          {project.chats ? "No folder" : shownName(projects, project)}
        </span>
        <ChevronDown size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
      </button>
      {at && <Menu label="Projects" {...at} width={300} items={items} close={close} />}
    </>
  );
}

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const win = getCurrentWindow();
    const update = () => void win.isMaximized().then(setMaximized, () => {});
    update();
    addEventListener("resize", update);
    return () => removeEventListener("resize", update);
  }, []);
  const button = "grid h-full w-11 place-items-center text-muted answers hover:text-text";
  const win = getCurrentWindow();
  return (
    <div className="flex h-full">
      <button type="button" aria-label="Minimise" className={button} onClick={() => win.minimize()}>
        <Minus size={15} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        aria-label={maximized ? "Restore" : "Maximise"}
        className={button}
        onClick={() => win.toggleMaximize()}
      >
        {maximized ? (
          <Copy size={12} strokeWidth={1.5} className="-scale-x-100" />
        ) : (
          <Square size={12} strokeWidth={1.5} />
        )}
      </button>
      <button
        type="button"
        aria-label="Close window"
        className={`${button} hover:bg-danger-fill hover:text-on-danger`}
        onClick={() => win.close()}
      >
        <X size={16} strokeWidth={1.5} />
      </button>
    </div>
  );
}

/** Files, changes and the terminal beside the conversation, or only the conversation. */
function PanelButton() {
  const open = useApp((s) => s.settings.mode !== "task");
  return (
    <IconButton
      label={open ? "Close the side panel" : "Open the side panel"}
      keys={open ? "Mod+1" : "Mod+2"}
      aria-pressed={open}
      onClick={() => (open ? setMode("task") : openSide())}
    >
      <PanelRight size={16} strokeWidth={1.75} />
    </IconButton>
  );
}

/** The two apps in one, always in sight: nobody has to look for the other. */
function FaceSwitch() {
  const coder = useApp((s) => s.settings.coder);
  const choice = (is: boolean, name: string, tip: string) => (
    <button
      type="button"
      aria-pressed={coder === is}
      data-tip={tip}
      onClick={() => coder !== is && chooseFace(is)}
      className="h-6 rounded-sm px-2.5 text-sm text-muted answers hover:text-text aria-pressed:bg-fill-hover aria-pressed:text-text"
    >
      {name}
    </button>
  );
  return (
    <div
      role="group"
      aria-label="How you use Straycode"
      className="slides mr-1 flex h-8 shrink-0 items-center gap-0.5 rounded-md bg-raised p-1 [--pill-radius:var(--radius-sm)] [--pill:var(--fill-hover)]"
    >
      {choice(false, "Beginner", "Play, change things, make your own")}
      {choice(true, "Coder", "Files, terminal, Git and models")}
    </div>
  );
}

const HOME = paths(inked(HOUSE, HOUSE_INK));

/** The way home: everything somebody made, and how much it is. */
function MyThings({ here }: { here: boolean }) {
  // Counted as the page behind it shows them.
  const things = useThings(useMade());
  const many = things?.length ?? 0;
  const unit = sharp(1.5, useRatio());
  return (
    <button
      type="button"
      aria-label="My things"
      aria-current={here ? "page" : undefined}
      data-tip={things?.length === 0 ? "What you make ends up here" : undefined}
      onClick={() => set({ view: "library" })}
      className="group flex h-8 shrink-0 items-center gap-2 rounded-md bg-raised pr-3 pl-2 font-medium hover:bg-fill-hover active:scale-[0.97] aria-[current=page]:bg-fill-hover"
    >
      <span className="relative block" style={{ width: 12 * unit, height: 12 * unit }}>
        <PixelArt all={HOME} w={12} h={12} unit={unit} />
        {HOUSE_PANES.map(([x, y], i) => (
          <span
            key={`${x},${y}`}
            className={`absolute bg-lamp transition-opacity duration-120 group-hover:opacity-100 group-aria-[current=page]:opacity-100 ${many > i ? "" : "opacity-25"}`}
            style={{ left: x * unit, top: y * unit, width: 2 * unit, height: 2 * unit }}
          />
        ))}
      </span>
      <span className="max-[600px]:hidden">My things</span>
      {many > 0 && (
        <span className="rounded-sm bg-stage px-1.5 text-xs leading-4 text-muted tabular-nums">
          {many}
        </span>
      )}
    </button>
  );
}

/** Before anything was chosen there is only the window itself. */
function FirstBar() {
  return (
    <header data-tauri-drag-region className="flex h-11 shrink-0 items-center gap-2 bg-stage pl-4">
      <Logo />
      <span className="font-pixel text-pixel">Straycode</span>
      <span data-tauri-drag-region className="h-full flex-1" />
      <WindowControls />
    </header>
  );
}

/** Home, what was made, and the settings: all a player needs. */
function EasyBar() {
  const view = useApp((s) => s.view);
  return (
    <header
      data-tauri-drag-region
      className="relative z-20 flex h-11 shrink-0 items-center gap-1 bg-wing pl-2"
    >
      <button
        type="button"
        aria-label="Straycode, back to the street"
        onClick={() => {
          set({ view: "agent" });
          void newChat();
        }}
        className="flex h-8 items-center gap-2 rounded-md px-2 answers active:scale-[0.97]"
      >
        <Logo />
        <span className="font-pixel text-pixel max-[600px]:hidden">Straycode</span>
      </button>
      <span data-tauri-drag-region className="h-full flex-1" />
      <FaceSwitch />
      <MyThings here={view === "library"} />
      <IconButton
        label="Settings"
        keys="Mod+,"
        onClick={() => set({ view: view === "settings" ? "agent" : "settings" })}
      >
        <Settings size={16} strokeWidth={1.75} />
      </IconButton>
      <span className="w-1" />
      <WindowControls />
    </header>
  );
}

export function TitleBar() {
  const face = useApp((s) => (!s.settings.chosen ? "first" : s.settings.coder ? "coder" : "easy"));
  if (face === "first") return <FirstBar />;
  return face === "coder" ? <CoderBar /> : <EasyBar />;
}

function CoderBar() {
  const hasProject = useApp((s) => !!s.project);
  const folder = useApp(hasFolder);
  const branch = useApp((s) => s.overview?.branch);
  const view = useApp((s) => s.view);
  const sidebarOpen = useApp((s) => s.settings.sidebarOpen);
  const opening = useApp((s) => s.opening);
  const onAgent = hasProject && view !== "settings";
  return (
    <header
      data-tauri-drag-region
      className="relative flex h-12 shrink-0 items-center gap-2 border-b border-rule bg-wing"
    >
      <div data-tauri-drag-region className="flex h-full min-w-0 flex-1 items-center gap-1 pl-2.5">
        {onAgent ? (
          <IconButton
            label={sidebarOpen ? "Fold the sidebar" : "Open the sidebar"}
            keys="Mod+B"
            onClick={() => changeSettings({ sidebarOpen: !sidebarOpen })}
          >
            <PanelLeft size={16} strokeWidth={1.75} />
          </IconButton>
        ) : (
          <span className="grid size-8 place-items-center">
            <Logo />
          </span>
        )}
        <ProjectMenu />
        {branch && (
          <button
            type="button"
            aria-label={`Branch ${branch}: commit changes`}
            data-tip="Commit changes"
            data-keys="Mod+Shift+G"
            onClick={() => set({ committing: true })}
            className="flex h-8 min-w-0 items-center gap-2 rounded-md px-2 text-muted answers hover:text-text max-[860px]:hidden"
          >
            <GitBranch size={16} strokeWidth={1.75} className="shrink-0" />
            <span className="max-w-48 truncate">{branch}</span>
          </button>
        )}
      </div>
      <div
        data-tauri-drag-region
        // It keeps its width: in a small window the names on the left give way.
        className="flex h-full shrink-0 items-center gap-1"
      >
        <FaceSwitch />
        {view === "agent" && folder && <PanelButton />}
        {!hasProject && view !== "settings" && (
          <IconButton label="Settings" keys="Mod+," onClick={() => set({ view: "settings" })}>
            <Settings size={16} strokeWidth={1.75} />
          </IconButton>
        )}
        <span className="w-1" />
        <WindowControls />
      </div>
      {opening && (
        <span role="status" className="absolute inset-x-0 -bottom-px">
          <span className="sr-only">Opening project…</span>
          <span className="shuttle block" />
        </span>
      )}
    </header>
  );
}
