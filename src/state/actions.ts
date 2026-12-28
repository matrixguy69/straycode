import { Text } from "@codemirror/state";
import {
  type AgentMode,
  type AppError,
  api,
  type Eol,
  type OpenedProject,
  type Task,
  type TextFile,
  toAppError,
} from "../lib/api";
import { decideMood, moodDecided } from "../lib/freshMood";
import { glide } from "../lib/glide";
import { type OwnWindow, ownWindow } from "../lib/ownWindow";
import { baseName, isWithin, joinPath, movePath, parentOf } from "../lib/paths";
import { STARTERS } from "../lib/starters";
import { easyModel } from "../lib/thinking";
import { buffers } from "./buffers";
import {
  AUTO,
  answeredBy,
  findModel,
  leavesPc,
  type Models,
  modelName,
  placeOf,
  shortName,
} from "./models";
import { defaultSettings, type Mode, parseSettings, type Settings, ZOOMS } from "./settings";
import {
  type DialogRequest,
  type Draft,
  emptyDraft,
  findTab,
  get,
  patchTab,
  set,
  type Tab,
} from "./store";

// ---------- Notices and dialogs ----------

let noticeId = 0;

export function notify(text: string, kind: "info" | "error" = "info") {
  // How long it stays is up to the notice: it waits while somebody reads it.
  set((s) => ({ notices: [...s.notices.slice(-2), { id: ++noticeId, kind, text }] }));
}

export const dismiss = (id: number) =>
  set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));

export const report = (e: unknown) => notify(toAppError(e).message, "error");

/** Asks one question at a time. Resolves to null when cancelled. */
export function ask(request: Omit<DialogRequest, "resolve">) {
  get().dialog?.resolve(null);
  return new Promise<{ action: string; value: string } | null>((resolve) => {
    set({
      palette: null,
      dialog: {
        ...request,
        resolve: (result) => {
          set({ dialog: null });
          resolve(result);
        },
      },
    });
  });
}

// ---------- Startup and settings ----------

export async function boot() {
  set({ boot: "loading" });
  try {
    const s = await api.startup();
    set({
      settings: parseSettings(s.settings),
      projects: s.projects,
      version: s.version,
      dataDir: s.data_dir,
    });
    void checkOllama();
    void loadServices();
    void loadToday();
    void loadEverywhere();
    // The core forgets it on every start; the setting remembers.
    if (get().settings.protectCommands) void applyProtection(true);
    const last = s.projects[0];
    if (get().settings.startup === "last" && !s.chats && last?.available) await openRecent(last.id);
    // Nobody has to choose a folder to say something.
    if (!get().project) await openChats();
    // Only now: whoever is quick would be thrown out of what they just opened.
    set({ boot: "ready" });
  } catch (e) {
    set({ boot: { error: toAppError(e).message } });
  }
}

/** Which of the two apps somebody wants. Everything they made stays in both. */
export function chooseFace(coder: boolean) {
  changeSettings({ coder, chosen: true });
  if (get().view !== "settings") set({ view: "agent" });
}

/** A window with one part of the side panel: only what that part needs. */
export async function bootPanel(own: OwnWindow) {
  set({ boot: "loading" });
  try {
    const s = await api.startup();
    const project = await api.openProject(own.project);
    const tasks = await api.listTasks(project.id);
    set({
      settings: parseSettings(s.settings),
      projects: s.projects,
      project,
      tasks,
      task: own.task,
      boot: "ready",
    });
    await loadOverview();
  } catch (e) {
    set({ boot: { error: toAppError(e).message } });
  }
}

export function changeSettings(patch: Partial<Settings>) {
  set((s) => ({ settings: { ...s.settings, ...patch } }));
  // Only the main window decides what is remembered.
  if (ownWindow) return;
  api.saveSettings(JSON.stringify(get().settings)).catch(report);
  if (patch.protectCommands !== undefined) void applyProtection(patch.protectCommands);
}

/** Switches protected commands in the core; if Windows refuses, the switch goes back. */
async function applyProtection(on: boolean) {
  try {
    await api.setProtectedCommands(on);
  } catch (e) {
    report(e);
    if (on) changeSettings({ protectCommands: false });
  }
}

/** Back to the beginning, except for the layout and the model used last. */
export function resetSettings() {
  const {
    coder,
    chosen,
    mode,
    sidebarOpen,
    sidebarWidth,
    filesOpen,
    split,
    splitDown,
    panelSide,
    model,
  } = get().settings;
  changeSettings({
    ...defaultSettings,
    coder,
    // Or the question of the first start would come again.
    chosen,
    mode,
    sidebarOpen,
    sidebarWidth,
    filesOpen,
    split,
    splitDown,
    panelSide,
    model,
  });
}

/**
 * Forgets all best scores. Says in how many games there were any, or null when
 * it did not work. Pages that are open are loaded anew.
 */
export async function clearScores(): Promise<number | null> {
  try {
    return await api.clearScores();
  } catch (e) {
    report(e);
    return null;
  } finally {
    // The previews may be over even when it failed after that.
    set((s) => ({ cleared: s.cleared + 1 }));
  }
}

