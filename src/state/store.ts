import type { Text } from "@codemirror/state";
import { create } from "zustand";
import type {
  Anywhere,
  Entry,
  Eol,
  OllamaStatus,
  OpenedProject,
  Overview,
  Program,
  ProjectRow,
  Services,
  Task,
  TaskHistory,
  Today,
} from "../lib/api";
import type { Point } from "../lib/point";
import type { Front } from "./panel";
import { defaultSettings, type Settings } from "./settings";

export interface Tab {
  path: string;
  status: "unloaded" | "loading" | "ready" | "error";
  error?: string;
  dirty: boolean;
  saving: boolean;
  eol: Eol;
  bom: boolean;
  version: string;
  /** Text as it is on disk. */
  saved: Text | null;
  /** Grows when the text is replaced from disk, so the editor reloads it. */
  revision: number;
}

export interface Folder {
  entries: Entry[];
  truncated: boolean;
}

export interface DialogAction {
  id: string;
  label: string;
  kind?: "primary" | "danger";
}

export interface DialogRequest {
  title: string;
  body?: string;
  input?: { label: string; value: string; selectStem?: boolean };
  actions: DialogAction[];
  resolve: (result: { action: string; value: string } | null) => void;
}

export interface Notice {
  id: number;
  kind: "info" | "error";
  text: string;
}

/** Text being written for a task: a new one, or an edit of a saved one. */
export interface Draft {
  request: string;
  files: string[];
  /** Pictures added to the message, by their kept names. */
  pictures?: string[];
  /** Parts of the page the user pointed at in the preview. */
  points?: Point[];
  /** Undefined until the user picks one; then the model picked last is offered. */
  model?: string | null;
}

export const emptyDraft: Draft = { request: "", files: [] };

/** What goes on the picture of a finished run. */
export interface Shared {
  title: string;
  added: number;
  removed: number;
  files: number;
  ms: number;
  tokens: number;
  passed: boolean;
}

/** What fills the window beside the sidebar. */
export type View = "agent" | "settings" | "library" | "starters";

export interface State {
  boot: "loading" | "ready" | { error: string };
  version: string;
  dataDir: string;
  settings: Settings;
  projects: ProjectRow[];
  project: OpenedProject | null;
  opening: boolean;
  view: View;
  settingsPage: string;
  tasks: Task[];
  /** The newest conversations of every project, for the list on the left. */
  everywhere: Anywhere[];
  /** The starter this project was just made from, for ideas what to change. */
  starter: string | null;
  /** Projects in the sidebar the user opened or closed. The one in use is open. */
  unfolded: Record<number, boolean>;
  /** The task on screen, or null for a new one. */
  task: number | null;
  /** Two conversations side by side, left and right; `task` is the one in use. */
  pair: [number | null, number | null] | null;
  /** The side panel is being dragged to another edge. */
  moving: boolean;
  /** When the user last saw each task, as its `updated`. Newer means unread. */
  seen: Record<number, number>;
  /** When the user last said something kind, or clicked the pet. */
  petCheer: number;
  /** Drafts by task id, or "new". */
  drafts: Record<string, Draft>;
  /** What the agent did, by task id. Loaded when a task is opened. */
  histories: Record<number, TaskHistory>;
  /** The tasks the agent is working on. */
  running: number[];
  /** Said while it works, and not read by it yet. By task id. */
  queued: Record<number, string[]>;
  /** The task whose changes are on screen, instead of its conversation. */
  review: number | null;
  /** The commit window is open. */
  committing: boolean;
  /** Servers the agent started in this project. */
  programs: Program[];
  /** The task whose messages to the model are shown. */
  modelView: number | null;
  ollama: OllamaStatus | null;
  checkingOllama: boolean;
  services: Services | null;
  /** What each service did today, and what is left there. */
  today: Today[];
  /** The service being set up: a new "own" one, "openrouter", or the id of one to change. */
  connecting: string | null;
  /** Something was wished for and there is no model yet: the one question, once. */
  wayIn: boolean;
  /** A run ended because a free amount or a plan was used up: the window with the ways on. */
  limit: { task: number; kind: "used_up" | "plan_limit"; services: string[] } | null;
  /** The page that is about to be shown to a friend. */
  sending: { project: number; task: number | null; page: string; name: string } | null;
  overview: Overview | null;
  tabs: Tab[];
  active: string | null;
  folders: Record<string, Folder>;
  expanded: Record<string, true>;
  selected: string | null;
  /** "attach" holds the key of the draft that receives the file. */
  /** A message that was searched for, until the conversation shows it. */
  jump: { task: number; step: number } | null;
  /** The live map is open beside the task. */
  map: boolean;
  /** The page of the project is shown. */
  live: boolean;
  /** The environment tab is open. */
  info: boolean;
  /** The user's terminal is open in the side panel. */
  terminal: boolean;
  /** The tab with the programs the agent started is open. */
  background: boolean;
  /** Files shown as they are meant to look, not as text. */
  previews: Record<string, true>;
  /** The tab in front in the side panel. */
  front: Front;
  /** The side panel was opened for one thing and closes with it. */
  lent: boolean;
  /** The task whose changes are gone through again. */
  replay: number | null;
  share: Shared | null;
  /** The tests of a task just passed. */
  party: { task: number; at: number } | null;
  palette: "all" | "files" | { attach: string } | null;
  dialog: DialogRequest | null;
  notices: Notice[];
  cursor: { line: number; column: number } | null;
  /**
   * Grows when the best scores were cleared. Open previews ended with that, so
   * their address has to be asked for again.
   */
  cleared: number;
}

