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
import { shortPath } from "../lib/paths";
import {
  changeSettings,
  closeProject,
  newChat,
  openRecent,
  pickProject,
  setMode,
} from "../state/actions";
import { openSide } from "../state/panel";
import { hasFolder, set, useApp } from "../state/store";
import { Menu, type MenuItem } from "./Menu";
import { Button, IconButton, Logo } from "./ui";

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
      label: p.name,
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
        className="flex h-8 max-w-60 items-center gap-2 rounded-md px-2 font-semibold answers aria-expanded:bg-hover"
      >
        <span className="truncate">{project.chats ? "No folder" : project.name}</span>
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
        <span className="font-pixel text-pixel">Straycode</span>
      </button>
      <span data-tauri-drag-region className="h-full flex-1" />
      <Button
        kind="quiet"
        aria-current={view === "library" ? "page" : undefined}
        onClick={() => set({ view: "library" })}
        className="font-normal aria-[current=page]:bg-fill aria-[current=page]:text-text"
      >
        My things
      </Button>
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
  return useApp((s) => s.settings.coder) ? <CoderBar /> : <EasyBar />;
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
        className="flex h-full min-w-0 flex-1 items-center justify-end gap-1"
      >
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
