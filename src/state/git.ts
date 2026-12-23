import type { GitFile } from "../lib/api";

/**
 * Which files are ticked when the commit window opens: those of the task on
 * screen if it changed any, otherwise all. Never one that may hold passwords.
 */
export function firstChoice(
  files: GitFile[],
  changed: string[],
): { paths: string[]; fromTask: boolean } {
  const safe = files.filter((f) => !f.secret).map((f) => f.path);
  const ofTask = safe.filter((p) => changed.includes(p));
  return ofTask.length ? { paths: ofTask, fromTask: true } : { paths: safe, fromTask: false };
}
