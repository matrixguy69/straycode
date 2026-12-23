import { useEffect, useState } from "react";
import type { Piece } from "./colours";

/**
 * The coloured lines of a text once they are ready; until then null, and the
 * text is shown plain. The parsers are only loaded when code is on screen.
 */
export function useColours(text: string, of: { path?: string; name?: string }): Piece[][] | null {
  const { path, name } = of;
  const [done, setDone] = useState<{ text: string; lines: Piece[][] } | null>(null);
  useEffect(() => {
    if (!path && !name) return;
    let gone = false;
    // Text that is still streaming in is not coloured again for every word.
    const timer = setTimeout(async () => {
      const { coloured } = await import("./colours");
      const lines = await coloured(text, { path, name }).catch(() => null);
      if (!gone && lines) setDone({ text, lines });
    }, 60);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [text, path, name]);
  if (!done) return null;
  // More was written since: what was coloured already stays so.
  return text.startsWith(done.text) || done.text === text ? done.lines : null;
}