/** One step bigger or smaller, or back to normal with 0. */
export function zoomBy(step: 1 | -1 | 0) {
  const at = ZOOMS.indexOf(get().settings.zoom);
  const zoom = step ? ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + step))] : 100;
  if (zoom) changeSettings({ zoom });
}

/** What the agent may do, from now on: also in the task on screen. */
export function chooseWay(agentMode: AgentMode) {
  const { task, running, settings } = get();
  // Auto counts only while commands are held inside the project.
  changeSettings({
    agentMode,
    ...(agentMode === "auto" && !settings.protectCommands ? { protectCommands: true } : {}),
  });
  if (task !== null && running.includes(task)) {
    api.setRunMode(task, agentMode).catch(report);
    if (agentMode === "plan") notify("It plans first from your next message on.", "info");
  }
}

export const setMode = (mode: Mode) => {
  set({ lent: false });
  changeSettings({ mode });
  set({ view: "agent" });
};

/** Below this width the task and the editor take turns instead of sharing. */
export const NARROW = 980;

/** Makes sure the task can be seen. */
function showTask() {
  const { mode } = get().settings;
  if (innerWidth < NARROW) {
    if (mode !== "task") changeSettings({ mode: "task" });
  } else if (mode === "code") changeSettings({ mode: "split" });
}

// ---------- Projects ----------

let saveTimer: ReturnType<typeof setTimeout> | undefined;

function flushWorkspace() {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const { project, tabs, active, expanded, drafts, task } = get();
  if (!project || ownWindow) return Promise.resolve();
  const json = JSON.stringify({
    tabs: tabs.map((t) => t.path),
    active,
    task,
    drafts,
    expanded: Object.keys(expanded).slice(0, 500),
    unsaved: unsavedText(tabs),
  });
  return api.saveWorkspace(project.id, json);
}

/** Text that is only in the editor, kept in case the app or the PC crashes. */
interface Unsaved {
  text: string;
  version: string;
}
/** From the last session, until its file is opened again. */
let recovered = new Map<string, Unsaved>();
/** Files whose edits the user has decided to lose. */
const givenUp = new Set<string>();
const MAX_UNSAVED = 1_000_000;

function unsavedText(tabs: Tab[]) {
  const out: Record<string, Unsaved> = {};
  let room = MAX_UNSAVED;
  const add = (path: string, u: Unsaved) => {
    if (u.text.length > room) return;
    room -= u.text.length;
    out[path] = u;
  };
  for (const t of tabs) {
    const waiting = recovered.get(t.path);
    if (waiting) add(t.path, waiting);
    else if (t.dirty && !givenUp.has(t.path)) {
      add(t.path, { text: buffers.doc(t.path)?.toString() ?? "", version: t.version });
    }
  }
  return out;
}

/** The next start must not bring back what the user threw away. */
async function giveUp(tabs: Tab[]) {
  for (const t of tabs) givenUp.add(t.path);
  await flushWorkspace().catch(report);
}

/** Remembers open tabs and folders shortly after they change. */
function rememberWorkspace() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushWorkspace().catch(report), 300);
}

function parseWorkspace(json: string | null) {
  try {
    const w = JSON.parse(json ?? "{}");
    const strings = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    const tabs = [...new Set(strings(w.tabs))];
    const unsaved = Object.entries((w.unsaved ?? {}) as Record<string, Partial<Unsaved>>).filter(
      (e): e is [string, Unsaved] =>
        tabs.includes(e[0]) && typeof e[1]?.text === "string" && typeof e[1].version === "string",
    );
    return {
      unsaved,
      tabs,
      active: tabs.includes(w.active) ? (w.active as string) : (tabs[0] ?? null),
      expanded: strings(w.expanded),
      task: typeof w.task === "number" ? (w.task as number) : null,
      drafts: Object.fromEntries(
        Object.entries((w.drafts ?? {}) as Record<string, Partial<Draft>>)
          .filter(([, d]) => typeof d?.request === "string")
          .map(([key, d]) => [key, { request: d.request ?? "", files: strings(d.files) }]),
      ) as Record<string, Draft>,
    };
  } catch {
    return { unsaved: [], tabs: [], active: null, expanded: [], task: null, drafts: {} };
  }
}

const newTab = (path: string): Tab => ({
  path,
  status: "unloaded",
  dirty: false,
  saving: false,
  eol: "lf",
  bom: false,
  version: "",
  saved: null,
  revision: 0,
});

/** The newest conversations of every project. An old list is better than a notice. */
export const loadEverywhere = () =>
  api.allTasks().then(
    (everywhere) => set({ everywhere }),
    () => {},
  );

/** Whether something is going on in a project, seen from any other. */
const worksIn = (project: number) => {
  const { running, tasks, everywhere, project: here } = get();
  return running.some((id) =>
    here?.id === project
      ? tasks.some((t) => t.id === id)
      : everywhere.some((e) => e.task.id === id && e.project === project),
  );
};

