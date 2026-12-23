import { GripVertical, PanelBottom, PanelLeft, PanelRight } from "lucide-react";
import { type PointerEvent, useCallback, useRef, useState } from "react";
import { changeSettings } from "../state/actions";
import type { Settings } from "../state/settings";
import { set, useApp } from "../state/store";
import { Menu } from "./Menu";
import { IconButton } from "./ui";

type Side = Settings["panelSide"];
const sides: { id: Side; label: string; icon: typeof PanelLeft; place: string }[] = [
  { id: "left", label: "On the left", icon: PanelLeft, place: "inset-y-2 left-2 w-[30%]" },
  {
    id: "bottom",
    label: "At the bottom",
    icon: PanelBottom,
    place: "bottom-2 left-[calc(30%+16px)] right-[calc(30%+16px)] h-[40%]",
  },
  { id: "right", label: "On the right", icon: PanelRight, place: "inset-y-2 right-2 w-[30%]" },
];

/** The places the panel can go to, only while it is being dragged. */
export function PanelPlaces() {
  const moving = useApp((s) => s.moving);
  const now = useApp((s) => s.settings.panelSide);
  if (!moving) return null;
  return (
    <div aria-hidden="true" className="absolute inset-0 z-50 bg-scrim">
      {sides.map((s) => (
        <span
          key={s.id}
          data-place={s.id}
          className={`place absolute grid place-items-center rounded-lg border bg-raised ${s.place} ${s.id === now ? "border-edge" : "border-rule text-muted"}`}
        >
          {s.label}
        </span>
      ))}
    </div>
  );
}

const placeAt = (e: PointerEvent) =>
  document
    .elementsFromPoint(e.clientX, e.clientY)
    .map((el) => el.closest<HTMLElement>("[data-place]"))
    .find((el) => !!el);

/** Drag it, and the panel goes to another edge. A click offers the same as a menu. */
export function PanelGrip() {
  const side = useApp((s) => s.settings.panelSide);
  const from = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const end = () => {
    from.current = null;
    set({ moving: false });
  };
  const light = (el?: HTMLElement | null) => {
    for (const p of document.querySelectorAll("[data-place]"))
      p.toggleAttribute("data-over", p === el);
  };
  return (
    <>
      <IconButton
        label="Move the panel: drag, or click for places"
        aria-haspopup="menu"
        aria-expanded={!!at}
        className="size-8! cursor-grab touch-none active:cursor-grabbing"
        onPointerDown={(e) => {
          from.current = { x: e.clientX, y: e.clientY };
          dragged.current = false;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!from.current) return;
          const far = Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y);
          if (!dragged.current && far > 6) {
            dragged.current = true;
            set({ moving: true });
          }
          if (dragged.current) light(placeAt(e));
        }}
        onPointerUp={(e) => {
          const place = dragged.current && placeAt(e)?.dataset.place;
          if (place) changeSettings({ panelSide: place as Side });
          end();
        }}
        onPointerCancel={end}
        onClick={(e) => {
          if (dragged.current) return;
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.right - 200, y: box.bottom + 6 });
        }}
      >
        <GripVertical size={14} strokeWidth={1.75} />
      </IconButton>
      {at && (
        <Menu
          label="Where the panel is"
          {...at}
          close={close}
          items={sides.map((s) => ({
            id: s.id,
            label: s.label,
            disabled: s.id === side,
            icon: <s.icon size={15} strokeWidth={1.75} className="shrink-0 text-muted" />,
            run: () => changeSettings({ panelSide: s.id }),
          }))}
        />
      )}
    </>
  );
}
