/**
 * Whether somebody may be typing a key or a password right now, in any window of
 * the app. As long as that is so, no foreign page is there: one that runs beside
 * the field can take the keyboard with `focus()`, and nothing in the browser
 * stops it. Only `SecretField` and `ForeignPage` have to know this.
 */
import { useSyncExternalStore } from "react";

/** The fields that are open in this window. */
const here = new Set<symbol>();
/** Other windows in which one is open, by the name each gave itself. */
const elsewhere = new Set<string>();
/** A new window does not know yet how it is in the others. */
let unsure = false;
const listeners = new Set<() => void>();
const changed = () => {
  for (const l of listeners) l();
};

const me = Math.random().toString(36).slice(2);
let line: BroadcastChannel | null = null;
type Word = { from: string; open: boolean; asks?: boolean };
const tell = (open: boolean, asks = false) =>
  line?.postMessage({ from: me, open, asks } satisfies Word);

export const typingSecret = () => here.size > 0 || elsewhere.size > 0 || unsure;

/** One field is open, until what comes back is called. */
export function holdPages(): () => void {
  const mine = Symbol();
  here.add(mine);
  if (here.size === 1) tell(true);
  changed();
  return () => {
    if (!here.delete(mine)) return;
    if (!here.size) tell(false);
    changed();
  };
}

export const useTypingSecret = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, typingSecret);

/** How long a new window waits for the others before it shows a page. */
const ANSWER = 300;

/**
 * Lets the windows of the app tell each other. Only our own pages have this
 * origin, so no preview can hear it or speak in it.
 */
export function joinWindows(asks: boolean): () => void {
  const channel = new BroadcastChannel("straycode-secret");
  line = channel;
  channel.onmessage = ({ data }: MessageEvent<Word>) => {
    if (data.open) elsewhere.add(data.from);
    else elsewhere.delete(data.from);
    if (!data.asks) unsure = false;
    changed();
    if (data.asks) tell(here.size > 0);
  };
  unsure = asks;
  tell(here.size > 0, true);
  const timer = setTimeout(() => {
    unsure = false;
    changed();
  }, ANSWER);
  // A window that closes has no field any more.
  const gone = () => tell(false);
  addEventListener("pagehide", gone);
  return () => {
    gone();
    clearTimeout(timer);
    removeEventListener("pagehide", gone);
    channel.close();
    line = null;
    unsure = false;
    elsewhere.clear();
  };
}
