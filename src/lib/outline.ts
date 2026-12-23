/** One name in a file: a function, a type or a heading, and where it is. */
export interface Named {
  line: number;
  name: string;
  /** How deep it is, from 0. */
  depth: number;
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/;
const BEFORE =
  /^(?:(?:export|default|pub(?:\([^)]*\))?|public|private|protected|internal|static|async|abstract|final|unsafe|override|sealed|partial|declare|virtual|inline)\s+)*/;
const DECLARES =
  /^(?:fn|function\*?|class|struct|enum|trait|impl(?:<[^>]*>)?|interface|def|func|mod|module|namespace|record|type|macro_rules!)\s+(?:\([^)]*\)\s*)?([^\s({:=;]+(?:\s+for\s+[^\s{(]+)?)/;
const VALUE =
  /^(?:const|let|var)\s+([\w$]+)[^=]*=\s*(?:async\s*)?(?:function\b|\([^)]*\)[^=]*=>|\w+\s*=>|(?:memo|lazy|forwardRef)\()/;

/** What stands in a file, read from how its lines begin. A help to find one's way, not a parser. */
export function outline(path: string, text: string, most = 400): Named[] {
  const markdown = /\.(md|markdown)$/i.test(path);
  const out: Named[] = [];
  let fence = false;
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (out.length === most) break;
    if (markdown) {
      if (/^\s*```/.test(raw)) fence = !fence;
      const head = fence ? null : HEADING.exec(raw);
      if (head)
        out.push({
          line: i + 1,
          name: (head[2] ?? "").replace(/\*\*|`/g, ""),
          depth: (head[1]?.length ?? 1) - 1,
        });
      continue;
    }
    const line = raw.trimStart();
    const room = raw.slice(0, raw.length - line.length).replaceAll("\t", "    ").length;
    if (room > 8 || line.length > 400) continue;
    const rest = line.replace(BEFORE, "");
    const name = (DECLARES.exec(rest) ?? VALUE.exec(rest))?.[1];
    if (name) out.push({ line: i + 1, name, depth: room ? 1 : 0 });
  }
  return out;
}
