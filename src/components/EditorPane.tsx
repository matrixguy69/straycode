import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { Chunk } from "@codemirror/merge";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import {
  Compartment,
  EditorState,
  RangeSet,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  GutterMarker,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { Check } from "lucide-react";
import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { languageName, languageOf } from "../lib/languages";
import { baseName } from "../lib/paths";
import { bufferChanged, saveTab } from "../state/actions";
import { buffers } from "../state/buffers";
import type { Settings } from "../state/settings";
import { get, set, type Tab, useApp } from "../state/store";
import { searchPanel } from "./searchPanel";

const language = new Compartment();
const wrapping = new Compartment();
const sizing = new Compartment();
const labelling = new Compartment();
const helping = new Compartment();

const colours = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "var(--syn-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--syn-number)" },
  { tag: t.comment, color: "var(--syn-comment)", fontStyle: "italic" },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.attributeName],
    color: "var(--syn-function)",
  },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--syn-type)" },
  { tag: t.tagName, color: "var(--syn-keyword)" },
  { tag: t.propertyName, color: "var(--syn-property)" },
  { tag: t.heading, color: "var(--syn-keyword)", fontWeight: "600" },
  { tag: [t.link, t.url], color: "var(--syn-function)" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.invalid, color: "var(--danger)" },
]);

const look = EditorView.theme({
  "&": { backgroundColor: "var(--wing)", color: "var(--text)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "1.6",
    fontVariantLigatures: "none",
  },
  ".cm-content": { caretColor: "var(--track)", paddingBlock: "8px" },
  ".cm-cursor": { borderLeftColor: "var(--track)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
    { backgroundColor: "var(--selection)" },
  ".cm-gutters": { backgroundColor: "var(--wing)", color: "var(--muted)", border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { paddingInline: "14px 4px", minWidth: "42px" },
  ".cm-changes": { width: "8px" },
  ".cm-changes .cm-gutterElement": { padding: "0" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--raised) 60%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text)" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--text) 14%, transparent)" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--syn-number) 32%, transparent)" },
  ".cm-searchMatch-selected": { outline: "1px solid var(--syn-number)" },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--raised)",
    border: "none",
    color: "var(--muted)",
    paddingInline: "6px",
  },
  ".cm-panels": { backgroundColor: "var(--wing)", color: "var(--text)" },
  ".cm-panels-top": { borderBottom: "1px solid var(--line)" },
});

/** Compares the text with the saved file, to mark the lines that differ. */
interface Changes {
  saved: Text;
  chunks: readonly Chunk[];
}
const setSaved = StateEffect.define<Text>();
const limits = { scanLimit: 500, timeout: 50 };
const changes = StateField.define<Changes | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setSaved))
        return { saved: e.value, chunks: Chunk.build(e.value, tr.newDoc, limits) };
    }
    if (!value || !tr.docChanged) return value;
    const { saved, chunks } = value;
    return { saved, chunks: Chunk.updateB(chunks, saved, tr.newDoc, tr.changes, limits) };
  },
});

class ChangeMark extends GutterMarker {
  constructor(readonly removed: boolean) {
    super();
  }
  override toDOM() {
    const mark = document.createElement("span");
    mark.className = this.removed ? "change-mark removed" : "change-mark";
    mark.title = this.removed ? "Lines were removed here" : "Not saved yet";
    return mark;
  }
}
const changed = new ChangeMark(false);
const removed = new ChangeMark(true);
const changeGutter = gutter({
  class: "cm-changes",
  initialSpacer: () => changed,
  markers(view) {
    const { doc } = view.state;
    const marks = [];
    for (const c of view.state.field(changes)?.chunks ?? []) {
      if (c.fromB === c.toB) {
        marks.push(removed.range(doc.lineAt(Math.min(c.fromB, doc.length)).from));
        continue;
      }
      for (let at = c.fromB; at <= c.endB; ) {
        const line = doc.lineAt(Math.min(at, doc.length));
        marks.push(changed.range(line.from));
        if (line.to >= doc.length) break;
        at = line.to + 1;
      }
    }
    return RangeSet.of(marks, true);
  },
});

function foldMarker(open: boolean) {
  const mark = document.createElement("span");
  mark.className = open ? "fold-mark" : "fold-mark fold-closed";
  mark.title = open ? "Fold these lines" : "Unfold these lines";
  return mark;
}

const sizeOf = (px: number) => EditorView.theme({ ".cm-scroller": { fontSize: `${px}px` } });
/** Everything the user can switch on and off while a file is open. */
const helpOf = (s: Settings) => [
  s.lineNumbers ? lineNumbers() : [],
  s.highlightLine ? [highlightActiveLine(), highlightActiveLineGutter()] : [],
  s.closeBrackets ? closeBrackets() : [],
  EditorState.tabSize.of(s.tabSize),
  indentUnit.of(" ".repeat(s.tabSize)),
];
const labelOf = (path: string) =>
  EditorView.contentAttributes.of({ "aria-label": `Contents of ${baseName(path)}` });

