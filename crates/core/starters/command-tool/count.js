// The work itself, with no printing, so that it can be tested and used elsewhere.
import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";

const SKIP = new Set(["node_modules", "dist", "build", "target", "vendor"]);
const TOO_BIG = 2_000_000;

/**
 * Files and lines of text for each file type in a folder, most lines first.
 * Hidden entries, links, build folders, binary and very large files are left out.
 */
export async function count(folder) {
  const types = new Map();

  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory() && !SKIP.has(entry.name)) await walk(path);
      else if (entry.isFile()) await add(path);
    }
  }

  async function add(path) {
    if ((await stat(path)).size > TOO_BIG) return;
    const text = await readFile(path, "utf8");
    if (text.includes("\0")) return;
    const type = extname(path).toLowerCase() || "(none)";
    const sum = types.get(type) ?? { type, files: 0, lines: 0 };
    sum.files += 1;
    sum.lines += text.split("\n").length - (text === "" || text.endsWith("\n") ? 1 : 0);
    types.set(type, sum);
  }

  await walk(folder);
  return [...types.values()].sort((a, b) => b.lines - a.lines || a.type.localeCompare(b.type));
}
