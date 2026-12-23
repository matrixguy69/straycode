import {
  Brain,
  Calculator,
  Clock,
  Drama,
  Globe,
  type LucideIcon,
  Network,
  Smartphone,
} from "lucide-react";

/** Drawings of services and connectors, as files of our own. See SOURCES.md there. */
const files = import.meta.glob<string>("../assets/logos/*.svg", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});
const LOGOS = new Map(
  Object.entries(files).map(([path, url]) => {
    const [id = "", kind] = (path.split("/").pop() ?? "").split(".");
    return [id, { url, colour: kind === "color" }];
  }),
);

/** Small programs that have no logo of their own. */
const ICONS: Record<string, LucideIcon> = {
  fetch: Globe,
  playwright: Drama,
  memory: Network,
  thinking: Brain,
  time: Clock,
  calculator: Calculator,
  mobile: Smartphone,
};

/** The logo alone. Null if there is none, so the caller can show something else. */
export function LogoOf({ id, size }: { id: string; size: number }) {
  const logo = LOGOS.get(id);
  if (logo?.colour) {
    return (
      <img
        src={logo.url}
        alt=""
        width={size}
        height={size}
        draggable={false}
        className="shrink-0"
      />
    );
  }
  if (logo) {
    const mask = `url("${logo.url}") center / contain no-repeat`;
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size, mask, WebkitMask: mask }}
        className="block shrink-0 bg-current"
      />
    );
  }
  const Icon = ICONS[id];
  return Icon ? <Icon size={size} strokeWidth={1.75} aria-hidden="true" /> : null;
}

export const hasLogo = (id: string) => LOGOS.has(id) || id in ICONS;

/** The same soft colour for a name every time, so it is found again quickly. */
const hue = (id: string) =>
  ([...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) * 137.5) % 360;

/** A service or connector as a small square: its logo, or its first letter. */
export function Mark({
  id,
  name,
  large,
  small,
}: {
  id: string;
  name: string;
  large?: boolean;
  small?: boolean;
}) {
  const box = large
    ? "size-10 rounded-md text-md"
    : small
      ? "size-5 rounded-sm text-xs"
      : "size-8 rounded-md";
  const shape = `grid shrink-0 place-items-center ${box}`;
  if (hasLogo(id)) {
    return (
      <span aria-hidden="true" className={`${shape} bg-fill text-text`}>
        <LogoOf id={id} size={large ? 22 : small ? 13 : 18} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        background: `color-mix(in oklab, hsl(${hue(id)} 60% 50%) 24%, var(--box))`,
        color: `color-mix(in oklab, hsl(${hue(id)} 70% 50%) 45%, var(--text))`,
      }}
      className={`${shape} font-semibold`}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