/** Opens a project from any source, after dealing with unsaved work. */
export async function switchProject(
  load: () => Promise<OpenedProject | null>,
  then: {
    /** The conversation to show, null for a new one. */
    task?: number | null;
    /** What is written in the box for something new comes along. */
    carry?: boolean;
    /** The user stays on the page they are on. */
    stay?: boolean;
  } = {},
): Promise<boolean> {
  if (get().opening || !(await settleUnsaved(get().tabs))) return false;
  let written = then.carry ? get().drafts.new : undefined;
  const began = get().drafts.new?.request ?? "";
  const { view } = get();
  set({ opening: true });
  try {
    // It moves on, so it does not wait in its old place as well.
    if (written) dropDraft("new");
    await flushWorkspace().catch(report);
    const project = await load();
    if (!project) {
      if (written) changeDraft("new", written);
      return false;
    }
    const w = parseWorkspace(project.workspace);
    const tasks = await api.listTasks(project.id);
    const projects = await api.listProjects();
    // Typed while it was opening: meant for here, so it is not lost.
    const meanwhile = get().drafts.new;
    if (meanwhile?.request && meanwhile.request !== began) written = meanwhile;
    buffers.clear();
    recovered = new Map(w.unsaved);
    givenUp.clear();
    const { project: before } = get();
    if (before && before.id !== project.id && !before.chats && !worksIn(before.id))
      void api.stopPrograms(before.id).catch(() => {});
    if (written) {
      // Files belong to the project they are in.
      w.drafts.new = {
        ...written,
        points: [],
        files: before?.id === project.id ? written.files : [],
      };
    }
    const wished = then.task === undefined ? w.task : then.task;
    // What is going on elsewhere goes on, and is still here to come back to.
    const { histories, running } = get();
    const kept = Object.fromEntries(
      Object.entries(histories).filter(([id]) => running.includes(Number(id))),
    );
    set({
      review: null,
      starter: null,
      committing: false,
      programs: [],
      project,
      // Whoever went somewhere else meanwhile stays there.
      view: get().view === view && !then.stay ? "agent" : get().view,
      tabs: w.tabs.map(newTab),
      active: w.active,
      front: w.active ? "file" : "info",
      map: false,
      lent: false,
      folders: {},
      expanded: Object.fromEntries(w.expanded.map((p) => [p, true as const])),
      selected: null,
      cursor: null,
      overview: null,
      tasks,
      task: tasks.some((t) => t.id === wished) ? (wished ?? null) : null,
      drafts: w.drafts,
      histories: kept,
      projects,
    });
    void loadEverywhere();
    if (project.chats) return true;
    void loadOverview();
    await Promise.all(["", ...w.expanded].map((p) => loadFolder(p)));
    if (w.active) await loadTab(w.active);
    return true;
  } catch (e) {
    if (written && !get().drafts.new) changeDraft("new", written);
    report(e);
    api.listProjects().then((projects) => set({ projects }), report);
    return false;
  } finally {
    set({ opening: false });
  }
}

export const pickProject = () => switchProject(api.pickProject, { carry: isNew() });
export const openSample = () => switchProject(api.openSample);
export const openRecent = (id: number, carry = false) =>
  switchProject(() => api.openProject(id), carry ? { task: null, carry } : {});
/** Chats without a folder. */
export const openChats = (carry = false) =>
  switchProject(api.openChats, carry ? { task: null, carry } : {});

/** Something new is being written, not an answer in a conversation. */
const isNew = () => get().task === null && !!get().drafts.new?.request.trim();

/** Opens a conversation wherever it belongs. */
export async function openAnywhere(project: number, id: number) {
  // Clicked while a project is still opening: a moment later, not never.
  for (let i = 0; i < 200 && get().opening; i++) await new Promise((r) => setTimeout(r, 25));
  const { project: here, everywhere } = get();
  if (here?.id === project) return openTask(id);
  const chat = everywhere.find((e) => e.project === project)?.chat;
  await switchProject(() => (chat ? api.openChats() : api.openProject(project)), { task: id });
}

/** A new conversation without a folder, from wherever the user is. */
export async function newChat() {
  if (!get().project?.chats) await openChats();
  newTask();
}

/**
 * Puts the mood from the settings on a copy that is as the app wrote it. Never
 * where somebody turned something, not even back to how it was, unless they ask
 * for a fresh one.
 */
async function startMood({ id, path }: OpenedProject, fresh: boolean) {
  const { coder, gameMood } = get().settings;
  if (coder || gameMood === "normal" || (!fresh && moodDecided(path) === "own")) return;
  try {
    await api.setMood(id, null, gameMood);
    decideMood(path, "given");
  } catch {
    // It has no moods, like a page.
  }
}

/**
 * Shows a starter at once, play first, in the folder it has already or in one of
 * its own. `fresh` asks for a copy nobody changed.
 */
