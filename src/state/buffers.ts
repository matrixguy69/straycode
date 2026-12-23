import type { EditorState, Text } from "@codemirror/state";
import { movePath } from "../lib/paths";

/**
 * Text being edited, by path. Kept outside the store so that typing does not
 * re-render the app. `state` also holds undo history and the cursor.
 */
interface Buffer {
  doc: Text;
  state: EditorState | null;
  scrollTop: number;
}

const map = new Map<string, Buffer>();

export const buffers = {
  clear: () => map.clear(),
  drop: (path: string) => void map.delete(path),
  doc: (path: string) => map.get(path)?.doc,
  get: (path: string) => map.get(path),
  load: (path: string, doc: Text) => void map.set(path, { doc, state: null, scrollTop: 0 }),
  update(path: string, state: EditorState) {
    const b = map.get(path);
    if (b) {
      b.state = state;
      b.doc = state.doc;
    }
  },
  setScroll(path: string, top: number) {
    const b = map.get(path);
    if (b) b.scrollTop = top;
  },
  move(from: string, to: string) {
    for (const [path, b] of [...map]) {
      const next = movePath(path, from, to);
      if (next !== path) {
        map.delete(path);
        map.set(next, b);
      }
    }
  },
};
