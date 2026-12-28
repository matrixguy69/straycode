import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { isWriting } from "../../lib/guard";
import type { Thing } from "../../lib/playSteps";
import { alone } from "../../lib/story";

/**
 * Whether the game stands alone. It does while somebody plays, and no longer
 * when the game is over or they click beside it. A game that says nothing of
 * itself counts as played when somebody went into it by hand, also when the
 * app had given it the keyboard: its page says at the first click or key.
 */
export function useAlone({ frame, has, thing, told, address, pointing }: AloneProps) {
  /** The app gave the keyboard, so it says nothing about whoever sits there. */
  const given = useRef(false);
  const [is, setIs] = useState({ inside: false, byHand: false });
  useEffect(() => {
    if (has) return setIs({ inside: true, byHand: !given.current });
    // The window lost the keyboard, not the game: nothing moves behind their back.
    if (frame.current && document.activeElement === frame.current) return;
    given.current = false;
    setIs({ inside: false, byHand: false });
  }, [has, frame]);
  useEffect(() => {
    if (!address || pointing) return;
    const from = new URL(address).origin;
    const hear = (e: MessageEvent) => {
      const page = frame.current?.contentWindow;
      if (!page || e.source !== page || e.origin !== from) return;
      if ((e.data as { straycode?: unknown } | null)?.straycode !== "touched") return;
      given.current = false;
      setIs({ inside: true, byHand: true });
    };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, [address, pointing, frame]);
  return {
    alone: alone({ thing, told, ...is }),
    /** Puts the keyboard into the game. `plays`: because somebody pressed Play. */
    give: useCallback(
      (plays = false) => {
        // It would take it from whoever writes.
        if (isWriting()) return;
        given.current = !plays;
        frame.current?.focus();
        if (plays) setIs((was) => (was.inside ? { inside: true, byHand: true } : was));
      },
      [frame],
    ),
    /** Takes it out again. */
    leave: useCallback(() => {
      frame.current?.blur();
      given.current = false;
      setIs({ inside: false, byHand: false });
    }, [frame]),
  };
}
interface AloneProps {
  frame: RefObject<HTMLIFrameElement | null>;
  /** The keyboard is in the game, and the window has it. */
  has: boolean;
  thing: Thing;
  told: "playing" | "over" | null;
  /** Of the page, null where nobody listens. */
  address: string | null;
  /** A click then points at something and is no playing. */
  pointing: boolean;
}