export async function openStarter(id: string, fresh = false) {
  const then: { task?: number | null } = { task: null };
  let changed = false;
  let given = false;
  const load = async () => {
    const opened = await api.openStarter(id, fresh);
    changed = opened.changed;
    // What was made one's own goes on where it was left.
    if (changed) delete then.task;
    else await startMood(opened, fresh);
    // Only the app changed it so far.
    given = changed && moodDecided(opened.path) === "given";
    return opened;
  };
  if (!(await switchProject(load, then))) return;
  set({ starter: id, live: true, front: "live", lent: false });
  const title = STARTERS.find((s) => s.id === id)?.title ?? "one";
  if (changed && !(given && !get().tasks.length))
    notify(`This is your ${title}, with your changes. New one: Starters, Start fresh.`);
  if (get().settings.mode === "task")
    changeSettings({ mode: innerWidth < NARROW ? "code" : "split" });
}

/** Asks for a name and makes an empty folder for it. */
export async function startProject() {
  const answer = await ask({
    title: "New project",
    body: "It gets a folder of its own in Documents, Straycode.",
    input: { label: "Name", value: "" },
    actions: [{ id: "make", label: "Make project", kind: "primary" }],
  });
  const name = answer?.value.trim();
  if (name) await switchProject(() => api.makeProject(name, null), { task: null, carry: isNew() });
}

/** The chat goes on in a project of its own, or in one the user has. */
export async function settleChat(
  chat: number,
  place: { name: string } | { project: number } | "pick",
) {
  if (place === "pick") {
    let to: OpenedProject | null = null;
    return switchProject(
      async () => {
        to = await api.pickProject();
        if (to) await api.settleChat(chat, to.id);
        return to;
      },
      { task: chat },
    );
  }
  return switchProject(
    async () => {
      if ("name" in place) return api.makeProject(place.name, chat);
      await api.settleChat(chat, place.project);
      return api.openProject(place.project);
    },
    { task: chat },
  );
}

async function loadOverview() {
  const project = get().project;
  if (!project || project.chats) return;
  try {
    const overview = await api.overview(project.id);
    if (get().project?.id === project.id) set({ overview });
  } catch {
    // The home screen simply shows less. Opening files reports real problems.
  }
}

/** Leaves the project for the chats without a folder. */
export const closeProject = () => openChats();

export async function forgetProject(id: number, name: string, stay = false) {
  const answer = await ask({
    title: `Remove ${name} from the list?`,
    body: "The folder and its files stay where they are. Tasks you saved for it are deleted.",
    actions: [{ id: "remove", label: "Remove", kind: "danger" }],
  });
  if (!answer) return;
  try {
    if (get().project?.id === id && !(await switchProject(api.openChats, { stay }))) return;
    await api.forgetProject(id);
    set({ projects: await api.listProjects() });
    void loadEverywhere();
  } catch (e) {
    report(e);
  }
}

// ---------- Tasks ----------

export const focusComposer = () =>
  // After React has drawn the box and any closing dialog has given focus back.
  setTimeout(() =>
    // Of two conversations side by side, the one in use.
    (
      document.querySelector<HTMLElement>("[data-in-use=true] [data-composer]") ??
      document.querySelector<HTMLElement>("[data-composer]")
    )?.focus(),
  );

export function newTask() {
  const change = () => {
    set({ task: null, view: "agent", review: null });
    showTask();
  };
  const then = () => {
    rememberWorkspace();
    focusComposer();
  };
  if (get().task !== null) return void glide(change).then(then);
  change();
  then();
}

export function openTask(id: number) {
  if (ownWindow) return void api.showInMain(null, id).catch(report);
  set({ task: id, view: "agent", review: null });
  showTask();
  rememberWorkspace();
}

export function changeDraft(key: string, patch: Partial<Draft>) {
  set((s) => ({
    drafts: { ...s.drafts, [key]: { ...(s.drafts[key] ?? emptyDraft), ...patch } },
  }));
  rememberWorkspace();
}

export function dropDraft(key: string) {
  set((s) => {
    const drafts = { ...s.drafts };
    delete drafts[key];
    return { drafts };
  });
  rememberWorkspace();
}

export function cycleTask(step: 1 | -1) {
  const { tasks, task } = get();
  if (!tasks.length) return;
  const at = tasks.findIndex((t) => t.id === task);
  const next = at < 0 ? (step > 0 ? 0 : tasks.length - 1) : at + step;
  const target = tasks[next];
  if (target) openTask(target.id);
  else newTask();
}

/** Changes a saved task at once, without opening the editor for its text. */
export async function updateTask(id: number, patch: Partial<Pick<Task, "files" | "model">>) {
  const project = get().project;
  const task = get().tasks.find((t) => t.id === id);
  if (!project || !task) return;
  try {
    const saved = await api.saveTask(project.id, id, { ...task, ...patch });
    if (get().project?.id !== project.id) return;
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? saved : t)) }));
  } catch (e) {
    report(e);
  }
}

