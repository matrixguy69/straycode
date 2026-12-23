import { Search, X } from "lucide-react";
import { createContext, type ReactNode, useContext, useId } from "react";
import { changeSettings } from "../state/actions";
import type { Settings } from "../state/settings";
import { useApp } from "../state/store";
import { IconButton, Switch } from "./ui";

/** A field to write in. Add `h-8` for one line, `py-2` for several. */
export const field =
  "w-full rounded-md border border-rule bg-stage px-3 select-text placeholder:text-muted hover:border-edge focus-visible:border-edge";

/** A list to choose one from. */
export const selectStyle = "h-8 max-w-60 rounded-md bg-fill px-2 hover:bg-fill-hover";

/** The one search field of the pages. */
export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  className = "",
}: {
  label: string;
  value: string;
  onChange: (typed: string) => void;
  placeholder: string;
  /** "search" brings its own button to clear it. */
  type?: "text" | "search";
  className?: string;
}) {
  return (
    <label
      className={`flex h-10 shrink-0 items-center gap-2 rounded-md border border-rule bg-box px-3 focus-within:border-edge hover:border-edge ${className}`}
    >
      <Search size={16} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden="true" />
      <input
        type={type}
        aria-label={label}
        value={value}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 bg-transparent select-text outline-none placeholder:text-muted"
      />
      {type === "text" && value && (
        <IconButton label="Clear" small className="-mr-2" onClick={() => onChange("")}>
          <X size={16} strokeWidth={1.75} />
        </IconButton>
      )}
    </label>
  );
}

/** The words for people who code, or those for everybody else. */
export function useWords() {
  const coder = useApp((s) => s.settings.coder);
  return <A, B>(code: A, plain: B): A | B => (coder ? code : plain);
}

/** What is typed into the search of the settings. Rows that don't match hide themselves. */
export const Query = createContext("");

/** Every word has to appear somewhere in the row. */
export const matchesQuery = (query: string, ...texts: (string | undefined)[]) => {
  const all = texts.join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word));
};

/** Rows that belong together. Empty while searching, it disappears. */
export const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mb-8 hidden has-[[data-setting]]:block">
    <h3 className="mb-2 font-semibold">{title}</h3>
    <div className="rounded-lg border border-rule bg-box px-4">{children}</div>
  </section>
);

/** One setting: what it is, what it does, and the control. */
export function Row({
  label,
  hint,
  htmlFor,
  stacked,
  keywords,
  icon,
  children,
}: {
  label: string;
  /** Stands before the label. */
  icon?: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  /** The control needs the whole width, so it goes below. */
  stacked?: boolean;
  keywords?: string;
  children?: ReactNode;
}) {
  const query = useContext(Query);
  const text = typeof hint === "string" ? hint : undefined;
  if (!matchesQuery(query, label, text, keywords)) return null;
  return (
    <div
      data-setting=""
      className={`border-b border-rule py-3 last:border-0 ${stacked ? "" : "flex items-center justify-between gap-8"}`}
    >
      {icon}
      <div className={`min-w-0 ${icon ? "-ml-5 flex-1" : ""}`}>
        <label htmlFor={htmlFor} className="block">
          {label}
        </label>
        {hint && <p className="mt-0.5 text-sm text-pretty text-muted">{hint}</p>}
      </div>
      {children && <div className={stacked ? "mt-2" : "shrink-0"}>{children}</div>}
    </div>
  );
}

type Values<K extends keyof Settings> = [Settings[K] & (string | number), string][];

export function Select<K extends keyof Settings>({
  name,
  label,
  hint,
  options,
  keywords,
}: {
  name: K;
  label: string;
  hint?: string;
  options: Values<K>;
  keywords?: string;
}) {
  const id = useId();
  const value = useApp((s) => s.settings[name]) as string | number;
  return (
    <Row
      label={label}
      hint={hint}
      htmlFor={id}
      keywords={`${keywords ?? ""} ${options.map((o) => o[1]).join(" ")}`}
    >
      <select
        id={id}
        value={value}
        onChange={(e) => {
          const chosen = options.find(([v]) => String(v) === e.target.value);
          if (chosen) changeSettings({ [name]: chosen[0] });
        }}
        className={selectStyle}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </Row>
  );
}

type Flags = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export function Toggle({
  name,
  label,
  hint,
  keywords,
}: {
  name: Flags;
  label: string;
  hint?: string;
  keywords?: string;
}) {
  const id = useId();
  const on = useApp((s) => s.settings[name]);
  return (
    <Row label={label} hint={hint} htmlFor={id} keywords={keywords}>
      <Switch id={id} checked={on} onChange={(e) => changeSettings({ [name]: e.target.checked })} />
    </Row>
  );
}
