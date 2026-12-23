import type { Piece } from "../lib/colours";

/** One line of code. `plain` stands in while its colours are not known. */
export const Pieces = ({ line, plain }: { line: Piece[] | undefined; plain: string }) =>
  // A line that has grown since it was coloured is shown as it is.
  line && line.reduce((n, p) => n + p.text.length, 0) === plain.length
    ? line.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: pieces of a line have no other name
        <span key={i} className={p.kind || undefined}>
          {p.text}
        </span>
      ))
    : plain;
