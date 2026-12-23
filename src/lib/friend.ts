export const ITCH = "https://itch.io/game/new";

/** Films are small; anything larger is not one of ours. */
const LARGEST = 20 * 1024 * 1024;

export interface Film {
  data: ArrayBuffer;
  type: string;
}
/** "none": there is no drawing to film. "failed": there is one, and it could not be filmed. */
export type Clip = Film | "none" | "failed";

/** What a page answered. The page may be anybody's, so only the agreed form counts. */
export function readClip(data: unknown): Clip | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.straycode !== "clip") return null;
  if (typeof d.error === "string") return d.error === "none" ? "none" : "failed";
  if (!(d.data instanceof ArrayBuffer) || d.data.byteLength > LARGEST) return null;
  if (typeof d.type !== "string" || !/^video\/(webm|mp4)(;[\w\s=",.-]*)?$/i.test(d.type))
    return null;
  return { data: d.data, type: d.type.split(";")[0]!.toLowerCase() };
}

/** The page that is shown. In the playroom its frame is called like the game. */
export const shownPage = () =>
  document.querySelector<HTMLIFrameElement>('iframe[title="Preview of the project"]') ??
  document.querySelector<HTMLIFrameElement>("main iframe[src]");

/**
 * Asks the page for a film of its largest canvas. Null: no answer in time.
 */
export function askClip(
  frame: HTMLIFrameElement,
  seconds: number,
  patience: number,
  stop?: AbortSignal,
): Promise<Clip | null> {
  const page = frame.contentWindow;
  let from: string;
  try {
    from = new URL(frame.src).origin;
  } catch {
    return Promise.resolve(null);
  }
  if (!page) return Promise.resolve(null);
  return new Promise((resolve) => {
    const end = (clip: Clip | null) => {
      clearTimeout(timer);
      removeEventListener("message", hear);
      stop?.removeEventListener("abort", quit);
      resolve(clip);
    };
    const quit = () => end(null);
    const hear = (e: MessageEvent) => {
      if (e.source !== page || e.origin !== from) return;
      const clip = readClip(e.data);
      if (clip) end(clip);
    };
    const timer = setTimeout(quit, patience);
    addEventListener("message", hear);
    stop?.addEventListener("abort", quit);
    page.postMessage({ straycode: "clip", seconds }, from);
  });
}

const BADGE = "straycode.badge";
/** Whether a saved page says what it was made with. On, until somebody switches it off. */
export const readBadge = () => {
  try {
    return localStorage.getItem(BADGE) !== "off";
  } catch {
    return true;
  }
};
export const keepBadge = (on: boolean) => {
  try {
    localStorage.setItem(BADGE, on ? "on" : "off");
  } catch {
    // Then it is asked for again next time.
  }
};
