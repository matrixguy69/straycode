import type { AgentMode, AgentOptions, MoodId } from "../lib/api";
import { PET_COATS, type PetCoat } from "../lib/pets";
import { SCENES, type SceneKind } from "../lib/scenes";
import { WEATHER, type Weather } from "../lib/streetWeather";
import { isMyTheme, type MyTheme } from "../lib/vscodeTheme";

export type Mode = "task" | "split" | "code";

/** Every theme the app has. "system" follows Windows between dark and light. */
export const THEMES = [
  "system",
  "dark",
  "light",
  "grey",
  "midnight",
  "ember",
  "forest",
  "plum",
  "contrast",
  "paper",
  "mint",
  "sky",
  "mine",
] as const;
export type Theme = (typeof THEMES)[number];

export interface Settings {
  /**
   * "I can code": files, terminal, Git, models and numbers are in sight. Off, the
   * app is a street, a game and a conversation (see Easy.tsx).
   */
  coder: boolean;
  /** They said which of the two they want, the first time the app opened. */
  chosen: boolean;
  // General
  startup: "start" | "last";
  sendKey: "enter" | "mod";
  alertWaiting: boolean;
  alertDone: boolean;
  sound: boolean;
  keepAwake: boolean;
  /** Without "I can code": what is beside a game steps aside while it has the keyboard. */
  panelAway: boolean;
  // What the person likes in games, see `wishes` in gameTalk.ts
  /** "game": each has its own switch. The others are for all games. */
  gameSound: "game" | "on" | "off";
  /** In percent. */
  gameVolume: number;
  /** Put on once, when a starter is opened that nobody changed. */
  gameMood: MoodId;
  gameKeys: "both" | "arrows" | "wasd";
  /** Shaking and flashing. "app": as much as the app itself moves. */
  gameCalm: "app" | "less" | "all";
  /** A game that is opened fills the screen. */
  gameFull: boolean;
  /** What games may call the person. Empty: nothing. */
  playerName: string;
  // Appearance
  theme: Theme;
  /** A theme taken over from VS Code, shown as "mine". */
  myTheme: MyTheme | null;
  /** A small companion in the sidebar that shows how things stand. */
  pet: "none" | "cat" | "bunny" | "slime" | "robot";
  /** The fur of the cat. */
  petCoat: PetCoat;
  /** What moves behind everything. */
  scene: "none" | SceneKind;
  /** The light on the first screen's street: as light as the theme, or by itself. */
  streetTime: "theme" | "day" | "night" | "clock";
  streetWeather: Weather;
  zoom: number;
  chatSize: number;
  chatWidth: "normal" | "wide";
  motion: "system" | "less";
  /** The one colour of the interface, or the theme's own. */
  accent: "theme" | "blue" | "green" | "orange" | "pink" | "purple" | "red";
  codeFont: "jetbrains" | "cascadia" | "consolas";
  /** The pet says things, not only shows them. */
  petTalks: boolean;
  /** Ideas for a task on the first screen. */
  starters: boolean;
  /** Tasks in the sidebar on two lines, or only their name. */
  taskRows: "two" | "one";
  /** Steps of a finished run: one line, or all of them. */
  finished: "fold" | "open";
  thinking: "fold" | "open" | "hide";
  diffs: "small" | "all" | "none";
  runFacts: boolean;
  /** Old and new next to each other, or one below the other. */
  review: "split" | "unified";
  // Editor
  fontSize: number;
  tabSize: number;
  wrap: boolean;
  lineNumbers: boolean;
  highlightLine: boolean;
  closeBrackets: boolean;
  autoSave: "off" | "delay" | "leave";
  // Agent
  /** Whether the agent asks before every change. Commands and risky changes always ask. */
  agentMode: AgentMode;
  commands: "ask" | "never";
  /** Commands run at Windows' Low level: nothing outside the project can be changed. */
  protectCommands: boolean;
  /** Whether the agent may send out helpers that only look. */
  helpers: "never" | "ask" | "always";
  /** The model for helpers, or null for the one of the task. */
  helperModel: string | null;
  instructions: string;
  rounds: number;
  /** 0: Automatic, it depends on what the command does. */
  commandMinutes: number;
  check: boolean;
  /** Names and patterns the agent may not open, one per entry. */
  closed: string[];
  /** Skills that were switched: the id of one that is on, "-" and the id of an own one that is off. */
  skills: string[];
  // Models
  /** The model picked last, offered first for the next task. */
  model: string | null;
  /** Always offered for new tasks instead of the last one. */
  defaultModel: string | null;
  /** Starred in the model menu: shown first. */
  favourites: string[];
  /** Tokens the model may hold at once. More needs more memory. */
  context: number;
  /** The model writes a summary of its own when room is made. Costs one request. */
  modelSummary: boolean;
  think: "auto" | "on" | "off";
  temperature: number;
  keepMinutes: number;
  // Layout, changed by using the app
  mode: Mode;
  sidebarOpen: boolean;
  sidebarWidth: number;
  filesOpen: boolean;
  /** Which defaults these settings have seen, so changed ones reach old settings once. */
  since: number;
  /** Share of the width that the task gets beside the editor. */
  split: number;
  /** The edge the side panel is at. */
  panelSide: "right" | "left" | "bottom";
  /** Share of the height that the task gets above the panel. */
  splitDown: number;
}

