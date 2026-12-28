import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import type { Past } from "../../lib/story";
import { shotOf } from "../../lib/thingsShots";
import { goToVersion } from "../../state/agent";
import { settled, useApp } from "../../state/store";
import { Shot } from "../Pictures";
import { linkStyle } from "../ui";

/** More than so many are behind a press, or the newest wish would be far down. */
const SHOWN = 2;

const DOES = { now: "How it is now", earlier: "Go back to this one", later: "Bring this one back" };

/** How it looked before the newest wish, with one press back. A version nobody took a picture of has none. */
export function Before({ task, project, all, starter }: BeforeProps) {
  const free = useApp((s) => settled(s, task));
  const [going, setGoing] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  // How it looked before this talk began, for one that has no starter picture.
  const [earlier, setEarlier] = useState<string | null>(null);
  const wanted = all.some((v) => v.run === 0 && !v.picture) && !(starter && shotOf(starter));
  useEffect(() => {
    setEarlier(null);
    if (!wanted || project === undefined) return;
    let gone = false;
    api.pictureBefore(project, task).then(
      (picture) => {
        if (!gone) setEarlier(picture);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [wanted, project, task]);
  if (!all.length) return null;
  const shown = (open ? all : all.slice(-SHOWN)).map((v) =>
    v.run === 0 && !v.picture ? { ...v, picture: earlier } : v,
  );
  const came = (v: Past) => v.run === 0 && !!starter && !!shotOf(starter);
  const pictures = shown.some((v) => v.picture || came(v));
  const more = all.length - SHOWN;
  return (
    <div className="grid grid-cols-1 gap-2">
      {more > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`justify-self-start text-sm ${linkStyle}`}
        >
          {open ? "Fewer versions" : `${more} earlier`}
        </button>
      )}
      <ul aria-label="How it looked before" className="-my-2 grid grid-cols-1">
        {shown.map((v) => (
          <li key={v.run}>
            <button
              type="button"
              aria-current={v.is === "now" ? "true" : undefined}
              disabled={v.is === "now" || !free || going !== null}
              onClick={async () => {
                setGoing(v.run);
                await goToVersion(task, v.run);
                setGoing(null);
              }}
              className="-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-lg p-2 text-left answers enabled:active:scale-[0.98]"
            >
              {pictures && (
                <span className="block w-22 shrink-0">
                  {v.picture && (
                    <Shot
                      name={v.picture}
                      label=""
                      className={`w-full rounded-md ${going === v.run ? "pulse" : ""}`}
                    />
                  )}
                  {starter && came(v) && (
                    <img
                      src={shotOf(starter)?.small}
                      alt=""
                      draggable={false}
                      className="block aspect-[16/10] w-full rounded-md object-cover"
                    />
                  )}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span
                  className="block truncate font-medium"
                  data-tip={v.name.length > 26 ? v.name : undefined}
                >
                  {v.name}
                </span>
                <span className="block text-sm text-muted">{DOES[v.is]}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
interface BeforeProps {
  task: number;
  project: number | undefined;
  all: Past[];
  /** The starter it was made from, if the first of them is still as it came with the app. */
  starter: string | undefined;
}
