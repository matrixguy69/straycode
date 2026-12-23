import { flushSync } from "react-dom";
import { lessMotion } from "./smooth";

type Moving = Document & {
  startViewTransition?: (
    change: () => void,
  ) => Record<"ready" | "finished" | "updateCallbackDone", Promise<unknown>>;
};

/**
 * Changes what is on screen while things with a `view-transition-name`, such as
 * the message box, move from their old place to the new one. The change is made
 * a moment later: wait for it before anything that builds on it.
 */
export async function glide(change: () => void): Promise<void> {
  const page = document as Moving;
  if (!page.startViewTransition || document.hidden || lessMotion()) return change();
  const moving = page.startViewTransition(() => flushSync(change));
  // A second one that starts meanwhile ends the first. That is no problem.
  for (const p of [moving.ready, moving.finished]) p.catch(() => {});
  await moving.updateCallbackDone;
}
