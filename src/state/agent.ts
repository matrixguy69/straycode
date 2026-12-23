import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import {
  type AgentEvent,
  type AgentMode,
  type Answer,
  api,
  type Rewind,
  type Run,
  type Step,
  type TaskHistory,
  toAppError,
} from "../lib/api";
import { current } from "../lib/conversation";
import { ownWindow } from "../lib/ownWindow";
import { baseName } from "../lib/paths";
import { short } from "../lib/time";
import {
  ask,
  changeDraft,
  changeSettings,
  focusComposer,
  loadEverywhere,
  loadToday,
  newTask,
  notify,
  openFile,
  openTask,
  pickModel,
  refresh,
  saveTab,
  taskName,
} from "./actions";
import { AUTO, autoPlaces } from "./models";
import { showResult } from "./panel";
import { agentOptions, parseSettings } from "./settings";
import { type Draft, get, MOST_RUNS, set } from "./store";

const empty: TaskHistory = { runs: [], steps: [], undoable: [], undone: [], live: null };

/** Puts new items in place of old ones with the same id, or at the end. */
function merge<T extends { id: number }>(old: T[], next: T[]): T[] {
  const out = [...old];
  for (const item of next) {
    const at = out.findIndex((o) => o.id === item.id);
    if (at < 0) out.push(item);
    else out[at] = item;
  }
  return out;
}

export const isActive = (run: Run | undefined) =>
  run?.state === "working" || run?.state === "waiting";

function change(task: number, patch: (h: TaskHistory) => Partial<TaskHistory>) {
  set((s) => {
    const before = s.histories[task] ?? empty;
    return { histories: { ...s.histories, [task]: { ...before, ...patch(before) } } };
  });
}

const nowRunning = (task: number) =>
  set((s) => ({ running: s.running.includes(task) ? s.running : [...s.running, task] }));
const notRunning = (task: number) => set((s) => ({ running: s.running.filter((t) => t !== task) }));

export async function loadHistory(task: number) {
  const project = get().project;
  // One of another project is loaded when the user goes there.
  if (!project || !get().tasks.some((t) => t.id === task)) return;
  try {
    const loaded = await api.taskHistory(project.id, task);
    if (get().project?.id !== project.id) return;
    let going = false;
    change(task, (h) => {
      // What came in by event while this was read is newer: a run that is going
      // on, or one that started after the reading (a new task), must not be lost.
      const unknown = h.runs.some((r) => !loaded.runs.some((l) => l.id === r.id));
      going = isActive(loaded.runs.at(-1)) || unknown;
      return {
        ...loaded,
        runs: going ? merge(loaded.runs, h.runs) : loaded.runs,
        steps: going ? merge(loaded.steps, h.steps) : loaded.steps,
        live: going ? (h.live ?? loaded.live) : null,
      };
    });
    if (going && isActive(get().histories[task]?.runs.at(-1))) nowRunning(task);
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
}

export async function reloadTasks() {
  const project = get().project;
  if (!project) return;
  const tasks = await api.listTasks(project.id).catch(() => null);
  if (tasks && get().project?.id === project.id) set({ tasks });
}

let refreshing: ReturnType<typeof setTimeout> | undefined;
function filesChanged() {
  clearTimeout(refreshing);
  refreshing = setTimeout(() => void refresh(), 150);
}

function touchesFiles(step: Step) {
  const b = step.body;
  return b.kind === "tool" && b.state !== "waiting" && (b.files?.length || b.touched?.length);
}

function beep() {
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.value = 660;
  volume.gain.setValueAtTime(0.08, audio.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.35);
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + 0.35);
  tone.onended = () => void audio.close();
}

/** Lights up the taskbar button. The window itself never comes to the front. */
function tellUser(state: Run["state"]) {
  const { alertWaiting, alertDone, sound } = get().settings;
  if (ownWindow || state === "working" || state === "stopped" || document.hasFocus()) return;
  if (!(state === "waiting" ? alertWaiting : alertDone)) return;
  getCurrentWindow()
    .requestUserAttention(UserAttentionType.Informational)
    .catch(() => {});
  if (sound) beep();
}

