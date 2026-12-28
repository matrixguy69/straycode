import { Channel, invoke } from "@tauri-apps/api/core";

export type ErrorCode =
  | "forbidden"
  | "not_found"
  | "already_exists"
  | "conflict"
  | "too_large"
  | "not_text"
  | "invalid"
  | "io"
  | "storage"
  | "model"
  | "stopped"
  | "memory";

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode | "unknown",
    message: string,
  ) {
    super(message);
  }
}

export interface ProjectRow {
  id: number;
  path: string;
  /** What the user calls it, where they renamed it. */
  given?: string | null;
  name: string;
  available: boolean;
}
export interface OpenedProject {
  id: number;
  name: string;
  path: string;
  workspace: string | null;
  /** Chats without a folder: there are no files here. */
  chats: boolean;
}
/** A conversation, wherever it belongs. */
export interface Anywhere {
  project: number;
  chat: boolean;
  task: Task;
}
export interface Entry {
  name: string;
  path: string;
  kind: "folder" | "file" | "link";
}
export interface Listing {
  entries: Entry[];
  truncated: boolean;
}
export type Eol = "lf" | "crlf" | "mixed";
export interface TextFile {
  text: string;
  eol: Eol;
  bom: boolean;
  version: string;
}
export interface WriteRequest {
  text: string;
  eol: Eol;
  bom: boolean;
  base_version: string | null;
}

export interface TaskInput {
  request: string;
  files: string[];
  /** Which of the six line colours the task has. */
  line: number;
  model: string | null;
}
export interface Overview {
  branch: string | null;
  files: number;
  truncated: boolean;
  endings: [string, number][];
  recent: { path: string; modified: number }[];
}
export interface FileInfo {
  path: string;
  exists: boolean;
  size: number;
  modified: number;
}
export interface Task extends TaskInput {
  id: number;
  created: number;
  updated: number;
  /** How its newest run stands. Null when it was never started. */
  state: RunState | null;
  /** Files its runs changed and that were not undone. */
  changed: string[];
  /** The user's own name for it. */
  title: string | null;
  pinned: boolean;
  /** It works in a copy of the project of its own. */
  copy: boolean;
}

export interface CopyView {
  changed: { path: string; does: "create" | "edit" | "delete"; conflict: boolean }[];
  /** Goes back with `bringBack`: exactly this was seen. */
  seen: string[];
}

export type RunState =
  "working" | "waiting" | "done" | "stopped" | "failed" | "stuck" | "interrupted";
