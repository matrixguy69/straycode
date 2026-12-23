import { act, cleanup, renderHook } from "@testing-library/react";
import type { DragEvent } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { takes, useDropping } from "./dropping";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const box = document.createElement("form");
const inside = box.appendChild(document.createElement("textarea"));
const drag = (type: string, more: object = {}) =>
  ({
    dataTransfer: { items: [{ kind: "file", type }], files: [{ type }], dropEffect: "" },
    currentTarget: box,
    relatedTarget: null,
    preventDefault: vi.fn(),
    ...more,
  }) as unknown as DragEvent;

test("only pictures the app can keep are taken, and text is none of its business", () => {
  expect(takes([{ kind: "file", type: "image/png" }])).toBe(true);
  expect(takes([{ kind: "file", type: "image/svg+xml" }])).toBe(false);
  expect(takes([{ kind: "file", type: "" }])).toBe(false);
  expect(takes([{ kind: "string", type: "text/plain" }])).toBeNull();
});

test("the sheet goes when the drag leaves the box, but not when it moves inside it", () => {
  const { result } = renderHook(() => useDropping(() => {}));
  act(() => result.current.props.onDragOver(drag("image/png")));
  expect(result.current.over).toBe(true);
  act(() => result.current.props.onDragLeave(drag("image/png", { relatedTarget: inside })));
  expect(result.current.over).toBe(true);
  act(() => result.current.props.onDragLeave(drag("image/png")));
  expect(result.current.over).toBeNull();
});

test("it never gets stuck, also when nobody says that the drag is over", () => {
  const { result } = renderHook(() => useDropping(() => {}));
  act(() => result.current.props.onDragOver(drag("text/html")));
  expect(result.current.over).toBe(false);
  act(() => vi.advanceTimersByTime(800));
  expect(result.current.over).toBeNull();
});

test("a drop hands over the pictures, and no other file opens in the window", () => {
  const drop = vi.fn();
  const { result } = renderHook(() => useDropping(drop));
  act(() => result.current.props.onDrop(drag("image/gif")));
  expect(drop).toHaveBeenCalledOnce();
  const page = drag("text/html");
  act(() => result.current.props.onDrop(page));
  expect(drop).toHaveBeenCalledOnce();
  expect(page.preventDefault).toHaveBeenCalled();
});