export function onAgentEvent(event: AgentEvent) {
  const { task } = event;
  if (event.type === "live") {
    change(task, () => ({ live: event.live }));
  } else if (event.type === "step") {
    change(task, (h) => ({ steps: merge(h.steps, [event.step]) }));
    const b = event.step.body;
    // The agent has read what was said meanwhile.
    if (event.step.body.kind === "user") set((s) => ({ queued: { ...s.queued, [task]: [] } }));
    if (b.kind === "tool" && /_programs?$/.test(b.call.name)) void loadPrograms();
    if (touchesFiles(event.step)) {
      filesChanged();
      void reloadTasks();
    }
  } else {
    const { run } = event;
    const before = get().histories[task]?.runs.find((r) => r.id === run.id)?.state;
    if (before && before !== run.state) {
      tellUser(run.state);
      if (run.state === "done" && run.check.result === "passed")
        set({ party: { task, at: Date.now() } });
    }
    change(task, (h) => ({
      runs: merge(h.runs, [run]),
      live: isActive(run) ? h.live : null,
    }));
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === task ? { ...t, state: run.state } : t)),
      everywhere: s.everywhere.map((e) =>
        e.task.id === task ? { ...e, task: { ...e.task, state: run.state } } : e,
      ),
    }));
  }
}

/** Listens for as long as the window is open. */
export function listenToAgent() {
  const off = [
    listen<AgentEvent>("agent", (e) => onAgentEvent(e.payload)),
    listen<[number, string | null]>("agent-ended", (e) => {
      const [task, problem] = e.payload;
      // Said, but never read, because the run was stopped or failed: back into the box.
      const unread = get().queued[task] ?? [];
      const key = `reply-${task}`;
      const text = [...unread, get().drafts[key]?.request ?? ""].filter(Boolean).join("\n\n");
      if (unread.length) changeDraft(key, { request: text });
      notRunning(task);
      const h = get().histories[task];
      const last = h?.runs.at(-1);
      if (task === get().task && last?.state === "done") {
        const mine = h?.steps.filter((s) => s.run === last.id) ?? [];
        showResult(
          mine.flatMap(({ body: b }) =>
            b.kind === "tool" && b.state === "done" ? (b.files ?? []).map((f) => f.path) : [],
          ),
        );
      }
      set((s) => ({ queued: { ...s.queued, [task]: [] } }));
      if (problem) notify(problem, "error");
      void loadHistory(task);
      void reloadTasks();
      // Once at the end is enough: what it does meanwhile comes by event.
      void loadEverywhere();
      filesChanged();
      void loadToday();
    }),
    listen("usage", () => void loadToday()),
    ...(ownWindow
      ? [listen<string>("settings", (e) => set({ settings: parseSettings(e.payload) }))]
      : [
          listen<[string | null, number | null]>("show", (e) => {
            const [path, task] = e.payload;
            if (task !== null) openTask(task);
            if (path !== null) void openFile(path);
          }),
        ]),
  ];
  return () => {
    for (const o of off) void o.then((stop) => stop());
  };
}

/** The agent reads files from disk, so it must not miss what is only in the editor. */
async function settleEditor(): Promise<boolean> {
  const dirty = get().tabs.filter((t) => t.dirty);
  if (!dirty.length) return true;
  const names = dirty.map((t) => baseName(t.path)).join(", ");
  const answer = await ask({
    title: dirty.length === 1 ? `Save ${names} first?` : `Save ${dirty.length} files first?`,
    body: `The agent works with the files on disk. It can't see your unsaved changes in ${names}.`,
    actions: [
      { id: "save", label: "Save and start", kind: "primary" },
      { id: "start", label: "Start without saving" },
    ],
  });
  if (!answer) return false;
  if (answer.action === "start") return true;
  for (const tab of dirty) if (!(await saveTab(tab.path))) return false;
  return true;
}

/** Models the user starts although memory is short, until the app is closed. */
const insisted = new Set<string>();

/** The model could freeze this PC. True when the user found a way to go on. */
async function tightMemory(task: number, why: string): Promise<boolean> {
  const { services, tasks } = get();
  const model = tasks.find((t) => t.id === task)?.model;
  if (!model) return false;
  const away = autoPlaces({ ollama: null, services }).length > 0;
  const answer = await ask({
    title: "This model may not fit into memory",
    body: why,
    actions: [
      ...(away ? [{ id: "auto", label: "Use Free Auto", kind: "primary" as const }] : []),
      { id: "anyway", label: "Start anyway" },
    ],
  });
  if (answer?.action === "auto") {
    await pickModel(String(task), AUTO);
    return get().tasks.find((t) => t.id === task)?.model === AUTO;
  }
  if (answer?.action === "anyway") insisted.add(model);
  return answer?.action === "anyway";
}

