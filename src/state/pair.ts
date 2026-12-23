import { changeSettings, focusComposer } from "./actions";
import { get, type State, set, useApp } from "./store";

/** What a place beside another shows: a task, or null for a new one. */
export type Slot = number | null;

/** The kind of data a dragged task carries. */
export const TASK_DRAG = "application/x-straycode-task";

/** Two conversations at once need this much room, in pixels. */
export const PAIR_WIDTH = 720;

/** Makes one of the two the one that keys, the panel and the cat belong to. */
export function focusSlot(id: Slot) {
  const { task, pair, review } = get();
  if (task === id || !pair?.includes(id)) return;
  // The changes in the side panel are those of the conversation in use.
  set({ task: id, ...(review === null ? {} : { review: id }) });
}

/** Shows a task beside the one on screen; `side` is where it goes. */
export function openBeside(id: Slot, side: "left" | "right" = "right") {
  const { task, pair } = get();
  if (pair?.includes(id)) return focusSlot(id);
  // One place is kept: the one in use.
  if (!pair && id === task) return;
  set({ pair: side === "right" ? [task, id] : [id, task], task: id, review: null, view: "agent" });
  // The panel gives its room to the second conversation.
  if (get().settings.mode !== "task") changeSettings({ mode: "task" });
  if (id === null) focusComposer();
}

/** Closes one of the two. The other one stays, and is the one in use. */
export function closeSlot(id: Slot) {
  const { pair, review } = get();
  if (!pair?.includes(id)) return;
  const other = pair[0] === id ? pair[1] : pair[0];
  set({ pair: null, task: other, ...(review === id ? { review: null } : {}) });
}

/** Keeps the two places right, whoever changes the task on screen. */
export function settle(s: State, before: State): State["pair"] {
  const { pair } = s;
  if (!pair) return null;
  if (s.project?.id !== before.project?.id) return null;
  const gone = (id: Slot) => id !== null && !s.tasks.some((t) => t.id === id);
  if (pair.some(gone)) return null;
  if (pair.includes(s.task)) return pair;
  // Another task was opened: it takes the place that was in use.
  const at = pair.indexOf(before.task);
  return at === 1 ? [pair[0], s.task] : [s.task, pair[1]];
}

useApp.subscribe((s, before) => {
  const pair = settle(s, before);
  if (pair !== s.pair) set({ pair });
});
