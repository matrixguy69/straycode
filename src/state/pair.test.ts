import { beforeEach, expect, test } from "vitest";
import type { Task } from "../lib/api";
import { closeSlot, focusSlot, openBeside } from "./pair";
import { get, set, useApp } from "./store";

const task = (id: number) => ({ id, title: "", request: `t${id}`, state: null }) as unknown as Task;

beforeEach(() => {
  useApp.setState(useApp.getInitialState(), true);
  set({
    project: { id: 1, name: "p", path: "C:/p", workspace: null, chats: false },
    tasks: [task(1), task(2), task(3)],
    task: 1,
  });
});

test("a second one opens beside the first and is the one in use", () => {
  openBeside(1);
  expect(get().pair).toBeNull();
  openBeside(2);
  expect(get()).toMatchObject({ pair: [1, 2], task: 2 });
  focusSlot(1);
  expect(get()).toMatchObject({ pair: [1, 2], task: 1 });
  openBeside(3, "left");
  expect(get()).toMatchObject({ pair: [3, 1], task: 3 });
});

test("another task takes the place in use, and one that is there already is only chosen", () => {
  openBeside(2);
  set({ task: 3 });
  expect(get().pair).toEqual([1, 3]);
  set({ task: 1 });
  expect(get().pair).toEqual([1, 3]);
  set({ task: null });
  expect(get().pair).toEqual([null, 3]);
  // The new one was saved: it stays where it was written.
  set({ task: 2 });
  expect(get().pair).toEqual([2, 3]);
});

test("closing one, deleting one and another project end it", () => {
  openBeside(2);
  closeSlot(2);
  expect(get()).toMatchObject({ pair: null, task: 1 });
  openBeside(2);
  set((s) => ({ tasks: s.tasks.filter((t) => t.id !== 1) }));
  expect(get()).toMatchObject({ pair: null, task: 2 });
  openBeside(3);
  set({
    project: { id: 2, name: "q", path: "C:/q", workspace: null, chats: false },
    tasks: [task(3)],
    task: 3,
  });
  expect(get().pair).toBeNull();
});

test("the changes on screen belong to the conversation in use", () => {
  openBeside(2);
  set({ review: 2 });
  focusSlot(1);
  expect(get().review).toBe(1);
});
