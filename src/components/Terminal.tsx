import "@xterm/xterm/css/xterm.css";
import "./terminal.css";
import { FitAddon } from "@xterm/addon-fit";
import { type ITheme, Terminal as Screen } from "@xterm/xterm";
import { Plus, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { api, toAppError } from "../lib/api";
import { notify } from "../state/actions";
import { useApp } from "../state/store";
import { Button, IconButton } from "./ui";

/** One shell. It lives on while another tab is in front. */
interface Session {
  key: number;
  project: number;
  name: string;
  screen: Screen;
  fit: FitAddon;
  /** The element xterm draws in; moved into the panel when it is shown. */
  box: HTMLDivElement;
  /** Its number in the core, once it runs. */
  id: number | null;
  ended: boolean;
}

const useSessions = create<{ all: Session[]; shown: number | null }>()(() => ({
  all: [],
  shown: null,
}));
const patch = (key: number, change: Partial<Session>) =>
  useSessions.setState((s) => ({
    all: s.all.map((one) => (one.key === key ? { ...one, ...change } : one)),
  }));
const MOST = 4;
/** The core takes at most 64 KB at once; a letter can be 3 bytes. */
const PART = 16_000;
let made = 0;

const report = (e: unknown) => notify(toAppError(e).message, "error");

/** The colours of the app's theme, so the terminal belongs to it. */
function colours(): ITheme {
  const style = getComputedStyle(document.documentElement);
  const of = (name: string) => style.getPropertyValue(`--${name}`).trim();
  const [red, green, yellow, blue, magenta, cyan] = [
    of("removed"),
    of("added"),
    of("warn"),
    of("track"),
    of("syn-keyword"),
    of("syn-function"),
  ];
  return {
    background: of("wing"),
    foreground: of("text"),
    cursor: of("text"),
    cursorAccent: of("wing"),
    selectionBackground: of("selection"),
    black: of("fill"),
    brightBlack: of("muted"),
    white: of("text"),
    brightWhite: of("text"),
    red,
    brightRed: red,
    green,
    brightGreen: green,
    yellow,
    brightYellow: yellow,
    blue,
    brightBlue: blue,
    magenta,
    brightMagenta: magenta,
    cyan,
    brightCyan: cyan,
  };
}

/** Sends what is typed one piece after another, so no two change places. */
function typist(id: number) {
  let waiting = "";
  let busy = false;
  const next = async () => {
    if (busy) return;
    busy = true;
    while (waiting) {
      let end = Math.min(PART, waiting.length);
      // Never in the middle of a sign that takes two places, such as an emoji.
      const last = waiting.charCodeAt(end - 1);
      if (end < waiting.length && last >= 0xd800 && last < 0xdc00) end--;
      const part = waiting.slice(0, end);
      waiting = waiting.slice(end);
      try {
        await api.writeTerminal(id, part);
      } catch {
        // It ended meanwhile; the panel says so.
        waiting = "";
      }
    }
    busy = false;
  };
  return (text: string) => {
    waiting += text;
    void next();
  };
}

async function start(s: Session) {
  try {
    let unseen = 0;
    let id: number | null = null;
    const tell = () => {
      if (id === null || unseen < 64 * 1024) return;
      void api.seenTerminal(id, unseen).catch(() => {});
      unseen = 0;
    };
    id = await api.openTerminal(s.project, s.screen.cols, s.screen.rows, (part) => {
      if (part instanceof ArrayBuffer) {
        const bytes = new Uint8Array(part);
        s.screen.write(bytes, () => {
          unseen += bytes.length;
          tell();
        });
      } else patch(s.key, { ended: true });
    });
    tell();
    if (!useSessions.getState().all.some((one) => one.key === s.key)) {
      // Closed before it had started.
      void api.closeTerminal(id).catch(() => {});
      return;
    }
    const terminal = id;
    const type = typist(terminal);
    s.screen.onData(type);
    s.screen.onResize(({ cols, rows }) => {
      void api.resizeTerminal(terminal, cols, rows).catch(() => {});
    });
    // It may have found its size while the shell was starting.
    void api.resizeTerminal(terminal, s.screen.cols, s.screen.rows).catch(() => {});
    patch(s.key, { id });
  } catch (e) {
    patch(s.key, { ended: true });
    report(e);
  }
}

function add(project: number) {
  const { fontSize } = useApp.getState().settings;
  const screen = new Screen({
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--font-mono"),
    fontSize,
    lineHeight: 1.25,
    cursorBlink: true,
    scrollback: 5000,
    minimumContrastRatio: 4.5,
    theme: colours(),
  });
  const fit = new FitAddon();
  screen.loadAddon(fit);
  // As in Windows Terminal: Ctrl+C copies what is marked, or else stops the
  // program. Ctrl+V goes to the web view, which pastes.
  screen.attachCustomKeyEventHandler((e) => {
    if (!e.ctrlKey || e.altKey) return true;
    const key = e.key.toLowerCase();
    if (key === "v") return false;
    if (key !== "c" || !screen.hasSelection()) return true;
    if (e.type === "keydown") {
      void navigator.clipboard.writeText(screen.getSelection()).catch(report);
      screen.clearSelection();
      e.preventDefault();
    }
    return false;
  });
  const box = document.createElement("div");
  box.className = "terminal h-full";
  const key = ++made;
  const taken = useSessions.getState().all.map((s) => s.name);
  const name =
    ["PowerShell", "PowerShell 2", "PowerShell 3", "PowerShell 4"].find(
      (n) => !taken.includes(n),
    ) ?? "PowerShell";
  const session: Session = { key, project, name, screen, fit, box, id: null, ended: false };
  useSessions.setState((s) => ({ all: [...s.all, session], shown: key }));
}

function remove(key: number) {
  const { all, shown } = useSessions.getState();
  const gone = all.find((s) => s.key === key);
  if (!gone) return;
  if (gone.id !== null) void api.closeTerminal(gone.id).catch(() => {});
  const left = all.filter((s) => s.key !== key);
  useSessions.setState({
    all: left,
    shown: shown === key ? (left.at(-1)?.key ?? null) : shown,
  });
  gone.screen.dispose();
  gone.box.remove();
}

// Closing the tab or the project ends every shell in it.
useApp.subscribe((s, before) => {
  const other = s.project?.id !== before.project?.id;
  if ((before.terminal && !s.terminal) || other) {
    for (const one of useSessions.getState().all) remove(one.key);
  }
  if (s.settings.fontSize !== before.settings.fontSize) {
    for (const one of useSessions.getState().all) one.screen.options.fontSize = s.settings.fontSize;
  }
});
new MutationObserver(() => {
  const theme = colours();
  for (const one of useSessions.getState().all) one.screen.options.theme = theme;
}).observe(document.documentElement, { attributeFilter: ["data-theme"] });

/** Puts a shell's own element on the page and keeps its size right. */
function View({ session: s }: { session: Session }) {
  const place = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only another shell is a reason to start again
  useEffect(() => {
    const host = place.current;
    if (!host) return;
    host.append(s.box);
    const first = !s.screen.element;
    if (first) s.screen.open(s.box);
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => s.box.isConnected && s.fit.fit());
    };
    s.fit.fit();
    if (first) void start(s);
    const size = new ResizeObserver(fit);
    size.observe(host);
    // The first drawing may come before the font.
    void document.fonts.ready.then(fit);
    s.screen.focus();
    return () => {
      size.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [s.key]);
  return <div ref={place} className="min-h-0 flex-1 overflow-hidden py-2 pl-3" />;
}

/** The user's own terminal. The agent has nothing to do with it. */
export default function Terminal() {
  const project = useApp((s) => s.project?.id);
  const { all, shown } = useSessions();
  const [asked, setAsked] = useState(false);
  const session = all.find((s) => s.key === shown);
  useEffect(() => {
    // The first one comes with the tab.
    if (asked || project === undefined) return;
    setAsked(true);
    if (!useSessions.getState().all.length) add(project);
  }, [asked, project]);
  if (project === undefined) return null;
  return (
    <section aria-label="Terminal" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-rule px-2">
        {all.map((s) => (
          <div key={s.key} className="group relative flex shrink-0 items-center">
            <button
              type="button"
              aria-pressed={s.key === shown}
              onClick={() => useSessions.setState({ shown: s.key })}
              className="flex h-8 items-center rounded-md pr-8 pl-3 text-sm text-muted answers hover:text-text aria-pressed:bg-fill! aria-pressed:text-text"
            >
              {s.name}
            </button>
            <button
              type="button"
              aria-label={`End ${s.name}`}
              data-tip="End it, with everything started in it"
              onClick={() => remove(s.key)}
              className="absolute right-1 grid size-6 place-items-center rounded-sm text-muted answers hover:text-text"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>
        ))}
        <IconButton
          label={all.length < MOST ? "New terminal" : `At most ${MOST} at once`}
          disabled={all.length >= MOST}
          onClick={() => add(project)}
          className="disabled:opacity-40"
        >
          <Plus size={16} strokeWidth={1.75} />
        </IconButton>
        <p
          className="ml-auto min-w-0 truncate pl-3 text-xs text-muted"
          data-tip="It has your own rights, so Protected commands don't count here. What you start in it ends with it."
        >
          Yours alone: the agent can't see or use it
        </p>
      </div>
      {session ? (
        <View key={session.key} session={session} />
      ) : (
        <div className="m-auto grid justify-items-center gap-3 p-6 text-muted">
          No terminal is open.
          <Button onClick={() => add(project)}>
            <Plus size={16} strokeWidth={1.75} /> New terminal
          </Button>
        </div>
      )}
      {session?.ended && (
        <div
          role="status"
          className="flex shrink-0 items-center gap-3 border-t border-rule px-4 py-2 text-muted"
        >
          <span className="flex-1">This terminal has ended.</span>
          <Button
            onClick={() => {
              remove(session.key);
              add(project);
            }}
          >
            <RotateCw size={16} strokeWidth={1.75} /> Start again
          </Button>
        </div>
      )}
    </section>
  );
}
