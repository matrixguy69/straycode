import { CornerDownRight } from "lucide-react";
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";

/** What could be wished for next. A press only fills the box. */
export function Ideas({
  all,
  label,
  pick,
}: {
  all: string[];
  /** What stands above them, where there is room for it. */
  label: ReactNode;
  pick: (text: string) => void;
}) {
  if (!all.length && !label) return null;
  return (
    <div className="pb-2">
      {label && <p className="pb-1 text-sm text-pretty text-muted">{label}</p>}
      {all.length > 0 && (
        <ul aria-label="Ideas">
          {all.map((text) => (
            <li key={text}>
              <button
                type="button"
                data-tip={text.length > 38 ? text : undefined}
                onClick={() => pick(text)}
                className="-mx-2 flex h-8 w-[calc(100%+16px)] items-center gap-3 rounded-md px-2 text-left text-muted answers hover:text-text active:scale-[0.98]"
              >
                <CornerDownRight size={16} strokeWidth={1.75} className="shrink-0" />
                <span className="truncate">{text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The part that scrolls, above the box that always stays. */
export function Feed({
  roomy,
  follow,
  children,
}: {
  roomy: boolean;
  /** When this changes, what is newest comes into sight: its beginning, if it is long. */
  follow: string;
  children: ReactNode;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ above: false, below: false });
  const look = useCallback(() => {
    const el = area.current;
    if (!el) return;
    const above = el.scrollTop > 4;
    const below = el.scrollHeight - el.scrollTop - el.clientHeight > 8;
    setAt((was) => (was.above === above && was.below === below ? was : { above, below }));
  }, []);
  /** The newest stays in sight while things are still coming in, until somebody scrolls. */
  const stick = useRef(true);
  const align = useCallback(() => {
    const el = area.current;
    const newest = stick.current && el?.querySelector<HTMLElement>("[data-newest]");
    if (!el || !newest) return;
    el.scrollTop += newest.getBoundingClientRect().top - el.getBoundingClientRect().top - 16;
  }, []);
  useLayoutEffect(() => {
    const el = area.current;
    const inner = el?.firstElementChild;
    if (!el || !inner) return;
    const watch = new ResizeObserver(() => {
      align();
      look();
    });
    watch.observe(el);
    watch.observe(inner);
    const mine = () => {
      stick.current = false;
    };
    const events = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const e of events) el.addEventListener(e, mine, { passive: true });
    return () => {
      watch.disconnect();
      for (const e of events) el.removeEventListener(e, mine);
    };
  }, [align, look]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when something new came
  useLayoutEffect(() => {
    stick.current = true;
    align();
  }, [follow]);
  return (
    <div
      ref={area}
      onScroll={look}
      data-above={at.above}
      data-below={at.below}
      className="fades min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
    >
      <div
        className={`grid grid-cols-1 content-start ${roomy ? "gap-5 p-6 pb-4" : "gap-3 p-4 pb-3"}`}
      >
        {children}
      </div>
    </div>
  );
}
