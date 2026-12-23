const minute = 60_000;

/** Short age for lists: "now", "5 min", "3 h", then a date. */
export function ago(then: number, now = Date.now()): string {
  const age = now - then;
  if (age < minute) return "now";
  if (age < 60 * minute) return `${Math.floor(age / minute)} min`;
  if (age < 24 * 60 * minute) return `${Math.floor(age / (60 * minute))} h`;
  const sameYear = new Date(then).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
  }).format(then);
}

/** The same, as part of a sentence: "just now", "5 min ago", "2 Jan". */
export function agoText(then: number, now = Date.now()): string {
  const short = ago(then, now);
  return short === "now" ? "just now" : / (min|h)$/.test(short) ? `${short} ago` : short;
}

export function fileSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** How long something took: "0.4 s", "12 s", "1 min 48 s". */
export function duration(ms: number): string {
  if (ms < 1000) return `${(ms / 1000).toFixed(1)} s`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  return min < 60 ? `${min} min ${s % 60} s` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** "1 file", "3 files". */
export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Large numbers in few characters: "940", "12.4K", "3.1M". */
export function short(n: number): string {
  if (n < 1000) return String(Math.round(n));
  const [value, unit] = n < 999_950 ? [n / 1000, "K"] : [n / 1_000_000, "M"];
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")}${unit}`;
}

export const greeting = (hour: number) =>
  hour < 5
    ? "Up late?"
    : hour < 12
      ? "Good morning"
      : hour < 18
        ? "Good afternoon"
        : "Good evening";
