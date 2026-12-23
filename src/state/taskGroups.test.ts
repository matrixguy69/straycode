import { expect, test } from "vitest";
import type { Task } from "../lib/api";
import { groupTasks, isUnread, unfinished } from "./taskGroups";

const now = new Date(2026, 11, 21, 15, 0).getTime();
const hour = 3600_000;
const task = (id: number, more: Partial<Task>): Task =>
  ({
    id,
    request: `Task ${id}`,
    title: null,
    files: [],
    line: 0,
    model: null,
    created: 0,
    updated: now,
    state: null,
    pinned: false,
    copy: false,
    ...more,
  }) as Task;

test("pinned first, then by day; waiting tasks stay where they are", () => {
  const all = [
    task(1, { updated: now - hour }),
    task(2, { state: "waiting", updated: now - 30 * 24 * hour }),
    task(3, { pinned: true, updated: now - 40 * 24 * hour }),
    task(4, { updated: now - 20 * hour }),
    task(5, { updated: now - 3 * 24 * hour }),
    task(6, { updated: now - 20 * 24 * hour }),
  ];
  const groups = groupTasks(all, (t) => t.request, "", now);
  expect(groups.map((g) => `${g.title}: ${g.tasks.map((t) => t.id).join(",")}`)).toEqual([
    "Pinned: 3",
    "Today: 1",
    "Yesterday: 4",
    "This week: 5",
    "Older: 2,6",
  ]);
  expect(groupTasks(all, (t) => t.request, "task 4", now)).toEqual([
    { title: "Yesterday", tasks: [all[3]] },
  ]);
});

test("unread only when a run ended after the user last looked", () => {
  const done = task(1, { state: "done", updated: 200 });
  expect(isUnread(done, { 1: 100 }, null)).toBe(true);
  expect(isUnread(done, { 1: 200 }, null)).toBe(false);
  expect(isUnread(done, {}, null)).toBe(false);
  expect(isUnread(done, { 1: 100 }, 1)).toBe(false);
  expect(isUnread(task(2, { state: "working", updated: 200 }), { 2: 100 }, null)).toBe(false);
});

test("the first screen shows what still needs the user, questions first", () => {
  const all = [
    task(1, { state: "done", updated: now }),
    task(2, { state: "stopped", updated: now - 1000 }),
    task(3, { state: "waiting", updated: now - 5000 }),
    task(4, { state: "failed", updated: now - 30 * 24 * 3600_000 }),
  ];
  expect(unfinished(all, { 1: now }, now).map((t) => t.id)).toEqual([3, 2]);
  // A result nobody has looked at yet counts too.
  expect(unfinished(all, { 1: now - 9000 }, now).map((t) => t.id)).toEqual([3, 1, 2]);
});