/** Adds a file to the task on screen, saved or not, or to the given one. */
export function attachFile(path: string, key?: string) {
  const { task, drafts, tasks } = get();
  const to = key ?? (task !== null ? `reply-${task}` : "new");
  set({ palette: null, view: "agent" });
  showTask();
  // A message names the file; only a new task keeps a list of attached ones.
  if (to.startsWith("reply-")) {
    const text = drafts[to]?.request ?? "";
    changeDraft(to, { request: `${text}${text && !/\s$/.test(text) ? " " : ""}${path} ` });
    focusComposer();
    return;
  }
  const saved = to !== "new" && !drafts[to] ? tasks.find((t) => t.id === Number(to)) : undefined;
  if (saved) {
    if (!saved.files.includes(path)) void updateTask(saved.id, { files: [...saved.files, path] });
    return;
  }
  const files = drafts[to]?.files ?? [];
  if (!files.includes(path)) changeDraft(to, { files: [...files, path] });
  focusComposer();
}

/** The model a draft will be saved with. */
export function draftModel(draft: Draft | undefined, models: Models, last: string | null) {
  if (draft?.model !== undefined) return draft.model;
  if (findModel(models, last)) return last;
  // Nobody has to know models to begin.
  return last === null && findModel(models, AUTO)?.usable ? AUTO : null;
}

/** The name the user gave it, or else its first line. */
export const taskName = (t: Pick<Task, "title" | "request">) =>
  t.title ?? t.request.split("\n")[0] ?? "";

async function labelTask(task: Task, title: string, pinned: boolean, at = get().project?.id) {
  if (at === undefined) return;
  try {
    await api.labelTask(at, task.id, title, pinned);
    void loadEverywhere();
    if (get().project?.id !== at) return;
    const tasks = await api.listTasks(at);
    if (get().project?.id === at) set({ tasks });
  } catch (e) {
    report(e);
  }
}

export const pinTask = (task: Task, at?: number) =>
  labelTask(task, task.title ?? "", !task.pinned, at);

export async function renameTask(task: Task, at?: number) {
  const answer = await ask({
    title: "Rename chat",
    input: { label: "Name", value: taskName(task) },
    actions: [{ id: "rename", label: "Rename", kind: "primary" }],
  });
  if (answer) await labelTask(task, answer.value, task.pinned, at);
}

export async function pickModel(key: string, model: string) {
  const { services, tasks } = get();
  const id = Number(key);
  const before = key === "new" ? undefined : tasks.find((t) => t.id === id);
  // What was said so far stayed on this PC. It must not leave by a slip of the mouse.
  if (before?.state && before.model && leavesPc(model, services)) {
    // "auto" stayed here as long as only models on this PC answered.
    const used = answeredBy(get().histories[id]);
    const stayed = used.length
      ? !used.some((m) => leavesPc(m, services))
      : !leavesPc(before.model, services);
    if (stayed) {
      const place = placeOf(model, services);
      const answer = await ask({
        title: `Send this task to ${place}?`,
        body: `So far it stayed on this PC. With the next message, the whole conversation goes to ${place}: your messages, the files the agent read and the output of commands.`,
        actions: [{ id: "send", label: `Use ${modelName(model)}`, kind: "primary" }],
      });
      if (!answer) return;
    }
  }
  changeSettings({ model });
  if (key === "new" || get().drafts[key]) changeDraft(key, { model });
  else await updateTask(id, { model });
  if (get().running.includes(id)) {
    notify(`${shortName(model, services)} takes over with your next message.`, "info");
  }
}

/** Returns the id of the saved task. */
export async function saveDraft(key: string): Promise<number | undefined> {
  const { project, drafts, ollama, services, settings, today } = get();
  const draft = drafts[key];
  if (!project || !draft?.request.trim()) return;
  try {
    const id = key === "new" ? null : Number(key);
    const saved = await api.saveTask(project.id, id, {
      request: draft.request,
      files: draft.files,
      line: 0,
      model: settings.coder
        ? draftModel(draft, { ollama, services }, settings.defaultModel ?? settings.model)
        : // Nobody is asked: the best free one, unless one was chosen for good.
          (easyModel({ ollama, services }, today, settings) ??
          easyModel({ ollama, services }, [], settings)),
    });
    if (get().project?.id !== project.id) return;
    await glide(() => {
      set((s) => ({
        tasks: [saved, ...s.tasks.filter((t) => t.id !== saved.id)],
        task: saved.id,
      }));
      dropDraft(key);
    });
    return saved.id;
  } catch (e) {
    report(e);
  }
}

export async function deleteTask(task: Task, at = get().project?.id) {
  const { id } = task;
  if (at === undefined) return;
  const answer = await ask({
    title: "Delete this chat?",
    body: task.copy
      ? "This task works in its own copy of the project. What it changed there and did not bring into the project is deleted for good, together with its text."
      : "Its text, everything the agent did for it and the copies for undo are removed for good. Files in your projects stay as they are.",
    actions: [{ id: "delete", label: "Delete chat", kind: "danger" }],
  });
  if (!answer) return;
  try {
    await api.deleteTask(at, id);
    void loadEverywhere();
    set((s) => ({
      tasks: s.tasks.filter((t) => t.id !== id),
      task: s.task === id ? null : s.task,
    }));
    dropDraft(String(id));
  } catch (e) {
    report(e);
  }
}

// ---------- Local models ----------