export const FONT_SIZES = [12, 13, 14, 15, 16, 18, 20, 24];
export const ZOOMS = [80, 90, 100, 110, 125, 150];
export const VOLUMES = [25, 50, 75, 100];
export const CONTEXTS = [8192, 16_384, 32_768, 65_536, 131_072];
export const SIDEBAR = { min: 208, max: 420 };
export const SPLIT = { min: 0.28, max: 0.72 };

export const defaultSettings: Settings = {
  coder: false,
  chosen: false,
  startup: "start",
  sendKey: "enter",
  alertWaiting: true,
  alertDone: true,
  sound: false,
  keepAwake: true,
  panelAway: true,
  gameSound: "game",
  gameVolume: 100,
  gameMood: "normal",
  gameKeys: "both",
  gameCalm: "app",
  gameFull: false,
  playerName: "",
  theme: "dark",
  myTheme: null,
  pet: "cat",
  petCoat: "ginger",
  scene: "street",
  streetTime: "theme",
  streetWeather: "clear",
  zoom: 100,
  chatSize: 14,
  chatWidth: "normal",
  motion: "system",
  accent: "theme",
  codeFont: "jetbrains",
  petTalks: true,
  starters: true,
  taskRows: "one",
  finished: "fold",
  thinking: "fold",
  diffs: "small",
  runFacts: true,
  review: "split",
  fontSize: 14,
  tabSize: 2,
  wrap: false,
  lineNumbers: true,
  highlightLine: true,
  closeBrackets: true,
  autoSave: "off",
  agentMode: "edits",
  commands: "ask",
  protectCommands: false,
  helpers: "ask",
  helperModel: null,
  instructions: "",
  rounds: 60,
  commandMinutes: 0,
  check: true,
  closed: [],
  skills: [],
  model: null,
  defaultModel: null,
  favourites: [],
  context: 16_384,
  modelSummary: false,
  think: "auto",
  temperature: 0.1,
  keepMinutes: 5,
  mode: "split",
  sidebarOpen: true,
  sidebarWidth: 280,
  filesOpen: false,
  since: 12,
  split: 0.47,
  panelSide: "right",
  splitDown: 0.6,
};

type Rule = (v: unknown) => boolean;
const oneOf =
  (...all: unknown[]): Rule =>
  (v) =>
    all.includes(v);
const between =
  (min: number, max: number): Rule =>
  (v) =>
    typeof v === "number" && v >= min && v <= max;
const flag: Rule = (v) => typeof v === "boolean";
const name: Rule = (v) => v === null || (typeof v === "string" && v.length < 300);

