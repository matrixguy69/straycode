import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  api,
  type ModelRecord,
  type TaskUse,
  type Today,
  toAppError,
  type UsageRow,
} from "../lib/api";
import { agoText, count, duration, short } from "../lib/time";
import { ask, loadToday, notify, openServices, openTask } from "../state/actions";
import { modelName, placeOf, shortName, splitModel } from "../state/models";
import { useApp } from "../state/store";
import { LogoOf, Mark } from "./Mark";
import { leftText, renewsText } from "./Meter";
import { Row, selectStyle } from "./settingsUi";
import { Button, linkStyle, MiniCat } from "./ui";

type Sum = Omit<UsageRow, "day" | "model" | "project">;
const zero: Sum = {
  runs: 0,
  requests: 0,
  tokens_read: 0,
  tokens_written: 0,
  write_ms: 0,
  work_ms: 0,
  edits: 0,
  added: 0,
  removed: 0,
  commands: 0,
};

export function addUp(rows: UsageRow[]): Sum {
  const out = { ...zero };
  for (const row of rows) {
    for (const key of Object.keys(zero) as (keyof Sum)[]) out[key] += row[key];
  }
  return out;
}

/** The local date, the same way the backend writes it. */
export const dayOf = (at: Date) =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

/** The last `n` days, oldest first, also those on which nothing happened. */
export function lastDays(n: number, today = new Date()): string[] {
  return Array.from({ length: n }, (_, i) =>
    dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (n - 1 - i))),
  );
}

const ranges = [
  [7, "7 days"],
  [30, "30 days"],
  [90, "90 days"],
  [0, "All"],
] as const;

const measures = {
  tokens: { label: "Tokens", of: (s: Sum) => s.tokens_read + s.tokens_written, show: short },
  time: { label: "Working time", of: (s: Sum) => s.work_ms, show: duration },
  requests: { label: "Requests", of: (s: Sum) => s.requests, show: short },
  runs: { label: "Runs", of: (s: Sum) => s.runs, show: String },
  lines: { label: "Lines changed", of: (s: Sum) => s.added + s.removed, show: short },
};
type Measure = keyof typeof measures;

