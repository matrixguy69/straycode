import { useMemo } from "react";
import type { DiffLine, FileDiff } from "../lib/api";
import { useColours } from "../lib/useColours";
import { Pieces } from "./Pieces";

const sum = (files: FileDiff[], key: "added" | "removed") =>
  files.reduce((n, f) => n + f.diff[key], 0);

export const linesChanged = (files: FileDiff[]) => sum(files, "added") + sum(files, "removed");

/** "+3 -1" in the colours everyone knows from Git. */
export const Stat = ({ files }: { files: FileDiff[] }) => (
  <span className="shrink-0 font-mono text-sm">
    <span className="text-added">+{sum(files, "added")}</span>{" "}
    <span className="text-removed">-{sum(files, "removed")}</span>
  </span>
);

/** One part of a change: lines with their numbers and signs. */
export function DiffLines({
  lines,
  writes,
  path,
}: {
  lines: DiffLine[];
  writes?: boolean;
  /** Its ending says which language it is. */
  path?: string;
}) {
  // Two texts, as they were and as they are, so that each makes sense by itself.
  const { after, before } = useMemo(() => {
    const side = (leave: string) =>
      lines.filter(([sign]) => sign !== leave).map(([, , text]) => text);
    return { after: side("-").join("\n"), before: side("+").join("\n") };
  }, [lines]);
  const now = useColours(after, { path });
  const old = useColours(before, { path });
  let [a, b] = [0, 0];
  const at = lines.map(([sign]) => {
    if (sign === "-") return old?.[b++];
    if (sign !== "+") b++;
    return now?.[a++];
  });
  return (
    <pre className="selectable overflow-x-auto py-1.5 font-mono text-sm leading-5 [font-variant-ligatures:none]">
      <span className="block w-fit min-w-full">
        {lines.map(([sign, n, text], i) => (
          <span
            key={`${sign}${n}`}
            style={writes ? { animationDelay: `${Math.min(i, 50) * 28}ms` } : undefined}
            className={`block pr-4 ${writes ? (sign === "+" ? "writes" : "fade-in") : ""} ${
              sign === "+" ? "bg-added-tint" : sign === "-" ? "bg-removed-tint" : ""
            }`}
          >
            <span
              aria-hidden="true"
              className="inline-block w-10 pr-2.5 text-right text-muted select-none"
            >
              {n}
            </span>
            <span
              className={`inline-block w-4 ${
                sign === "+" ? "text-added" : sign === "-" ? "text-removed" : ""
              }`}
            >
              {sign}
            </span>
            <Pieces line={at[i]} plain={text} />
            {"\n"}
          </span>
        ))}
      </span>
    </pre>
  );
}

/**
 * A whole change. With `chosen` each part can be switched on and off, for
 * allowing only some of them.
 */
export function Diff({
  file,
  chosen,
  toggle,
  writes,
}: {
  /** The lines come in one after the other. */
  writes?: boolean;
  file: FileDiff;
  chosen?: boolean[];
  toggle?: (part: number) => void;
}) {
  const { hunks, cut } = file.diff;
  if (!hunks.length) return <p className="px-3 py-2 text-muted">Nothing to show as text.</p>;
  return (
    <div className="max-h-[440px] overflow-y-auto">
      {hunks.map((lines, i) => (
        <div
          key={`${lines[0]?.[0]}${lines[0]?.[1]}`}
          className={i > 0 ? "border-t border-dashed border-rule" : ""}
        >
          {chosen && toggle && (
            <label className="flex h-8 items-center gap-2 px-3 text-sm text-muted">
              <input
                type="checkbox"
                checked={chosen[i] ?? true}
                onChange={() => toggle(i)}
                className="accent-text"
              />
              Part {i + 1}
              {chosen[i] === false && " (left out)"}
            </label>
          )}
          <div className={chosen?.[i] === false ? "opacity-40" : ""}>
            <DiffLines lines={lines} writes={writes} path={file.path} />
          </div>
        </div>
      ))}
      {cut && <p className="px-3 pb-2 text-muted">There is more than fits here.</p>}
    </div>
  );
}
