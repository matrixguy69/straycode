/**
 * Which copies of a starter had their mood decided, by their folder. "given": the
 * app put on the one from the settings. "own": somebody turned something there
 * by hand, and the app never does it again.
 */
type How = "given" | "own";

const PLACE = "straycode.moods";
const MOST = 300;

function read(): [string, How][] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(PLACE) ?? "[]");
    if (!Array.isArray(all)) return [];
    return all.filter(
      (e) => Array.isArray(e) && typeof e[0] === "string" && ["given", "own"].includes(e[1]),
    );
  } catch {
    return [];
  }
}

export const moodDecided = (path: string): How | null =>
  read().find(([p]) => p === path)?.[1] ?? null;

export function decideMood(path: string, how: How) {
  if (moodDecided(path) === how) return;
  const all = [...read().filter(([p]) => p !== path), [path, how]].slice(-MOST);
  try {
    localStorage.setItem(PLACE, JSON.stringify(all));
  } catch {
    // Then an untouched copy may get the mood once more.
  }
}
