export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

export const joinPath = (parent: string, name: string) => (parent ? `${parent}/${name}` : name);

export const isWithin = (path: string, folder: string) =>
  path === folder || path.startsWith(`${folder}/`);

/** Where `path` ends up after `from` (it, or a folder above it) becomes `to`. */
export const movePath = (path: string, from: string, to: string) =>
  isWithin(path, from) ? to + path.slice(from.length) : path;

/** Shortens a folder path in the middle, because its end says the most. */
export function shortPath(path: string, most = 52): string {
  const parts = path.split(/[\\/]/);
  if (path.length <= most || parts.length < 4) return path;
  const slash = path.includes("\\") ? "\\" : "/";
  let end = parts.at(-1) ?? "";
  for (let i = parts.length - 2; i > 1; i--) {
    const longer = `${parts[i]}${slash}${end}`;
    if (longer.length + (parts[0]?.length ?? 0) + 3 > most) break;
    end = longer;
  }
  return `${parts[0]}${slash}…${slash}${end}`;
}
