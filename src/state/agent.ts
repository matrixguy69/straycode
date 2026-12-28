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
import { quietFiles } from "../lib/playSteps";
import { pointText } from "../lib/point";
import { easyModel, limitOf } from "../lib/thinking";
import { short } from "../lib/time";
import {
  ask,
  changeDraft,
  changeSettings,
  checkOllama,
  dropDraft,
  focusComposer,
  loadEverywhere,
  loadServices,
  loadToday,
  newTask,
  notify,
  openFile,
  openTask,
  pickModel,
  refresh,
  saveDraft,
  saveTab,
  taskName,
  updateTask,
} from "./actions";
import { AUTO, answeredBy, autoPlaces, findModel, leavesPc, placeOf } from "./models";
import { showResult } from "./panel";
import { agentOptions, parseSettings } from "./settings";
import { type Draft, emptyDraft, get, MOST_RUNS, set } from "./store";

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
      if (task === get().task && (last?.state === "done" || last?.state === "stuck")) {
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
      void showLimit(task);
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
  const { services, tasks, settings } = get();
  const model = tasks.find((t) => t.id === task)?.model;
  if (!model) return false;
  const away = autoPlaces({ ollama: null, services }).length > 0;
  const { coder } = settings;
  const answer = await ask({
    title: coder ? "This model may not fit into memory" : "This PC is short of memory",
    body: coder
      ? why
      : "Thinking on this PC needs more memory than is free right now. Starting anyway could freeze the PC. Closing other programs helps.",
    actions: [
      ...(away
        ? [
            {
              id: "auto",
              label: coder ? "Use Free Auto" : "Think online instead",
              kind: "primary" as const,
            },
          ]
        : []),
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

// ---------- Without "I can code": nobody chooses what the cat thinks with ----------

/** What waits until there is something to think with. */
let wish: (() => Promise<unknown>) | null = null;
/** The user wants to try a service again that said its free amount is used up. */
let insisting = false;

/** Asks for a way to think. What was wished for stays where it is. */
function askWayIn(then: () => Promise<unknown>) {
  wish = then;
  set({ wayIn: true });
}

/** What the cat would think with now, or null. */
export function thinksWith() {
  const { ollama, services, today, settings } = get();
  return easyModel({ ollama, services }, insisting ? [] : today, settings);
}

/** Right after the start it is not known yet what there is. */
async function lookAround() {
  if (!get().services) await loadServices();
  if (!get().ollama) await checkOllama(true);
  for (let i = 0; i < 40 && !get().ollama; i++) await new Promise((r) => setTimeout(r, 50));
}

/** Tasks that stayed on this PC and may go online now: the user said so. */
const mayLeave = new Set<number>();

/**
 * Asks before words that stayed on this PC go online. What counts is where the
 * task really was, not what it is set to: "auto" was on this PC as long as there
 * was nothing else. Returns the model to go on with, or null for no.
 */
async function askToLeave(id: number, next: string): Promise<string | null> {
  const { services, settings } = get();
  const task = get().tasks.find((t) => t.id === id);
  if (!leavesPc(next, services) || mayLeave.has(id)) return next;
  let local: string | undefined;
  if (task?.state && !get().histories[id]?.runs.length) await loadHistory(id);
  const used = answeredBy(get().histories[id]);
  // A wish that became a game has a run already, but nothing has answered in it:
  // there is nothing yet that stayed here. Without its history nobody knows, so ask.
  const stayed = !!task?.state && !(get().histories[id]?.runs.length && !used.length);
  if (stayed) {
    if (used.some((m) => leavesPc(m, services))) return next;
    const { ollama } = get();
    local = used.findLast((m) => findModel({ ollama, services }, m)?.usable);
  } else {
    // A new one: only when the user chose a model on this PC for everything.
    const wish = settings.defaultModel;
    if (settings.coder || !wish || leavesPc(wish, services)) return next;
  }
  const place = placeOf(next, services);
  const answer = await ask({
    title: `Go on with ${place}?`,
    body: stayed
      ? `So far everything here stayed on this PC. If you go on, what you wrote, what the cat answered and what you made here go to ${place}.`
      : `You chose to stay on this PC, and what you chose is not there right now. If you go on, what you write goes to ${place}.`,
    actions: [
      { id: "send", label: "Go on online", kind: "primary" },
      ...(local ? [{ id: "stay", label: "Stay on this PC" }] : []),
    ],
  });
  if (!answer) return null;
  if (answer.action === "stay" && local) return local;
  mayLeave.add(id);
  return next;
}

/** Gives a task something to think with. "none": there is nothing. "no": the user does not want it. */
async function letThink(id: number): Promise<"yes" | "no" | "none"> {
  await lookAround();
  const { ollama, services, today, tasks } = get();
  const task = tasks.find((t) => t.id === id);
  const now = task?.model ?? null;
  const day = insisting ? [] : today;
  // One that still works is never exchanged behind the user's back.
  const works =
    now && easyModel({ ollama, services }, day, { defaultModel: now, model: null }) === now;
  const next = works ? now : thinksWith();
  if (!next) return "none";
  // One that was picked by name was asked about then.
  if (next === now && now !== AUTO) return "yes";
  const model = await askToLeave(id, next);
  if (!model) return "no";
  if (model !== now) await updateTask(id, { model });
  return "yes";
}

// ---------- A free amount or a plan is used up ----------

/** After a run: reads how things stand, and shows the ways on if an amount was used up. */
export async function showLimit(task: number) {
  await loadToday();
  const s = get();
  const limit = limitOf(s.histories[task]?.runs.at(-1), s.today);
  // Never over something else, and not about a task that is not on screen.
  const free = !s.dialog && !s.palette && !s.wayIn && !s.limit && s.connecting === null;
  if (limit && free && !ownWindow && s.task === task && s.view === "agent")
    set({ limit: { task, ...limit } });
}

/** Goes on where it stopped, also at a service that said a moment ago it is used up. */
export async function tryAgain(task: number) {
  insisting = true;
  try {
    return await startRun(task);
  } finally {
    insisting = false;
  }
}

/** Goes on with whatever is free and ready. */
export async function goOnFree(task: number) {
  await pickModel(String(task), AUTO);
  // Asked whether the conversation may leave this PC, they may have said no.
  return get().tasks.find((t) => t.id === task)?.model === AUTO && startRun(task);
}

const toTell = new Set<string>();
export const willTell = (service: string) => toTell.has(service);

/** Says so when the time has come that the service named. Only while the app is open. */
export function tellWhenBack(service: string, name: string, at: number) {
  if (toTell.has(service)) return;
  toTell.add(service);
  // Looked at again and again, because one long timer stands still while the PC sleeps.
  const timer = setInterval(() => {
    if (Date.now() < at) return;
    clearInterval(timer);
    toTell.delete(service);
    const tell = () => notify(`${name} said its free amount is back by now. You can go on.`);
    if (document.hasFocus()) return tell();
    // A notice goes by itself, so it waits until somebody is there to read it.
    addEventListener("focus", tell, { once: true });
    getCurrentWindow()
      .requestUserAttention(UserAttentionType.Informational)
      .catch(() => {});
  }, 10_000);
}

/** Sends what waited, once. `again`: also where the free amount was used up a moment ago. */
export async function sendWish(again = false) {
  const { task, view, wayIn } = get();
  if (!wayIn) return;
  // Opened by a screen without anything of its own: what is in the box there.
  const then =
    wish ?? (view === "agent" ? () => sendDraft(task === null ? "new" : `reply-${task}`) : null);
  wish = null;
  set({ wayIn: false });
  insisting = again;
  try {
    await then?.();
  } finally {
    insisting = false;
  }
}

/** Not now. The text stays in its box. */
export function leaveWish() {
  wish = null;
  set({ wayIn: false });
}

/** Sends what is written in a box: something new, or the next message of a task. */
export async function sendDraft(key: string): Promise<boolean> {
  const draft = get().drafts[key] ?? emptyDraft;
  const pictures = draft.pictures ?? [];
  const points = draft.points ?? [];
  const text = draft.request.trim();
  if (!text) return false;
  const whole = [text, ...points.map(pointText)].join(points.length ? "\n\n" : "");
  const { coder } = get().settings;
  if (key === "new") {
    if (!coder) {
      // Before anything is saved, so that it is still in the box afterwards.
      await lookAround();
      if (!thinksWith()) {
        askWayIn(() => sendDraft(key));
        return false;
      }
      if (get().running.length >= MOST_RUNS) return tooMany();
    }
    if (points.length) changeDraft(key, { request: whole, points: [] });
    const id = await saveDraft(key);
    return id !== undefined && startRun(id, null, undefined, pictures);
  }
  const task = Number(key.replace("reply-", ""));
  const active = isActive(get().histories[task]?.runs.at(-1));
  if (active && pictures.length) {
    notify(
      coder
        ? "Pictures can be sent once the agent has stopped working. They stay in the box."
        : "Pictures can be sent once the cat is done. They stay in the box.",
      "info",
    );
    return false;
  }
  const ok = active
    ? await sayToRun(task, whole)
    : await startRun(task, whole, undefined, pictures);
  if (ok) dropDraft(key);
  return ok;
}

function tooMany() {
  notify(
    get().settings.coder
      ? `${MOST_RUNS} tasks are running already. Wait until one is done, or stop one.`
      : `The cat is busy with ${MOST_RUNS} things already. Wait until one is done, or stop one.`,
    "error",
  );
  return false;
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
  if (running.length >= MOST_RUNS) return tooMany();
  if (!settings.coder) {
    const can = await letThink(task);
    if (can === "none") {
      const inBox = message !== null && !!get().drafts[`reply-${task}`]?.request.trim();
      askWayIn(() =>
        inBox ? sendDraft(`reply-${task}`) : startRun(task, message, mode, pictures, rewind),
      );
    }
    if (can !== "yes" || get().project?.id !== project.id) return false;
  } else if (get().tasks.find((t) => t.id === task)?.model === AUTO) {
    const model = await askToLeave(task, AUTO);
    if (!model || get().project?.id !== project.id) return false;
    if (model !== AUTO) await updateTask(task, { model });
  }
  if (!(await settleEditor())) return false;
  nowRunning(task);
  try {
    const model = get().tasks.find((t) => t.id === task)?.model;
    const options = {
      ...agentOptions(settings),
      // Changes are made without a question, and commands always ask: what was
      // chosen for people who code waits until "I can code" is on again.
      ...(settings.coder ? {} : { mode: "edits" as const }),
      any_memory: !!model && insisted.has(model),
    };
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
/** Ends the command the agent waits for; the agent goes on. */
export const endCommand = (id: number, task: number) => tell(api.endCommand(id, task));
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

/** Says so in a notice, unless the button itself shows it (`what` is null). */
export async function copyText(text: string, what: string | null = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    if (what) notify(what);
    return true;
  } catch {
    notify("Windows did not let the app copy that.", "error");
    return false;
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

function tellMoved(moved: { files: string[]; skipped: string[] }, what: string, task: number) {
  // A beginner never hears of the files the app laid itself.
  if (!get().settings.coder) {
    const steps = get().histories[task]?.steps ?? [];
    moved = { files: moved.files, skipped: quietFiles(moved.skipped, steps) };
  }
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
    tellMoved(await api.undoTask(project.id, task, path ?? null), "Undid the changes", task);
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
    tellMoved({ files: [], skipped }, "", task);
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
    tellMoved(moved, again ? "Put the changes back" : "Undid the changes", task);
  } catch (e) {
    notify(toAppError(e).message, "error");
  }
  await Promise.all([loadHistory(task), reloadTasks(), refresh()]);
}