/** Starts the agent, or lets it go on. Returns false when it did not start. */
export async function startRun(
  task: number,
  message: string | null = null,
  mode?: AgentMode,
  pictures: string[] = [],
  rewind: Rewind | null = null,
): Promise<boolean> {
  // Choosing how to carry out a plan also ends planning for what comes after.
  if (mode) changeSettings({ agentMode: mode });
  // Its answer is there, but the core is still tidying up: a moment, not a no.
  const over = get().histories[task]?.runs.at(-1);
  if (get().running.includes(task) && over && !isActive(over)) await ended(task);
  const { project, settings, running } = get();
  if (!project) return false;
  if (running.includes(task)) return false;
  if (running.length >= MOST_RUNS) {
    notify(`${MOST_RUNS} tasks are running already. Wait until one is done, or stop one.`, "error");
    return false;
  }
  if (!(await settleEditor())) return false;
  nowRunning(task);
  try {
    const model = get().tasks.find((t) => t.id === task)?.model;
    const options = { ...agentOptions(settings), any_memory: !!model && insisted.has(model) };
    const run = await api.runTask(project.id, task, options, message, pictures, rewind);
    onAgentEvent({ task, type: "run", run });
    // With others at work it may have been given a copy of the project.
    if (running.length) void reloadTasks();
    // Changed files went back, and the first message is also the task's name.
    if (rewind) void Promise.all([loadHistory(task), reloadTasks(), refresh()]);
    return true;
  } catch (e) {
    notRunning(task);
    const error = toAppError(e);
    if (error.code === "memory" && (await tightMemory(task, error.message))) {
      return startRun(task, message, undefined, pictures, rewind);
    }
    if (error.code !== "memory") notify(error.message, "error");
    return false;
  }
}

/** Copies the conversation before a step into a new task and opens it there. */
export async function forkTask(task: number, before: number, draft?: Partial<Draft>) {
  const project = get().project;
  if (!project) return;
  try {
    const made = await api.forkTask(project.id, task, before);
    await reloadTasks();
    if (get().project?.id !== project.id) return;
    if (draft) changeDraft(`reply-${made.id}`, draft);
    openTask(made.id);
    focusComposer();
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
}

/** Tries a message differently in a new task. Everything before it goes along. */
export async function forkMessage(task: number, step: Step) {
  if (step.body.kind !== "user") return;
  const { text, pictures } = step.body;
  const { histories, tasks, drafts } = get();
  const before = current((histories[task]?.steps ?? []).filter((s) => s.id < step.id));
  if (before.some((s) => s.body.kind === "user")) {
    return forkTask(task, step.id, { request: text, pictures });
  }
  // Nothing to take along: it is simply a new task that begins the same way.
  const old = tasks.find((t) => t.id === task);
  const begun = drafts.new;
  changeDraft("new", {
    request: [begun?.request.trim(), text].filter(Boolean).join("\n\n"),
    files: [...new Set([...(begun?.files ?? []), ...(old?.files ?? [])])],
    pictures: [...new Set([...(begun?.pictures ?? []), ...(pictures ?? [])])].slice(0, 5),
    model: old?.model,
  });
  newTask();
}

const tell = (work: Promise<unknown>) =>
  work.then(
    () => true,
    (e) => {
      notify(toAppError(e).message, "error");
      return false;
    },
  );

export const stopRun = (task: number) => tell(api.stopRun(task));
export const answerStep = (task: number, step: number, answer: Answer) =>
  tell(api.answerStep(task, step, answer));
/** Waits a moment for the run to be over. */
async function ended(task: number): Promise<boolean> {
  for (let i = 0; i < 60 && get().running.includes(task); i++) {
    await new Promise((r) => setTimeout(r, 50));
  }
  return !get().running.includes(task);
}

export async function sayToRun(task: number, text: string) {
  const queue = (change: (all: string[]) => string[]) =>
    set((s) => ({ queued: { ...s.queued, [task]: change(s.queued[task] ?? []) } }));
  // Before it is sent, because the agent may read it faster than the answer comes back.
  queue((all) => [...all, text]);
  try {
    await api.sayToRun(task, text);
  } catch (e) {
    queue((all) => all.filter((t) => t !== text));
    const error = toAppError(e);
    // It ended in this very moment, so the message starts the next run.
    if (error.code === "not_found" && (await ended(task))) return startRun(task, text);
    notify(error.message, "error");
    return false;
  }
  return true;
}

export async function copyText(text: string, what = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    notify(what);
  } catch {
    notify("Windows did not let the app copy that.", "error");
  }
}

