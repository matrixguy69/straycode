import { useEffect } from "react";
import type { OwnWindow } from "../lib/ownWindow";
import { taskName } from "../state/actions";
import { loadHistory, loadPrograms } from "../state/agent";
import { useApp } from "../state/store";
import { Background } from "./Background";
import { Commit } from "./Commit";
import { LiveMap } from "./LiveMap";
import { LivePreview } from "./LivePreview";
import { Overlays } from "./Overlays";
import { Review } from "./Review";
import { WindowControls } from "./TitleBar";
import { Tooltip } from "./Tooltip";

const names = {
  live: "Preview",
  changes: "Changes",
  map: "Live map",
  background: "Background tasks",
};

/** One part of the side panel, alone in its window. */
export function PanelWindow({ own }: { own: OwnWindow }) {
  const boot = useApp((s) => s.boot);
  const project = useApp((s) => s.project?.name);
  const committing = useApp((s) => s.committing);
  const task = useApp((s) => s.tasks.find((t) => t.id === own.task));
  useEffect(() => {
    if (boot !== "ready") return;
    if (own.task !== null) void loadHistory(own.task);
    void loadPrograms();
  }, [boot, own.task]);
  return (
    <div className="flex h-full flex-col">
      <header
        data-tauri-drag-region
        className="flex h-10 shrink-0 items-center gap-2 border-b border-rule bg-wing pl-4"
      >
        <h1 data-tauri-drag-region className="shrink-0 font-semibold">
          {names[own.panel]}
        </h1>
        <p data-tauri-drag-region className="min-w-0 flex-1 truncate text-muted">
          {task ? taskName(task) : project}
        </p>
        <WindowControls />
      </header>
      <section
        aria-label={names[own.panel]}
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-wing"
      >
        {typeof boot === "object" && (
          <p role="alert" className="m-auto max-w-96 p-6 text-center text-muted">
            {boot.error}
          </p>
        )}
        {boot === "loading" && <div className="shuttle w-full" />}
        {boot === "ready" && project && (
          <>
            {own.panel === "live" && <LivePreview />}
            {own.panel === "changes" && own.task !== null && <Review task={own.task} />}
            {own.panel === "map" && <LiveMap />}
            {own.panel === "background" && <Background />}
          </>
        )}
      </section>
      <Overlays />
      <Tooltip />
      {committing && <Commit />}
    </div>
  );
}
