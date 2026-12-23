import { useEffect, useId, useState } from "react";
import { api, type ModelView, type Run, type Task } from "../lib/api";
import { short } from "../lib/time";
import { changeSettings } from "../state/actions";
import { makeRoom } from "../state/agent";
import { shortName } from "../state/models";
import { agentOptions } from "../state/settings";
import { get, set, useApp } from "../state/store";
import { leftText, MeterBar, renewsText } from "./Meter";
import { Popover } from "./Popover";
import { Button, Switch } from "./ui";

/** What fills the model's memory, each with its colour in the bar. */
const parts: [keyof ModelView["parts"], string, string][] = [
  ["results", "Files and command output", "bg-track"],
  ["answers", "The model's answers", "bg-added"],
  ["user", "Your messages", "bg-warn"],
  ["rules", "Rules, notes and file list", "bg-muted"],
  ["tools", "Its tools", "bg-edge"],
];

/** From here the meter warns; at 78 % older results are left out. */
const NEARLY = 0.65;
const AUTOMATIC = 78;

function Ring({ share }: { share: number }) {
  const around = 2 * Math.PI * 5.5;
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="-rotate-90">
      <circle cx="7" cy="7" r="5.5" fill="none" stroke="var(--edge)" strokeWidth="2" />
      <circle
        cx="7"
        cy="7"
        r="5.5"
        fill="none"
        stroke={share >= NEARLY ? "var(--warn)" : "var(--muted)"}
        strokeWidth="2"
        strokeDasharray={`${Math.min(1, share) * around} ${around}`}
        className="transition-[stroke-dasharray] duration-300"
      />
    </svg>
  );
}

/** What is left today at the services in use. */
function LeftToday() {
  const services = useApp((s) => s.services);
  const today = useApp((s) => s.today);
  const all = (services?.connected ?? []).flatMap((c) => {
    const meter = today.find((t) => t.service === c.id)?.meter;
    return meter ? [{ name: c.name, id: c.id, meter }] : [];
  });
  if (!all.length) return null;
  return (
    <section aria-label="Free use today" className="border-t border-rule p-4">
      <h3 className="mb-2 font-semibold">Free use today</h3>
      <ul className="grid gap-2.5">
        {all.map((a) => (
          <li key={a.id} className="grid gap-1">
            <span className="flex justify-between gap-4">
              <span className="truncate">{a.name}</span>
              <span className="shrink-0 text-muted tabular-nums">{leftText(a.meter)}</span>
            </span>
            <MeterBar meter={a.meter} />
            {renewsText(a.meter) && (
              <span className="text-sm text-muted">{renewsText(a.meter)}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Details({ task, run, close }: { task: Task; run: Run; close: () => void }) {
  const project = useApp((s) => s.project?.id);
  const running = useApp((s) => s.running.includes(task.id));
  const services = useApp((s) => s.services);
  const story = useApp((s) => s.settings.modelSummary);
  const [view, setView] = useState<ModelView | null>(null);
  const id = useId();
  const [making, setMaking] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: counted again after each answer
  useEffect(() => {
    if (project === undefined) return;
    api.modelView(project, task.id, agentOptions(get().settings)).then(setView, close);
  }, [project, task.id, run.filled, making, close]);
  const sum = view ? parts.reduce((n, [key]) => n + view.parts[key], 0) : 0;
  const share = Math.round((sum / run.context) * 100);
  // What compacting can shrink. Rules and tools always go along.
  const loose = view ? view.parts.results + view.parts.answers + view.parts.user : 0;
  return (
    <>
      <section className="p-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-semibold">Context</h2>
          <p className="text-muted tabular-nums">
            {short(sum)} of {short(run.context)} tokens, {share} %
          </p>
        </div>
        <div aria-hidden="true" className="relative mt-3">
          <div className="flex h-2 gap-px overflow-hidden rounded-full bg-fill">
            {view &&
              parts.map(([key, , colour]) => (
                <div
                  key={key}
                  className={`h-full transition-[width] duration-300 ${colour}`}
                  style={{ width: `${(view.parts[key] / run.context) * 100}%` }}
                />
              ))}
          </div>
          <span className="absolute -top-0.5 h-3 w-px bg-text" style={{ left: `${AUTOMATIC}%` }} />
        </div>
        <dl className="mt-3.5 grid gap-1.5">
          {parts.map(([key, label, colour]) => (
            <div key={key} className="flex items-center gap-2.5">
              <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${colour}`} />
              <dt className="min-w-0 flex-1 truncate text-muted">{label}</dt>
              <dd className="tabular-nums">{view ? short(view.parts[key]) : ""}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm text-pretty text-muted">
          What {shortName(run.model, services)} gets with your next message, estimated.{" "}
          {share >= NEARLY * 100
            ? "Nearly full. Compact now to choose the moment yourself."
            : `It compacts by itself at ${AUTOMATIC} %.`}
        </p>
      </section>
      <section aria-label="Compact" className="grid gap-3 border-t border-rule p-4">
        <label htmlFor={id} className="flex items-center justify-between gap-6">
          <span>
            Let the model write the summary
            <span className="block text-sm text-muted">Keeps more, takes one more request</span>
          </span>
          <Switch
            id={id}
            checked={story}
            onChange={(e) => changeSettings({ modelSummary: e.target.checked })}
          />
        </label>
        <div className="flex gap-2">
          <Button
            kind="primary"
            className="flex-1"
            disabled={running || making || loose < 200}
            onClick={async () => {
              setMaking(true);
              await makeRoom(task.id);
              setMaking(false);
            }}
          >
            {making ? "Compacting…" : "Compact now"}
          </Button>
          <Button
            onClick={() => {
              close();
              set({ modelView: task.id });
            }}
          >
            See the text
          </Button>
        </div>
      </section>
      <LeftToday />
    </>
  );
}

/** How full the model's memory was with the last answer, and what to do about it. */
export function ContextMeter({ task, run }: { task: Task; run: Run }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [close] = useState(() => () => setAt(null));
  const share = (run.filled ?? 0) / run.context;
  const percent = Math.round(share * 100);
  return (
    <>
      <button
        type="button"
        data-opens="context"
        aria-haspopup="dialog"
        aria-expanded={!!at}
        aria-label={`Context: ${percent} % full${share >= NEARLY ? ", nearly full" : ""}`}
        data-tip={at ? undefined : "Context and limits"}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.right - 340, y: box.top - 8 });
        }}
        className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-sm tabular-nums transition-colors hover:bg-hover hover:text-text aria-expanded:bg-hover aria-expanded:text-text ${share >= NEARLY ? "text-warn" : "text-muted"}`}
      >
        <Ring share={share} />
        {percent} %
      </button>
      {at && (
        <Popover label="Context" name="context" {...at} width={340} close={close}>
          <Details task={task} run={run} close={close} />
        </Popover>
      )}
    </>
  );
}
