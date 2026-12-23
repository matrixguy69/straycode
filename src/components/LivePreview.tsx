import {
  ExternalLink,
  Globe,
  History,
  Monitor,
  MousePointer2,
  RotateCw,
  Smartphone,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Run, type Step, toAppError } from "../lib/api";
import { versions } from "../lib/finish";
import { readPoint } from "../lib/point";
import { changeDraft, focusComposer, notify } from "../state/actions";
import { goToVersion } from "../state/agent";
import { get, settled, useApp } from "../state/store";
import { Shot } from "./Pictures";
import { openInBrowser } from "./Programs";
import { IconButton } from "./ui";

const none: Step[] = [];
const isPage = (path: string) => /\.html?$/i.test(path);

/** The page most people mean: index.html, the one closest to the top. */
export const firstPage = (files: string[]) =>
  [...files.filter(isPage)].sort((a, b) => {
    const rank = (p: string) =>
      (/(^|\/)index\.html?$/i.test(p) ? 0 : 1000) + p.split("/").length * 10 + p.length / 1000;
    return rank(a) - rank(b);
  })[0] ?? null;

/** Counts how often the agent changed files here, so the page can follow. */
const changes = (steps: Step[]) =>
  steps.reduce(
    (n, { body: b }) =>
      n +
      (b.kind === "tool" && b.state === "done" && (b.files?.length || b.touched?.length) ? 1 : 0),
    0,
  );

const noIds: number[] = [];
const noRuns: Run[] = [];

