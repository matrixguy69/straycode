import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { CAT, COATS, FACE, INK } from "../lib/brand";
import { showKeys } from "../lib/keys";

const kinds = {
  // The strongest button is plain black or white, so colour stays with the tasks.
  primary: "bg-text text-stage hover:opacity-90",
  danger: "bg-danger-fill text-on-danger hover:opacity-90",
  plain: "bg-fill text-text hover:bg-fill-hover",
  quiet: "text-muted hover:bg-hover hover:text-text",
};

export function Button({
  kind = "plain",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof kinds }) {
  return (
    <button
      type="button"
      className={`inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-md px-3 font-medium whitespace-nowrap transition-[opacity,background-color,transform] focus-visible:outline-offset-2 active:scale-[0.98] disabled:opacity-40 ${kinds[kind]} ${className}`}
      {...rest}
    />
  );
}

/** An action inside a line of text. The line under it fills in on hover. */
export const linkStyle =
  "link rounded-sm font-medium text-text transition-colors disabled:opacity-50";

/** Icon-only button. The label is required because the icon says nothing to a screen reader. */
export function IconButton({
  label,
  keys,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; keys?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      data-keys={keys}
      className={`grid size-7 shrink-0 place-items-center rounded-md text-muted transition-[color,background-color,transform] hover:bg-hover hover:text-text active:scale-95 aria-pressed:text-text ${className}`}
      {...rest}
    />
  );
}

/** Blue when on, so one look is enough. */
export const Switch = (props: InputHTMLAttributes<HTMLInputElement>) => (
  <input
    type="checkbox"
    role="switch"
    aria-checked={props.checked}
    className="relative block h-5 w-9 shrink-0 appearance-none rounded-full bg-fill-hover transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-4 before:rounded-full before:bg-muted before:transition-transform checked:bg-switch checked:before:translate-x-4 checked:before:bg-white focus-visible:outline-offset-2 disabled:opacity-50"
    {...props}
  />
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

/** A small cat in one of its coats. */
export function MiniCat({ coat, size = 2 }: { coat: keyof typeof COATS; size?: number }) {
  return (
    <svg
      viewBox="0 0 16 12"
      width={16 * size}
      height={12 * size}
      shapeRendering="crispEdges"
      className="shrink-0"
      aria-hidden="true"
    >
      {CAT.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === "." ? null : (
            // biome-ignore lint/suspicious/noArrayIndexKey: a pixel is its place
            <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={COATS[coat][c]} />
          ),
        ),
      )}
    </svg>
  );
}

/** The face of the Straycode cat, pixel by pixel. */
export function Logo({ size = 2 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 12 9"
      width={12 * size}
      height={9 * size}
      shapeRendering="crispEdges"
      className="shrink-0"
      aria-hidden="true"
    >
      {FACE.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === "." ? null : (
            // biome-ignore lint/suspicious/noArrayIndexKey: a pixel is its place
            <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={INK[c]} />
          ),
        ),
      )}
    </svg>
  );
}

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
