import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useRef, useState } from "react";
import { Commit } from "./components/Commit";
import { Connect } from "./components/Connect";
import { Easy } from "./components/Easy";
import { Home } from "./components/Home";
import { LimitWindow } from "./components/LimitWindow";
import { ModelView } from "./components/ModelView";
import { Overlays } from "./components/Overlays";
import { DropBeside, Pair } from "./components/Pair";
import { PanelPlaces } from "./components/PanelPlaces";
import { PanelWindow } from "./components/PanelWindow";
import { Library, Starters } from "./components/Places";
import { Replay } from "./components/Replay";
import { Resizer } from "./components/Resizer";
import { Scene } from "./components/Scene";
import { SendFriend } from "./components/SendFriend";
import { SettingsPage } from "./components/SettingsPage";
import { ShareCard } from "./components/ShareCard";
import { Rail, Sidebar } from "./components/Sidebar";
import { Thread } from "./components/Thread";
import { TitleBar } from "./components/TitleBar";
import { Tooltip } from "./components/Tooltip";
import { Button, Message } from "./components/ui";
import { WayIn } from "./components/WayIn";
import { Welcome } from "./components/Welcome";
import { Workspace } from "./components/Workspace";
import { ownWindow } from "./lib/ownWindow";
import { themeRules } from "./lib/vscodeTheme";
import {
  boot,
  changeSettings,
  checkOllama,
  leaveWindow,
  NARROW,
  refresh,
  watchOllama,
} from "./state/actions";
import { listenToAgent, loadHistory, reloadTasks, stopRun } from "./state/agent";
import { handleKey } from "./state/commands";
import { closePanel, frontOf } from "./state/panel";
import { defaultSettings, SIDEBAR, SPLIT } from "./state/settings";
import { get, hasFolder, set, useApp, type View } from "./state/store";

/** Holds the rules of the user's own theme. */
const mine = new CSSStyleSheet();
document.adoptedStyleSheets.push(mine);

function useTheme() {
  const own = useApp((s) => s.settings.myTheme);
  const wish = useApp((s) => s.settings.theme);
  const theme = wish === "mine" && !own ? "dark" : wish;
  useEffect(() => {
    mine.replaceSync(own ? themeRules(own) : "");
  }, [own]);
  useEffect(() => {
    const light = matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (light.matches ? "light" : "dark") : theme;
    };
    apply();
    light.addEventListener("change", apply);
    return () => light.removeEventListener("change", apply);
  }, [theme]);
}

/** Size and movement of the whole interface. */
function useInterface() {
  const zoom = useApp((s) => s.settings.zoom);
  const motion = useApp((s) => s.settings.motion);
  const ready = useApp((s) => s.boot === "ready");
  useEffect(() => {
    if (ready)
      void getCurrentWebview()
        .setZoom(zoom / 100)
        .catch(() => {});
  }, [zoom, ready]);
  const accent = useApp((s) => s.settings.accent);
  const codeFont = useApp((s) => s.settings.codeFont);
  useEffect(() => {
    Object.assign(document.documentElement.dataset, { motion, accent, code: codeFont });
  }, [motion, accent, codeFont]);
}

