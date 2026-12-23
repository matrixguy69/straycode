import type { Task } from "../lib/api";

export interface TaskGroup {
  title: string;
  tasks: Task[];
}

const DAY = 24 * 60 * 60 * 1000;

/** Midnight at the start of the day of `at`, in local time. */
const dayStart = (at: number) => {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * The task list as the sidebar shows it: pinned tasks, then the rest by day.
 * A task that waits for the user is marked in its row, not moved. Empty groups are left out. `query` keeps
 * only tasks whose name holds it.
 */
export function groupTasks(
  tasks: Task[],
  name: (t: Task) => string,
  query = "",
  now = Date.now(),
): TaskGroup[] {
  const words = query.trim().toLowerCase();
  const shown = words ? tasks.filter((t) => name(t).toLowerCase().includes(words)) : tasks;
  const today = dayStart(now);
  const groups: TaskGroup[] = [
    { title: "Pinned", tasks: [] },
    { title: "Today", tasks: [] },
    { title: "Yesterday", tasks: [] },
    { title: "This week", tasks: [] },
    { title: "Older", tasks: [] },
  ];
  const [pinned, day, yesterday, week, older] = groups as [
    TaskGroup,
    TaskGroup,
    TaskGroup,
    TaskGroup,
    TaskGroup,
  ];
  for (const t of shown) {
    if (t.pinned) pinned.tasks.push(t);
    else if (t.updated >= today) day.tasks.push(t);
    else if (t.updated >= today - DAY) yesterday.tasks.push(t);
    else if (t.updated >= today - 6 * DAY) week.tasks.push(t);
    else older.tasks.push(t);
  }
  return groups.filter((g) => g.tasks.length > 0);
}

/** States that mean a run has ended and there is something new to look at. */
const finished = new Set(["done", "failed", "stuck", "stopped", "interrupted"]);

/** Finished since the user last looked at it. */
export const isUnread = (t: Task, seen: Record<number, number>, current: number | null) =>
  t.id !== current &&
  t.state !== null &&
  finished.has(t.state) &&
  t.updated > (seen[t.id] ?? Infinity);

const waits = new Set(["waiting", "failed", "stuck", "interrupted", "stopped"]);

/** The few tasks that need the user: questions first, then trouble and new results. */
export function unfinished(
  tasks: Task[],
  seen: Record<number, number>,
  now = Date.now(),
  most = 3,
): Task[] {
  // What nobody came back to for a week is not waiting any more.
  const fresh = (t: Task) => now - t.updated < 7 * DAY;
  const rank = (t: Task) => (t.state === "waiting" ? 0 : t.state === "working" ? 1 : 2);
  return tasks
    .filter(
      (t) =>
        fresh(t) &&
        (t.state === null ||
          t.state === "working" ||
          waits.has(t.state) ||
          isUnread(t, seen, null)),
    )
    .sort((a, b) => rank(a) - rank(b) || b.updated - a.updated)
    .slice(0, most);
}
