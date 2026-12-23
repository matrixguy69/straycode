/** A part of the page the user pointed at in the preview. */
export interface Point {
  kind: string;
  text: string;
  /** How to find it with CSS. */
  way: string;
  page: string;
}

const line = (v: unknown, most: number) =>
  typeof v === "string"
    ? v
        .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
        .trim()
        .slice(0, most)
    : "";

/**
 * What a page says was pointed at. The page may have been written to trick
 * somebody, so only short plain texts are taken from it, and the user sees
 * them before anything is sent.
 */
export function readPoint(data: unknown): Point | "left" | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.straycode === "left") return "left";
  if (d.straycode !== "pointed") return null;
  const way = line(d.way, 200);
  if (!way || !/^[\w\s#.:>()-]+$/.test(way)) return null;
  return {
    kind: line(d.kind, 20) || "part",
    text: line(d.text, 60),
    way,
    page: line(d.page, 120),
  };
}

/** Added to the message, in words the user can read as well. */
export const pointText = (p: Point) =>
  `Pointed at in ${p.page}: the ${p.kind}${p.text ? ` "${p.text.replaceAll('"', "'")}"` : ""} (${p.way})`;
