import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { languageOf } from "./languages";

/** A piece of a line in one colour; `kind` is a class such as "tok-keyword". */
export interface Piece {
  text: string;
  kind: string;
}

const MOST = 60_000;

/** The lines of a text, each in coloured pieces. Null if the language is not known. */
export async function coloured(
  text: string,
  /** A file name, or the word after ``` in an answer. */
  of: { path?: string; name?: string },
): Promise<Piece[][] | null> {
  if (text.length > MOST) return null;
  const found = of.path
    ? languageOf(of.path)
    : of.name
      ? (LanguageDescription.matchLanguageName(languages, of.name, true) ??
        LanguageDescription.matchFilename(languages, `x.${of.name}`))
      : null;
  if (!found) return null;
  const { language } = await found.load();
  const lines: Piece[][] = [[]];
  const add = (part: string, kind: string) => {
    part.split("\n").forEach((piece, i) => {
      if (i) lines.push([]);
      if (piece) lines.at(-1)?.push({ text: piece, kind });
    });
  };
  let at = 0;
  highlightTree(language.parser.parse(text), classHighlighter, (from, to, kind) => {
    if (from > at) add(text.slice(at, from), "");
    add(text.slice(from, to), kind);
    at = to;
  });
  add(text.slice(at), "");
  return lines;
}
