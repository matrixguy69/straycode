import type { CSSProperties } from "react";
import type { Mood, MoodId } from "../../lib/api";

export const MOOD_NAMES: Record<MoodId, string> = {
  chill: "Chill",
  normal: "Normal",
  insane: "Insane",
};

/** Ready-made settings of a game, each one press away. Nothing where there are none. */
export function Moods({ moods, mood, choose }: MoodsProps) {
  if (!moods.length) return null;
  const at = moods.findIndex((m) => m.id === mood);
  return (
    <div
      role="group"
      aria-label="Mood"
      className="seg min-w-0 flex-1"
      style={{ "--n": moods.length, "--at": Math.max(0, at) } as CSSProperties}
    >
      {at >= 0 && <span className="thumb" />}
      {moods.map(({ id }) => (
        <button key={id} type="button" aria-pressed={id === mood} onClick={() => choose(id)}>
          {MOOD_NAMES[id]}
        </button>
      ))}
    </div>
  );
}
interface MoodsProps {
  moods: Mood[];
  /** The one the knobs stand at. Null: somewhere of their own. */
  mood: MoodId | null;
  choose: (id: MoodId) => void;
}