/** ask: every change waits for the user. edits: ordinary changes are made at once. */
/** plan: it only looks and proposes. */
/** When a command of the user's own runs by itself. */
export type Moment = "start" | "change" | "check" | "done";
export type AgentMode = "ask" | "edits" | "auto" | "plan";
export interface AgentOptions {
  mode: AgentMode;
  commands: "ask" | "never";
  context: number;
  instructions: string;
  rounds: number;
  command_minutes: number;
  check: boolean;
  closed: string[];
  think: boolean | null;
  temperature: number;
  keep_minutes: number;
  keep_awake: boolean;
  model_summary: boolean;
  /** Start a model on this PC although memory is short. */
  any_memory?: boolean;
  /** The run does not start before protected commands are ready. */
  protect?: boolean;
  helpers: "never" | "ask" | "always";
  helper_model: string | null;
  skills: string[];
}
export interface UsageRow {
  day: string;
  model: string;
  project: string;
  runs: number;
  requests: number;
  tokens_read: number;
  tokens_written: number;
  write_ms: number;
  work_ms: number;
  edits: number;
  added: number;
  removed: number;
  commands: number;
}
/** How much of a free amount is gone. */
export interface Meter {
  /** 0 to 1. */
  share: number;
  used: number | null;
  most: number | null;
  renews: number | null;
  source: "reported" | "estimated";
  seen: number;
}
/** One service today. */
export interface Today {
  service: string;
  requests: number;
  failed: number;
  tokens_read: number;
  tokens_written: number;
  dollars: number;
  last_good: number | null;
  last_problem: { at: number; kind: string; text: string } | null;
  /** Null when nobody knows. */
  meter: Meter | null;
}
export interface TaskUse {
  task: number;
  name: string;
  project: string;
  requests: number;
  tokens_read: number;
  tokens_written: number;
  last: number;
}
/** How a model did in the user's own tasks. */
export interface ModelRecord {
  model: string;
  runs: number;
  done: number;
  tested: number;
  passed: number;
  seconds: number;
  tokens: number;
}
export interface Space {
  total: number;
  copies: number;
  count: number;
  tasks: number;
}
export interface LoadedModel {
  name: string;
  size: number;
  gpu: number;
}
/** A connector (MCP): a program on this PC, or a service on the internet, that offers tools. */
export interface Connector {
  id: number;
  name: string;
  /** The command that starts it, or its https address. */
  command: string;
  enabled: boolean;
  /** On the internet. */
  online: boolean;
  /** Its line is an address: on the internet, or of a program that runs on this PC. */
  address: boolean;
  /** The app holds a token for it. The token itself never comes back. */
  signed_in: boolean;
  /** The name its key is given in. The key itself never comes back. */
  key_name: string | null;
}
/** Instructions for one kind of job, which the agent reads when it needs them. */
export interface Skill {
  id: string;
  name: string;
  detail: string;
  from: "app" | "mine" | "project";
  on: boolean;
  text: string;
}
export interface ConnectorTool {
  name: string;
  description: string;
}
/** A saved message that /name puts into the message box. */
export interface Prompt {
  /** Null for a file in the project's .claude/commands. */
  id: number | null;
  name: string;
  text: string;
  detail: string;
  scope: "everywhere" | "project" | "file";
}
/** A note that goes with every later task in a project. */
export interface Memory {
  id: number;
  text: string;
  author: "agent" | "user";
  task: number | null;
  created: number;
}
export interface ProjectInstructions {
  text: string;
  use_file: boolean;
  file: string | null;
}
export type Check =
  | { result: "nothing_changed" }
  | { result: "not_run" }
  | { result: "passed" | "failed"; command: string };
export interface Run {
  id: number;
  task: number;
  state: RunState;
  model: string;
  mode: AgentMode;
  context: number;
  started: number;
  ended: number | null;
  note: string | null;
  check: Check;
  tokens_read: number | null;
  tokens_written: number | null;
  write_ms: number | null;
  filled: number | null;
}
export type DiffLine = [sign: " " | "+" | "-", number: number, text: string];
export interface FileDiff {
  path: string;
  does: "create" | "edit" | "delete";
  diff: { added: number; removed: number; hunks: DiffLine[][]; cut: boolean };
}
export interface ToolBody {
  kind: "tool";
  call: { name: string; args: unknown };
  state: "waiting" | "running" | "done" | "failed" | "refused";
  title: string;
  result: string;
  question?: {
    why: string;
    always: boolean;
    /** "Always" is possible for commands like this one: what may differ stands in < >. */
    alike?: string;
    /** The steps of a recipe one yes would cover, for this run. */
    together?: string[];
  };
  decision?: "once" | "always" | "alike" | "together" | "before" | "refused";
  files?: FileDiff[];
  command?: string;
  outcome?: {
    ending: "finished" | "timed_out" | "stopped";
    exit: number | null;
    output: string;
    ms: number;
  };
  touched?: string[];
  /** A helper the agent sent out, and where it has been. */
  helper?: { kind: "scout" | "reviewer"; looked: string[] };
  /** Parts of the proposed change the user did not want. */
  left_out?: number;
  looked?: Looked;
  /** A program of this PC to connect or to install. */
  card?: Card;
  /** Pictures a tool of a connector gave back. */
  pictures?: string[];
}
/** What a question about a program is about. All of it comes from the app's own list. */
export type Card =
  | {
      card: "connect";
      program: string;
      name: string;
      may: string;
      steps: string[];
      command: string;
      /** Where its key is found, if the app does not have it yet. */
      key?: string;
    }
  | {
      card: "install";
      program: string;
      name: string;
      source: string;
      /** Empty: only by hand, from the page. */
      commands: string[];
      page: string;
      engine: boolean;
      loose: boolean;
    }
  | {
      card: "search";
      name: string;
      /** What happens to what is searched for. */
      may: string;
      query: string;
      command: string;
    };
