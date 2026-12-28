import { type RefObject, useEffect, useState } from "react";
import { api } from "../../lib/api";

/** In points of a picture, twice as large as it is shown in a list. */
const [W, H] = [208, 130];

/** Small ones are kept as text of a few KB each. */
const small = new Map<string, string>();
/** Large ones are megabytes, so only the last few. */
const large = new Map<string, string>();
const KEEP = 4;

/** One after the other, or forty pictures at once would stop everything else. */
let line: Promise<unknown> = Promise.resolve();

async function shrink(name: string): Promise<string | null> {
  const have = small.get(name);
  if (have) return have;
  const img = new Image();
  img.src = await api.picture(name);
  await img.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const c = canvas.getContext("2d");
  if (!c) return null;
  // Its upper part, as wide as it is: there a page says what it is.
  const high = Math.min(img.height, (img.width * H) / W);
  const wide = Math.min(img.width, (high * W) / H);
  c.imageSmoothingQuality = "high";
  c.drawImage(img, (img.width - wide) / 2, 0, wide, high, 0, 0, W, H);
  const url = canvas.toDataURL("image/webp", 0.86);
  small.set(name, url);
  return url;
}

/** A kept picture in the size of a list, made once `place` comes near the window. */
export function useSmall(name: string | null, place: RefObject<Element | null>): string | null {
  const [url, setUrl] = useState<string | null>(() => (name && small.get(name)) || null);
  useEffect(() => {
    const have = name ? small.get(name) : null;
    setUrl(have ?? null);
    if (!name || have) return;
    let gone = false;
    const load = () => {
      line = line.then(async () => {
        if (gone) return;
        const made = await shrink(name).catch(() => null);
        if (!gone && made) setUrl(made);
      });
    };
    if (typeof IntersectionObserver === "undefined" || !place.current) {
      load();
      return () => {
        gone = true;
      };
    }
    const watch = new IntersectionObserver(
      (all) => {
        if (!all.some((e) => e.isIntersecting)) return;
        watch.disconnect();
        load();
      },
      { rootMargin: "200px" },
    );
    watch.observe(place.current);
    return () => {
      gone = true;
      watch.disconnect();
    };
  }, [name, place]);
  return url;
}

/** Somebody going through the list with the arrows stays at the last one, not at each. */
const REST = 90;

/** A kept picture as it is. Until it is there, its small one, if that is known. */
export function useLarge(name: string | null): string | null {
  const [found, setFound] = useState<{ name: string; url: string } | null>(null);
  useEffect(() => {
    if (!name || large.has(name)) return;
    let gone = false;
    const timer = setTimeout(async () => {
      try {
        const url = await api.picture(name);
        large.set(name, url);
        if (large.size > KEEP) large.delete(large.keys().next().value as string);
        if (!gone) setFound({ name, url });
      } catch {
        // The small one, or the sign, stays.
      }
    }, REST);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [name]);
  if (!name) return null;
  return large.get(name) ?? (found?.name === name ? found.url : null) ?? small.get(name) ?? null;
}