const dayName = (day: string) =>
  new Date(`${day}T12:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** How it compares with the same number of days before, or null if there is nothing to compare. */
export function change(now: number, before: number): string | null {
  if (!before || !now) return null;
  const by = Math.round((now / before - 1) * 100);
  return by === 0 ? "as before" : by > 999 ? "much more" : `${by > 0 ? "+" : ""}${by} %`;
}

/** Days in a row with work in them: the longest, and the one going on now. */
export function streaks(days: Set<string>, today = new Date()): { longest: number; now: number } {
  const all = lastDays(371, today);
  let longest = 0;
  let run = 0;
  for (const day of all) {
    run = days.has(day) ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  // A day that has only just begun does not end it.
  if (run === 0) {
    for (let i = all.length - 2; i >= 0 && days.has(all[i] ?? ""); i--) run++;
  }
  return { longest, now: run };
}

/** One number of the time chosen, with its course. Choosing it changes the chart. */
function Stat({ id, values, before, on, pick }: StatProps) {
  const { label, show } = measures[id];
  const total = values.reduce((a, b) => a + b, 0);
  const top = Math.max(...values, 1);
  const step = values.length > 1 ? 100 / (values.length - 1) : 100;
  const line = values.map((v, i) => `${(i * step).toFixed(2)},${(26 - (v / top) * 24).toFixed(2)}`);
  const by = change(total, before);
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={pick}
      className="tile relative overflow-hidden rounded-lg border border-rule bg-box px-4 pt-3 pb-8 text-left outline-2 outline-transparent hover:border-edge aria-pressed:outline-text focus-visible:outline-track! focus-visible:outline-offset-2"
    >
      <span className="block text-sm text-muted">{label}</span>
      <span className="block text-xl font-semibold tabular-nums">{show(total)}</span>
      <span className="block h-[18px] text-sm text-muted">{by && `${by} to before`}</span>
      {values.filter(Boolean).length > 1 && (
        <svg
          viewBox="0 0 100 28"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-7 w-full"
        >
          <polygon points={`0,28 ${line.join(" ")} 100,28`} className="fill-track opacity-15" />
          <polyline
            points={line.join(" ")}
            fill="none"
            vectorEffect="non-scaling-stroke"
            strokeWidth="1.5"
            className="stroke-track"
          />
        </svg>
      )}
    </button>
  );
}
interface StatProps {
  id: Measure;
  values: number[];
  before: number;
  on: boolean;
  pick: () => void;
}

/** One bar for each day. One series, so one colour and no legend. */
function Bars({ rows, days, measure }: { rows: UsageRow[]; days: string[]; measure: Measure }) {
  const { of, show, label } = measures[measure];
  const values = days.map((day) => of(addUp(rows.filter((r) => r.day === day))));
  const top = Math.max(...values, 1);
  return (
    <figure className="mt-4">
      <figcaption className="mb-2 flex justify-between text-sm text-muted">
        <span>{label} per day</span>
        <span>Highest: {show(Math.max(...values))}</span>
      </figcaption>
      <div className="relative flex h-44 items-end gap-0.5 border-b border-edge">
        {[0.5, 1].map((part) => (
          <span
            key={part}
            aria-hidden="true"
            style={{ bottom: `${part * 100}%` }}
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-rule"
          />
        ))}
        {values.map((value, i) => (
          <div
            key={days[i]}
            role="img"
            aria-label={`${dayName(days[i] ?? "")}: ${show(value)}`}
            data-tip={`${dayName(days[i] ?? "")}: ${show(value)}`}
            // The whole column reacts, not only the bar.
            className="group relative flex h-full min-w-0 flex-1 items-end justify-center rounded-t-sm answers"
          >
            <div
              className="grow-bar w-full max-w-6 rounded-t-sm bg-track transition-[height,opacity] duration-300 ease-glide group-hover:opacity-80"
              style={{
                height: value ? `max(3px, ${(value / top) * 100}%)` : 0,
                animationDelay: `${Math.min(i * 8, 240)}ms`,
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-sm text-muted">
        <span>{dayName(days[0] ?? "")}</span>
        <span>Today</span>
      </div>
    </figure>
  );
}

function Table({
  title,
  rows,
  by,
}: {
  title: string;
  rows: UsageRow[];
  by: "model" | "project" | "day" | "service";
}) {
  const services = useApp((s) => s.services);
  const key = (r: UsageRow) => (by === "service" ? placeOf(r.model, services) : r[by]);
  const groups = [...new Set(rows.map(key))]
    .map((name) => ({ name, sum: addUp(rows.filter((r) => key(r) === name)) }))
    .sort((a, b) =>
      by === "day"
        ? b.name.localeCompare(a.name)
        : measures.tokens.of(b.sum) - measures.tokens.of(a.sum),
    );
  const cell = "py-2 pl-4 text-right tabular-nums";
  return (
    <div className="mt-8 overflow-x-auto">
      <table className="w-full">
        <thead className="text-sm text-muted">
          <tr className="border-b border-rule">
            <th className="py-2 text-left font-normal">{title}</th>
            {["Runs", "Requests", "Read", "Written", "Speed", "Lines", "Time"].map((h) => (
              <th key={h} className={`${cell} font-normal`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.slice(0, 31).map(({ name, sum }) => (
            <tr key={name} className="border-b border-rule">
              <td
                className="max-w-48 truncate py-2"
                data-tip={by === "model" ? modelName(name) : by === "day" ? undefined : name}
              >
                {by === "day" ? dayName(name) : by === "model" ? modelName(name) : name}
              </td>
              <td className={cell}>{sum.runs}</td>
              <td className={cell}>{short(sum.requests)}</td>
              <td className={cell}>{short(sum.tokens_read)}</td>
              <td className={cell}>{short(sum.tokens_written)}</td>
              <td className={cell}>{speed(sum)}</td>
              <td className={cell}>
                <span className="text-added">+{short(sum.added)}</span>{" "}
                <span className="text-removed">-{short(sum.removed)}</span>
              </td>
              <td className={cell}>{duration(sum.work_ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Only from runs where the time was measured. */
const speed = (s: { tokens_written: number; write_ms: number }) =>
  s.write_ms > 0 ? `${(s.tokens_written / (s.write_ms / 1000)).toFixed(1)}/s` : "Not known";

const sources = {
  reported: ["Reported", "The service itself said so"],
  estimated: [
    "Estimated",
    "Worked out from what this app used and the published free amount. Use in other apps is not in it",
  ],
  unknown: ["Not known", "The service does not say how much is left, so the app doesn't either"],
  none: ["No limit", "It runs on this PC"],
} as const;

export function Usage() {
  const [all, setAll] = useState<UsageRow[] | null>(null);
  const [range, setRange] = useState<number>(30);
  const [measure, setMeasure] = useState<Measure>("tokens");
  const [numbers, setNumbers] = useState(false);
  const [only, setOnly] = useState({ service: "", model: "", project: "" });
  const services = useApp((s) => s.services);
  const tasks = useTasks(range);
  useEffect(() => {
    api.usage().then(setAll, (e) => notify(toAppError(e).message, "error"));
  }, []);
  const days = useMemo(() => {
    if (range) return lastDays(range);
    const first = all?.map((r) => r.day).sort()[0];
    const span = first
      ? Math.round((Date.now() - new Date(`${first}T00:00`).getTime()) / 86_400_000) + 1
      : 7;
    return lastDays(Math.min(365, Math.max(7, span)));
  }, [range, all]);
  if (!all) return <span className="shuttle block" />;
  const place = (r: UsageRow) => splitModel(r.model).service ?? "ollama";
  const chosen = all.filter(
    (r) =>
      (!only.service || place(r) === only.service) &&
      (!only.model || r.model === only.model) &&
      (!only.project || r.project === only.project),
  );
  const from = days[0] ?? "";
  const rows = chosen.filter((r) => r.day >= from);
  // The same number of days before that, to compare with.
  const start = range ? (lastDays(range * 2)[0] ?? "") : "";
  const before = addUp(range ? chosen.filter((r) => r.day < from && r.day >= start) : []);
  const byDay = days.map((day) => addUp(rows.filter((r) => r.day === day)));
  const inTime = all.filter((r) => r.day >= from);
  const options = (of: (r: UsageRow) => string, name: (id: string) => string) =>
    [...new Set(inTime.map(of))].sort().map((id): [string, string] => [id, name(id)]);
  const pick = (key: keyof typeof only) => (id: string) => setOnly({ ...only, [key]: id });
  const sum = addUp(rows);
  const projects = [...new Set(rows.map((r) => r.project))]
    .map((name): Shared => {
      const s = addUp(rows.filter((r) => r.project === name));
      return {
        id: name,
        name,
        note: `${count(s.runs, "run")}, ${count(s.edits, "edit")}, +${short(s.added)} -${short(s.removed)} lines`,
        tokens: measures.tokens.of(s),
      };
    })
    .sort((a, b) => b.tokens - a.tokens);
  const free = !only.service && !only.model && !only.project;
  const reset = async () => {
    const answer = await ask({
      title: "Delete the usage history?",
      body: "All counts start again at zero. Tasks and files are not touched.",
      actions: [{ id: "delete", label: "Delete", kind: "danger" }],
    });
    if (!answer) return;
    await api.clearUsage().then(
      () => {
        setAll([]);
        void loadToday();
      },
      (e) => notify(toAppError(e).message, "error"),
    );
  };
  return (
    <div data-setting="" className="@container">
      <FreeToday />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="mr-auto font-semibold">Over time</h3>
        <Filter
          label="Service"
          all="All services"
          value={only.service}
          options={options(place, (id) => placeOf(id === "ollama" ? "x" : `${id}::x`, services))}
          pick={pick("service")}
        />
        <Filter
          label="Model"
          all="All models"
          value={only.model}
          options={options((r) => r.model, modelName)}
          pick={pick("model")}
        />
        <Filter
          label="Project"
          all="All projects"
          value={only.project}
          options={options((r) => r.project, String)}
          pick={pick("project")}
        />
        <div
          role="group"
          aria-label="Time"
          className="slides flex rounded-md bg-fill/60 p-1 [--pill:var(--fill-hover)]"
        >
          {ranges.map(([n, label]) => (
            <button
              key={n}
              type="button"
              aria-pressed={range === n}
              onClick={() => setRange(n)}
              className="h-6 rounded-sm px-2 text-muted answers hover:text-text active:scale-[0.97] aria-pressed:bg-fill-hover aria-pressed:text-text"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="grid justify-items-center gap-3 rounded-lg border border-dashed border-edge py-12 text-center">
          <MiniCat coat="scout" size={3} />
          <p className="font-medium">Nothing here yet</p>
          <p className="max-w-80 text-pretty text-muted">
            Run a task, and its tokens, time and changed lines show up here.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-3 @max-2xl:grid-cols-2">
            {(["tokens", "requests", "lines", "time"] as const).map((id) => (
              <Stat
                key={id}
                id={id}
                values={byDay.map(measures[id].of)}
                before={measures[id].of(before)}
                on={measure === id}
                pick={() => setMeasure(id)}
              />
            ))}
          </div>
          <Bars rows={rows} days={days} measure={measure} />
          <p className="mt-3 text-sm text-pretty text-muted">
            {[
              `Tokens read ${short(sum.tokens_read)}, written ${short(sum.tokens_written)}`,
              count(sum.runs, "run"),
              count(sum.edits, "edit"),
              count(sum.commands, "command"),
              sum.write_ms > 0 && `${speed(sum).replace("/s", "")} tokens a second`,
            ]
              .filter(Boolean)
              .join(", ")}
            .{" "}
            <button
              type="button"
              aria-expanded={numbers}
              onClick={() => setNumbers(!numbers)}
              className={linkStyle}
            >
              {numbers ? "Hide the numbers" : "Show all numbers"}
            </button>
          </p>
          {numbers && (
            <div className="fade-in">
              <Table title="Model" rows={rows} by="model" />
              <Table title="Where the model runs" rows={rows} by="service" />
              <Table title="Project" rows={rows} by="project" />
              <Table title="Day" rows={rows} by="day" />
            </div>
          )}
          <Year rows={chosen} />
          <ModelCards rows={rows} />
          <div className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 @max-lg:grid-cols-1">
            <Shares title="Projects" all={projects} />
            {free && <Shares title="Biggest tasks" all={tasks} />}
          </div>
        </>
      )}
      <p className="mt-8 text-pretty text-muted">
        Tokens are counted by the service or program that ran the model, the rest by this app. All
        of it is kept on this PC only.
      </p>
      <div className="mt-2">
        <Row label="Delete the usage history" hint="Starts all counts again at zero.">
          <Button disabled={!all.length} onClick={reset}>
            Delete
          </Button>
        </Row>
      </div>
    </div>
  );
}

/** Narrows everything below it down to one service, model or project. */
function Filter({
  label,
  all,
  value,
  options,
  pick,
}: {
  label: string;
  all: string;
  value: string;
  options: [id: string, name: string][];
  pick: (id: string) => void;
}) {
  if (options.length < 2) return null;
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => pick(e.target.value)}
      className={`${selectStyle} max-w-44!`}
    >
      <option value="">{all}</option>
      {options.map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

/** What is left of a free amount, as a ring that empties. */
function Ring({ gone, children }: { gone: number | null; children: ReactNode }) {
  const round = 2 * Math.PI * 20;
  const left = 1 - Math.min(1, gone ?? 0);
  const colour =
    gone === null
      ? "stroke-edge"
      : gone >= 1
        ? "stroke-danger"
        : gone > 0.8
          ? "stroke-warn"
          : "stroke-track";
  return (
    <span className="relative grid size-12 shrink-0 place-items-center" aria-hidden="true">
      <svg viewBox="0 0 48 48" aria-hidden="true" className="absolute inset-0 -rotate-90">
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          strokeWidth="4"
          className={gone !== null && gone >= 1 ? "stroke-danger opacity-60" : "stroke-fill"}
        />
        {gone !== null && left > 0 && (
          <circle
            cx="24"
            cy="24"
            r="20"
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${left * round} ${round}`}
            className={`${colour} transition-[stroke-dasharray] duration-500 ease-glide`}
          />
        )}
      </svg>
      {children}
    </span>
  );
}

