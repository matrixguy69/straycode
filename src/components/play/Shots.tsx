import { History } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Version } from "../../lib/finish";
import { goToVersion } from "../../state/agent";
import { settled, useApp } from "../../state/store";
import { Shot } from "../Pictures";

/** How it looked after each wish, as pictures, with one click back. */
export function Shots({
  task,
  all,
  now,
  low,
}: {
  task: number;
  all: Version[];
  now: number;
  low: boolean;
}) {
  const free = useApp((s) => settled(s, task));
  const [going, setGoing] = useState<number | null>(null);
  const row = useRef<HTMLUListElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new one is at the end
  useEffect(() => {
    if (row.current) row.current.scrollLeft = row.current.scrollWidth;
  }, [all.length]);
  if (all.length < 2) return null;
  return (
    <ul
      ref={row}
      aria-label="How it looked before"
      className={`-mx-1 flex shrink-0 gap-3 overflow-x-auto px-1 ${low ? "pt-1 pb-1" : "pt-2 pb-1"}`}
    >
      {all.map((v) => {
        const on = v.run === now;
        const name = v.run === 0 ? "How it came" : v.name;
        return (
          <li key={v.run} className={`shrink-0 ${low ? "w-14" : "w-24"}`}>
            <button
              type="button"
              aria-current={on ? "true" : undefined}
              aria-label={on ? `${name}, this is how it is now` : `Go back to: ${name}`}
              data-tip={on ? "This is how it is now" : name}
              disabled={on || !free || going !== null}
              onClick={async () => {
                setGoing(v.run);
                await goToVersion(task, v.run);
                setGoing(null);
              }}
              className="group block w-full rounded-md text-left text-xs text-muted enabled:hover:text-text enabled:active:scale-[0.97] aria-[current=true]:text-text"
            >
              <span
                className={`relative block overflow-hidden rounded-sm after:absolute after:inset-0 after:rounded-sm after:ring-inset ${on ? "after:ring-2 after:ring-text" : "after:ring-1 after:ring-rule"} ${going === v.run ? "pulse" : ""}`}
              >
                {v.picture ? (
                  <Shot name={v.picture} label="" />
                ) : (
                  <span className="grid aspect-[16/10] place-items-center bg-wing text-muted">
                    <History size={16} strokeWidth={1.75} />
                  </span>
                )}
                {!on && !low && (
                  <span className="absolute inset-x-1 bottom-1 z-10 grid h-6 translate-y-1 place-items-center rounded-sm bg-box text-text opacity-0 transition-[opacity,translate] duration-120 group-enabled:group-hover:translate-y-0 group-enabled:group-hover:opacity-100 group-enabled:group-focus-visible:translate-y-0 group-enabled:group-focus-visible:opacity-100">
                    Go back
                  </span>
                )}
              </span>
              {!low && <span className="mt-1 block truncate">{on ? "Now" : name}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
