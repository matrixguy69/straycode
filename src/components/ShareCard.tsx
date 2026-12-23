import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CAT, INK, PAINT } from "../lib/brand";
import { painter } from "../lib/scenes";
import { count, duration, short } from "../lib/time";
import { notify } from "../state/actions";
import { type Shared, set } from "../state/store";
import { surface, useModal } from "./Overlays";
import { Button } from "./ui";

const [W, H] = [1200, 630];

function wrapText(ctx: CanvasRenderingContext2D, text: string, width: number, most: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word;
    if (ctx.measureText(longer).width <= width) line = longer;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > most) {
    lines.length = most;
    lines[most - 1] = `${(lines[most - 1] ?? "").replace(/\W*$/, "")}…`;
  }
  return lines;
}

function drawCard(ctx: CanvasRenderingContext2D, title: string, run: Shared) {
  ctx.globalAlpha = 1;
  ctx.fillStyle = PAINT.ground;
  ctx.fillRect(0, 0, W, H);
  painter("stars", (n) => (n === "--text" ? PAINT.text : n === "--warn" ? PAINT.cat : PAINT.sky))(
    ctx,
    W,
    H,
    2.2,
  );
  ctx.globalAlpha = 1;
  const font = (size: number, weight = 400) => {
    ctx.font = `${weight} ${size}px 'Segoe UI Variable Display', 'Segoe UI', sans-serif`;
  };
  ctx.textBaseline = "alphabetic";
  font(30, 600);
  ctx.fillStyle = PAINT.cat;
  ctx.fillText("Straycode", 72, 96);
  font(56, 600);
  ctx.fillStyle = PAINT.text;
  const lines = wrapText(ctx, title || "Done", 1056, 3);
  for (const [i, l] of lines.entries()) ctx.fillText(l, 72, 190 + i * 70);
  // The cat sits on the line, as in the app.
  const ground = 470;
  ctx.fillStyle = PAINT.line;
  ctx.fillRect(72, ground, 1056, 3);
  CAT.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c === ".") return;
      ctx.fillStyle = INK[c] ?? "";
      ctx.fillRect(1010 + x * 6, ground - 72 + y * 6, 6, 6);
    });
  });
  const facts: [string, string, string][] = [
    [`+${run.added}`, "lines added", PAINT.good],
    [`-${run.removed}`, "removed", PAINT.gone],
    [String(run.files), run.files === 1 ? "file" : "files", PAINT.text],
    [duration(run.ms), "of work", PAINT.text],
    ...(run.tokens
      ? ([[short(run.tokens), "tokens", PAINT.text]] as [string, string, string][])
      : []),
  ];
  let x = 72;
  for (const [n, label, colour] of facts) {
    font(40, 600);
    ctx.fillStyle = colour;
    ctx.fillText(n, x, 536);
    const wide = ctx.measureText(n).width;
    font(22);
    ctx.fillStyle = PAINT.muted;
    ctx.fillText(label, x, 570);
    x += Math.max(wide, ctx.measureText(label).width) + 52;
  }
  if (run.passed) {
    font(26, 600);
    ctx.fillStyle = PAINT.good;
    ctx.textAlign = "right";
    ctx.fillText("✓ Tests passed", 1128, 540);
    ctx.textAlign = "left";
  }
}

/** A picture of what was done, to paste wherever the user wants. Nothing is sent. */
export function ShareCard({ run }: { run: Shared }) {
  const ref = useModal();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [title, setTitle] = useState(run.title);
  const close = () => set({ share: null });
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx) drawCard(ctx, title.trim(), run);
  }, [title, run]);
  const copy = () =>
    canvas.current?.toBlob(async (picture) => {
      if (!picture) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]);
        notify("Copied the picture. Paste it into your post");
        close();
      } catch {
        notify("Windows did not let the app copy that.", "error");
      }
    });
  return (
    <dialog
      ref={ref}
      aria-label="Share what you built"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className={`${surface} w-[640px] max-w-[94vw]`}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          copy();
        }}
        className="grid gap-4 p-5"
      >
        <h2 className="font-semibold">Share what you built</h2>
        <canvas
          ref={canvas}
          width={W}
          height={H}
          role="img"
          aria-label={`${title}: ${count(run.files, "file")} changed, ${run.added} lines added, ${run.removed} removed`}
          className="w-full rounded-md border border-rule"
        />
        <label className="grid gap-2">
          <span className="text-sm text-muted">
            Text on the picture. Everyone who gets it can read this
          </span>
          <input
            value={title}
            maxLength={140}
            data-first=""
            onChange={(e) => setTitle(e.target.value)}
            className="h-10 rounded-md border border-edge bg-stage px-3 select-text"
          />
        </label>
        <div className="flex justify-end gap-2">
          <Button kind="quiet" onClick={close}>
            Cancel
          </Button>
          <Button kind="primary" type="submit">
            <Copy size={16} strokeWidth={1.75} /> Copy the picture
          </Button>
        </div>
      </form>
    </dialog>
  );
}
