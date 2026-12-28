import type { State } from "../../state/store";

/**
 * Whether everything beside a game may step aside while somebody plays. Not
 * while the cat is at work or asks something, nor when a part of the game was
 * just pointed at: then the box to write in is needed. When it does so, is
 * decided in `story/useAlone.ts`.
 */
export const mayStepAside = (s: State) =>
  s.settings.panelAway &&
  !s.settings.coder &&
  (s.task === null || !s.running.includes(s.task)) &&
  !s.drafts[s.task === null ? "new" : `reply-${s.task}`]?.points?.length;