/** What the app saw when it opened a page. */
export interface Looked {
  page: string;
  title: string;
  errors: string[];
  buttons: number;
  dead: string[];
  phone: boolean;
  blank: boolean;
  /** Seen while a game was played for a moment. Only there when there is something to say. */
  controls?: string[];
  empty?: boolean;
  still?: boolean;
  scrolls?: boolean;
  odd?: string[];
  picture?: string;
}
/** Something that was made here, with its picture. */
export interface Made {
  project: number;
  name: string;
  task: number;
  page: string;
  title: string;
  picture: string;
  at: number;
}
/** What a whole task did to one file. */
export interface NetChange {
  file: FileDiff;
  version: string | null;
  untouched: boolean;
  mixed: boolean;
}
export interface Program {
  id: number;
  task: number;
  command: string;
  /** Where in the project it runs, "" for the top. */
  folder: string;
  started: number;
  running: boolean;
  exit: number | null;
  output: string;
  address: string | null;
}
export interface GitFile {
  path: string;
  does: "create" | "edit" | "delete";
  /** It may hold passwords or keys. */
  secret: boolean;
}
export interface Who {
  name: string;
  email: string;
}
/** Where a project can be sent, and how many commits are new there. */
export interface Away {
  branch: string | null;
  address: string | null;
  /** Null: this branch was never sent. */
  ahead: number | null;
  blocked: string | null;
}
export type GitState =
  | { state: "missing" | "none" }
  | { state: "inside"; folder: string }
  | {
      state: "ready";
      branch: string | null;
      files: GitFile[];
      more: boolean;
      skipped: number;
      blocked: string | null;
      hooks: boolean;
      who: Who | null;
      recent: { id: string; subject: string; author: string; at: number }[];
    };
interface KnobBase {
  id: string;
  name: string;
}
/** What the user can change in a game or page by hand, see `knobs.rs`. */
export type Knob = KnobBase &
  (
    | { kind: "range"; min: number; max: number; step: number; value: number }
    /** Each option is what is written into the file, and what the user reads. */
    | { kind: "choice"; options: [string, string][]; value: string }
    | { kind: "colour"; value: string }
    | { kind: "switch"; value: boolean }
    | { kind: "text"; max: number; value: string }
    | { kind: "list"; columns: string[]; max: number; value: string[][] }
  );
export type MoodId = "chill" | "normal" | "insane";
/** Values for some of the knobs of a game, all at once. */
export interface Mood {
  id: MoodId;
  values: Record<string, Knob["value"]>;
}
/** How the games of a project went. The numbers were said by its pages. */
export interface Played {
  project: number;
  best: number | null;
  last: number | null;
  unit: string;
  /** Games begun. */
  rounds: number;
  /** How often somebody came and did something there. */
  opened: number;
  /** When that was last, in milliseconds. */
  played: number | null;
}
/** The folder with everything the person made. */
export interface Things {
  path: string;
  bytes: number;
  files: number;
  /** False: there is more, and nobody counted it. */
  whole: boolean;
}
export type StepBody =
  | { kind: "user"; text: string; pictures?: string[] }
  | { kind: "say"; text: string; cut: boolean }
  | { kind: "thought"; text: string; ms: number }
  | { kind: "plan"; steps: string[]; done: number }
  | { kind: "note"; title: string; text: string }
  /** A chat without a folder needs a project now. */
  | { kind: "offer"; name: string }
  | { kind: "chosen"; model: string; why: string }
  | { kind: "trimmed"; upto: number; count: number }
  | { kind: "condensed"; upto: number; count: number; story?: string }
  /** An earlier message was changed: steps from `from` up to this one no longer count. */
  | { kind: "rewound"; from: number; kept?: string[]; ran?: string[] }
  | ToolBody;