/** How it looked after each message, small, with one click back or forth. */
function Versions({ task }: { task: number }) {
  const history = useApp((s) => s.histories[task]);
  const free = useApp((s) => settled(s, task));
  const [going, setGoing] = useState<number | null>(null);
  const end = useRef<HTMLUListElement>(null);
  const { all, now } = useMemo(
    () =>
      versions(
        history?.runs ?? noRuns,
        history?.steps ?? none,
        history?.undoable ?? noIds,
        history?.undone ?? noIds,
      ),
    [history],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new one is at the end
  useEffect(() => {
    if (end.current) end.current.scrollLeft = end.current.scrollWidth;
  }, [all.length]);
  if (all.length < 2) return null;
  return (
    <section
      aria-label="Versions"
      className="flex shrink-0 items-center gap-3 border-t border-rule py-2.5 pl-3.5"
    >
      <h2 className="shrink-0 text-sm text-muted">Versions</h2>
      <ul ref={end} className="flex min-w-0 flex-1 gap-2.5 overflow-x-auto px-0.5 pr-3.5 pb-0.5">
        {all.map((v) => (
          <li key={v.run} className="w-24 shrink-0">
            <button
              type="button"
              aria-current={v.run === now ? "true" : undefined}
              aria-label={`Go to version: ${v.name}`}
              data-tip={v.run === now ? "This is how it is now" : v.name}
              disabled={!free || going !== null || v.run === now}
              onClick={async () => {
                setGoing(v.run);
                await goToVersion(task, v.run);
                setGoing(null);
              }}
              className="group block w-full text-left text-xs text-muted transition-opacity enabled:hover:text-text aria-[current=true]:text-text"
            >
              <span
                className={`block overflow-hidden rounded-md border transition-colors ${
                  v.run === now
                    ? "border-track ring-1 ring-track"
                    : "border-edge/60 group-enabled:group-hover:border-edge"
                } ${going === v.run ? "pulse" : ""}`}
              >
                {v.picture ? (
                  <Shot name={v.picture} label="" />
                ) : (
                  <span className="grid aspect-[16/10] place-items-center bg-raised">
                    <History size={15} strokeWidth={1.75} />
                  </span>
                )}
              </span>
              <span className="mt-1 block truncate">{v.run === now ? "Now" : v.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The project's web page, as it looks right now. */
export function LivePreview() {
  const project = useApp((s) => s.project?.id);
  const task = useApp((s) => s.tasks.find((t) => t.id === s.task));
  const steps = useApp((s) => (s.task ? s.histories[s.task]?.steps : undefined)) ?? none;
  const programs = useApp((s) => s.programs);
  const closed = useApp((s) => s.settings.closed);
  const servers = programs.filter((p) => p.running && p.address);
  const [pages, setPages] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [phone, setPhone] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  // Only a task with its own copy has pages of its own.
  const place = task?.copy ? task.id : null;
  // Going to another version changes the files as well.
  const applied = useApp((s) => (s.task ? s.histories[s.task]?.undoable.join() : "") ?? "");
  const version = useMemo(() => `${changes(steps)} ${applied}`, [steps, applied]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a change may add a page
  useEffect(() => {
    if (project === undefined) return;
    api.indexFiles(project).then(
      ({ files }) => setPages(files.filter(isPage).slice(0, 200)),
      () => setPages([]),
    );
  }, [project, version]);

  const server = servers.find((p) => `server-${p.id}` === chosen) ?? (chosen ? null : servers[0]);
  const made = steps.flatMap(({ body: b }) =>
    b.kind === "tool" ? (b.files ?? []).map((f) => f.path).filter(isPage) : [],
  );
  // What this task made comes first: it is what the user wants to see.
  const page =
    server || !pages
      ? null
      : chosen && pages.includes(chosen)
        ? chosen
        : (firstPage(made.filter((p) => pages.includes(p))) ?? firstPage(pages));
  const running = server?.address ?? null;

  useEffect(() => {
    if (running) return setAddress(running);
    if (project === undefined || !page) return setAddress(null);
    api
      .previewAddress(project, place, page, closed)
      .then(setAddress, (e) => notify(toAppError(e).message, "error"));
  }, [project, place, page, closed, running]);

  // The agent changed something: shown a moment later, when it is all written.
  const first = useRef(version);
  useEffect(() => {
    if (first.current === version) return;
    first.current = version;
    const timer = setTimeout(() => setAgain((n) => n + 1), 400);
    return () => clearTimeout(timer);
  }, [version]);

  const [pointing, setPointing] = useState(false);
  // It listens only while the user points, and only to the page that is shown.
  useEffect(() => {
    if (!pointing || !address) return;
    const page = frame.current?.contentWindow;
    if (!page) return setPointing(false);
    const from = new URL(address).origin;
    const tell = (what: string) => page.postMessage({ straycode: what }, from);
    const hear = (e: MessageEvent) => {
      if (e.source !== page || e.origin !== from) return;
      const point = readPoint(e.data);
      if (!point) return;
      setPointing(false);
      if (point === "left") return;
      const { task, drafts } = get();
      const key = task === null ? "new" : `reply-${task}`;
      const old = (drafts[key]?.points ?? []).filter((p) => p.way !== point.way);
      changeDraft(key, { points: [...old, point].slice(-3) });
      focusComposer();
    };
    const leave = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setPointing(false);
    };
    addEventListener("message", hear);
    addEventListener("keydown", leave, true);
    tell("point");
    return () => {
      removeEventListener("message", hear);
      removeEventListener("keydown", leave, true);
      tell("stop");
    };
  }, [pointing, address]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page is not pointed at yet
  useEffect(() => setPointing(false), [address, again]);

  const outside = () => {
    if (server) return void openInBrowser(server.id);
    if (project !== undefined && page)
      api
        .previewOutside(project, place, page, closed)
        .catch((e) => notify(toAppError(e).message, "error"));
  };

  if (pages && !page && !running) {
    return (
      <div className="m-auto max-w-80 p-6 text-center">
        <Globe size={22} strokeWidth={1.5} className="mx-auto mb-3 text-muted" />
        <h2 className="font-semibold">Nothing to show yet</h2>
        <p className="mt-1 text-pretty text-muted">
          As soon as the project has a web page, or the agent starts its server, you see it here and
          it follows every change.
        </p>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-rule px-2">
        <IconButton label="Load again" onClick={() => setAgain((n) => n + 1)}>
          <RotateCw size={14} strokeWidth={1.75} />
        </IconButton>
        <select
          aria-label="Page to show"
          value={server ? `server-${server.id}` : (page ?? "")}
          onChange={(e) => setChosen(e.target.value)}
          className="h-7 min-w-0 flex-1 truncate rounded-md bg-fill px-2 text-sm hover:bg-fill-hover"
        >
          {servers.map((p) => (
            <option key={p.id} value={`server-${p.id}`}>
              {p.address}
            </option>
          ))}
          {pages?.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        {!server && (
          <button
            type="button"
            aria-pressed={pointing}
            data-tip="Click a part of the page, then say what should change"
            onClick={() => setPointing(!pointing)}
            className="mx-1 flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-fill px-2.5 text-sm transition-colors hover:bg-fill-hover aria-pressed:bg-switch aria-pressed:text-white"
          >
            <MousePointer2 size={13} strokeWidth={1.75} />
            <span className="@max-[420px]:sr-only">
              {pointing ? "Click a part" : "Point at something"}
            </span>
          </button>
        )}
        <IconButton
          label={phone ? "Show it as wide as here" : "Show it as on a phone"}
          aria-pressed={phone}
          onClick={() => setPhone(!phone)}
        >
          {phone ? (
            <Monitor size={14} strokeWidth={1.75} />
          ) : (
            <Smartphone size={14} strokeWidth={1.75} />
          )}
        </IconButton>
        <IconButton label="Open in your browser" onClick={outside}>
          <ExternalLink size={14} strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className={`min-h-0 flex-1 ${phone ? "overflow-auto bg-stage p-4" : "bg-white"}`}>
        {address && (
          <iframe
            key={`${address}-${again}`}
            ref={frame}
            title="Preview of the project"
            src={address}
            // Its own scripts may run, in an origin of their own. It can't open
            // windows, download, or lead this window somewhere else.
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock"
            referrerPolicy="no-referrer"
            className={
              phone
                ? "mx-auto block h-[720px] max-h-full w-[375px] max-w-full rounded-lg border border-edge bg-white"
                : "block size-full border-0 bg-white"
            }
          />
        )}
      </div>
      {task && <Versions key={task.id} task={task.id} />}
    </div>
  );
}
