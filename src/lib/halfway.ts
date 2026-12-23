/** The end of a line with its open ** and ` closed. Half a mark is left out. */
function finish(line: string): string {
  for (let i = 0; i < line.length; i++) {
    const mark = line[i] === "`" ? "`" : line.startsWith("**", i) ? "**" : null;
    if (!mark) continue;
    const from = i + mark.length;
    const end = line.indexOf(mark, from);
    if (end >= 0) {
      i = end + mark.length - 1;
      continue;
    }
    const rest = line.slice(from);
    const before = line.slice(0, i);
    if (!rest) return before;
    if (mark === "`") return `${line}\``;
    // "2 ** 3" is no bold text.
    if (/^\s/.test(rest)) continue;
    const inner = finish(rest);
    return inner ? `${before}**${inner}**` : before;
  }
  // The first of two stars. A single one after a space may be the start of bold text too.
  return line.endsWith("*") && !line.endsWith("**") ? line.slice(0, -1) : line;
}

/**
 * Text that is still being written, as it will look: what is bold or code so
 * far is shown as that already, and no mark is seen before its partner came.
 */
export function halfway(text: string): string {
  const at = text.lastIndexOf("\n") + 1;
  const [before, last] = [text.slice(0, at), text.slice(at)];
  const inCode = (before.match(/^\s*```/gm)?.length ?? 0) % 2 === 1;
  // The first marks of a fence.
  if (/^\s*`{1,2}$/.test(last)) return before;
  if (inCode || /^\s*```/.test(last)) return text;
  return before + finish(last);
}
