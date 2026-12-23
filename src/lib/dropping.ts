import { type DragEvent, useCallback, useEffect, useRef, useState } from "react";

/** The pictures a message can hold. `pictures.rs` looks at their bytes again. */
export const PICTURES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Whether something dragged can be added, or null when it is no file at all. */
export function takes(items: Iterable<{ kind: string; type: string }>): boolean | null {
  const files = [...items].filter((i) => i.kind === "file");
  return files.length ? files.some((f) => PICTURES.includes(f.type)) : null;
}

/** The browser reports a drag at least every 350 ms while it is over something. */
const GONE = 700;

/**
 * Follows files that are dragged over something. `over` says whether they can
 * be dropped there; null when nothing is dragged.
 */
export function useDropping(drop: (files: File[]) => void) {
  const [over, setOver] = useState<boolean | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const end = useCallback(() => {
    clearTimeout(timer.current);
    setOver(null);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onDragOver = (e: DragEvent) => {
    const can = takes(e.dataTransfer.items);
    if (can === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = can ? "copy" : "none";
    setOver(can);
    // Also when the drag ends where nobody says so, outside the window.
    clearTimeout(timer.current);
    timer.current = setTimeout(end, GONE);
  };
  const props = {
    onDragEnter: onDragOver,
    onDragOver,
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) end();
    },
    onDrop: (e: DragEvent) => {
      end();
      if (!e.dataTransfer.files.length) return;
      // Never opened in place of the app.
      e.preventDefault();
      const files = [...e.dataTransfer.files].filter((f) => PICTURES.includes(f.type));
      if (files.length) drop(files);
    },
  };
  return { over, props };
}