export interface Step {
  id: number;
  run: number;
  turn: number;
  created: number;
  body: StepBody;
}
/** A message that has the words the user looks for. */
export interface FoundMessage {
  task: number;
  step: number;
  by_user: boolean;
  text: [piece: string, found: boolean][];
}
/** The message that is replaced, and whether file changes made since are taken back. */
export interface Rewind {
  step: number;
  undo: boolean;
}
export interface Live {
  phase: "reading" | "thinking" | "writing" | "acting";
  since: number;
  thinking: string;
  text: string;
  output: string;
  /** The service asked for a pause until then. */
  waits_until: number | null;
  /** Why the app pauses on its own. Null: the service asked. */
  wait_reason: string | null;
}
export interface TaskHistory {
  runs: Run[];
  steps: Step[];
  undoable: number[];
  undone: number[];
  live: Live | null;
}
export type AgentEvent = { task: number } & (
  | { type: "run"; run: Run }
  | { type: "step"; step: Step }
  | { type: "live"; live: Live }
);
export type Answer =
  | { answer: "yes" | "always" | "alike" | "together" }
  | { answer: "parts"; parts: number[] }
  | { answer: "no"; reason: string };
export interface ModelView {
  messages: {
    role: "system" | "user" | "assistant" | "tool";
    content: string;
    tool?: string;
    calls?: { name: string; args: unknown }[];
  }[];
  tools: string[];
  /** Estimated tokens. */
  parts: { rules: number; tools: number; user: number; answers: number; results: number };
}
export interface LocalModel {
  name: string;
  size: number;
  remote: boolean;
  /** Null when Ollama did not say. */
  tools: boolean | null;
  context: number | null;
  /** Could never fit into this PC's memory. */
  too_big?: boolean;
}
/** A model that a connected service offers. */
export interface ServiceModel {
  name: string;
  title: string | null;
  context: number | null;
  tools: boolean | null;
  /** Null when the service did not say. */
  free: boolean | null;
  /** Dollars per million tokens, read and written. */
  price: [number, number] | null;
}
export interface Service {
  id: string;
  name: string;
  address: string;
  /** It runs on this PC. */
  local: boolean;
  /** OpenRouter, which knows a few more rules. */
  router: boolean;
  /** It has free and paid models. Paid ones only work once the user allows them. */
  mixed: boolean;
  paid: boolean;
  training: boolean;
  models: ServiceModel[];
  fetched: number;
}
/** Facts about a service the app knows. */
export interface KnownService {
  id: string;
  name: string;
  /** later: can be connected. hold: the app refuses. info: only listed. */
  status: "first" | "later" | "hold" | "info";
  base_url: string;
  key_url: string | null;
  terms_url: string;
  minimum_age: number | null;
  data_notice: string;
  summary: string | null;
  cost: string | null;
  /** What "free" means there, when its models have no price of their own. */
  free_note: string | null;
  daily_dollars: number | null;
  /** free: every use is free. mixed: free and paid models. paid: every request costs money. */
  access: "free" | "mixed" | "paid" | null;
  /** Its free models answer without a key. */
  key_optional: boolean;
  /** The companies behind its free models may learn from what is sent. */
  free_trains: boolean;
  /** Nobody of us could read its terms. */
  terms_unread: boolean;
  country: string | null;
  group: "maker" | "open" | "many" | "europe" | "private" | null;
  /** sign_in: only through the browser, there is no key. */
  auth_type: "api_key" | "none" | "sign_in" | null;
  /** The service itself calls this a preview, so it may change or stop. */
  preview: boolean;
}
export interface Services {
  connected: Service[];
  known: KnownService[];
  local_only: boolean;
}
export interface ServiceSetup {
  id: string | null;
  name: string;
  address: string;
  /** For services that have the number of the account in their address. */
  account: string;
  /** Null keeps the saved key. */
  key: string | null;
  headers: string;
  models: string;
  context: number | null;
  agreed: boolean;
  paid: boolean;
  training: boolean;
}
export interface Account {
  used: number | null;
  limit: number | null;
  credit: number | null;
}
export type OllamaStatus =
  | { state: "not_found" }
  | { state: "running"; models: LocalModel[] }
  | { state: "unexpected"; detail: string };

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (typeof e === "object" && e !== null && "code" in e && "message" in e) {
    return new AppError(e.code as ErrorCode, String(e.message));
  }
  return new AppError("unknown", `Something unexpected went wrong: ${String(e)}`);
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw toAppError(e);
  }
}