/** `quiet` is for checks nobody asked for, so nothing on screen flickers. */
export async function checkOllama(quiet = false) {
  if (get().checkingOllama) return;
  if (!quiet) set({ checkingOllama: true });
  try {
    set({ ollama: await api.ollamaStatus() });
  } catch (e) {
    set({ ollama: { state: "unexpected", detail: toAppError(e).message } });
  } finally {
    set({ checkingOllama: false });
  }
}

/** Notices Ollama starting or closing while the app is open. */
export function watchOllama(every = 4000) {
  let asking = false;
  const timer = setInterval(async () => {
    const { ollama, checkingOllama, running, boot } = get();
    // A run notices trouble by itself, and nobody looks at a hidden window.
    if (asking || document.hidden || checkingOllama || running.length || boot !== "ready") return;
    asking = true;
    try {
      const alive = await api.ollamaAlive();
      if (alive !== (ollama?.state === "running") && ollama?.state !== "unexpected") {
        await checkOllama(true);
      }
    } catch {
      // The next look is only seconds away.
    } finally {
      asking = false;
    }
  }, every);
  return () => clearInterval(timer);
}

export const getOllama = () => api.openOllamaDownload().catch(report);

export async function loadToday() {
  // An old number is better than a notice nobody asked for.
  await api.usageToday().then(
    (today) => set({ today }),
    () => {},
  );
}

export async function loadServices() {
  try {
    set({ services: await api.services() });
  } catch (e) {
    report(e);
  }
}

export const openServices = () => set({ view: "settings", settingsPage: "services" });

export const openModels = () => set({ view: "settings", settingsPage: "models" });

// ---------- Explorer ----------

export async function loadFolder(path: string) {
  const project = get().project;
  if (!project || project.chats) return;
  try {
    const folder = await api.listFolder(project.id, path);
    if (get().project?.id !== project.id) return;
    set((s) => ({ folders: { ...s.folders, [path]: folder } }));
  } catch (e) {
    if (get().project?.id !== project.id) return;
    // A remembered folder can disappear between sessions; that is not an error.
    set((s) => {
      const folders = { ...s.folders };
      const expanded = { ...s.expanded };
      delete folders[path];
      delete expanded[path];
      return { folders, expanded };
    });
    if (!path || toAppError(e).code !== "not_found") report(e);
  }
}

export async function toggleFolder(path: string, open = !get().expanded[path]) {
  if (open) await loadFolder(path);
  set((s) => {
    const expanded = { ...s.expanded };
    if (open && s.folders[path]) expanded[path] = true;
    else delete expanded[path];
    return { expanded };
  });
  rememberWorkspace();
}

export function collapseAll() {
  set({ expanded: {} });
  rememberWorkspace();
}

/** Opens the folders above a file so that it can be seen in the tree. */
async function reveal(path: string) {
  const parts = path.split("/");
  for (let i = 0; i < parts.length; i++) {
    const folder = parts.slice(0, i).join("/");
    const child = joinPath(folder, parts[i] ?? "");
    // Another program may have added it since this folder was listed.
    if (!get().folders[folder]?.entries.some((e) => e.path === child)) await loadFolder(folder);
    if (folder && !get().expanded[folder]) await toggleFolder(folder, true);
  }
}

/** Picks up changes made by other programs. */
export async function refresh() {
  const project = get().project;
  if (!project || project.chats) return;
  void loadOverview();
  await Promise.all(["", ...Object.keys(get().expanded)].map((p) => loadFolder(p)));
  for (const tab of get().tabs) {
    if (tab.status !== "ready" || tab.dirty || tab.saving) continue;
    try {
      const file = await api.readFile(project.id, tab.path);
      const now = findTab(tab.path);
      if (get().project?.id !== project.id) return;
      if (now && !now.dirty && !now.saving && now.version !== file.version) {
        applyFile(tab.path, file);
      }
    } catch {
      // Keep the text that is open. Saving will explain what is wrong.
    }
  }
}

async function askName(title: string, label: string, action: string, value = "") {
  const answer = await ask({
    title,
    input: { label, value, selectStem: true },
    actions: [{ id: "ok", label: action, kind: "primary" }],
  });
  return answer?.value.trim() || null;
}

export async function createEntry(kind: "file" | "folder", parent: string) {
  const project = get().project;
  if (!project) return;
  const where = parent ? `in ${parent}` : `in ${project.name}`;
  const name = await askName(`New ${kind} ${where}`, "Name", `Create ${kind}`);
  if (!name) return;
  const path = joinPath(parent, name);
  try {
    await (kind === "file" ? api.createFile : api.createFolder)(project.id, path);
    if (parent) await toggleFolder(parent, true);
    else await loadFolder("");
    set({ selected: path });
    if (kind === "file") await openFile(path);
  } catch (e) {
    report(e);
  }
}

