import { changeSettings, NARROW } from "./actions";
import { get, hasFolder, set, useApp } from "./store";

/** What the side panel can show besides files. */
export type Panel = "live" | "info" | "files" | "changes" | "map" | "terminal" | "background";
export type Front = Panel | "file";

/** What is really in front: a tab that is gone gives way to the next one. */
export function frontOf(s: {
  front: Front;
  review: number | null;
  live: boolean;
  info: boolean;
  map: boolean;
  terminal: boolean;
  background: boolean;
  active: string | null;
}): Front {
  const gone =
    (s.front === "changes" && s.review === null) ||
    (s.front === "live" && !s.live) ||
    (s.front === "info" && !s.info) ||
    (s.front === "map" && !s.map) ||
    (s.front === "terminal" && !s.terminal) ||
    (s.front === "background" && !s.background);
  if (!gone) return s.front;
  return s.active ? "file" : s.info ? "info" : "file";
}

/** Opens a tab in the side panel, and the panel with it if it was closed. */
export function openPanel(front: Panel, task: number | null = get().task) {
  const { mode } = get().settings;
  if ((front === "changes" && task === null) || !hasFolder(get())) return;
  set({
    view: "agent",
    front,
    ...(front === "changes" ? { review: task } : {}),
    ...(front === "live" ? { live: true } : {}),
    ...(front === "info" ? { info: true } : {}),
    ...(front === "map" ? { map: true } : {}),
    ...(front === "terminal" ? { terminal: true } : {}),
    ...(front === "background" ? { background: true } : {}),
    // It was only opened for this, so it goes away with it.
    ...(mode === "task" ? { lent: true } : {}),
  });
  if (mode === "task") changeSettings({ mode: innerWidth < NARROW ? "code" : "split" });
}

/** The button: the panel as it was left. */
export function openSide() {
  const s = get();
  if (frontOf(s) === "file" && !s.active) set({ front: "info", info: true });
  changeSettings({ mode: innerWidth < NARROW ? "code" : "split" });
  set({ lent: false, view: "agent" });
}

/** The agent made a page: shown by itself, if the panel is open for nothing special. */
export function showResult(paths: string[]) {
  const s = get();
  if (s.settings.mode !== "split" || s.view !== "agent" || frontOf(s) !== "info") return;
  if (
    paths.some((p) => /\.(html?|css|m?js|svg)$/i.test(p)) &&
    paths.some((p) => /\.html?$/i.test(p))
  )
    openPanel("live");
}

/** Puts the panel away again if it was only opened for one thing. */
function giveBack() {
  if (!get().lent) return;
  set({ lent: false });
  changeSettings({ mode: "task" });
}

export function closePanel(front: Panel) {
  if (front === "changes") set({ review: null });
  if (front === "live") set({ live: false });
  if (front === "info") set({ info: false });
  if (front === "map") set({ map: false });
  if (front === "terminal") set({ terminal: false });
  if (front === "background") set({ background: false });
  const { review, map, terminal, background } = get();
  if (front === "info" || (review === null && !map && !terminal && !background)) giveBack();
}

/** For a shortcut: opens it, or closes it when it is already in front. */
export function togglePanel(front: Panel) {
  const s = get();
  const shown = s.view === "agent" && s.settings.mode !== "task" && frontOf(s) === front;
  if (!shown) openPanel(front);
  // Closing the terminal would end what runs in it, so the shortcut only puts it away.
  // This PC is always there, so its shortcut puts the panel away as well.
  else if (front === "terminal" || front === "info" || front === "files") {
    set({ lent: false });
    changeSettings({ mode: "task" });
  } else closePanel(front);
}

// These tabs belong to a project.
useApp.subscribe((s, before) => {
  if (s.project?.id === before.project?.id) return;
  if (s.terminal || s.background || Object.keys(s.previews).length) {
    set({ terminal: false, background: false, previews: {} });
  }
});
