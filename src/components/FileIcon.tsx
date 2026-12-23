import {
  Braces,
  Database,
  File,
  FileCode,
  FileText,
  GitBranch,
  Image,
  type LucideIcon,
  Palette,
  Settings2,
  SquareTerminal,
} from "lucide-react";

const groups: [LucideIcon, string, string][] = [
  [FileCode, "text-syn-number", "js mjs cjs jsx"],
  [FileCode, "text-syn-function", "ts mts cts tsx go"],
  [FileCode, "text-syn-type", "rs rb java kt swift cs php scala"],
  [FileCode, "text-syn-string", "py vue lua r dart"],
  [FileCode, "text-syn-keyword", "html htm xml svelte astro c h cpp hpp cc"],
  [Palette, "text-syn-keyword", "css scss sass less"],
  [Braces, "text-syn-number", "json jsonc json5"],
  [Settings2, "text-muted", "toml yaml yml ini env conf config lock"],
  [FileText, "text-muted", "md mdx txt rst pdf"],
  [Image, "text-syn-string", "png jpg jpeg gif webp svg ico bmp avif"],
  [SquareTerminal, "text-syn-string", "sh bash ps1 bat cmd"],
  [Database, "text-syn-function", "sql db sqlite csv"],
];

const byExtension = new Map(
  groups.flatMap(([Icon, colour, list]) =>
    list.split(" ").map((ext) => [ext, { Icon, colour }] as const),
  ),
);

/** Shape and colour hint at the file type. The name next to it carries the meaning. */
export function FileIcon({ name, size = 16 }: { name: string; size?: number }) {
  const lower = name.toLowerCase();
  const found = lower.startsWith(".git")
    ? { Icon: GitBranch, colour: "text-muted" }
    : byExtension.get(lower.slice(lower.lastIndexOf(".") + 1));
  const { Icon, colour } = found ?? { Icon: File, colour: "text-muted" };
  return (
    <Icon size={size} strokeWidth={1.75} className={`shrink-0 ${colour}`} aria-hidden="true" />
  );
}