const rules: Record<keyof Settings, Rule> = {
  coder: flag,
  chosen: flag,
  startup: oneOf("start", "last"),
  sendKey: oneOf("enter", "mod"),
  alertWaiting: flag,
  alertDone: flag,
  sound: flag,
  keepAwake: flag,
  panelAway: flag,
  gameSound: oneOf("game", "on", "off"),
  gameVolume: oneOf(...VOLUMES),
  gameMood: oneOf("chill", "normal", "insane"),
  gameKeys: oneOf("both", "arrows", "wasd"),
  gameCalm: oneOf("app", "less", "all"),
  gameFull: flag,
  playerName: (v) => typeof v === "string" && v.length <= 40,
  theme: oneOf(...THEMES),
  myTheme: (v) => v === null || isMyTheme(v),
  pet: oneOf("none", "cat", "bunny", "slime", "robot"),
  petCoat: oneOf(...Object.keys(PET_COATS)),
  scene: oneOf("none", ...SCENES),
  streetTime: oneOf("theme", "day", "night", "clock"),
  streetWeather: oneOf(...WEATHER),
  zoom: oneOf(...ZOOMS),
  chatSize: between(12, 20),
  chatWidth: oneOf("normal", "wide"),
  motion: oneOf("system", "less"),
  accent: oneOf("theme", "blue", "green", "orange", "pink", "purple", "red"),
  codeFont: oneOf("jetbrains", "cascadia", "consolas"),
  petTalks: flag,
  starters: flag,
  taskRows: oneOf("two", "one"),
  finished: oneOf("fold", "open"),
  thinking: oneOf("fold", "open", "hide"),
  diffs: oneOf("small", "all", "none"),
  runFacts: flag,
  review: oneOf("split", "unified"),
  fontSize: oneOf(...FONT_SIZES),
  tabSize: oneOf(2, 4, 8),
  wrap: flag,
  lineNumbers: flag,
  highlightLine: flag,
  closeBrackets: flag,
  autoSave: oneOf("off", "delay", "leave"),
  agentMode: oneOf("ask", "edits", "auto", "plan"),
  commands: oneOf("ask", "never"),
  protectCommands: flag,
  helpers: oneOf("never", "ask", "always"),
  helperModel: name,
  instructions: (v) => typeof v === "string" && v.length <= 4000,
  rounds: between(5, 200),
  commandMinutes: between(0, 60),
  check: flag,
  closed: (v) => Array.isArray(v) && v.length <= 100 && v.every((x) => typeof x === "string"),
  skills: (v) =>
    Array.isArray(v) && v.length <= 300 && v.every((x) => typeof x === "string" && x.length < 120),
  model: name,
  defaultModel: name,
  favourites: (v) =>
    Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === "string" && x.length < 300),
  context: oneOf(...CONTEXTS),
  modelSummary: flag,
  think: oneOf("auto", "on", "off"),
  temperature: between(0, 1.5),
  keepMinutes: between(-1, 1440),
  mode: oneOf("task", "split", "code"),
  sidebarOpen: flag,
  sidebarWidth: between(SIDEBAR.min, SIDEBAR.max),
  filesOpen: flag,
  since: between(0, 1000),
  split: between(SPLIT.min, SPLIT.max),
  panelSide: oneOf("right", "left", "bottom"),
  splitDown: between(SPLIT.min, SPLIT.max),
};

/** Saved data may be old or damaged, so each field falls back on its own. */
export function parseSettings(json: string | null): Settings {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(json ?? "{}") ?? {};
  } catch {
    // Damaged settings fall back to the defaults.
  }
  const out = { ...defaultSettings } as Record<string, unknown>;
  for (const [key, fits] of Object.entries(rules)) {
    if (raw[key] !== undefined && fits(raw[key])) out[key] = raw[key];
  }
  // Round 7: no question for every edit, and one line for a task.
  if (raw.since === undefined) {
    if (out.agentMode === "ask") out.agentMode = "edits";
    out.taskRows = "one";
  }
  // Round 9: what surrounds the work is in sight from the start.
  if (((raw.since as number | undefined) ?? 0) < 9) {
    if (out.mode === "task") out.mode = "split";
  }
  // Version 0.2: a look of its own. Whoever had chosen another scene keeps it.
  if (((raw.since as number | undefined) ?? 0) < 10) {
    if (out.scene === "stars") out.scene = "street";
  }
  // Version 0.4: how long a command may take depends on what it does. The old
  // 5 minutes were the default, and nobody can tell who chose them on purpose.
  if (((raw.since as number | undefined) ?? 0) < 12) {
    if (out.commandMinutes === 5) out.commandMinutes = 0;
  }
  // Version 0.3: everybody starts on the street; `coder` brings the rest back.
  out.since = Math.max(defaultSettings.since, (raw.since as number | undefined) ?? 0);
  return out as unknown as Settings;
}

/** What a run needs to know. */
export const agentOptions = (s: Settings): AgentOptions => ({
  mode: s.agentMode,
  commands: s.commands,
  context: s.context,
  instructions: s.instructions,
  rounds: s.rounds,
  command_minutes: s.commandMinutes,
  check: s.check,
  closed: s.closed,
  think: s.think === "auto" ? null : s.think === "on",
  temperature: s.temperature,
  keep_minutes: s.keepMinutes,
  keep_awake: s.keepAwake,
  model_summary: s.modelSummary,
  helpers: s.helpers,
  helper_model: s.helperModel,
  protect: s.protectCommands,
  skills: s.skills,
});
