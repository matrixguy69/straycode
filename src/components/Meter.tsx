import type { Meter } from "../lib/api";
import { duration } from "../lib/time";

/** "38 of 50 left", "about 60 % left", "Used up" */
export function leftText(m: Meter): string {
  if (m.share >= 1) return "Used up";
  if (m.used !== null && m.most !== null)
    return `${Math.max(0, m.most - m.used)} of ${m.most} left`;
  return `${m.source === "estimated" ? "about " : ""}${Math.round((1 - m.share) * 100)} % left`;
}

/** "in 5 h 20 min" */
export const renewsText = (m: Meter, now = Date.now()) =>
  m.renews !== null && m.renews > now ? `Renewed in ${duration(m.renews - now)}` : null;

/** Fills up as the free amount is used. Amber near the end, red when it is gone. */
export function MeterBar({ meter }: { meter: Meter | null }) {
  const share = meter?.share ?? 0;
  const colour = share >= 1 ? "bg-danger" : share > 0.8 ? "bg-warn" : "bg-track";
  return (
    <span aria-hidden="true" className="block h-1.5 w-full overflow-hidden rounded-full bg-fill">
      <span
        className={`block h-full rounded-full ${colour}`}
        style={{ width: share ? `max(4px, ${share * 100}%)` : 0 }}
      />
    </span>
  );
}
