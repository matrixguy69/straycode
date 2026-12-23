import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";

/** Pictures already shown, by name: they never change. A picture can be
 * 7 MB as text, so only the latest few are kept in memory. */
const seen = new Map<string, string>();
const KEEP = 24;
const keep = (name: string, url: string) => {
  seen.delete(name);
  seen.set(name, url);
  if (seen.size > KEEP) seen.delete(seen.keys().next().value as string);
};

/** A kept picture, loaded from the app's data folder. */
export function Thumb({ name, label, size = 56 }: { name: string; label: string; size?: number }) {
  const [url, setUrl] = useState(() => seen.get(name) ?? null);
  useEffect(() => {
    if (seen.has(name)) return;
    api.picture(name).then(
      (u) => {
        keep(name, u);
        setUrl(u);
      },
      () => {},
    );
  }, [name]);
  return (
    <span
      style={{ width: size, height: size }}
      className="block shrink-0 overflow-hidden rounded-md border border-rule bg-raised"
    >
      {url && <img src={url} alt={label} className="size-full object-cover" draggable={false} />}
    </span>
  );
}

/** A picture the app took of a page, as wide as its place. */
export function Shot({ name, label, className = "" }: ShotProps) {
  const [url, setUrl] = useState<string | null>(() => seen.get(name) ?? null);
  useEffect(() => {
    const have = seen.get(name);
    if (have) return setUrl(have);
    let gone = false;
    api.picture(name).then(
      (u) => {
        keep(name, u);
        if (!gone) setUrl(u);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [name]);
  return (
    <span
      className={`block aspect-[16/10] overflow-hidden bg-raised ${url ? "" : "pulse"} ${className}`}
    >
      {url && (
        <img src={url} alt={label} className="fade-in size-full object-cover" draggable={false} />
      )}
    </span>
  );
}
interface ShotProps {
  name: string;
  label: string;
  className?: string;
}

/** Pictures waiting in the message box, each with a way to take it out. */
export function PictureRow({ names, remove }: { names: string[]; remove: (name: string) => void }) {
  if (!names.length) return null;
  return (
    <ul aria-label="Pictures" className="flex flex-wrap gap-2 px-3 pt-3">
      {names.map((n, i) => (
        <li key={n} className="group relative">
          <Thumb name={n} label={`Picture ${i + 1}`} />
          <button
            type="button"
            aria-label={`Remove picture ${i + 1}`}
            onClick={() => remove(n)}
            className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-rule bg-raised text-muted opacity-0 shadow-float group-hover:opacity-100 hover:bg-fill-hover hover:text-text focus-visible:opacity-100 active:scale-95"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Reads picture files as base64 data addresses. */
export const readPicture = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