export async function renameEntry(path: string) {
  const project = get().project;
  if (!project) return;
  const old = baseName(path);
  const name = await askName(`Rename ${old}`, "New name", "Rename", old);
  if (!name || name === old) return;
  if (get().tabs.some((t) => t.saving && isWithin(t.path, path))) {
    return notify("This file is still being saved. Try again in a moment.", "error");
  }
  try {
    const to = await api.rename(project.id, path, name);
    buffers.move(path, to);
    set((s) => ({
      tabs: s.tabs.map((t) => ({ ...t, path: movePath(t.path, path, to) })),
      active: s.active && movePath(s.active, path, to),
      selected: to,
      expanded: Object.fromEntries(
        Object.keys(s.expanded).map((p) => [movePath(p, path, to), true as const]),
      ),
    }));
    rememberWorkspace();
    // Tasks point at files by path, so they follow the rename.
    for (const t of get().tasks) {
      const files = t.files.map((f) => movePath(f, path, to));
      if (files.some((f, i) => f !== t.files[i])) await updateTask(t.id, { files });
    }
    await refresh();
  } catch (e) {
    report(e);
  }
}

export async function deleteEntry(path: string, kind: "folder" | "file" | "link") {
  const project = get().project;
  if (!project) return;
  const unsaved = get().tabs.some((t) => t.dirty && isWithin(t.path, path));
  const answer = await ask({
    title: `Delete ${baseName(path)}?`,
    body:
      (kind === "folder"
        ? "The folder and everything in it will move to the Recycle Bin."
        : "It will move to the Recycle Bin, where you can restore it.") +
      (unsaved ? " Your unsaved changes to it will be lost." : ""),
    actions: [{ id: "delete", label: "Move to Recycle Bin", kind: "danger" }],
  });
  if (!answer) return;
  try {
    await api.remove(project.id, path);
    dropTabs(get().tabs.filter((t) => isWithin(t.path, path)));
    set((s) => ({
      selected: null,
      expanded: Object.fromEntries(Object.entries(s.expanded).filter(([p]) => !isWithin(p, path))),
    }));
    await loadFolder(parentOf(path));
    notify(`${baseName(path)} is in the Recycle Bin.`);
  } catch (e) {
    report(e);
    await loadFolder(parentOf(path));
  }
}

// ---------- Tabs and files ----------

function applyFile(path: string, file: TextFile) {
  const saved = Text.of(file.text.split("\n"));
  buffers.load(path, saved);
  patchTab(path, {
    status: "ready",
    error: undefined,
    dirty: false,
    eol: file.eol,
    bom: file.bom,
    version: file.version,
    saved,
    revision: (findTab(path)?.revision ?? 0) + 1,
  });
}

export async function loadTab(path: string) {
  const project = get().project;
  if (!project) return;
  patchTab(path, { status: "loading", error: undefined });
  try {
    const file = await api.readFile(project.id, path);
    if (get().project?.id !== project.id || !findTab(path)) return;
    applyFile(path, file);
    const kept = recovered.get(path);
    recovered.delete(path);
    if (kept && kept.text !== file.text) {
      buffers.load(path, Text.of(kept.text.split("\n")));
      // With the old version, saving notices if the file changed meanwhile.
      patchTab(path, { dirty: true, version: kept.version });
      notify(`Brought back your unsaved text in ${baseName(path)}`);
    }
  } catch (e) {
    if (get().project?.id === project.id) {
      patchTab(path, { status: "error", error: toAppError(e).message });
    }
  }
}

export async function openFile(path: string) {
  if (ownWindow) return void api.showInMain(path, null).catch(report);
  if (!findTab(path)) set((s) => ({ tabs: [...s.tabs, newTab(path)] }));
  set({ active: path, selected: path, view: "agent", palette: null, front: "file", lent: false });
  rememberWorkspace();
  if (get().settings.mode === "task") changeSettings({ mode: "split" });
  void reveal(path);
  const status = findTab(path)?.status;
  if (status === "unloaded" || status === "error") await loadTab(path);
}

/** Called by the editor after each change. */
let keeping: ReturnType<typeof setTimeout> | undefined;
let autoSaving: ReturnType<typeof setTimeout> | undefined;

export function bufferChanged(path: string, doc: Text) {
  const tab = findTab(path);
  if (!tab?.saved) return;
  const dirty = !doc.eq(tab.saved);
  if (dirty !== tab.dirty) patchTab(path, { dirty });
  givenUp.delete(path);
  clearTimeout(keeping);
  keeping = setTimeout(() => void flushWorkspace().catch(report), 1500);
  clearTimeout(autoSaving);
  if (dirty && get().settings.autoSave === "delay") {
    autoSaving = setTimeout(() => void saveTab(path), 1000);
  }
}

/** Saves everything when the window loses the keyboard, if the user wants that. */
export function leaveWindow() {
  if (get().settings.autoSave !== "leave" || get().dialog) return;
  for (const tab of get().tabs) if (tab.dirty) void saveTab(tab.path);
}