function CodeView({ tab }: { tab: Tab }) {
  const { path, revision, saved } = tab;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const current = useRef(path);
  const fontSize = useApp((s) => s.settings.fontSize);
  const wrap = useApp((s) => s.settings.wrap);
  // Only what the editor shows, so that other settings don't touch it.
  const help = useApp(
    useShallow((s): unknown[] => [
      s.settings.lineNumbers,
      s.settings.highlightLine,
      s.settings.closeBrackets,
      s.settings.tabSize,
    ]),
  );

  useEffect(() => {
    const v = new EditorView({ parent: host.current! });
    view.current = v;
    const onScroll = () => buffers.setScroll(current.current, v.scrollDOM.scrollTop);
    v.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      v.scrollDOM.removeEventListener("scroll", onScroll);
      v.destroy();
      view.current = null;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new revision means new text on disk
  useEffect(() => {
    const v = view.current!;
    const buffer = buffers.get(path);
    if (!buffer) return;
    const { scrollTop } = buffer;
    current.current = path;

    const showCursor = (state: EditorState) => {
      const head = state.selection.main.head;
      const line = state.doc.lineAt(head);
      set({ cursor: { line: line.number, column: head - line.from + 1 } });
    };
    const create = (doc: Text) =>
      EditorState.create({
        doc,
        extensions: [
          helping.of([]),
          changes,
          foldGutter({ markerDOM: foldMarker }),
          changeGutter,
          highlightSpecialChars(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          highlightSelectionMatches(),
          search({ top: true, createPanel: searchPanel }),
          syntaxHighlighting(colours),
          look,
          language.of([]),
          wrapping.of([]),
          sizing.of([]),
          labelling.of([]),
          keymap.of([
            { key: "Mod-Shift-z", run: redo, preventDefault: true },
            {
              // With Caps Lock on, Shift+Z arrives as a small "z", which would undo.
              any: (view, e) =>
                e.key === "z" && e.shiftKey && (e.ctrlKey || e.metaKey) && !e.altKey && redo(view),
            },
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...foldKeymap,
            indentWithTab,
          ]),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged && !u.selectionSet) return;
            buffers.update(current.current, u.state);
            if (u.docChanged) bufferChanged(current.current, u.state.doc);
            showCursor(u.state);
          }),
        ],
      });

    v.setState(buffer.state ?? create(buffer.doc));
    v.dispatch({
      effects: [
        wrapping.reconfigure(get().settings.wrap ? EditorView.lineWrapping : []),
        sizing.reconfigure(sizeOf(get().settings.fontSize)),
        labelling.reconfigure(labelOf(path)),
        helping.reconfigure(helpOf(get().settings)),
      ],
    });
    buffers.update(path, v.state);
    showCursor(v.state);
    const frame = requestAnimationFrame(() => {
      v.scrollDOM.scrollTop = scrollTop;
    });
    if (!document.querySelector("dialog[open]")) v.focus();

    let stale = false;
    void languageOf(path)
      ?.load()
      .then(
        (support) => {
          if (stale || !view.current) return;
          view.current.dispatch({ effects: language.reconfigure(support) });
          buffers.update(path, view.current.state);
        },
        () => {}, // Without highlighting the file is still fully editable.
      );
    return () => {
      stale = true;
      cancelAnimationFrame(frame);
    };
  }, [path, revision]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: also after another file was put in the view
  useEffect(() => {
    if (saved) view.current?.dispatch({ effects: setSaved.of(saved) });
  }, [saved, path, revision]);

  useEffect(() => {
    // From the outline: the line goes to the top, with the cursor on it.
    const show = (e: Event) => {
      const v = view.current;
      if (!v) return;
      const line = v.state.doc.line(
        Math.min(Math.max(1, (e as CustomEvent<number>).detail), v.state.doc.lines),
      );
      v.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 24 }),
      });
      // After the menu gave the keyboard back.
      requestAnimationFrame(() => v.focus());
    };
    addEventListener("show-line", show);
    return () => removeEventListener("show-line", show);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `help` says when these settings changed
  useEffect(() => {
    view.current?.dispatch({
      effects: [
        wrapping.reconfigure(wrap ? EditorView.lineWrapping : []),
        sizing.reconfigure(sizeOf(fontSize)),
        helping.reconfigure(helpOf(get().settings)),
      ],
    });
  }, [fontSize, wrap, help]);

  return <div ref={host} className="selectable min-h-0 flex-1 overflow-hidden" />;
}

const eolNames = { lf: "LF", crlf: "CRLF", mixed: "Mixed line endings" };

function Footer({ tab }: { tab: Tab }) {
  const cursor = useApp((s) => s.cursor);
  return (
    <footer className="flex h-8 shrink-0 items-center gap-4 border-t border-rule pr-3 pl-4 text-sm whitespace-nowrap text-muted">
      {tab.saving ? (
        <span role="status">Saving…</span>
      ) : tab.dirty ? (
        <span role="status" className="flex items-center gap-3 text-text">
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2 rounded-full bg-text" />
            Unsaved
          </span>
          <button
            type="button"
            data-tip="Save file"
            data-keys="Mod+S"
            onClick={() => saveTab(tab.path)}
            className="h-6 rounded-sm bg-text px-3 font-semibold text-stage hover:opacity-90 focus-visible:outline-offset-2 active:scale-[0.97]"
          >
            Save
          </button>
        </span>
      ) : (
        <span role="status" className="flex items-center gap-2">
          <Check size={16} strokeWidth={1.75} aria-hidden="true" />
          Saved
        </span>
      )}
      <span className="ml-auto tabular-nums">
        {cursor && `Line ${cursor.line}, column ${cursor.column}`}
      </span>
      <span className={tab.eol === "mixed" ? "text-text" : ""}>{eolNames[tab.eol]}</span>
      {tab.bom && <span>BOM</span>}
      <span className="truncate">{languageName(tab.path)}</span>
    </footer>
  );
}

/** Loaded on demand, together with the editor library. */
export default function EditorPane({ tab }: { tab: Tab }) {
  return (
    <>
      <CodeView tab={tab} />
      <Footer tab={tab} />
    </>
  );
}
