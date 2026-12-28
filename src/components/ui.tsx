import { Check, Copy, LoaderCircle } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { CAT, COATS, FACE, INK, inked, type Path, paths, useSharp } from "../lib/brand";
import { showKeys } from "../lib/keys";
import { copyText } from "../state/agent";

const kinds = {
  // The one main button of a page is the lamp in the street.
  primary: "lamp",
  danger: "bg-danger-fill text-on-danger hover:opacity-90 active:scale-[0.97]",
  plain: "bg-fill text-text hover:bg-fill-hover active:scale-[0.97]",
  quiet: "answers text-muted hover:text-text active:scale-[0.97]",
};

export function Button({
  kind = "plain",
  big = false,
  busy = false,
  className = "",
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: keyof typeof kinds;
  /** For the one thing a page is about. */
  big?: boolean;
  /** Something is under way. The words keep their room, so nothing moves. */
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={`relative inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap focus-visible:outline-offset-2 ${big ? "h-10 px-4" : "h-8 px-3"} ${busy ? "" : "disabled:opacity-40"} ${kinds[kind]} ${className}`}
      {...rest}
    >
      {busy ? (
        <>
          <span className="inline-flex items-center gap-2 opacity-0">{children}</span>
          <span className="absolute inset-0 grid place-items-center">
            <LoaderCircle
              size={16}
              strokeWidth={1.75}
              className="animate-spin"
              aria-hidden="true"
            />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

/** An action inside a line of text. See `.link` in styles.css. */
export const linkStyle = "link font-medium disabled:opacity-50";

/** Icon-only button. The label is required because the icon says nothing to a screen reader. */
export function IconButton({
  label,
  keys,
  small = false,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  keys?: string;
  /** 24 instead of 32, inside a row or a dense bar. */
  small?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      data-keys={keys}
      className={`grid shrink-0 place-items-center rounded-md text-muted answers hover:text-text active:scale-95 aria-pressed:text-text ${small ? "size-6" : "size-8"} ${className}`}
      {...rest}
    />
  );
}

/** Copies something, and answers where it was pressed: the sign becomes a tick. */
export function CopyButton({
  text,
  label = "Copy",
  small,
  className = "",
}: {
  text: string;
  label?: string;
  small?: boolean;
  className?: string;
}) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <IconButton
      label={done ? "Copied" : label}
      small={small}
      className={className}
      onClick={async () => setDone(await copyText(text, null))}
    >
      {done ? (
        <Check
          key="done"
          size={16}
          strokeWidth={1.75}
          className="pop text-added"
          aria-hidden="true"
        />
      ) : (
        <Copy key="copy" size={16} strokeWidth={1.75} aria-hidden="true" />
      )}
    </IconButton>
  );
}

/** In the app's own colour when on, so one look is enough. */
export const Switch = (props: InputHTMLAttributes<HTMLInputElement>) => (
  <input
    type="checkbox"
    role="switch"
    aria-checked={props.checked}
    className="relative block h-6 w-10 shrink-0 appearance-none rounded-full bg-fill-hover transition-colors hover:bg-edge active:brightness-90 before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-muted before:transition-transform checked:bg-switch checked:hover:brightness-110 checked:active:brightness-90 checked:before:translate-x-4 checked:before:bg-white focus-visible:outline-offset-2 disabled:opacity-50"
    {...props}
  />
);

/** A real checkbox, drawn by us so it looks the same in every theme. */
export const Checkbox = (props: ComponentProps<"input">) => (
  <span className="relative grid size-5 shrink-0 place-items-center">
    <input
      type="checkbox"
      className="peer absolute inset-0 appearance-none rounded-sm border border-edge bg-stage before:absolute before:-inset-1.5 checked:border-switch checked:bg-switch indeterminate:border-switch indeterminate:bg-switch hover:border-text focus-visible:outline-offset-2 active:scale-95 disabled:opacity-50 forced-colors:appearance-auto"
      {...props}
    />
    <Check
      size={16}
      strokeWidth={1.75}
      aria-hidden="true"
      className="pointer-events-none relative text-white opacity-0 peer-checked:opacity-100 peer-indeterminate:opacity-0 forced-colors:hidden"
    />
    <span className="pointer-events-none absolute h-0.5 w-2.5 rounded-full bg-white opacity-0 peer-indeterminate:opacity-100 forced-colors:hidden" />
  </span>
);

/** "Mod+Shift+P" drawn as separate key caps. */
export const Keys = ({ keys }: { keys: string }) => (
  <span className="inline-flex shrink-0 gap-1">
    {showKeys(keys)
      .split("+")
      .map((k) => (
        <kbd
          key={k}
          className="min-w-5 rounded-sm border border-edge/70 px-1 text-center font-sans text-xs text-muted"
        >
          {k}
        </kbd>
      ))}
  </span>
);

/**
 * Pixel art: each of its w x h pixels is `unit` points large, see `sharp`. A
 * canvas, because the browser puts one on whole pixels of the screen wherever
 * it stands; an SVG gets soft edges at 125 %.
 */
export function PixelArt({
  all,
  w,
  h,
  unit,
  left = 0,
  top = 0,
}: {
  all: Path[];
  w: number;
  h: number;
  unit: number;
  /** Where its corner lies in the canvas. */
  left?: number;
  top?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(left, top);
    for (const { colour, d } of all) {
      ctx.fillStyle = colour;
      ctx.fill(new Path2D(d));
    }
  }, [all, w, h, left, top]);
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas takes no keyboard; the picture says nothing
    <canvas
      ref={ref}
      width={w}
      height={h}
      style={{ width: w * unit, height: h * unit }}
      aria-hidden="true"
      className="block max-w-none shrink-0 [image-rendering:pixelated]"
    />
  );
}

const coats = {
  scout: paths(inked(CAT, COATS.scout)),
  reviewer: paths(inked(CAT, COATS.reviewer)),
};
const face = paths(inked(FACE, INK));

/** The head of the cat in one of its coats. */
export const MiniCat = ({ coat, size = 2 }: { coat: keyof typeof COATS; size?: number }) => (
  <PixelArt all={coats[coat]} w={16} h={12} unit={useSharp(size)} />
);

/** The face of the Straycode cat. */
export const Logo = ({ size = 2 }: { size?: number }) => (
  <PixelArt all={face} w={12} h={10} unit={useSharp(size)} />
);

/** Centred message for empty, loading and error states. */
export const Message = ({
  icon,
  title,
  children,
  role,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  role?: "alert" | "status";
}) => (
  <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-8">
    <div role={role} className="max-w-96">
      {icon && <div className="mb-3 text-muted">{icon}</div>}
      <h2 className="text-md font-semibold break-words">{title}</h2>
      {children}
    </div>
  </div>
);