/** One service today: what is left, how sure that is, and how it went. */
function Service({ today, now }: { today: Today; now: number }) {
  const services = useApp((s) => s.services);
  const { meter, last_problem: problem } = today;
  const service = services?.connected.find((c) => c.id === today.service);
  const local = today.service === "ollama" || !!service?.local;
  const [label, meaning] = sources[meter ? meter.source : local ? "none" : "unknown"];
  // Over once an answer came after it, and the ring says already that it is used up.
  const trouble =
    problem &&
    problem.kind !== "used_up" &&
    problem.at > (today.last_good ?? 0) &&
    now - problem.at < 86_400_000;
  const name = service?.name ?? "Ollama";
  const facts = [
    today.requests ? count(today.requests, "request") : "Not used today",
    today.requests > 0 && `${short(today.tokens_read + today.tokens_written)} tokens`,
    today.failed > 0 && `${today.failed} failed`,
  ].filter((t): t is string => !!t);
  return (
    <li aria-label={name} className="fade-in rounded-lg border border-rule bg-box p-4">
      <div className="flex items-center gap-3">
        <Ring gone={meter ? meter.share : null}>
          <LogoOf id={today.service} size={18} />
        </Ring>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <span className="min-w-0 truncate font-medium" data-tip={name}>
              {name}
            </span>
            <span
              data-tip={meaning}
              className="shrink-0 rounded-sm bg-fill px-1.5 text-xs text-muted"
            >
              {label}
            </span>
          </p>
          {meter && <p className="font-medium tabular-nums">{leftText(meter)}</p>}
          <p className="text-sm text-muted">{facts.join(", ")}</p>
          {meter && (
            <p className="text-sm text-muted tabular-nums">
              {renewsText(meter, now) ?? "It does not say when it is renewed"}
            </p>
          )}
        </div>
      </div>
      {trouble && problem && (
        <p className="selectable mt-2 line-clamp-3 text-sm break-words text-warn">
          Last problem, {agoText(problem.at, now)}: {problem.text}
        </p>
      )}
    </li>
  );
}

