import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, toAppError, type ModelView as View } from "../lib/api";
import { AUTO, leavesPc, placeOf } from "../state/models";
import { agentOptions } from "../state/settings";
import { get, set, useApp } from "../state/store";
import { useModal } from "./Overlays";
import { IconButton } from "./ui";

const names = {
  system: "Rules and project, from the app",
  user: "You, or the app for you",
  assistant: "The model",
  tool: "Result",
};

/** Everything that is sent to the model for a task, word for word. */
export function ModelView({ task }: { task: number }) {
  const project = useApp((s) => s.project?.id);
  const model = useApp((s) => s.tasks.find((t) => t.id === task)?.model) ?? "";
  const services = useApp((s) => s.services);
  const [place, away] = [placeOf(model, services), leavesPc(model, services)];
  const ref = useModal();
  const [view, setView] = useState<View | string | null>(null);
  const close = () => set({ modelView: null });
  useEffect(() => {
    if (project === undefined) return;
    api
      .modelView(project, task, agentOptions(get().settings))
      .then(setView, (e) => setView(toAppError(e).message));
  }, [project, task]);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape and the button close it too
    <dialog
      ref={ref}
      aria-labelledby="model-view"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === ref.current && close()}
      className="float-in m-auto h-[80vh] w-[820px] max-w-[92vw] overflow-hidden rounded-lg border border-rule bg-stage p-0 text-text shadow-float outline-none"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start gap-4 border-b border-rule p-4">
          <div className="min-w-0 flex-1">
            <h2 id="model-view" className="text-md font-semibold">
              What the model gets
            </h2>
            <p className="mt-1 text-muted">
              {model === AUTO
                ? `This text goes to the model that Free Auto picks${away ? `. That can be at ${place}` : ", on this PC"}.`
                : place === "Ollama"
                  ? "This text goes to Ollama on this PC with the next question, and nowhere else."
                  : `This text goes to ${place}${away ? ", so it leaves this PC," : " on this PC"} with the next question.`}
              {view &&
                typeof view === "object" &&
                ` It also gets the descriptions of ${view.tools.length} tools.`}
            </p>
          </div>
          <IconButton label="Close" onClick={close}>
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {view === null && <span className="shuttle block" />}
          {typeof view === "string" && <p className="p-5 text-danger">{view}</p>}
          {view && typeof view === "object" && (
            <ol>
              {view.messages.map((m, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
                <li key={i} className="border-b border-rule px-4 py-3">
                  <p className="text-sm text-muted">
                    {names[m.role]}
                    {m.tool && ` of ${m.tool}`}
                  </p>
                  <pre className="selectable mt-1 max-h-72 overflow-y-auto font-mono text-sm leading-5 break-words whitespace-pre-wrap">
                    {m.content}
                    {m.calls?.map(
                      (c) => `${m.content ? "\n" : ""}${c.name} ${JSON.stringify(c.args)}\n`,
                    )}
                  </pre>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </dialog>
  );
}
