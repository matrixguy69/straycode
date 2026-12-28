import { Minimize } from "lucide-react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../ui";

/** Whether the page has the keyboard, so that arrow keys go to the game. */
export function useKeyboard(frame: RefObject<HTMLIFrameElement | null>) {
  const [has, setHas] = useState(false);
  const last = useRef(false);
  useEffect(() => {
    // The browser moves the focus first and tells about it afterwards.
    const look = () =>
      setTimeout(() => {
        const now = !!frame.current && document.activeElement === frame.current;
        // A page that is loaded again loses it for a moment, and nobody else takes it.
        if (now || document.activeElement !== document.body) last.current = now;
        setHas(now && document.hasFocus());
      });
    const events = ["blur", "focus"] as const;
    for (const e of events) addEventListener(e, look);
    document.addEventListener("focusin", look);
    document.addEventListener("focusout", look);
    return () => {
      for (const e of events) removeEventListener(e, look);
      document.removeEventListener("focusin", look);
      document.removeEventListener("focusout", look);
    };
  }, [frame]);
  return { has, last };
}

/**
 * The page fills the screen. The browser's own way is taken, because then
 * Escape leaves also while the game has the keyboard. Where there is none, it
 * fills the window.
 */
export function useFull(place: RefObject<HTMLElement | null>) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  const leave = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    setFull(false);
  }, []);
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // It would also stop the cat.
      e.preventDefault();
      e.stopPropagation();
      leave();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [full, leave]);
  const enter = useCallback(() => {
    setFull(true);
    place.current?.requestFullscreen?.().catch(() => {});
  }, [place]);
  return { full, enter, leave };
}

/** Above the page while it fills the screen: what it is, and the way back. */
export const FullBar = ({ name, leave }: { name: string; leave: () => void }) => (
  <div className="flex h-10 shrink-0 items-center gap-3 px-3">
    <span className="min-w-0 truncate font-semibold">{name}</span>
    <span className="flex-1" />
    <Button kind="quiet" data-keys="Esc" data-tip="Back" onClick={leave}>
      <Minimize size={16} strokeWidth={1.75} />
      Leave full screen
    </Button>
  </div>
);