function FreeToday() {
  const today = useApp((s) => s.today);
  const connected = useApp((s) => s.services?.connected.length ?? 0);
  const ollama = useApp((s) => s.ollama?.state === "running");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    // OpenRouter can be asked what is left. The others are worked out here.
    const ask = api.serviceAccount("openrouter").then(
      () => {},
      () => {},
    );
    void ask.then(loadToday);
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // Models on this PC come last, and only for those who use them.
  const shown = [
    ...today.filter((t) => t.service !== "ollama"),
    ...today.filter((t) => t.service === "ollama" && (ollama || t.requests > 0)),
  ];
  return (
    <section aria-label="Today" className="mb-8">
      <h3 className="mb-3 font-semibold">Left for today</h3>
      {shown.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 @max-lg:grid-cols-1">
          {shown.map((t) => (
            <Service key={t.service} today={t} now={now} />
          ))}
        </ul>
      )}
      {connected === 0 && (
        <p className="mt-2 text-pretty text-muted">
          Connect a service to get free use of bigger models.{" "}
          <button type="button" onClick={openServices} className={linkStyle}>
            Services
          </button>
        </p>
      )}
    </section>
  );
}

/** Every day of the last year as a square: the more work, the stronger. */
function Year({ rows }: { rows: UsageRow[] }) {
  const { weeks, active, run } = useMemo(() => {
    const amount = new Map<string, number>();
    for (const r of rows) {
      amount.set(r.day, (amount.get(r.day) ?? 0) + r.tokens_read + r.tokens_written);
    }
    const top = Math.max(...amount.values(), 1);
    const today = new Date();
    // Whole weeks, the last one up to today.
    const all = lastDays(51 * 7 + ((today.getDay() + 6) % 7) + 1, today).map((day) => {
      const n = amount.get(day) ?? 0;
      return { day, n, step: n ? Math.max(1, Math.ceil(Math.sqrt(n / top) * 4)) : 0 };
    });
    const worked = new Set([...amount].filter(([, n]) => n > 0).map(([day]) => day));
    return {
      weeks: Array.from({ length: 52 }, (_, i) => all.slice(i * 7, i * 7 + 7)),
      active: worked.size,
      run: streaks(worked, today),
    };
  }, [rows]);
  return (
    <figure className="mt-8">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="font-semibold">Your year</h3>
        <span className="text-sm text-muted">
          {count(active, "active day")}
          {run.now > 1 && `, ${run.now} in a row now`}
          {run.longest > run.now && run.longest > 1 && `, longest ${run.longest} in a row`}
        </span>
      </figcaption>
      <div
        role="img"
        aria-label={`${count(active, "active day")} in the last year`}
        className="flex justify-end gap-[3px] overflow-hidden"
      >
        {weeks.map((week) => (
          <span key={week[0]?.day} className="grid min-w-[10px] flex-1 content-start gap-[3px]">
            {week.map((d) => (
              <span
                key={d.day}
                data-tip={`${dayName(d.day)}: ${d.n ? `${short(d.n)} tokens` : "nothing"}`}
                style={
                  d.step
                    ? {
                        background: `color-mix(in oklab, var(--track) ${10 + d.step * 22}%, var(--box))`,
                      }
                    : undefined
                }
                className="aspect-square w-full rounded-sm bg-fill/70 transition-transform hover:scale-125"
              />
            ))}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** The models used, with how they did in the user's own tasks. */
function ModelCards({ rows }: { rows: UsageRow[] }) {
  const services = useApp((s) => s.services);
  const [records, setRecords] = useState<ModelRecord[]>([]);
  useEffect(() => {
    api.modelRecords().then(setRecords, () => setRecords([]));
  }, []);
  const all = [...new Set(rows.map((r) => r.model))]
    .map((model) => ({ model, sum: addUp(rows.filter((r) => r.model === model)) }))
    .sort((a, b) => measures.tokens.of(b.sum) - measures.tokens.of(a.sum));
  const whole = all.reduce((n, m) => n + measures.tokens.of(m.sum), 0) || 1;
  return (
    <section className="mt-8">
      <h3 className="font-semibold">Models</h3>
      <p className="mb-3 text-sm text-muted">
        How they did in your own tasks. A few runs say little about a model.
      </p>
      <ul aria-label="Models" className="grid grid-cols-2 gap-3 @max-lg:grid-cols-1">
        {all.slice(0, 12).map(({ model, sum }) => {
          const r = records.find((r) => r.model === model);
          const id = splitModel(model).service ?? "ollama";
          const share = measures.tokens.of(sum) / whole;
          const facts: [string, string][] = [
            ["Finished", r ? `${r.done} of ${r.runs}` : "Not known"],
            ["Tests passed", r?.tested ? `${r.passed} of ${r.tested}` : "No tests"],
            ["Usual time", r ? duration(r.seconds * 1000) : "Not known"],
            ["Speed", speed(sum)],
          ];
          return (
            <li key={model} className="rounded-lg border border-rule bg-box p-4">
              <div className="flex items-center gap-3">
                <Mark id={id} name={placeOf(model, services)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium" data-tip={modelName(model)}>
                    {shortName(model, services)}
                  </p>
                  <p className="truncate text-sm text-muted" data-tip={placeOf(model, services)}>
                    {placeOf(model, services)}
                  </p>
                </div>
                <span className="shrink-0 text-right text-sm text-muted tabular-nums">
                  {short(measures.tokens.of(sum))} tokens
                </span>
              </div>
              <Share of={share} />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {facts.map(([name, value]) => (
                  <div key={name} className="flex justify-between gap-2">
                    <dt className="text-muted">{name}</dt>
                    <dd className="tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const Share = ({ of }: { of: number }) => (
  <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-full bg-fill">
    <span
      className="block h-full rounded-full bg-track"
      style={{ width: `max(4px, ${of * 100}%)` }}
    />
  </span>
);

/** A short list with a bar for each: projects, or the tasks that used the most. */
function Shares({ title, all }: { title: string; all: Shared[] }) {
  if (!all.length) return null;
  const top = Math.max(...all.map((a) => a.tokens), 1);
  return (
    <section className="min-w-0">
      <h3 className="mb-2 font-semibold">{title}</h3>
      <ul aria-label={title}>
        {all.slice(0, 6).map((a) => {
          const body = (
            <>
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate" data-tip={a.name}>
                  {a.name}
                </span>
                <span className="shrink-0 text-sm text-muted tabular-nums">{short(a.tokens)}</span>
              </span>
              <span className="mt-0.5 block truncate text-sm text-muted" data-tip={a.note}>
                {a.note}
              </span>
              <span className="-mt-1 block">
                <Share of={a.tokens / top} />
              </span>
            </>
          );
          return (
            <li key={a.id}>
              {a.open ? (
                <button
                  type="button"
                  onClick={a.open}
                  className="-mx-2 block w-[calc(100%+16px)] rounded-md p-2 text-left answers"
                >
                  {body}
                </button>
              ) : (
                <div className="py-2">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
interface Shared {
  id: string | number;
  name: string;
  note: string;
  tokens: number;
  open?: () => void;
}

/** The tasks that used the most. */
function useTasks(days: number): Shared[] {
  const [all, setAll] = useState<TaskUse[]>([]);
  const own = useApp((s) => s.tasks);
  useEffect(() => {
    api.usageTasks(days).then(setAll, () => setAll([]));
  }, [days]);
  return all.map((t) => {
    const here = own.some((o) => o.id === t.task);
    return {
      id: t.task,
      name: t.name,
      note: `${here ? "" : `${t.project}, `}${count(t.requests, "request")}, ${agoText(t.last)}`,
      tokens: t.tokens_read + t.tokens_written,
      ...(here ? { open: () => openTask(t.task) } : {}),
    };
  });
}