/** The whole conversation as Markdown. */
export function conversationText(name: string, steps: Step[]): string {
  const out = [`# ${name}`];
  for (const { body } of current(steps)) {
    if (body.kind === "user") out.push(`## You\n\n${body.text}`);
    else if (body.kind === "say") out.push(body.text);
    else if (body.kind === "plan") {
      out.push(body.steps.map((s, i) => `- [${i < body.done ? "x" : " "}] ${s}`).join("\n"));
    } else if (body.kind === "tool") {
      out.push(`*${body.title}* (${body.state})`);
      for (const f of body.files ?? []) {
        const lines = f.diff.hunks.flat().map(([sign, , text]) => `${sign}${text}`);
        if (lines.length) out.push(`\`\`\`diff\n${lines.join("\n")}\n\`\`\``);
      }
    }
  }
  return `${out.join("\n\n")}\n`;
}

export async function copyConversation(task: number) {
  const { project, tasks } = get();
  const found = tasks.find((t) => t.id === task);
  if (!project || !found) return;
  try {
    const { steps } = await api.taskHistory(project.id, task);
    await copyText(
      steps.length ? conversationText(taskName(found), steps) : found.request,
      "Copied the conversation",
    );
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
}

/** Leaves out older results, so the model has room for new ones. */
export async function makeRoom(task: number) {
  const project = get().project;
  if (!project) return;
  try {
    const size = async () => {
      const { parts } = await api.modelView(project.id, task, agentOptions(get().settings));
      return Object.values(parts).reduce((n, part) => n + part, 0);
    };
    const before = await size();
    const made = await api.makeRoom(project.id, task);
    notify(
      made
        ? `Compacted from ${short(before)} to ${short(await size())} tokens`
        : "There is nothing old to compact",
    );
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
  await loadHistory(task);
}

export async function loadPrograms() {
  const project = get().project;
  if (!project || project.chats) return;
  const programs = await api.programs(project.id).catch(() => null);
  if (programs && get().project?.id === project.id) set({ programs });
}

function tellMoved(moved: { files: string[]; skipped: string[] }, what: string) {
  const n = moved.files.length;
  if (n) notify(`${what} in ${n === 1 ? baseName(moved.files[0] ?? "") : `${n} files`}`);
  if (moved.skipped.length) {
    notify(
      `${moved.skipped.map(baseName).join(", ")} changed after the agent's work, so it was left as it is.`,
      "error",
    );
  }
}

/** Shows a file of a task. What is only in its copy can't be opened from the project. */
export function openFrom(task: number, path: string) {
  if (!get().tasks.find((t) => t.id === task)?.copy) return void openFile(path);
  notify("This version is in the task's own copy. Bring it into the project to open it here.");
}

/** Brings what a task did in its copy into the project. */
export async function bringBack(task: number, seen: string[], mine: boolean): Promise<boolean> {
  const project = get().project;
  if (!project) return false;
  let ok = false;
  try {
    const n = await api.bringBack(project.id, task, seen, mine);
    notify(
      n ? `Brought ${n === 1 ? "1 file" : `${n} files`} into the project` : "Nothing to bring in",
    );
    ok = true;
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
  await Promise.all([loadHistory(task), reloadTasks(), refresh()]);
  return ok;
}

export async function discardCopy(task: number) {
  const project = get().project;
  if (!project) return;
  const answer = await ask({
    title: "Discard this copy?",
    body: "What the agent changed in this task's copy is deleted for good. Your project stays as it is.",
    actions: [{ id: "discard", label: "Discard copy", kind: "danger" }],
  });
  if (!answer) return;
  await tell(api.discardCopy(project.id, task));
  await Promise.all([loadHistory(task), reloadTasks()]);
}

/** Takes back what a whole task did, or only what it did to one file. */
export async function undoTask(task: number, path?: string) {
  const project = get().project;
  if (!project) return;
  try {
    tellMoved(await api.undoTask(project.id, task, path ?? null), "Undid the changes");
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
  await Promise.all([loadHistory(task), reloadTasks(), refresh()]);
}

/** The project as it was after one of the runs; 0 is before the first. */
export async function goToVersion(task: number, run: number) {
  const project = get().project;
  if (!project) return;
  try {
    // The preview shows it, so only what stayed as it was needs a word.
    const { skipped } = await api.goToVersion(project.id, task, run);
    tellMoved({ files: [], skipped }, "");
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
  await Promise.all([loadHistory(task), reloadTasks(), refresh()]);
}

/** Takes a run's changes back, or makes them again. */
export async function undoRun(task: number, run: number, again: boolean, path?: string) {
  const project = get().project;
  if (!project) return;
  try {
    const moved = await api.undoRun(project.id, run, path ?? null, again);
    tellMoved(moved, again ? "Put the changes back" : "Undid the changes");
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
  await Promise.all([loadHistory(task), reloadTasks(), refresh()]);
}
