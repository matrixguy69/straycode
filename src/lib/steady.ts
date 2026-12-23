import { useEffect, useRef, useState } from "react";

/**
 * Words that change often, without flicker: new ones appear only after they
 * stayed for `settle` ms, and those shown stay for at least `hold` ms. With
 * both at 0 they show at once, for what waits for the user and for the end.
 */
export function useSteady(words: string, settle = 250, hold = 500): string {
  const [shown, setShown] = useState(words);
  const [mounted] = useState(() => Date.now());
  const since = useRef(mounted);
  const atOnce = settle <= 0 && hold <= 0;
  useEffect(() => {
    if (words === shown) return;
    const show = () => {
      since.current = Date.now();
      setShown(words);
    };
    if (atOnce) return show();
    const timer = setTimeout(show, Math.max(settle, since.current + hold - Date.now()));
    return () => clearTimeout(timer);
  }, [words, shown, settle, hold, atOnce]);
  return atOnce ? words : shown;
}