function dropTabs(gone: Tab[]) {
  const paths = new Set(gone.map((t) => t.path));
  set((s) => {
    const at = s.tabs.findIndex((t) => t.path === s.active);
    const tabs = s.tabs.filter((t) => !paths.has(t.path));
    let active = s.active;
    if (active && paths.has(active)) {
      const next =
        s.tabs.slice(at).find((t) => !paths.has(t.path)) ??
        s.tabs.slice(0, at).findLast((t) => !paths.has(t.path));
      active = next?.path ?? null;
    }
    return { tabs, active, cursor: active ? s.cursor : null };
  });
  for (const p of paths) buffers.drop(p);
  rememberWorkspace();
  const { active } = get();
  if (active && findTab(active)?.status === "unloaded") void loadTab(active);
}

export async function closeTab(path: string) {
  const tab = findTab(path);
  if (tab && (await settleUnsaved([tab]))) dropTabs([findTab(path) ?? tab]);
}

export function cycleTab(step: 1 | -1) {
  const { tabs, active } = get();
  if (!tabs.length) return;
  const at = tabs.findIndex((t) => t.path === active);
  void openFile(tabs[(at + step + tabs.length) % tabs.length]!.path);
}

/** Returns true when it is safe to continue: everything is saved or given up. */
export async function settleUnsaved(tabs: Tab[]): Promise<boolean> {
  const unsaved = tabs.filter((t) => t.dirty);
  if (!unsaved.length) return true;
  const one = unsaved.length === 1;
  const answer = await ask({
    title: one ? `Save changes to ${baseName(unsaved[0]!.path)}?` : "Save your changes?",
    body: one
      ? "If you don't save, your latest edits will be lost."
      : `These files have unsaved edits: ${unsaved.map((t) => baseName(t.path)).join(", ")}.`,
    actions: [
      { id: "discard", label: "Don't save", kind: "danger" },
      { id: "save", label: one ? "Save" : "Save all", kind: "primary" },
    ],
  });
  if (!answer) return false;
  if (answer.action === "discard") {
    await giveUp(unsaved);
    return true;
  }
  for (const t of unsaved) if (!(await saveTab(t.path))) return false;
  return true;
}

async function chooseEol(path: string): Promise<Eol | null> {
  const answer = await ask({
    title: "Choose one line ending style",
    body: `${baseName(path)} mixes Windows (CRLF) and Unix (LF) line endings. Saving will use one style for the whole file.`,
    actions: [
      { id: "crlf", label: "Windows (CRLF)" },
      { id: "lf", label: "Unix (LF)", kind: "primary" },
    ],
  });
  return (answer?.action as Eol | undefined) ?? null;
}

/** Saves one file. Returns true only when everything typed so far is on disk. */
export async function saveTab(path: string): Promise<boolean> {
  const project = get().project;
  let tab = findTab(path);
  if (!project || !tab || tab.status !== "ready" || tab.saving) return false;
  if (!tab.dirty) return true;
  let eol = tab.eol;
  if (eol === "mixed") {
    const chosen = await chooseEol(path);
    if (!chosen) return false;
    eol = chosen;
  }
  tab = findTab(path);
  const doc = buffers.doc(path);
  if (!tab || !doc) return false;
  const { bom, version } = tab;
  const write = (base_version: string | null) =>
    api.writeFile(project.id, path, { text: doc.toString(), eol, bom, base_version });

  patchTab(path, { saving: true });
  try {
    let next: string;
    try {
      next = await write(version);
    } catch (e) {
      const recovered = await recoverSave(project.id, path, toAppError(e), () => write(null));
      if (recovered === null) return false;
      next = recovered;
    }
    const now = buffers.doc(path);
    patchTab(path, { version: next, eol, saved: doc, dirty: !!now && !now.eq(doc) });
    void loadOverview();
    return !!now && now.eq(doc);
  } catch (e) {
    report(e);
    return false;
  } finally {
    patchTab(path, { saving: false });
  }
}

/** Offers a way forward for the two save failures a user can decide about. */
async function recoverSave(
  projectId: number,
  path: string,
  error: AppError,
  overwrite: () => Promise<string>,
): Promise<string | null> {
  const name = baseName(path);
  if (error.code === "conflict") {
    const answer = await ask({
      title: `${name} changed on disk`,
      body: "Another program changed this file after you opened it. Nothing has been saved yet.",
      actions: [
        { id: "reload", label: "Discard mine and reload", kind: "danger" },
        { id: "overwrite", label: "Replace it with mine", kind: "danger" },
      ],
    });
    if (answer?.action === "overwrite") return overwrite();
    if (answer?.action === "reload") applyFile(path, await api.readFile(projectId, path));
    return null;
  }
  if (error.code === "not_found") {
    const answer = await ask({
      title: `${name} is no longer in the project`,
      body: "It was moved or deleted outside the app. Your text is still open here.",
      actions: [{ id: "create", label: "Create it again", kind: "primary" }],
    });
    if (!answer) return null;
    await api.createFile(projectId, path);
    const version = await overwrite();
    await loadFolder(parentOf(path));
    return version;
  }
  throw error;
}

/** Run before the window closes. */
export async function prepareToClose(): Promise<boolean> {
  if (!(await settleUnsaved(get().tabs))) return false;
  await flushWorkspace().catch(() => {});
  return true;
}
