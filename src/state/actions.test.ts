import { EditorState, Text } from "@codemirror/state";
import { beforeEach, expect, test, vi } from "vitest";
import { AppError, api, type Task, type TextFile } from "../lib/api";
import {
  attachFile,
  bufferChanged,
  changeDraft,
  closeTab,
  deleteEntry,
  deleteTask,
  openAnywhere,
  openFile,
  refresh,
  renameEntry,
  saveDraft,
  saveTab,
  settleUnsaved,
  switchProject,
} from "./actions";
import { buffers } from "./buffers";
import { findTab, get, set, useApp } from "./store";

const file = (text: string, extra: Partial<TextFile> = {}): TextFile => ({
  text,
  eol: "lf",
  bom: false,
  version: `v:${text}`,
  ...extra,
});

function type(path: string, text: string) {
  const doc = Text.of(text.split("\n"));
  buffers.update(path, EditorState.create({ doc }));
  bufferChanged(path, doc);
}

/** Waits for the question, checks its title and picks an answer. */
async function answer(title: RegExp, action: string | null, value = "") {
  await vi.waitFor(() => expect(get().dialog?.title).toMatch(title));
  get().dialog!.resolve(action === null ? null : { action, value });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  useApp.setState(useApp.getInitialState(), true);
  buffers.clear();
  set({
    boot: "ready",
    project: { id: 1, name: "p", path: "C:/p", workspace: null, chats: false },
  });
  vi.spyOn(api, "listFolder").mockResolvedValue({ entries: [], truncated: false });
  vi.spyOn(api, "listProjects").mockResolvedValue([]);
  vi.spyOn(api, "saveWorkspace").mockResolvedValue();
  vi.spyOn(api, "saveSettings").mockResolvedValue();
  vi.spyOn(api, "overview").mockRejectedValue(new Error("not needed"));
  vi.spyOn(api, "readFile").mockResolvedValue(file("one"));
  await openFile("a.txt");
});

test("a file is dirty only while it differs from disk", () => {
  type("a.txt", "two");
  expect(findTab("a.txt")!.dirty).toBe(true);
  type("a.txt", "one");
  expect(findTab("a.txt")!.dirty).toBe(false);
});

test("saving sends the version the edit was based on", async () => {
  const write = vi.spyOn(api, "writeFile").mockResolvedValue("v2");
  type("a.txt", "two");
  expect(await saveTab("a.txt")).toBe(true);
  expect(write).toHaveBeenCalledWith(1, "a.txt", {
    text: "two",
    eol: "lf",
    bom: false,
    base_version: "v:one",
  });
  expect(findTab("a.txt")).toMatchObject({ dirty: false, version: "v2", saving: false });
});

test("text typed during a save stays unsaved", async () => {
  vi.spyOn(api, "writeFile").mockImplementation(async () => {
    type("a.txt", "three");
    return "v2";
  });
  type("a.txt", "two");
  expect(await saveTab("a.txt")).toBe(false);
  expect(findTab("a.txt")).toMatchObject({ dirty: true, version: "v2" });
  expect(buffers.doc("a.txt")!.toString()).toBe("three");
});

test("a conflict never overwrites without a choice", async () => {
  const write = vi
    .spyOn(api, "writeFile")
    .mockRejectedValueOnce(new AppError("conflict", "changed"));
  type("a.txt", "mine");
  const saving = saveTab("a.txt");
  await answer(/changed on disk/, null);
  expect(await saving).toBe(false);
  expect(write).toHaveBeenCalledTimes(1);
  expect(buffers.doc("a.txt")!.toString()).toBe("mine");
  expect(findTab("a.txt")).toMatchObject({ dirty: true, saving: false });
});

test("a conflict can be resolved either way", async () => {
  const write = vi
    .spyOn(api, "writeFile")
    .mockRejectedValueOnce(new AppError("conflict", "changed"))
    .mockResolvedValueOnce("v3")
    .mockRejectedValueOnce(new AppError("conflict", "changed"));
  type("a.txt", "mine");
  let saving = saveTab("a.txt");
  await answer(/changed on disk/, "overwrite");
  expect(await saving).toBe(true);
  expect(write.mock.lastCall![2].base_version).toBeNull();

  vi.mocked(api.readFile).mockResolvedValue(file("theirs"));
  type("a.txt", "mine again");
  saving = saveTab("a.txt");
  await answer(/changed on disk/, "reload");
  await saving;
  expect(buffers.doc("a.txt")!.toString()).toBe("theirs");
  expect(findTab("a.txt")!.dirty).toBe(false);
});

