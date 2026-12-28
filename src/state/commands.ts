import { matches } from "../lib/keys";
import {
  changeSettings,
  closeProject,
  closeTab,
  createEntry,
  cycleTab,
  cycleTask,
  newChat,
  newTask,
  openSample,
  pickProject,
  refresh,
  saveTab,
  setMode,
  startProject,
  zoomBy,
} from "./actions";
import { copyConversation, makeRoom, stopRun } from "./agent";
import { closeSlot, openBeside } from "./pair";
import { openPanel, togglePanel } from "./panel";
import { get, hasFolder, set } from "./store";

export interface Command {
  id: string;
  title: string;
  keys?: string;
  enabled?: () => boolean;
  run: () => unknown;
}

/** The street, from wherever the user is. */
const toStreet = () => {
  set({ view: "agent" });
  return newChat();
};
/** What was made, with its search ready to type in. */
const toMyThings = () => {
  set({ view: "library" });
  setTimeout(() => document.querySelector<HTMLElement>("main input[type=search]")?.focus());
};

const hasProject = () => hasFolder(get());
const ready = () => !!get().project;
const hasTab = () => !!get().active && get().view === "agent" && get().settings.mode !== "task";

export const commands: Command[] = [
  { id: "new-task", title: "New chat", keys: "Mod+N", enabled: ready, run: newTask },
  { id: "new-chat", title: "New chat without a folder", enabled: hasProject, run: newChat },
  { id: "new-project", title: "New project", run: startProject },
  {
    id: "files",
    title: "Files of the project",
    keys: "Mod+Shift+E",
    enabled: hasProject,
    run: () => togglePanel("files"),
  },
  { id: "library", title: "Library", run: () => set({ view: "library" }) },
  { id: "starters", title: "Starters", run: () => set({ view: "starters" }) },
  {
    id: "palette",
    title: "Search everything",
    keys: "Mod+K",
    run: () => set({ palette: "all" }),
  },
  {
    id: "quick-open",
    title: "Go to file",
    keys: "Mod+P",
    enabled: hasProject,
    run: () => set({ palette: "files" }),
  },
  {
    id: "map",
    title: "Live map of the project",
    keys: "Mod+M",
    enabled: () => hasProject() && get().task !== null,
    run: () => togglePanel("map"),
  },
  {
    id: "terminal",
    title: "Terminal",
    keys: "Mod+`",
    enabled: hasProject,
    run: () => togglePanel("terminal"),
  },
  {
    id: "background",
    title: "Background tasks",
    enabled: hasProject,
    run: () => openPanel("background"),
  },
  {
    id: "environment",
    title: "Environment",
    keys: "Mod+E",
    enabled: hasProject,
    run: () => togglePanel("info"),
  },
  { id: "open-folder", title: "Open a project folder", keys: "Mod+O", run: pickProject },
  { id: "sample", title: "Open the sample project", run: openSample },
  { id: "close-project", title: "Leave this project", enabled: hasProject, run: closeProject },
  {
    id: "save",
    title: "Save file",
    keys: "Mod+S",
    enabled: hasTab,
    run: () => saveTab(get().active!),
  },
  {
    id: "close-tab",
    title: "Close file",
    keys: "Mod+W",
    enabled: hasTab,
    run: () => closeTab(get().active!),
  },
  {
    id: "next-tab",
    title: "Next open file",
    keys: "Mod+Tab",
    enabled: hasTab,
    run: () => cycleTab(1),
  },
  {
    id: "previous-tab",
    title: "Previous open file",
    keys: "Mod+Shift+Tab",
    enabled: hasTab,
    run: () => cycleTab(-1),
  },
  { id: "new-file", title: "New file", enabled: hasProject, run: () => createEntry("file", "") },
  {
    id: "new-folder",
    title: "New folder",
    enabled: hasProject,
    run: () => createEntry("folder", ""),
  },
  {
    id: "refresh",
    title: "Refresh files from disk",
    keys: "F5",
    enabled: hasProject,
    run: refresh,
  },
  {
    id: "toggle-sidebar",
    title: "Open or fold the sidebar",
    keys: "Mod+B",
    enabled: ready,
    run: () => changeSettings({ sidebarOpen: !get().settings.sidebarOpen }),
  },
  {
    id: "mode-task",
    title: "Show the chat",
    keys: "Mod+1",
    enabled: hasProject,
    run: () => setMode("task"),
  },
  {
    id: "mode-split",
    title: "Show the chat and the side panel",
    keys: "Mod+2",
    enabled: hasProject,
    run: () => setMode("split"),
  },
  {
    id: "mode-code",
    title: "Show the side panel alone",
    keys: "Mod+3",
    enabled: hasProject,
    run: () => setMode("code"),
  },
  {
    id: "preview",
    title: "Show the project's web page",
    keys: "Mod+Shift+V",
    enabled: hasProject,
    run: () => togglePanel("live"),
  },
  {
    id: "second-chat",
    title: "Open or close a second chat beside this one",
    keys: "Mod+\\",
    enabled: hasProject,
    run: () => {
      const { pair, task } = get();
      // The one beside goes, the one in use stays.
      if (pair) closeSlot(pair[0] === task ? pair[1] : pair[0]);
      else if (task !== null) openBeside(null);
    },
  },
  {
    id: "next-task",
    title: "Next chat",
    keys: "Alt+ArrowDown",
    enabled: ready,
    run: () => cycleTask(1),
  },
  {
    id: "previous-task",
    title: "Previous chat",
    keys: "Alt+ArrowUp",
    enabled: ready,
    run: () => cycleTask(-1),
  },
  {
    id: "toggle-wrap",
    title: "Wrap long lines on or off",
    keys: "Alt+Z",
    run: () => changeSettings({ wrap: !get().settings.wrap }),
  },
  { id: "zoom-in", title: "Make everything bigger", keys: "Mod+=", run: () => zoomBy(1) },
  { id: "zoom-out", title: "Make everything smaller", keys: "Mod+-", run: () => zoomBy(-1) },
  { id: "zoom-reset", title: "Normal size", keys: "Mod+0", run: () => zoomBy(0) },
  {
    id: "theme",
    title: "Switch between dark and light",
    run: () =>
      changeSettings({
        theme: document.documentElement.dataset.theme === "light" ? "dark" : "light",
      }),
  },
  {
    id: "stop",
    title: "Stop the agent",
    enabled: () => get().running.length > 0,
    run: () => {
      // The one on screen, if it is at work.
      const { running, task } = get();
      const at = running.find((t) => t === task) ?? running[0];
      if (at !== undefined) void stopRun(at);
    },
  },
  {
    id: "copy-conversation",
    title: "Copy the conversation",
    enabled: () => get().task !== null,
    run: () => copyConversation(get().task ?? 0),
  },
  {
    id: "review",
    title: "Review the changes of this chat",
    keys: "Mod+Shift+D",
    enabled: () => get().task !== null,
    run: () => togglePanel("changes"),
  },
  {
    id: "commit",
    title: "Commit changes with Git",
    keys: "Mod+Shift+G",
    enabled: hasProject,
    run: () => set((s) => ({ committing: !s.committing })),
  },
  {
    id: "make-room",
    title: "Compact the conversation",
    enabled: () => get().task !== null && !get().running.includes(get().task ?? 0),
    run: () => makeRoom(get().task ?? 0),
  },
  {
    id: "usage",
    title: "Show usage",
    run: () => set({ view: "settings", settingsPage: "usage" }),
  },
  {
    id: "settings",
    title: "Open settings",
    keys: "Mod+,",
    run: () => set((s) => ({ view: s.view === "settings" ? "agent" : "settings" })),
  },
];

