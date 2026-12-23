import { ExternalLink, Globe, Monitor, RotateCw, Smartphone } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Step, toAppError } from "../lib/api";
import { notify } from "../state/actions";
import { useApp } from "../state/store";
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
  const version = useMemo(() => changes(steps), [steps]);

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
    </div>
  );
}