test("mixed line endings are never changed silently", async () => {
  vi.mocked(api.readFile).mockResolvedValue(file("x", { eol: "mixed" }));
  const write = vi.spyOn(api, "writeFile").mockResolvedValue("v2");
  await openFile("m.txt");
  type("m.txt", "y");
  let saving = saveTab("m.txt");
  await answer(/line ending/, null);
  expect(await saving).toBe(false);
  expect(write).not.toHaveBeenCalled();
  saving = saveTab("m.txt");
  await answer(/line ending/, "crlf");
  expect(await saving).toBe(true);
  expect(write.mock.lastCall![2].eol).toBe("crlf");
});

test("cancelling or a failed save keeps the tab and the project", async () => {
  vi.spyOn(api, "writeFile").mockRejectedValue(new AppError("io", "disk full"));
  type("a.txt", "two");
  const closing = closeTab("a.txt");
  await answer(/Save changes/, "save");
  await closing;
  expect(findTab("a.txt")).toBeDefined();
  expect(get().notices.at(-1)!.text).toBe("disk full");

  const load = vi.fn();
  const switching = switchProject(load);
  await answer(/Save changes/, null);
  await switching;
  expect(load).not.toHaveBeenCalled();
});

test("backing out of the folder picker keeps unsaved text", async () => {
  type("a.txt", "two");
  const switching = switchProject(async () => null);
  await answer(/Save changes/, "discard");
  await switching;
  expect(buffers.doc("a.txt")!.toString()).toBe("two");
  expect(findTab("a.txt")!.dirty).toBe(true);
});

test("refresh updates clean files and leaves edited ones alone", async () => {
  vi.mocked(api.readFile).mockResolvedValue(file("outside"));
  await refresh();
  expect(buffers.doc("a.txt")!.toString()).toBe("outside");
  type("a.txt", "mine");
  vi.mocked(api.readFile).mockResolvedValue(file("outside 2"));
  await refresh();
  expect(buffers.doc("a.txt")!.toString()).toBe("mine");
});

test("renaming a folder keeps the edits of files inside it", async () => {
  await openFile("src/b.txt");
  type("src/b.txt", "edited");
  vi.spyOn(api, "rename").mockResolvedValue("lib");
  const renaming = renameEntry("src");
  await answer(/Rename src/, "ok", "lib");
  await renaming;
  expect(get().active).toBe("lib/b.txt");
  expect(findTab("lib/b.txt")!.dirty).toBe(true);
  expect(buffers.doc("lib/b.txt")!.toString()).toBe("edited");
});

test("deleting asks first, warns about edits and closes the tab", async () => {
  const remove = vi.spyOn(api, "remove").mockResolvedValue();
  type("a.txt", "two");
  let deleting = deleteEntry("a.txt", "file");
  await vi.waitFor(() => expect(get().dialog?.body).toMatch(/unsaved changes/));
  get().dialog!.resolve(null);
  await deleting;
  expect(remove).not.toHaveBeenCalled();
  deleting = deleteEntry("a.txt", "file");
  await answer(/Delete a.txt/, "delete");
  await deleting;
  expect(get().tabs).toHaveLength(0);
});

test("nothing is asked when nothing is unsaved", async () => {
  expect(await settleUnsaved(get().tabs)).toBe(true);
  expect(get().dialog).toBeNull();
});

const task = (id: number, request: string): Task => ({
  id,
  request,
  files: [],
  line: 2,
  model: null,
  created: 1,
  updated: 1,
  state: null,
  changed: [],
  title: null,
  pinned: false,
  copy: false,
});

test("a saved task replaces its draft and opens", async () => {
  const save = vi.spyOn(api, "saveTask").mockResolvedValue(task(5, "fix it"));
  changeDraft("new", { request: "fix it" });
  attachFile("src/a.ts");
  attachFile("src/a.ts");
  await saveDraft("new");
  expect(save).toHaveBeenCalledWith(1, null, {
    request: "fix it",
    files: ["src/a.ts"],
    line: 0,
    model: null,
  });
  expect(get()).toMatchObject({ task: 5, drafts: {} });
});

test("a failed save keeps the draft", async () => {
  vi.spyOn(api, "saveTask").mockRejectedValue(new AppError("storage", "no space"));
  changeDraft("new", { request: "long text" });
  await saveDraft("new");
  expect(get().drafts.new?.request).toBe("long text");
  expect(get().notices.at(-1)!.text).toBe("no space");
});

test("deleting a task needs a yes", async () => {
  const remove = vi.spyOn(api, "deleteTask").mockResolvedValue();
  set({ tasks: [task(5, "old")], task: 5 });
  let deleting = deleteTask({ id: 5 } as Task);
  await answer(/Delete this chat/, null);
  await deleting;
  expect(remove).not.toHaveBeenCalled();
  deleting = deleteTask({ id: 5 } as Task);
  await answer(/Delete this chat/, "delete");
  await deleting;
  expect(get()).toMatchObject({ tasks: [], task: null });
});

