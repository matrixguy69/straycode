import { Maximize, Minimize, Monitor, MousePointer2, Send, Smartphone } from "lucide-react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Button, IconButton } from "../ui";
import { Sign } from "./Canvas";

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

/** The row under the screen. */
export function Strip({
  name,
  hint,
  running,
  width,
  restart,
  point,
  pointing,
  phone,
  setPhone,
  full,
  send,
}: StripProps) {
  const wide = width >= 720;
  return (
    <div className="flex h-10 shrink-0 items-center gap-2">
      {running && (
        <button
          type="button"
          aria-label="Restart: load it again and play"
          data-tip="From the beginning"
          onClick={restart}
          className="cap-key flex h-8 shrink-0 items-center gap-2 rounded-md px-3 font-semibold"
        >
          <Sign name="again" />
          {width >= 420 && "Restart"}
        </button>
      )}
      {width >= 340 && (
        <div className="min-w-0 flex-1 pl-1">
          <h1 className="truncate font-semibold" data-tip={name}>
            {name}
          </h1>
          {hint && width >= 560 && <p className="truncate text-xs text-muted">{hint}</p>}
        </div>
      )}
      <span className={width >= 340 ? "" : "flex-1"} />
      {running && (
        <>
          {point &&
            (wide ? (
              <Button
                kind="quiet"
                aria-pressed={pointing}
                data-tip="Click a part of it, then say what should change"
                onClick={point}
                className="font-normal aria-pressed:bg-switch aria-pressed:text-white"
              >
                <MousePointer2 size={16} strokeWidth={1.75} />
                {pointing ? "Click a part of it" : "Point at something"}
              </Button>
            ) : (
              <IconButton
                label={pointing ? "Click a part of it" : "Point at something"}
                aria-pressed={pointing}
                onClick={point}
                className="aria-pressed:bg-switch aria-pressed:text-white"
              >
                <MousePointer2 size={16} strokeWidth={1.75} />
              </IconButton>
            ))}
          <IconButton
            label={phone ? "Show it as wide as here" : "Show it as on a phone"}
            aria-pressed={phone}
            onClick={() => setPhone(!phone)}
          >
            {phone ? (
              <Monitor size={16} strokeWidth={1.75} />
            ) : (
              <Smartphone size={16} strokeWidth={1.75} />
            )}
          </IconButton>
          <IconButton label="Full screen" onClick={full}>
            <Maximize size={16} strokeWidth={1.75} />
          </IconButton>
          {send &&
            (width >= 560 ? (
              <Button onClick={send}>
                <Send size={16} strokeWidth={1.75} />
                Send to a friend
              </Button>
            ) : (
              <IconButton label="Send to a friend" onClick={send}>
                <Send size={16} strokeWidth={1.75} />
              </IconButton>
            ))}
        </>
      )}
    </div>
  );
}
interface StripProps {
  name: string;
  hint: string | null;
  /** There is a page to do something with. */
  running: boolean;
  width: number;
  restart: () => void;
  /** Null where nothing can be pointed at. */
  point: (() => void) | null;
  pointing: boolean;
  phone: boolean;
  setPhone: (on: boolean) => void;
  full: () => void;
  send: (() => void) | null;
}
