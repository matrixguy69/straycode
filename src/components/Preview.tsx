import { useEffect, useMemo, useRef, useState } from "react";
import { api, toAppError } from "../lib/api";
import { baseName } from "../lib/paths";
import { lessMotion } from "../lib/smooth";
import { buffers } from "../state/buffers";
import { type Tab, useApp } from "../state/store";
import { Prose } from "./Prose";
import { Message } from "./ui";

const ending = (path: string) => /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "";

/** Files that can be looked at as they are meant to look, besides their text. */
export const canPreview = (path: string) => ["md", "markdown", "svg"].includes(ending(path));
/** Files that are only a picture. */
export const isPicture = (path: string) =>
  ["png", "jpg", "jpeg", "gif", "webp"].includes(ending(path));

export type Piece =
  | { kind: "head"; level: number; text: string; line: number }
  | { kind: "table"; rows: string[][] }
  | { kind: "rule" }
  | { kind: "text"; text: string };

/** Links and pictures become plain text: nothing in a file may lead or load anything. */
export const plainLinks = (text: string) =>
  text
    // Its lines stay, so that places in the file keep their number.
    .replace(/<!--[\s\S]*?-->/g, (all) => all.replace(/[^\n]/g, ""))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, name: string) => (name ? `[picture: ${name}]` : ""))
    .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_, name: string, to: string) =>
      name === to || to.startsWith("#") ? name : `${name} (${to})`,
    );

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/** Headings, tables and lines apart from the rest, which `Prose` can show. */
export function pieces(source: string): Piece[] {
  const out: Piece[] = [];
  let text: string[] = [];
  let fence = false;
  const flush = () => {
    const all = text.join("\n");
    if (all.trim()) out.push({ kind: "text", text: all });
    text = [];
  };
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  // Facts about the file at its start, as many notes have, are not part of the text.
  let i = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) i = end + 1;
  }
  for (; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^\s*```/.test(line)) fence = !fence;
    const head = fence ? null : /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (head) {
      flush();
      out.push({ kind: "head", level: head[1]?.length ?? 1, text: head[2] ?? "", line: i + 1 });
    } else if (!fence && /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      out.push({ kind: "rule" });
    } else if (
      !fence &&
      line.includes("|") &&
      /^\s*\|?[\s:|-]*-[\s:|-]*$/.test(lines[i + 1] ?? "") &&
      (lines[i + 1] ?? "").includes("|")
    ) {
      flush();
      const rows = [cells(line)];
      i++;
      while ((lines[i + 1] ?? "").includes("|")) rows.push(cells(lines[++i] ?? ""));
      out.push({ kind: "table", rows });
    } else text.push(line);
  }
  flush();
  return out;
}

const bare = (text: string) => text.replace(/\*\*|`/g, "");
const heads = ["", "text-2xl", "text-xl", "text-lg", "text-md"];

function Markdown({ text }: { text: string }) {
  const all = useMemo(() => pieces(plainLinks(text)), [text]);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const show = (e: Event) => {
      const line = (e as CustomEvent<number>).detail;
      ref.current
        ?.querySelector(`[data-line="${line}"]`)
        ?.scrollIntoView({ block: "start", behavior: lessMotion() ? "auto" : "smooth" });
    };
    addEventListener("show-line", show);
    return () => removeEventListener("show-line", show);
  }, []);
  if (!all.length) return <p className="text-muted">This file is empty.</p>;
  return (
    <article
      ref={ref}
      className="selectable grid w-full max-w-[76ch] content-start gap-4 break-words"
    >
      {all.map((p, i) => {
        const key = `${i}-${p.kind}`;
        if (p.kind === "rule") return <hr key={key} className="my-2 border-rule" />;
        if (p.kind === "head") {
          return (
            <h2
              key={key}
              data-line={p.line}
              className={`scroll-mt-5 font-semibold text-balance ${heads[p.level] ?? ""} ${i ? "mt-3" : ""}`}
            >
              {bare(p.text)}
            </h2>
          );
        }
        if (p.kind === "text") return <Prose key={key} text={p.text} />;
        const [first = [], ...rest] = p.rows;
        return (
          <div key={key} className="overflow-x-auto">
            <table className="text-left">
              <thead>
                <tr className="border-b border-edge">
                  {first.map((c, n) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a column is its place
                    <th key={n} className="py-1.5 pr-6 font-semibold">
                      {bare(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rest.map((row, r) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place
                  <tr key={r} className="border-b border-rule align-top">
                    {first.map((_, n) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a column is its place
                      <td key={n} className="py-1.5 pr-6">
                        {bare(row[n] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </article>
  );
}

function Picture({ url, name }: { url: string; name: string }) {
  const [size, setSize] = useState("");
  return (
    <figure className="m-auto grid justify-items-center gap-3">
      <img
        src={url}
        alt={name}
        draggable={false}
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          setSize(w ? `${w} × ${h}` : "");
        }}
        className="max-h-[70vh] max-w-full rounded-md border border-rule bg-raised object-contain"
      />
      <figcaption className="text-sm text-muted tabular-nums">{size}</figcaption>
    </figure>
  );
}

/** What a text file is meant to look like. Shows also what is not saved yet. */
export function Preview({ tab }: { tab: Tab }) {
  const text = (buffers.doc(tab.path) ?? tab.saved)?.toString() ?? "";
  const svg = ending(tab.path) === "svg";
  return (
    <div className="flex min-h-0 flex-1 overflow-auto px-6 py-5">
      {svg ? (
        // Only ever as an image: scripts and links in it do nothing there.
        <Picture url={`data:image/svg+xml,${encodeURIComponent(text)}`} name={baseName(tab.path)} />
      ) : (
        <Markdown text={text} />
      )}
    </div>
  );
}

/** A picture file of the project. */
export function PictureFile({ path }: { path: string }) {
  const project = useApp((s) => s.project?.id);
  const [found, setFound] = useState<{ url?: string; problem?: string }>({});
  useEffect(() => {
    if (project === undefined) return;
    let late = false;
    api.projectPicture(project, path).then(
      (url) => !late && setFound({ url }),
      (e) => !late && setFound({ problem: toAppError(e).message }),
    );
    return () => {
      late = true;
    };
  }, [project, path]);
  if (found.problem) {
    return (
      <Message role="alert" title={`${baseName(path)} can't be shown`}>
        <p className="mt-1 text-muted">{found.problem}</p>
      </Message>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 overflow-auto px-6 py-5">
      {found.url && <Picture url={found.url} name={baseName(path)} />}
    </div>
  );
}