function useWindowEvents() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!ownWindow && handleKey(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // The default menu offers "Reload", which would lose unsaved text.
    const onMenu = (e: MouseEvent) => {
      const editable = "input, textarea, .cm-editor, .selectable";
      if (!(e.target as Element).closest?.(editable)) e.preventDefault();
    };
    const onFocus = () => {
      void refresh();
      // Changes may have been taken back in another window meanwhile.
      void reloadTasks();
      const { task } = get();
      if (task !== null) void loadHistory(task);
      if (!ownWindow) void checkOllama();
    };
    // Escape stops the run on screen, unless something else is open and wants it.
    let left = 0;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || ownWindow) return;
      const { running, task, view, review } = get();
      const taken = document.querySelector("dialog[open], [role=menu]");
      const typing = (document.activeElement as HTMLInputElement | null)?.value;
      if (view !== "agent" && !taken && !typing) {
        left = Date.now();
        set({ view: "agent" });
        return;
      }
      if (review !== null && view === "agent" && !taken && frontOf(get()) === "changes") {
        closePanel("changes");
        return;
      }
      const inEditor = document.activeElement?.closest(".cm-editor");
      // One press too many while closing the settings must not end the work.
      if (Date.now() - left < 1000) return;
      if (task !== null && running.includes(task) && view === "agent" && !taken && !inEditor) {
        void stopRun(task);
      }
    };
    addEventListener("keydown", onEscape);
    addEventListener("blur", leaveWindow);
    addEventListener("keydown", onKey, true);
    addEventListener("contextmenu", onMenu);
    addEventListener("focus", onFocus);
    return () => {
      removeEventListener("keydown", onEscape);
      removeEventListener("blur", leaveWindow);
      removeEventListener("keydown", onKey, true);
      removeEventListener("contextmenu", onMenu);
      removeEventListener("focus", onFocus);
    };
  }, []);
}

function useWindowWidth() {
  const [width, setWidth] = useState(innerWidth);
  useEffect(() => {
    const update = () => setWidth(innerWidth);
    addEventListener("resize", update);
    return () => removeEventListener("resize", update);
  }, []);
  return width;
}

function Stage() {
  const task = useApp((s) => s.tasks.find((t) => t.id === s.task));
  const pair = useApp((s) => s.pair);
  return (
    // An open menu lies over the divider and the side panel, not under them.
    <main className="@container relative isolate h-full min-w-0 bg-stage has-[[role=menu]]:z-30">
      <Scene quiet={!!task} />
      {pair ? <Pair slots={pair} /> : task ? <Thread key={task.id} task={task} /> : <Home />}
      <DropBeside />
    </main>
  );
}

/** The library and the starters, beside the sidebar. */
const Page = ({ view }: { view: View }) => (
  <main key={view} className="page-in @container h-full min-w-0 overflow-y-auto bg-stage">
    {view === "library" ? <Library /> : <Starters />}
  </main>
);

