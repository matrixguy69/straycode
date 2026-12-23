import { Fragment, memo, type ReactNode } from "react";
import { useColours } from "../lib/useColours";
import { Pieces } from "./Pieces";
import { CopyButton } from "./ui";

/** `code` and **bold** inside a line. Everything else stays plain text. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    const key = `${i}-${part.length}`;
    if (/^`[^`]+`$/.test(part)) {
      return (
        <code key={key} className="rounded-sm bg-wing px-1 py-px font-mono">
          {part.slice(1, -1)}
        </code>
      );
    }
    // Bold words can hold code too.
    return /^\*\*[^*]+\*\*$/.test(part) ? (
      <strong key={key}>{inline(part.slice(2, -2))}</strong>
    ) : (
      part
    );
  });
}

export type Block =
  | { kind: "code" | "text" | "head"; text: string; name?: string }
  | { kind: "list"; ordered: boolean; items: string[] };

/** Splits what a model wrote into the few shapes that are worth showing. */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^\s*```/.test(line)) {
      const name = /^\s*```\s*([\w+#-]+)/.exec(line)?.[1];
      const code: string[] = [];
      // An answer that is still being written has no closing fence yet.
      while (++i < lines.length && !/^\s*```/.test(lines[i] ?? "")) code.push(lines[i] ?? "");
      out.push({ kind: "code", text: code.join("\n"), ...(name ? { name } : {}) });
      continue;
    }
    if (!line.trim()) continue;
    const head = /^#{1,6}\s+(.*)/.exec(line);
    if (head) {
      out.push({ kind: "head", text: head[1] ?? "" });
      continue;
    }
    const item = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)/.exec(line);
    if (item) {
      const ordered = item[1] !== undefined;
      const last = out.at(-1);
      const before = (lines[i - 1] ?? "").trim() !== "" || ordered;
      if (last?.kind === "list" && last.ordered === ordered && before)
        last.items.push(item[2] ?? "");
      else out.push({ kind: "list", ordered, items: [item[2] ?? ""] });
      continue;
    }
    const last = out.at(-1);
    const follows = i > 0 && (lines[i - 1] ?? "").trim() !== "";
    if (last?.kind === "text" && follows) last.text += `\n${line}`;
    else if (last?.kind === "list" && follows && /^\s+/.test(line)) {
      last.items[last.items.length - 1] += ` ${line.trim()}`;
    } else out.push({ kind: "text", text: line });
  }
  return out;
}

const same = (a: Block, b: Block) =>
  a.kind === "list" && b.kind === "list"
    ? a.ordered === b.ordered &&
      a.items.length === b.items.length &&
      a.items.every((item, i) => item === b.items[i])
    : a.kind === b.kind && a.kind !== "list" && b.kind !== "list" && a.text === b.text;

/** Code in an answer, in colours once its language is known. */
function Code({ text, name }: { text: string; name?: string }) {
  const lines = useColours(text, { name });
  return text.split("\n").map((plain, i, all) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: lines only grow at the end
    <Fragment key={i}>
      <Pieces line={lines?.[i]} plain={plain} />
      {i < all.length - 1 && "\n"}
    </Fragment>
  ));
}

/** While text streams in, only the block that grows is drawn again. */
const BlockView = memo(
  function BlockView({ block: b }: { block: Block }) {
    if (b.kind === "code") {
      return (
        <div className="group/code relative">
          <pre className="overflow-x-auto rounded-md bg-wing px-3 py-2 font-mono text-sm leading-5 [font-variant-ligatures:none]">
            <Code text={b.text} name={b.name} />
          </pre>
          {/* It has a ground of its own, because it lies over the code. */}
          <span className="absolute top-1.5 right-1.5 rounded-md bg-wing opacity-0 transition-opacity duration-120 group-hover/code:opacity-100 focus-within:opacity-100">
            <CopyButton text={b.text} label="Copy code" small />
          </span>
        </div>
      );
    }
    if (b.kind === "list") {
      const List = b.ordered ? "ol" : "ul";
      return (
        <List
          className={`grid gap-1 pl-6 marker:text-muted ${b.ordered ? "list-decimal" : "list-disc"}`}
        >
          {b.items.map((item, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: text only grows at the end
            <li key={n}>{inline(item)}</li>
          ))}
        </List>
      );
    }
    return b.kind === "head" ? (
      <h3 className="font-semibold">{inline(b.text)}</h3>
    ) : (
      <p className="whitespace-pre-wrap">{inline(b.text)}</p>
    );
  },
  (a, b) => same(a.block, b.block),
);

/**
 * What the model says. Built from plain elements, so nothing it writes can
 * become a link, a picture or a script.
 */
export function Prose({ text }: { text: string }) {
  return (
    <div className="selectable grid max-w-[68ch] gap-3 text-md break-words">
      {blocks(text).map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: text only grows at the end
        <BlockView key={i} block={b} />
      ))}
    </div>
  );
}
