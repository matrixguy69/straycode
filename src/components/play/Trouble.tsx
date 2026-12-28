import { api, type Run, toAppError } from "../../lib/api";
import { plainTrouble } from "../../lib/playSteps";
import { limitOf } from "../../lib/thinking";
import { loadServices, notify, pickModel } from "../../state/actions";
import { goToVersion, startRun } from "../../state/agent";
import {
  AUTO,
  findModel,
  needsConnecting,
  needsTraining,
  offersAuto,
  useModels,
} from "../../state/models";
import { mayStart, set, settled, useApp } from "../../state/store";
import { Button } from "../ui";
import { Exact, Exactly } from "./PlainQuestion";

/** A run that did not end well, and what can be done now. */
export function Trouble({
  task,
  run,
  back = null,
}: {
  task: number;
  run: Run;
  /** The version that worked, if there is one to go back to. */
  back?: number | null;
}) {
  const idle = useApp((s) => mayStart(s, task));
  const still = useApp((s) => settled(s, task));
  const router = useApp((s) => s.services?.connected.find((c) => c.router));
  const canAuto = !!findModel(useModels(), AUTO)?.usable;
  const { title, text } = plainTrouble(run);
  const key = needsConnecting(run);
  const today = useApp((s) => s.today);
  const limit = limitOf(run, today);
  const learns = needsTraining(run, router) && router;
  const other = offersAuto(run) && canAuto;
  const stuck = run.state === "stuck";
  const main = key || !!limit || learns || other || (stuck && back !== null);
  return (
    <section aria-label={title} className="rise my-3 rounded-lg border border-rule bg-raised p-4">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-1 text-pretty text-muted">
        {learns
          ? "Most free helpers only answer if they may learn from what you write. Is that all right?"
          : text}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {stuck && back !== null && (
          <Button kind="primary" disabled={!still} onClick={() => goToVersion(task, back)}>
            Go back to the version that worked
          </Button>
        )}
        {stuck && (
          <Button
            kind={main ? "plain" : "primary"}
            disabled={!idle}
            onClick={() =>
              startRun(task, "That did not work. Try it another way, as simple as possible.")
            }
          >
            Try another way
          </Button>
        )}
        {limit && (
          <Button kind="primary" onClick={() => set({ limit: { task, ...limit } })}>
            See the ways on
          </Button>
        )}
        {key && (
          <Button
            kind="primary"
            onClick={() => set({ connecting: run.model.split("::")[0] ?? null })}
          >
            Connect again
          </Button>
        )}
        {learns && (
          <Button
            kind="primary"
            disabled={!idle}
            onClick={async () => {
              await api
                .serviceRules(learns.id, learns.paid, true)
                .catch((e) => notify(toAppError(e).message, "error"));
              await loadServices();
              await startRun(task);
            }}
          >
            Yes, that is all right
          </Button>
        )}
        {other && (
          <Button
            kind={learns ? "plain" : "primary"}
            disabled={!idle}
            onClick={async () => {
              await pickModel(String(task), AUTO);
              await startRun(task);
            }}
          >
            Let another helper try
          </Button>
        )}
        {!stuck && (
          <Button kind={main ? "plain" : "primary"} disabled={!idle} onClick={() => startRun(task)}>
            Go on
          </Button>
        )}
      </div>
      {run.note && !["stopped", "interrupted"].includes(run.state) && (
        <Exactly>
          <Exact text={run.note} />
        </Exactly>
      )}
    </section>
  );
}
