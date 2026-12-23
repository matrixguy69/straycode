/**
 * A part of the side panel in a window of its own. The core tells the window
 * what it shows before the page starts; the main window has nothing here.
 */
export interface OwnWindow {
  panel: "live" | "changes" | "map" | "background";
  project: number;
  task: number | null;
}

export const ownWindow = (window as { __STRAYCODE_PANEL__?: OwnWindow }).__STRAYCODE_PANEL__;
