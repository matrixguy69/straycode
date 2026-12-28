import { Ellipsis, Send } from "lucide-react";
import type { MouseEvent } from "react";
import { Button, IconButton } from "../ui";
import { type Item, tipIfCut } from "./List";
import { LargePicture } from "./Picture";
import { PlayMark } from "./PlayMark";

/** The chosen thing, large, with everything that can be done with it. */
export function Screen({ item, page = false, busy, go, change, send, menu }: ScreenProps) {
  const { name, word, facts } = item;
  const acts = (
    <div className={`flex shrink-0 items-center gap-2 ${page ? "mt-5" : ""}`}>
      <Button kind="primary" big busy={busy} onClick={go}>
        {word}
      </Button>
      <Button big disabled={busy} onClick={change} className={page ? "" : "roomy"}>
        Change it
      </Button>
      {send && (
        <Button big disabled={busy} onClick={send} className="wide">
          <Send size={16} strokeWidth={1.75} aria-hidden="true" />
          Send to a friend
        </Button>
      )}
      {menu && (
        <IconButton
          label={`More for ${name}`}
          aria-haspopup="menu"
          className="size-10"
          onClick={menu}
        >
          <Ellipsis size={16} strokeWidth={1.75} />
        </IconButton>
      )}
    </div>
  );
  return (
    <div className="show">
      <button
        type="button"
        aria-label={`${word} ${name}`}
        disabled={busy}
        onClick={go}
        className="thing-screen"
      >
        <LargePicture look={item.look} />
        <span className="key thing-key grid size-16 place-items-center" aria-hidden="true">
          <PlayMark size={4} />
        </span>
      </button>
      <div className="flex shrink-0 items-start gap-6 pt-5">
        <div className="min-w-0 flex-1">
          <h2 className="big-name truncate font-pixel" onPointerEnter={tipIfCut}>
            {name}
          </h2>
          <p className="mt-2 truncate text-muted" onPointerEnter={tipIfCut}>
            {item.about}
          </p>
        </div>
        {!page && acts}
        {page && facts.length > 0 && (
          <dl className="facts flex shrink-0 gap-8 whitespace-nowrap tabular-nums">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="text-xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {page && acts}
    </div>
  );
}
interface ScreenProps {
  item: Item;
  /** On a page of its own there is room for more than in a panel. */
  page?: boolean;
  busy: boolean;
  go: () => void;
  change: () => void;
  /** Only where it can really be sent. */
  send?: () => void;
  /** Only where there is something in it. */
  menu?: (e: MouseEvent) => void;
}
