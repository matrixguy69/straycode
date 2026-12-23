import type { FileDiff, Step, ToolBody } from "./api";
import { current } from "./conversation";

/** One moment in which the agent changed files. */
export interface Stop {
  step: number;
  /** What the user had asked for. */
  asked: string;
  title: string;
  files: FileDiff[];
}

/** Every change of a task in order, to go through again. */
export function stops(steps: Step[]): Stop[] {
  const out: Stop[] = [];
  let asked = "";
  for (const { id, body } of current(steps)) {
    if (body.kind === "user") asked = body.text;
    else if (body.kind === "tool" && body.state === "done" && body.files?.length)
      out.push({ step: id, asked, title: body.title, files: body.files });
  }
  return out;
}

export interface Visit {
  path: string;
  did: "read" | "changed";
  at: number;
}

const pathOf = (b: ToolBody) => String((b.call.args as { path?: unknown } | null)?.path ?? "");

/** The files a step looked into. */
export function readPaths(b: ToolBody): string[] {
  if (b.call.name === "read_file") return [pathOf(b)];
  if (b.call.name !== "read_files") return [];
  const { paths } = (b.call.args ?? {}) as { paths?: unknown };
  return Array.isArray(paths) ? paths.map(String) : [];
}

/** Where the agent has been, the newest last. A file it changed stays "changed". */
export function visits(steps: Step[]): Visit[] {
  const all = new Map<string, Visit>();
  for (const { body, created } of current(steps)) {
    if (body.kind !== "tool" || body.state === "failed" || body.state === "refused") continue;
    const changed = body.state === "done" ? (body.files ?? []).map((f) => f.path) : [];
    const read = readPaths(body);
    for (const path of [...changed, ...read]) {
      const did = changed.includes(path) || all.get(path)?.did === "changed" ? "changed" : "read";
      all.delete(path);
      all.set(path, { path, did, at: created });
    }
  }
  return [...all.values()];
}

export interface Leaf {
  path: string;
  name: string;
  folder: boolean;
  /** Its way from the middle: 0 for the project itself. */
  depth: number;
  /** Where it is around the middle, in radians, and how far out, from 0 to 1. */
  angle: number;
  far: number;
  /** Which of the main folders it belongs to, for its colour. -1: none. */
  branch: number;
  parent: Leaf | null;
}

interface Folder {
  name: string;
  path: string;
  folders: Map<string, Folder>;
  files: string[];
}

const size = (f: Folder): number =>
  f.files.length + [...f.folders.values()].reduce((n, d) => n + size(d), 0);

/**
 * The project as a tree that grows from the middle: every file gets the same
 * share of the circle, folders sit in front of what is in them. The same
 * files always give the same picture.
 */
export function radial(files: string[], most = 400): Leaf[] {
  const top: Folder = { name: "", path: "", folders: new Map(), files: [] };
  for (const path of files.slice(0, most)) {
    const parts = path.split("/");
    let at = top;
    for (const part of parts.slice(0, -1)) {
      let next = at.folders.get(part);
      if (!next) {
        next = {
          name: part,
          path: at.path ? `${at.path}/${part}` : part,
          folders: new Map(),
          files: [],
        };
        at.folders.set(part, next);
      }
      at = next;
    }
    at.files.push(path);
  }
  const out: Leaf[] = [];
  // Empty room between folders, so that they can be told apart.
  const GAP = 0.7;
  const width = (f: Folder): number =>
    f.files.length + [...f.folders.values()].reduce((n, d) => n + width(d) + GAP, 0);
  const all = width(top) || 1;
  let used = 0;
  const step = () => {
    const angle = ((used + 0.5) / all) * 2 * Math.PI - Math.PI / 2;
    used += 1;
    return angle;
  };
  const walk = (f: Folder, parent: Leaf, branch: number) => {
    const order = [...f.folders.values()].sort((a, b) => size(b) - size(a));
    order.forEach((d, i) => {
      // A folder that only holds one other folder is one step, not two.
      let at = d;
      let name = d.name;
      while (at.folders.size === 1 && !at.files.length) {
        const [only] = at.folders.values();
        if (!only) break;
        name += `/${only.name}`;
        at = only;
      }
      const leaf: Leaf = {
        path: at.path,
        name,
        folder: true,
        depth: parent.depth + 1,
        angle: 0,
        far: 0,
        branch: branch < 0 ? i : branch,
        parent,
      };
      out.push(leaf);
      const from = used;
      walk(at, leaf, leaf.branch);
      leaf.angle = ((from + used) / 2 / all) * 2 * Math.PI - Math.PI / 2;
      used += GAP;
    });
    for (const path of f.files)
      out.push({
        path,
        name: path.split("/").at(-1) ?? path,
        folder: false,
        depth: parent.depth + 1,
        angle: step(),
        far: 0,
        branch,
        parent,
      });
  };
  const root: Leaf = {
    path: "",
    name: "",
    folder: true,
    depth: 0,
    angle: 0,
    far: 0,
    branch: -1,
    parent: null,
  };
  out.push(root);
  walk(top, root, -1);
  const deep = Math.max(1, ...out.map((l) => l.depth));
  for (const l of out) l.far = l.depth / deep;
  return out;
}