export const api = {
  startup: () =>
    call<{
      settings: string | null;
      chats: boolean;
      projects: ProjectRow[];
      version: string;
      data_dir: string;
    }>("startup"),
  openChats: () => call<OpenedProject>("open_chats"),
  gitAway: (id: number) => call<Away>("git_away", { id }),
  gitConnect: (id: number, address: string) => call<void>("git_connect", { id, address }),
  gitPush: (id: number, address: string) => call<Away>("git_push", { id, address }),
  library: () => call<Made[]>("library"),
  goToVersion: (id: number, task: number, run: number) =>
    call<{ files: string[]; skipped: string[] }>("go_to_version", { id, task, run }),
  allTasks: () => call<Anywhere[]>("all_tasks"),
  /** A new folder in the user's documents. With `chat`, that chat goes on there. */
  makeProject: (name: string, chat: number | null) =>
    call<OpenedProject>("make_project", { name, chat }),
  openStarter: (starter: string, fresh = false) =>
    call<OpenedProject & { changed: boolean }>("open_starter", { starter, fresh }),
  settleChat: (chat: number, project: number) => call<void>("settle_chat", { chat, project }),
  openPanel: (panel: string, id: number, task: number | null) =>
    call<void>("open_panel", { panel, id, task }),
  showInMain: (path: string | null, task: number | null) =>
    call<void>("show_in_main", { path, task }),
  saveSettings: (json: string) => call<void>("save_settings", { json }),
  listProjects: () => call<ProjectRow[]>("list_projects"),
  pickProject: () => call<OpenedProject | null>("pick_project"),
  openSample: () => call<OpenedProject>("open_sample"),
  openProject: (id: number) => call<OpenedProject>("open_project", { id }),
  forgetProject: (id: number) => call<void>("forget_project", { id }),
  renameThing: (id: number, name: string) => call<string>("rename_thing", { id, name }),
  copyThing: (id: number, name: string) => call<OpenedProject>("copy_thing", { id, name }),
  /** False for a folder outside the app's own: that one is only taken off the list. */
  canDeleteThing: (id: number) => call<boolean>("can_delete_thing", { id }),
  deleteThing: (id: number) => call<void>("delete_thing", { id }),
  pictureBefore: (id: number, task: number) => call<string | null>("picture_before", { id, task }),
  saveWorkspace: (id: number, json: string) => call<void>("save_workspace", { id, json }),
  listTasks: (id: number) => call<Task[]>("list_tasks", { id }),
  saveTask: (id: number, task: number | null, input: TaskInput) =>
    call<Task>("save_task", { id, task, input }),
  overview: (id: number) => call<Overview>("project_overview", { id }),
  fileInfo: (id: number, paths: string[]) => call<FileInfo[]>("file_info", { id, paths }),
  deleteTask: (id: number, task: number) => call<void>("delete_task", { id, task }),
  ollamaStatus: () => call<OllamaStatus>("ollama_status"),
  openOllamaDownload: () => call<void>("open_ollama_download"),
  openItch: () => call<void>("open_itch"),
  /** The official page of a program in the app's list. */
  openProgramPage: (program: string) => call<void>("open_program_page", { program }),
  /** Windows asks where it is. False when nothing was chosen. */
  pointToProgram: (program: string) => call<boolean>("point_to_program", { program }),
  saveProgramKey: (program: string, key: string) =>
    call<void>("save_program_key", { program, key }),
  pcMemory: () => call<{ total: number; gpu: number }>("pc_memory"),
  listFolder: (id: number, path: string) => call<Listing>("list_folder", { id, path }),
  indexFiles: (id: number) => call<{ files: string[]; truncated: boolean }>("index_files", { id }),
  readFile: (id: number, path: string) => call<TextFile>("read_file", { id, path }),
  writeFile: (id: number, path: string, request: WriteRequest) =>
    call<string>("write_file", { id, path, request }),
  createFile: (id: number, path: string) => call<void>("create_file", { id, path }),
  createFolder: (id: number, path: string) => call<void>("create_folder", { id, path }),
  rename: (id: number, path: string, name: string) =>
    call<string>("rename_entry", { id, path, name }),
  remove: (id: number, path: string) => call<void>("delete_entry", { id, path }),
  savePicture: (data: string) => call<string>("save_picture", { data }),
  picture: (name: string) => call<string>("picture", { name }),
  runTask: (
    id: number,
    task: number,
    options: AgentOptions,
    message: string | null,
    pictures: string[] = [],
    rewind: Rewind | null = null,
  ) => call<Run>("run_task", { id, task, options, said: { message, pictures, rewind } }),
  branches: (id: number) => call<string[]>("git_branches", { id }),
  switchBranch: (id: number, name: string, make: boolean) =>
    call<void>("git_switch", { id, name, make }),
  searchMessages: (id: number, query: string) =>
    call<FoundMessage[]>("search_messages", { id, query }),
  forkTask: (id: number, task: number, before: number) =>
    call<Task>("fork_task", { id, task, before }),
  stopRun: (task: number) => call<void>("stop_run", { task }),
  answerStep: (task: number, step: number, answer: Answer) =>
    call<void>("answer_step", { task, step, answer }),
  sayToRun: (task: number, text: string) => call<void>("say_to_run", { task, text }),
  taskHistory: (id: number, task: number) => call<TaskHistory>("task_history", { id, task }),
  undoRun: (id: number, run: number, path: string | null, again: boolean) =>
    call<{ files: string[]; skipped: string[] }>("undo_run", { id, run, path, again }),
  allowedCommands: (id: number) => call<string[]>("allowed_commands", { id }),
  forgetCommand: (id: number, command: string) => call<void>("forget_command", { id, command }),
  modelView: (id: number, task: number, options: AgentOptions) =>
    call<ModelView>("model_view", { id, task, options }),
  makeRoom: (id: number, task: number) => call<boolean>("make_room", { id, task }),
  labelTask: (id: number, task: number, title: string, pinned: boolean) =>
    call<Task>("label_task", { id, task, title, pinned }),
  canUpdate: () => call<boolean>("can_update"),
  lookForUpdate: () => call<{ version: string; notes: string } | null>("look_for_update"),
  installUpdate: (version: string) => call<void>("install_update", { version }),
  copyView: (id: number, task: number) => call<CopyView>("copy_view", { id, task }),
  bringBack: (id: number, task: number, seen: string[], mine: boolean) =>
    call<number>("bring_back", { id, task, seen, mine }),
  discardCopy: (id: number, task: number) => call<void>("discard_copy", { id, task }),
  ownCommands: (id: number) =>
    call<Record<Moment, string> & { idea: string | null }>("own_commands", { id }),
  previewAddress: (id: number, task: number | null, page: string, closed: string[]) =>
    call<string>("preview_address", { id, task, page, closed }),
  previewOutside: (id: number, task: number | null, page: string, closed: string[]) =>
    call<void>("preview_outside", { id, task, page, closed }),
  /** Empty when nothing can be changed by hand. */
  knobs: (id: number, task: number | null) => call<Knob[]>("knobs", { id, task }),
  /** Refused while the agent works there, and for a value that does not fit. */
  setKnob: (id: number, task: number | null, knob: string, value: Knob["value"]) =>
    call<void>("set_knob", { id, task, knob, value }),
  /** The moods a game has. Most pages have none. */
  moods: (id: number, task: number | null) => call<Mood[]>("moods", { id, task }),
  /** Writes all values of a mood into the game, and says how the knobs stand then. */
  setMood: (id: number, task: number | null, mood: MoodId) =>
    call<Knob[]>("set_mood", { id, task, mood }),
  /** How the games went, for every project somebody did something in. */
  plays: () => call<Played[]>("plays"),
  /**
   * Forgets all best and last scores and says in how many projects there were any.
   * Ends every open preview: use `clearScores` in actions.ts.
   */
  clearScores: () => call<number>("clear_scores"),
  /** Before saving: does it load something from the internet, and is all of it in the file? */
  pageAlone: (id: number, task: number | null, page: string) =>
    call<{ online: boolean; whole: boolean }>("page_alone", { id, task, page }),
  /** One file with everything in it, where the user says. Null: they changed their mind. */
  savePage: (id: number, task: number | null, page: string, badge: boolean) =>
    call<string | null>("save_page", { id, task, page, badge }),
  /** The film goes as bytes: as text it would take four times the memory. */
  saveClip: async (bytes: ArrayBuffer, type: string, name: string): Promise<string | null> => {
    // Cut by letters, because half a sign can't be written as an address.
    const short = [...name].slice(0, 100).join("");
    try {
      const headers = {
        "clip-type": encodeURIComponent(type),
        "clip-name": encodeURIComponent(short),
      };
      return await invoke<string | null>("save_clip", bytes, { headers });
    } catch (e) {
      throw toAppError(e);
    }
  },
  /** Only for what was saved since the app started. */
  showSaved: (path: string) => call<void>("show_saved", { path }),
  hurryRun: (task: number) => call<void>("hurry_run", { task }),
  setRunMode: (task: number, mode: AgentMode) => call<void>("set_run_mode", { task, mode }),
  saveOwnCommand: (id: number, when: Moment, command: string) =>
    call<void>("save_own_command", { id, when, command }),
  instructions: (id: number) => call<ProjectInstructions>("project_instructions", { id }),
  saveInstructions: (id: number, text: string, use_file: boolean) =>
    call<void>("save_instructions", { id, text, useFile: use_file }),
  skills: (id: number, chosen: string[]) => call<Skill[]>("skills", { id, chosen }),
  connectors: () => call<Connector[]>("list_connectors"),
  saveConnector: (
    connector: number | null,
    name: string,
    command: string,
    keyName: string | null = null,
    key: string | null = null,
  ) => call<Connector>("save_connector", { connector, name, command, keyName, key }),
  /** Adds one on the internet. Signs in through the browser if it asks for that. */
  connectOnline: (name: string, address: string, token: string | null) =>
    call<Connector>("connect_online", { name, address, token }),
  signInConnector: (connector: number) => call<Connector>("sign_in_connector", { connector }),
  enableConnector: (connector: number, on: boolean) =>
    call<void>("enable_connector", { connector, on }),
  removeConnector: (connector: number) => call<void>("remove_connector", { connector }),
  tryConnector: (id: number, connector: number) =>
    call<ConnectorTool[]>("try_connector", { id, connector }),
  prompts: (id: number) => call<Prompt[]>("prompts", { id }),
  savePrompt: (
    id: number,
    prompt: number | null,
    everywhere: boolean,
    name: string,
    text: string,
  ) => call<Prompt>("save_prompt", { id, prompt, everywhere, name, text }),
  removePrompt: (prompt: number) => call<void>("remove_prompt", { prompt }),
  memories: (id: number) => call<Memory[]>("memories", { id }),
  addMemory: (id: number, text: string) => call<Memory>("add_memory", { id, text }),
  setMemory: (id: number, note: number, text: string) =>
    call<void>("set_memory", { id, note, text }),
  removeMemory: (id: number, note: number) => call<void>("remove_memory", { id, note }),
  usage: () => call<UsageRow[]>("usage"),
  usageToday: () => call<Today[]>("usage_today"),
  modelRecords: () => call<ModelRecord[]>("model_records"),
  usageTasks: (days: number) => call<TaskUse[]>("usage_tasks", { days }),
  clearUsage: () => call<void>("clear_usage"),
  space: () => call<Space>("space"),
  clearCopies: (days: number) => call<number>("clear_copies", { days }),
  openDataFolder: () => call<void>("open_data_folder"),
  things: () => call<Things>("things"),
  openThings: () => call<void>("open_things"),
  taskChanges: (id: number, task: number) => call<NetChange[]>("task_changes", { id, task }),
  dropPart: (id: number, task: number, path: string, version: string, part: number) =>
    call<void>("drop_part", { id, task, path, version, part }),
  undoTask: (id: number, task: number, path: string | null) =>
    call<{ files: string[]; skipped: string[] }>("undo_task", { id, task, path }),
  programs: (id: number) => call<Program[]>("list_programs", { id }),
  closeProgram: (program: number) => call<void>("close_program", { program }),
  /** Ends the command the agent waits for. False: there is none any more. */
  endCommand: (id: number, task: number) => call<boolean>("end_command", { id, task }),
  /** What searching the web needs besides a yes. */
  agreeToSearch: (confirmed: boolean) => call<void>("agree_to_search", { confirmed }),
  /** A key for the project's `.env`. It goes in here and never comes back. */
  saveProjectKey: (id: number, task: number, folder: string, name: string, value: string) =>
    call<void>("save_project_key", { id, task, folder, name, value }),
  stopPrograms: (id: number) => call<void>("stop_programs", { id }),
  openProgram: (program: number) => call<void>("open_program", { program }),
  /** The user's own terminal in the project's folder. `on` hears bytes, and at last that it ended. */
  openTerminal: (
    id: number,
    columns: number,
    rows: number,
    on: (part: ArrayBuffer | { ended: number | null }) => void,
  ) => {
    const output = new Channel<ArrayBuffer | { ended: number | null }>();
    output.onmessage = on;
    return call<number>("open_terminal", { id, columns, rows, output });
  },
  writeTerminal: (terminal: number, text: string) =>
    call<void>("write_terminal", { terminal, text }),
  resizeTerminal: (terminal: number, columns: number, rows: number) =>
    call<void>("resize_terminal", { terminal, columns, rows }),
  /** This many bytes of output are on screen, so more may come. */
  seenTerminal: (terminal: number, bytes: number) =>
    call<void>("seen_terminal", { terminal, bytes }),
  closeTerminal: (terminal: number) => call<void>("close_terminal", { terminal }),
  /** A picture file of the project, as a data address. */
  projectPicture: (id: number, path: string) => call<string>("project_picture", { id, path }),
  services: () => call<Services>("list_services"),
  connectService: (setup: ServiceSetup) => call<Service>("connect_service", { setup }),
  /** Signs in to the user's own OpenRouter account in the browser. Waits until it is done. */
  signInOpenRouter: (agreed: boolean, training: boolean) =>
    call<Service>("sign_in_openrouter", { agreed, training }),
  /**
   * Signs in with ChatGPT in the browser and connects the user's own plan. Waits
   * until it is done. `another`: with an account that was not used here before.
   */
  signInChatGpt: (agreed: boolean, another: boolean) =>
    call<Service>("sign_in_chatgpt", { agreed, another }),
  /** Who is signed in with ChatGPT. Null: nobody any more. */
  chatGptAccount: () => call<{ email: string | null } | null>("chatgpt_account"),
  cancelSignIn: () => call<void>("cancel_sign_in"),
  setProtectedCommands: (on: boolean) => call<void>("set_protected_commands", { on }),
  refreshService: (service: string) => call<Service>("refresh_service", { service }),
  serviceRules: (service: string, paid: boolean, training: boolean) =>
    call<Service>("service_rules", { service, paid, training }),
  serviceAccount: (service: string) => call<Account>("service_account", { service }),
  /** `signed_out` false: the service did not confirm that the sign-in ended there. */
  removeService: (service: string) =>
    call<{ signed_out: boolean | null }>("remove_service", { service }),
  setLocalOnly: (on: boolean) => call<void>("set_local_only", { on }),
  openServicePage: (service: string, terms: boolean) =>
    call<void>("open_service_page", { service, terms }),
  gitState: (id: number) => call<GitState>("git_state", { id }),
  gitChange: (id: number, path: string) => call<FileDiff>("git_change", { id, path }),
  gitCommit: (id: number, message: string, paths: string[], who: Who | null) =>
    call<string>("git_commit", { id, message, paths, who }),
  gitInit: (id: number) => call<void>("git_init", { id }),
  ollamaAlive: () => call<boolean>("ollama_alive"),
  loadedModels: () => call<LoadedModel[]>("loaded_models"),
  unloadModel: (name: string) => call<void>("unload_model", { name }),
};