/**
 * What is left without "I can code", by the names such a person knows. The keys
 * are the same; Ctrl K, the search for everything, leads to what was made.
 */
const EASY: Record<string, { title: string; run?: () => unknown }> = {
  "new-task": { title: "Back to the street", run: toStreet },
  palette: { title: "Search my things", run: toMyThings },
  starters: { title: "Games to start with" },
  "zoom-in": { title: "Make everything bigger" },
  "zoom-out": { title: "Make everything smaller" },
  "zoom-reset": { title: "Normal size" },
  theme: { title: "Switch between dark and light" },
  stop: { title: "Stop the cat" },
  settings: { title: "Open settings" },
};
const easy: Command[] = commands.flatMap((c) => {
  const own = EASY[c.id];
  return own ? [{ ...c, ...own }] : [];
});

/** The commands there are now. */
export const commandsNow = () => (get().settings.coder ? commands : easy);

/** Everything else belongs to the shell while the terminal has the keyboard. */
const OVER_TERMINAL = ["terminal", "mode-task", "mode-split", "mode-code"];

/** Returns true when the key was used. */
export function handleKey(e: KeyboardEvent): boolean {
  // The web view would reload the page and lose unsaved text.
  const reload = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r";
  if (get().dialog || get().boot !== "ready") return reload || e.key === "F5";
  const command = commands.find((c) => c.keys && matches(c.keys, e));
  if (document.activeElement?.closest(".terminal") && !OVER_TERMINAL.includes(command?.id ?? "")) {
    return false;
  }
  if (!command) return reload;
  // Behind the first question nothing may open unseen. Only the size can change.
  if (!get().settings.chosen) {
    if (command.id.startsWith("zoom-") && !e.repeat) void command.run();
    return true;
  }
  if (!get().settings.coder) {
    // The key is still held back: the web view has uses of its own for many.
    const own = easy.find((c) => c.id === command.id);
    if (own && !e.repeat && (own.enabled?.() ?? true)) void own.run();
    return true;
  }
  if (!e.repeat && (command.enabled?.() ?? true)) void command.run();
  return true;
}
