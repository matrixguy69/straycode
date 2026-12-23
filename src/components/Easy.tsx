import { hasFolder, useApp } from "../state/store";
import { Library, Starters } from "./Places";
import { Playroom } from "./Playroom";
import { Street } from "./Street";
import { Thread } from "./Thread";

/**
 * The app for everybody who did not say "I can code": the street, one game or
 * page at a time, and plain conversations. No lists, no files, no numbers.
 */
export function Easy() {
  const view = useApp((s) => s.view);
  const folder = useApp(hasFolder);
  const project = useApp((s) => s.project?.id);
  const task = useApp((s) => s.tasks.find((t) => t.id === s.task));
  if (view === "library" || view === "starters")
    return (
      <main
        key={view}
        className="page-in @container h-full min-w-0 flex-1 overflow-y-auto bg-stage"
      >
        {view === "library" ? <Library /> : <Starters />}
      </main>
    );
  if (folder) return <Playroom key={project} />;
  if (task)
    return (
      <main className="@container relative isolate h-full min-w-0 flex-1 bg-stage">
        <Thread key={task.id} task={task} />
      </main>
    );
  return <Street />;
}
