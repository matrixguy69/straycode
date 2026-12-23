import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useSteady } from "./steady";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const start = (words: string) =>
  renderHook(({ words, settle, hold }) => useSteady(words, settle, hold), {
    initialProps: { words } as { words: string; settle?: number; hold?: number },
  });

test("new words appear only after they stayed a moment", () => {
  const { result, rerender } = start("Asking");
  expect(result.current).toBe("Asking");
  wait(1000);
  rerender({ words: "Thinking" });
  wait(240);
  expect(result.current).toBe("Asking");
  wait(20);
  expect(result.current).toBe("Thinking");
});

test("what only flashes by is never shown", () => {
  const { result, rerender } = start("Asking");
  wait(1000);
  rerender({ words: "Thinking" });
  wait(100);
  rerender({ words: "Writing" });
  wait(200);
  expect(result.current).toBe("Asking");
  rerender({ words: "Asking" });
  wait(1000);
  expect(result.current).toBe("Asking");
});

test("words stay long enough to be read", () => {
  const { result, rerender } = start("Asking");
  rerender({ words: "Thinking" });
  wait(490);
  expect(result.current).toBe("Asking");
  wait(20);
  expect(result.current).toBe("Thinking");
  rerender({ words: "Writing" });
  wait(480);
  expect(result.current).toBe("Thinking");
  wait(20);
  expect(result.current).toBe("Writing");
});

test("what waits for the user shows at once, and what follows is steady again", () => {
  const { result, rerender } = start("Thinking");
  rerender({ words: "Needs your OK", settle: 0, hold: 0 });
  expect(result.current).toBe("Needs your OK");
  rerender({ words: "Working" });
  expect(result.current).toBe("Needs your OK");
  wait(510);
  expect(result.current).toBe("Working");
});
