import { FileText, Maximize, Pencil } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type Step } from "../lib/api";
import { CAT, INK } from "../lib/brand";
import { type Leaf, radial, visits } from "../lib/journey";
import { baseName, parentOf } from "../lib/paths";
import { lessMotion } from "../lib/smooth";
import { ago, count } from "../lib/time";
import { openFile } from "../state/actions";
import { useApp } from "../state/store";
import { IconButton } from "./ui";

const none: Step[] = [];
/** Room around the tree for the names. */
const EDGE = 96;
/** Each main folder has a colour of its own, taken from the theme. */
const HUES = [
  "--syn-function",
  "--syn-string",
  "--syn-keyword",
  "--syn-number",
  "--syn-type",
  "--track",
];
const FONT = "'Segoe UI Variable Text', 'Segoe UI', sans-serif";

/** Where the map stands: moved by this much, and this large. */
interface Look {
  x: number;
  y: number;
  zoom: number;
}
const START: Look = { x: 0, y: 0, zoom: 1 };

/**
 * The project as a tree that grows from its middle. What the agent reads and
 * changes lights up, and the cat sits where it is now.
 */
export function LiveMap() {
  const project = useApp((s) => s.project);
  const task = useApp((s) => s.task);
  const steps = useApp((s) => (task ? s.histories[task]?.steps : undefined)) ?? none;
  const working = useApp((s) => s.task !== null && s.running.includes(s.task));
  const theme = useApp((s) => s.settings.theme);
  const [files, setFiles] = useState<string[]>([]);
  const [under, setUnder] = useState<Leaf | null>(null);
  const [moved, setMoved] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const look = useRef<Look>({ ...START });
  const paintNow = useRef<() => void>(() => {});
  const drag = useRef<{ x: number; y: number; far: boolean } | null>(null);
  const been = useMemo(() => visits(steps), [steps]);
  const here = been.at(-1);
  const id = project?.id;
  // Files the agent makes appear on the map as well.
  const made = been.filter((v) => !files.includes(v.path)).length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when a file was made
  useEffect(() => {
    if (id !== undefined)
      api.indexFiles(id).then(
        (r) => setFiles(r.files),
        () => {},
      );
  }, [id, made]);
  const tree = useMemo(() => {
    const touched = new Set(been.map((v) => v.path));
    // In a huge project not everything fits, but what was touched always does.
    const first = files.filter((f) => touched.has(f));
    return radial([...first, ...files.filter((f) => !touched.has(f))].slice(0, 400).sort());
  }, [files, been]);
  const leaves = tree.length;

  const place = useCallback((l: Leaf, w: number, h: number) => {
    const { x, y, zoom } = look.current;
    const reach = Math.max(60, Math.min(w, h) / 2 - EDGE) * zoom;
    return [
      w / 2 + x + Math.cos(l.angle) * l.far * reach,
      h / 2 + y + Math.sin(l.angle) * l.far * reach,
    ] as const;
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new theme means new colours
  useEffect(() => {
    const el = canvas.current;
    const outer = box.current;
    const ctx = el?.getContext("2d");
    if (!el || !outer || !ctx) return;
    const style = getComputedStyle(outer);
    const ink = (name: string) => style.getPropertyValue(name).trim();
    const [text, muted, track, added, ground] = [
      ink("--text"),
      ink("--muted"),
      ink("--track"),
      ink("--added"),
      ink("--wing"),
    ];
    const hues = HUES.map(ink);
    const hue = (l: Leaf) => (l.branch < 0 ? muted : (hues[l.branch % hues.length] ?? muted));
    const states = new Map(been.map((v) => [v.path, v.did]));
    const now = here && tree.find((l) => !l.folder && l.path === here.path);
    // Everything on the way to what was touched is lit.
    const lit = new Map<Leaf, string>();
    for (const l of tree) {
      const did = l.folder ? undefined : states.get(l.path);
      if (!did) continue;
      const colour = did === "changed" ? added : track;
      for (let at: Leaf | null = l; at; at = at.parent)
        if (!lit.has(at) || did === "changed") lit.set(at, colour);
    }
    const files = tree.filter((l) => !l.folder).length;

    const curve = (l: Leaf, w: number, h: number) => {
      const from = l.parent;
      if (!from) return;
      const [x2, y2] = place(l, w, h);
      const [x1, y1] = place(from, w, h);
      const half = (from.far + l.far) / 2;
      const [cx1, cy1] = place(
        { ...from, angle: from.depth ? from.angle : l.angle, far: half },
        w,
        h,
      );
      const [cx2, cy2] = place({ ...l, far: half }, w, h);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.bezierCurveTo(cx1, cy1, cx2, cy2, x2, y2);
      return { x1, y1, cx1, cy1, cx2, cy2, x2, y2 };
    };
    const dot = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    const paint = (time: number) => {
      const [w, h] = [outer.clientWidth, outer.clientHeight];
      const sharp = devicePixelRatio || 1;
      if (el.width !== Math.round(w * sharp) || el.height !== Math.round(h * sharp)) {
        el.width = Math.round(w * sharp);
        el.height = Math.round(h * sharp);
      }
      ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const { zoom } = look.current;
      const reach = Math.max(60, Math.min(w, h) / 2 - EDGE) * zoom;

      ctx.lineCap = "round";
      for (const l of tree) {
        if (!l.parent || lit.has(l)) continue;
        ctx.strokeStyle = hue(l);
        ctx.globalAlpha = l.folder ? 0.34 : 0.2;
        ctx.lineWidth = l.folder ? 1.4 : 1;
        if (curve(l, w, h)) ctx.stroke();
      }
      for (const [l, colour] of lit) {
        if (!l.parent) continue;
        ctx.strokeStyle = colour;
        ctx.globalAlpha = 0.75;
        ctx.lineWidth = 1.8;
        if (curve(l, w, h)) ctx.stroke();
      }
      // A light runs along the way to where the agent is.
      if (now && working) {
        const way: Leaf[] = [];
        for (let at: Leaf | null = now; at?.parent; at = at.parent) way.unshift(at);
        const t = ((time / 1100) % 1) * way.length;
        const part = way[Math.min(way.length - 1, Math.floor(t))];
        const c = part && curve(part, w, h);
        if (c) {
          const p = t % 1;
          const q = 1 - p;
          const at = (a: number, b: number, d: number, e: number) =>
            q ** 3 * a + 3 * q * q * p * b + 3 * q * p * p * d + p ** 3 * e;
          ctx.fillStyle = text;
          ctx.globalAlpha = 0.95;
          dot(at(c.x1, c.cx1, c.cx2, c.x2), at(c.y1, c.cy1, c.cy2, c.y2), 2.6);
        }
      }

      for (const l of tree) {
        const [x, y] = place(l, w, h);
        const colour = lit.get(l);
        ctx.globalAlpha = 1;
        // A ring in the colour of the ground keeps lines from touching the dot.
        ctx.fillStyle = ground;
        const r = l.depth === 0 ? 6 : l.folder ? 4.5 : colour ? 4.5 : 3;
        dot(x, y, r + 2);
        if (colour && !l.folder) {
          const beat = l === now && working ? 0.5 + 0.5 * Math.sin(time / 280) : 0.4;
          const glow = ctx.createRadialGradient(x, y, 0, x, y, 20 + beat * 10);
          glow.addColorStop(0, colour);
          glow.addColorStop(1, "transparent");
          ctx.globalAlpha = 0.2 + beat * 0.25;
          ctx.fillStyle = glow;
          ctx.fillRect(x - 32, y - 32, 64, 64);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = l.depth === 0 ? text : (colour ?? hue(l));
        if (!colour && !l.folder) ctx.globalAlpha = 0.75;
        dot(x, y, r);
      }

      // Names of files stand outwards along their line, when there is room for them.
      const outer1 = (2 * Math.PI * reach) / Math.max(1, files);
      const roomy = outer1 > 13;
      ctx.textBaseline = "middle";
      for (const l of tree) {
        if (l.folder) continue;
        const colour = lit.get(l);
        const special = colour || l === under;
        if (!roomy && !special) continue;
        const [x, y] = place(l, w, h);
        const left = Math.cos(l.angle) < 0;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(left ? l.angle + Math.PI : l.angle);
        ctx.textAlign = left ? "right" : "left";
        ctx.font = `${special ? 600 : 400} 11.5px ${FONT}`;
        ctx.globalAlpha = special ? 1 : 0.72;
        ctx.fillStyle = special ? text : muted;
        const name = l.name.length > 26 ? `${l.name.slice(0, 24)}…` : l.name;
        // The cat stands above its file, so its name keeps to the line.
        ctx.fillText(name, left ? -10 : 10, 0.5);
        ctx.restore();
      }
      ctx.textAlign = "center";
      for (const l of tree) {
        if (!l.folder) continue;
        const [x, y] = place(l, w, h);
        const main = l.depth <= 1;
        ctx.font = `600 ${main ? 12.5 : 11}px ${FONT}`;
        const name = l.depth === 0 ? (project?.name ?? "") : l.name;
        ctx.globalAlpha = main ? 1 : 0.85;
        ctx.lineWidth = 4;
        ctx.lineJoin = "round";
        ctx.strokeStyle = ground;
        ctx.strokeText(name, x, y + 16);
        ctx.fillStyle = l.depth === 0 ? text : hue(l);
        ctx.fillText(name, x, y + 16);
      }

      if (now) {
        const [x, y] = place(now, w, h);
        const hop = working ? Math.abs(Math.sin(time / 200)) * 4 : 0;
        ctx.globalAlpha = 1;
        CAT.forEach((row, py) => {
          [...row].forEach((c, px) => {
            if (c === ".") return;
            ctx.fillStyle = INK[c] ?? "";
            ctx.fillRect(Math.round(x - 16 + px * 2), Math.round(y - 30 - hop + py * 2), 2, 2);
          });
        });
      }
      ctx.globalAlpha = 1;
    };
    paintNow.current = () => paint(performance.now());
    let frame = 0;
    let last = 0;
    const step = (time: number) => {
      frame = requestAnimationFrame(step);
      if (time - last < 33) return;
      last = time;
      paint(time);
    };
    const size = new ResizeObserver(() => paint(performance.now()));
    size.observe(outer);
    // It only moves while something happens.
    if (working && !lessMotion()) frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
    };
  }, [tree, been, working, theme, under, project?.name]);

  // React listens to the wheel passively, and then the page would scroll too.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const [px, py] = [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2];
      const was = look.current;
      const zoom = Math.min(8, Math.max(0.6, was.zoom * Math.exp(-e.deltaY / 500)));
      const by = zoom / was.zoom;
      // What is under the mouse stays there.
      look.current = { zoom, x: px - (px - was.x) * by, y: py - (py - was.y) * by };
      setMoved(true);
      paintNow.current();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const near = (e: { clientX: number; clientY: number }): Leaf | null => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return null;
    let best: Leaf | null = null;
    let far = 16;
    for (const l of tree) {
      if (l.folder) continue;
      const [x, y] = place(l, r.width, r.height);
      const d = Math.hypot(e.clientX - r.left - x, e.clientY - r.top - y);
      if (d < far) [best, far] = [l, d];
    }
    return best;
  };
  const changed = been.filter((v) => v.did === "changed").length;
  const facts = `${count(files.length, "file")}, ${been.length - changed} read, ${changed} changed`;
  return (
    <section aria-label="Live map" className="fade-in flex min-h-0 flex-1 flex-col bg-wing">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-rule pr-1 pl-4">
        <h2 className="sr-only">Live map</h2>
        <p className="min-w-0 flex-1 truncate text-sm text-muted">{under?.path ?? facts}</p>
        {moved && (
          <IconButton
            label="Show all of it"
            onClick={() => {
              look.current = { ...START };
              setMoved(false);
              paintNow.current();
            }}
          >
            <Maximize size={16} strokeWidth={1.75} />
          </IconButton>
        )}
      </header>
      <div
        ref={box}
        role="img"
        aria-label={`Map of the project: ${facts}`}
        data-leaves={leaves}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, far: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return setUnder(near(e));
          const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
          if (!d.far && Math.hypot(dx, dy) < 4) return;
          look.current = { ...look.current, x: look.current.x + dx, y: look.current.y + dy };
          drag.current = { x: e.clientX, y: e.clientY, far: true };
          setMoved(true);
          paintNow.current();
        }}
        onPointerUp={(e) => {
          const pressed = drag.current && !drag.current.far;
          drag.current = null;
          const l = pressed ? near(e) : null;
          if (l) void openFile(l.path);
        }}
        onPointerLeave={() => setUnder(null)}
        className={`relative min-h-0 flex-1 touch-none overflow-hidden ${under ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
      >
        <canvas ref={canvas} className="absolute inset-0 size-full" />
      </div>
      {been.length > 0 && (
        <ol
          aria-label="Where it has been"
          className="max-h-[30%] shrink-0 overflow-y-auto border-t border-rule p-2"
        >
          {[...been]
            .reverse()
            .slice(0, 30)
            .map((v) => (
              <li key={v.path}>
                <button
                  type="button"
                  data-tip={v.path}
                  onClick={() => openFile(v.path)}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left answers"
                >
                  {v.did === "changed" ? (
                    <Pencil
                      size={16}
                      strokeWidth={1.75}
                      className="shrink-0 text-added"
                      aria-label="Changed"
                    />
                  ) : (
                    <FileText
                      size={16}
                      strokeWidth={1.75}
                      className="shrink-0 text-track"
                      aria-label="Read"
                    />
                  )}
                  <span className="shrink-0">{baseName(v.path)}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-muted">
                    {parentOf(v.path)}
                  </span>
                  <span className="shrink-0 text-sm text-muted">{ago(v.at)}</span>
                </button>
              </li>
            ))}
        </ol>
      )}
    </section>
  );
}