function ProjectView() {
  const root = useRef<HTMLDivElement>(null);
  const pair = useRef<HTMLDivElement>(null);
  const { mode, sidebarOpen, sidebarWidth, split } = useApp((s) => s.settings);
  const front = useApp(frontOf);
  const hasTabs = useApp((s) => s.tabs.length > 0);
  const { panelSide, splitDown } = useApp((s) => s.settings);
  const width = useWindowWidth();
  const [dragged, setDragged] = useState<{ sidebar?: number; split?: number }>({});
  const down = panelSide === "bottom";
  // Facts need a column, not half the window.
  const slim = front === "info" && !down;

  const narrow = width < NARROW;
  const files = useApp(hasFolder);
  const view = useApp((s) => s.view);
  const page = view === "library" || view === "starters";
  // Without a folder there is nothing to show beside the conversation.
  const showEditor =
    files &&
    !page &&
    (mode === "code" || (mode === "split" && (!narrow || hasTabs || front !== "info")));
  const showTask = !showEditor || (mode === "split" && !narrow);
  const full = sidebarOpen && !(narrow && showEditor);
  const sidebar = dragged.sidebar ?? sidebarWidth;
  const share = dragged.split ?? (down ? splitDown : split);

  return (
    <div ref={root} className="relative flex h-full min-w-0 flex-1">
      <div
        // The width changes at once: animating it would lay out the whole
        // window again in every frame. What appears slides in instead.
        className="shrink-0 overflow-hidden"
        style={{ width: full ? sidebar : 48 }}
      >
        {full ? (
          <div key="full" className="slide-in h-full" style={{ width: sidebar }}>
            <Sidebar />
          </div>
        ) : (
          <div key="rail" className="fade-in h-full">
            <Rail />
          </div>
        )}
      </div>
      {full ? (
        <Resizer
          label="Sidebar width"
          value={sidebar}
          {...SIDEBAR}
          step={16}
          reset={defaultSettings.sidebarWidth}
          toValue={(x) => x - (root.current?.getBoundingClientRect().left ?? 0)}
          onChange={(v) => setDragged({ sidebar: v })}
          onDone={(v) => {
            setDragged({});
            changeSettings({ sidebarWidth: Math.round(v) });
          }}
        />
      ) : (
        <div className="w-px shrink-0 bg-rule" />
      )}
      <div
        ref={pair}
        className={`relative flex h-full min-w-0 flex-1 ${down ? "flex-col" : panelSide === "left" ? "flex-row-reverse" : ""}`}
      >
        <>
          {showTask && (
            <div
              className={down ? "min-h-0 w-full" : "h-full min-w-0"}
              style={{ flex: showEditor && !slim ? `0 0 ${share * 100}%` : "1 1 0" }}
            >
              {page ? <Page view={view} /> : <Stage />}
            </div>
          )}
          {showTask && showEditor && slim && <div className="w-px shrink-0 bg-rule" />}
          {showTask && showEditor && !slim && (
            <Resizer
              label="Share of the window for the task"
              value={share}
              {...SPLIT}
              step={0.03}
              reset={down ? defaultSettings.splitDown : defaultSettings.split}
              across={down}
              toValue={(at) => {
                const box = pair.current?.getBoundingClientRect();
                if (!box) return share;
                if (down) return (at - box.top) / box.height;
                const part = (at - box.left) / box.width;
                return panelSide === "left" ? 1 - part : part;
              }}
              onChange={(v) => setDragged({ split: v })}
              onDone={(v) => {
                setDragged({});
                changeSettings(down ? { splitDown: v } : { split: v });
              }}
            />
          )}
          {showEditor && (
            <div
              className={`panel-in relative min-w-0 has-[[role=menu]]:z-30 ${slim && showTask ? "w-[340px] shrink-0" : "flex-1"} ${down ? "min-h-0 w-full" : "h-full"}`}
            >
              <Workspace />
            </div>
          )}
          <PanelPlaces />
        </>
      </div>
    </div>
  );
}

function Content() {
  const state = useApp((s) => s.boot);
  const view = useApp((s) => s.view);
  const coder = useApp((s) => s.settings.coder);
  const chosen = useApp((s) => s.settings.chosen);
  if (state === "loading") return <div className="shuttle w-full" />;
  if (state !== "ready") {
    return (
      <main className="flex flex-1 bg-stage">
        <Message role="alert" title="Straycode can't read its saved data">
          <p className="selectable mt-2 text-muted">{state.error}</p>
          <p className="mt-2 mb-4 text-muted">Your project files are not affected.</p>
          <Button onClick={boot}>Try again</Button>
        </Message>
      </main>
    );
  }
  if (!chosen) return <Welcome />;
  if (view === "settings") return <SettingsPage />;
  return coder ? <ProjectView /> : <Easy />;
}

export function App() {
  const modelView = useApp((s) => s.modelView);
  const committing = useApp((s) => s.committing && !!s.project);
  const connecting = useApp((s) => s.connecting);
  const wayIn = useApp((s) => s.wayIn);
  const limit = useApp((s) => s.limit);
  const sending = useApp((s) => s.sending);
  const replay = useApp((s) => s.replay);
  const share = useApp((s) => s.share);
  useTheme();
  useInterface();
  useWindowEvents();
  useEffect(listenToAgent, []);
  useEffect(() => (ownWindow ? undefined : watchOllama()), []);
  if (ownWindow) return <PanelWindow own={ownWindow} />;
  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Content />
      </div>
      <Overlays />
      {committing && <Commit />}
      {wayIn && <WayIn />}
      {limit && <LimitWindow limit={limit} />}
      {sending && <SendFriend />}
      {connecting !== null && <Connect key={connecting} id={connecting} />}
      {modelView !== null && <ModelView task={modelView} />}
      {replay !== null && <Replay key={replay} task={replay} />}
      {share && <ShareCard run={share} />}
      <Tooltip />
    </div>
  );
}
