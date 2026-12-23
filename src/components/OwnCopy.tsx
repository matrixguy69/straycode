import { Copy } from "lucide-react";
import { useState } from "react";
import { api, type CopyView, toAppError } from "../lib/api";
import { count } from "../lib/time";
import { notify } from "../state/actions";
import { bringBack, discardCopy } from "../state/agent";
import { get, projectBusy, useApp } from "../state/store";
import { Button } from "./ui";

const does = { create: "New", edit: "Changed", delete: "Deleted" };

/** A task that works in a copy: says so, and brings its changes into the project. */
export function OwnCopy({ task }: { task: number }) {
  const working = useApp((s) => s.running.includes(task));
  const busy = useApp(projectBusy);
  const [view, setView] = useState<CopyView | null>(null);
  /** The button that was pressed, while its work is done. */
  const [waiting, setWaiting] = useState<"look" | "mine" | "theirs" | null>(null);
  const look = async () => {
    const project = get().project;
    if (!project) return;
    setWaiting("look");
    await api.copyView(project.id, task).then(setView, (e) => {
      notify(toAppError(e).message, "error");
    });
    setWaiting(null);
  };
  const bring = async (mine: boolean) => {
    if (!view) return;
    setWaiting(mine ? "mine" : "theirs");
    // Refused when files changed since: then the new list is shown.
    if (!(await bringBack(task, view.seen, mine))) await look();
    setWaiting(null);
  };
  const both = view?.changed.filter((c) => c.conflict).length ?? 0;
  const n = view?.changed.length ?? 0;
  // What it changes from now on is not in the list.
  if (working && view) setView(null);
  return (
    <section aria-label="Own copy" className="mb-2 rounded-lg border border-rule bg-box px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Copy size={16} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden="true" />
        <p className="min-w-0 flex-1 basis-56">
          {working ? "Working in its own copy" : "This task has its own copy"}
          <span className="text-muted">. Your project has not changed.</span>
        </p>
        {!working && !view && (
          <>
            <Button kind="quiet" disabled={!!waiting} onClick={() => discardCopy(task)}>
              Discard
            </Button>
            <Button kind="primary" busy={waiting === "look"} disabled={!!waiting} onClick={look}>
              Bring into project
            </Button>
          </>
        )}
      </div>
      {view && (
        <div className="fade-in mt-3">
          {n > 0 && (
            <ul
              aria-label="What comes into the project"
              className="max-h-44 overflow-y-auto rounded-md border border-rule bg-stage"
            >
              {view.changed.map((c) => (
                <li
                  key={c.path}
                  className="flex min-h-8 items-center gap-3 border-b border-rule px-3 py-1 last:border-0"
                >
                  <span className="min-w-0 flex-1 font-mono text-sm break-all">{c.path}</span>
                  {c.conflict && (
                    <span className="shrink-0 text-sm text-warn">Changed in both</span>
                  )}
                  <span className="shrink-0 text-sm text-muted">{does[c.does]}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-pretty text-muted">
            {busy
              ? "Another task is changing the project right now. Wait until it is done, or stop it."
              : !n
                ? "The copy is the same as your project, so there is nothing to bring in."
                : both
                  ? `${count(both, "file")} also changed in your project meanwhile. Choose which version counts there. You can undo it afterwards.`
                  : "The copy is removed afterwards. You can undo this like any other change."}
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button kind="quiet" disabled={!!waiting} onClick={() => setView(null)}>
              Cancel
            </Button>
            {both > 0 && (
              <Button
                busy={waiting === "theirs"}
                disabled={!!waiting || busy}
                onClick={() => bring(false)}
              >
                Use the agent's version
              </Button>
            )}
            <Button
              kind="primary"
              busy={waiting === "mine"}
              disabled={!!waiting || busy}
              onClick={() => bring(true)}
            >
              {!n
                ? "Remove the copy"
                : both
                  ? "Keep mine for those"
                  : `Bring ${count(n, "file")} in`}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
