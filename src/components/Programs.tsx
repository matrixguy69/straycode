import { ExternalLink, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type Program, toAppError } from "../lib/api";
import { agoText } from "../lib/time";
import { notify } from "../state/actions";
import { loadPrograms } from "../state/agent";
import { useApp } from "../state/store";
import { useModal } from "./Overlays";
import { StatusDot } from "./standing";
import { Button, IconButton } from "./ui";

export const openInBrowser = (id: number) =>
  api.openProgram(id).catch((e) => notify(toAppError(e).message, "error"));

export async function endProgram(id: number) {
  await api.closeProgram(id).catch((e) => notify(toAppError(e).message, "error"));
  await loadPrograms();
}

export const programState = (p: Program) =>
  p.running ? "Running" : p.exit === null ? "Ended" : `Ended with code ${p.exit}`;

/** What a program has written, as it comes in. */
function Output({ program: p, done }: { program: Program; done: () => void }) {
  const ref = useModal();
  const box = useRef<HTMLPreElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it follows the output
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [p.output]);
  return (
    <dialog
      ref={ref}
      aria-label={`Output of ${p.command}`}
      onCancel={(e) => {
        e.preventDefault();
        done();
      }}
      className="float-in m-auto w-[760px] max-w-[92vw] overflow-hidden rounded-lg border border-rule bg-stage p-0 text-text shadow-float outline-none"
    >
      <header className="flex items-center gap-3 border-b border-rule py-3 pr-3 pl-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-mono" data-tip={p.command}>
            {p.command}
          </h2>
          <p className="text-sm text-muted">
            {programState(p)}, started {agoText(p.started)}
            {p.folder && ` in ${p.folder}`}
          </p>
        </div>
        {p.running && p.address && (
          <Button onClick={() => openInBrowser(p.id)}>
            <ExternalLink size={16} strokeWidth={1.75} /> Open{" "}
            {p.address.replace(/^https?:\/\//, "").replace(/\/$/, "")}
          </Button>
        )}
        {p.running && (
          <Button
            onClick={() => {
              done();
              void endProgram(p.id);
            }}
          >
            <Square size={12} strokeWidth={1.75} fill="currentColor" /> Stop
          </Button>
        )}
        <IconButton label="Close" onClick={done}>
          <X size={16} strokeWidth={1.75} />
        </IconButton>
      </header>
      <pre
        ref={box}
        className="selectable h-[50vh] overflow-auto bg-wing px-4 py-3 font-mono text-sm leading-5 break-words whitespace-pre-wrap"
      >
        {p.output.trim() || "No output yet"}
      </pre>
    </dialog>
  );
}

/** Servers the agent started. They stay on after a run, so they stay in sight. */
export function Programs() {
  const programs = useApp((s) => s.programs);
  const project = useApp((s) => s.project?.id);
  const [shown, setShown] = useState<number | null>(null);
  const any = programs.length > 0;
  useEffect(() => {
    if (project === undefined) return;
    void loadPrograms();
    if (!any) return;
    const timer = setInterval(() => !document.hidden && void loadPrograms(), 1500);
    return () => clearInterval(timer);
  }, [project, any]);
  const output = programs.find((p) => p.id === shown);
  if (!any) return null;
  return (
    <section aria-label="Running programs" className="shrink-0 border-t border-rule p-2">
      <ul>
        {programs.map((p) => (
          <li key={p.id} className="group flex h-8 items-center rounded-md pr-1 answers">
            <button
              type="button"
              data-tip={`${p.command}. ${programState(p)}. Click to see its output`}
              onClick={() => setShown(p.id)}
              className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left"
            >
              <StatusDot kind={p.running ? "on" : p.exit ? "failed" : "quiet"} />
              <span className="truncate font-mono text-sm">{p.command}</span>
            </button>
            {p.running && p.address && (
              <IconButton label="Open in the browser" small onClick={() => openInBrowser(p.id)}>
                <ExternalLink size={16} strokeWidth={1.75} />
              </IconButton>
            )}
            <IconButton
              label={p.running ? `Stop ${p.command}` : `Remove ${p.command}`}
              small
              onClick={() => endProgram(p.id)}
            >
              {p.running ? (
                <Square size={12} strokeWidth={1.75} fill="currentColor" />
              ) : (
                <X size={16} strokeWidth={1.75} />
              )}
            </IconButton>
          </li>
        ))}
      </ul>
      {output && <Output program={output} done={() => setShown(null)} />}
    </section>
  );
}