test("drafts survive closing and opening the project", async () => {
  vi.spyOn(api, "listTasks").mockResolvedValue([task(5, "old")]);
  changeDraft("new", { request: "half written" });
  await switchProject(async () => null);
  const json = vi.mocked(api.saveWorkspace).mock.lastCall![1];
  await switchProject(async () => ({
    id: 1,
    name: "p",
    path: "C:/p",
    workspace: json,
    chats: false,
  }));
  expect(get().drafts.new?.request).toBe("half written");
});

test("unsaved text comes back after a crash, but not after Don't save", async () => {
  vi.useFakeTimers();
  try {
    type("a.txt", "not saved");
    await vi.advanceTimersByTimeAsync(2000);
  } finally {
    vi.useRealTimers();
  }
  const kept = () => vi.mocked(api.saveWorkspace).mock.lastCall![1];
  const crashed = kept();
  expect(JSON.parse(crashed).unsaved["a.txt"]).toEqual({ text: "not saved", version: "v:one" });

  // The same project after a restart. The file has changed on disk meanwhile.
  vi.spyOn(api, "listTasks").mockResolvedValue([]);
  vi.spyOn(api, "stopPrograms").mockResolvedValue();
  vi.spyOn(api, "readFile").mockResolvedValue(file("theirs"));
  useApp.setState(useApp.getInitialState(), true);
  await switchProject(async () => ({
    id: 1,
    name: "p",
    path: "C:/p",
    workspace: crashed,
    chats: false,
  }));
  expect(buffers.doc("a.txt")!.toString()).toBe("not saved");
  // The old version makes sure that saving notices the change on disk.
  expect(findTab("a.txt")).toMatchObject({ dirty: true, version: "v:one" });

  const leaving = settleUnsaved(get().tabs);
  await answer(/Save changes/, "discard");
  expect(await leaving).toBe(true);
  expect(JSON.parse(kept()).unsaved).toEqual({});
});

const chatPlace = { id: 9, name: "Chats", path: "", workspace: null, chats: true };

test("what is written comes along to another place, its files do not", async () => {
  vi.spyOn(api, "listTasks").mockResolvedValue([]);
  vi.spyOn(api, "allTasks").mockResolvedValue([]);
  vi.spyOn(api, "stopPrograms").mockResolvedValue();
  changeDraft("new", { request: "a snake game", files: ["a.txt"] });
  await switchProject(async () => chatPlace, { task: null, carry: true });
  expect(get().project?.chats).toBe(true);
  expect(get().drafts.new).toMatchObject({ request: "a snake game", files: [] });
  // It does not wait in its old place as well.
  const saved = vi.mocked(api.saveWorkspace).mock.calls.find((c) => c[0] === 1)?.[1] ?? "{}";
  expect(JSON.parse(saved).drafts.new).toBeUndefined();
  // Nobody chose a folder after all: nothing is lost.
  await switchProject(async () => null, { carry: true });
  expect(get().drafts.new?.request).toBe("a snake game");
});

test("work goes on while the user is somewhere else", async () => {
  vi.spyOn(api, "listTasks").mockResolvedValue([]);
  vi.spyOn(api, "allTasks").mockResolvedValue([]);
  const stop = vi.spyOn(api, "stopPrograms").mockResolvedValue();
  const history = { runs: [], steps: [], undoable: [], undone: [], live: null };
  set({ tasks: [task(5, "at work"), task(6, "quiet")], running: [5] });
  set({ histories: { 5: history, 6: history } });
  await switchProject(async () => chatPlace);
  expect(get().running).toEqual([5]);
  expect(Object.keys(get().histories)).toEqual(["5"]);
  expect(stop).not.toHaveBeenCalled();
});

test("a chat clicked while its project still opens is not forgotten", async () => {
  vi.spyOn(api, "listTasks").mockResolvedValue([task(5, "old"), task(6, "other")]);
  vi.spyOn(api, "allTasks").mockResolvedValue([]);
  vi.spyOn(api, "stopPrograms").mockResolvedValue();
  const place = { id: 2, name: "q", path: "C:/q", workspace: null, chats: false };
  const opening = switchProject(async () => {
    await new Promise((r) => setTimeout(r, 60));
    return place;
  });
  await vi.waitFor(() => expect(get().opening).toBe(true));
  await openAnywhere(2, 6);
  await opening;
  expect(get()).toMatchObject({ project: { id: 2 }, task: 6 });
});