export const useApp = create<State>()(() => ({
  boot: "loading",
  version: "",
  dataDir: "",
  settings: defaultSettings,
  projects: [],
  project: null,
  opening: false,
  view: "agent",
  settingsPage: "general",
  tasks: [],
  everywhere: [],
  starter: null,
  unfolded: {},
  seen: {},
  petCheer: 0,
  task: null,
  pair: null,
  moving: false,
  drafts: {},
  histories: {},
  running: [],
  queued: {},
  wayIn: false,
  limit: null,
  sending: null,
  review: null,
  committing: false,
  programs: [],
  modelView: null,
  ollama: null,
  checkingOllama: false,
  services: null,
  today: [],
  connecting: null,
  overview: null,
  tabs: [],
  active: null,
  folders: {},
  expanded: {},
  selected: null,
  jump: null,
  map: false,
  live: false,
  info: true,
  terminal: false,
  background: false,
  previews: {},
  front: "info",
  lent: false,
  replay: null,
  share: null,
  party: null,
  palette: null,
  dialog: null,
  notices: [],
  cursor: null,
  cleared: 0,
}));

export const get = useApp.getState;
export const set = useApp.setState;

export function patchTab(path: string, patch: Partial<Tab>) {
  set((s) => ({ tabs: s.tabs.map((t) => (t.path === path ? { ...t, ...patch } : t)) }));
}

/** Runs at the same time; the core has the same limit. */
export const MOST_RUNS = 3;

/** A run is changing files in the project itself, not in a copy. */
export const projectBusy = (s: State) =>
  !s.project?.chats &&
  // Work in another project is no reason to wait here.
  s.running.some((id) => s.tasks.some((t) => t.id === id && !t.copy));

/** There are files to work on. Chats without a folder have none. */
export const hasFolder = (s: State) => !!s.project && !s.project.chats;

/** A task may start or go on. */
export const mayStart = (s: State, task?: number) =>
  s.running.length < MOST_RUNS && (task === undefined || !s.running.includes(task));

/** Nobody is changing the files a task works on, so they can be put back. */
export const settled = (s: State, task: number) =>
  !s.running.includes(task) && (!!s.tasks.find((t) => t.id === task)?.copy || !projectBusy(s));

export const findTab = (path: string | null) => get().tabs.find((t) => t.path === path);
