import { ExternalLink, ScrollText, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Program } from "../lib/api";
import { agoText } from "../lib/time";
import { openTask, taskName } from "../state/actions";
import { loadPrograms } from "../state/agent";
import { useApp } from "../state/store";
import { endProgram, openInBrowser, programState } from "./Programs";
import { StatusDot } from "./standing";
import { Button, IconButton, Message } from "./ui";

function Output({ program: p }: { program: Program }) {
  const box = useRef<HTMLPreElement>(null);
  /** It follows the output until the user looks further up. */
  const follow = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it follows the output
  useLayoutEffect(() => {
    if (box.current && follow.current) box.current.scrollTop = box.current.scrollHeight;
  }, [p.output]);
  return (
    <pre
      ref={box}
      onScroll={(e) => {
        const b = e.currentTarget;
        follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24;
      }}
      className="selectable min-h-0 flex-1 overflow-auto px-5 py-3 font-mono text-sm leading-5 break-words whitespace-pre-wrap"
    >
      {p.output.trim() || <span className="text-muted">No output yet</span>}
    </pre>
  );
}

/** Servers and watchers the agent started, with what they write. */
export function Background() {
  const programs = useApp((s) => s.programs);
  const project = useApp((s) => s.project?.id);
  const tasks = useApp((s) => s.tasks);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (project === undefined) return;
    void loadPrograms();
    const timer = setInterval(() => !document.hidden && void loadPrograms(), 1500);
    return () => clearInterval(timer);
  }, [project]);
  const shown = programs.find((p) => p.id === picked) ?? programs[0];
  const task = tasks.find((t) => t.id === shown?.task);
  if (!shown) {
    return (
      <Message
        role="status"
        icon={<ScrollText size={22} strokeWidth={1.5} />}
        title="Nothing runs in the background"
      >
        <p className="mt-1 text-pretty text-muted">
          When the agent starts a server or something else that keeps running, it is here with its
          output. It goes on after the agent has finished, until you stop it or close the project.
        </p>
      </Message>
    );
  }
  return (
    <section aria-label="Background tasks" className="flex min-h-0 flex-1 flex-col">
      <ul className="max-h-[40%] shrink-0 overflow-y-auto border-b border-rule p-2">
        {programs.map((p) => (
          <li key={p.id} className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={p.id === shown.id}
              onClick={() => setPicked(p.id)}
              className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-left transition-colors hover:bg-hover aria-pressed:bg-raised"
            >
              <StatusDot kind={p.running ? "on" : p.exit ? "failed" : "quiet"} />
              <span className="min-w-0 flex-1 truncate font-mono text-sm">{p.command}</span>
              <span className="shrink-0 text-sm text-muted">{programState(p)}</span>
            </button>
            {!p.running && (
              <IconButton label={`Remove ${p.command}`} onClick={() => endProgram(p.id)}>
                <X size={13} />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule px-5 py-2.5">
        <p className="min-w-44 flex-1 truncate text-sm text-muted">
          Started {agoText(shown.started)}
          {task && (
            <>
              {" in "}
              <button
                type="button"
                onClick={() => openTask(task.id)}
                className="link rounded-sm text-text"
              >
                {taskName(task)}
              </button>
            </>
          )}
        </p>
        {shown.running && shown.address && (
          <Button onClick={() => openInBrowser(shown.id)}>
            <ExternalLink size={14} /> Open in the browser
          </Button>
        )}
        {shown.running && (
          <Button onClick={() => endProgram(shown.id)}>
            <Square size={11} fill="currentColor" /> Stop
          </Button>
        )}
      </div>
      <Output key={shown.id} program={shown} />
    </section>
  );
}
