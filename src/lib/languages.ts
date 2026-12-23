import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { baseName } from "./paths";

export const languageOf = (path: string) =>
  LanguageDescription.matchFilename(languages, baseName(path));

export const languageName = (path: string) => languageOf(path)?.name ?? "Plain text";
