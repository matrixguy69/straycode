import {
  Check,
  ChevronDown,
  Cloud,
  Cpu,
  Download,
  RefreshCw,
  Search,
  Settings2,
  Shuffle,
  Star,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useFloating } from "../lib/floating";
import {
  changeSettings,
  checkOllama,
  getOllama,
  loadServices,
  openModels,
  openServices,
} from "../state/actions";
import {
  AUTO,
  autoPlaces,
  type Choice,
  choices,
  findModel,
  isFreeAway,
  leavesPc,
  placeOf,
  shortName,
  splitModel,
  useModels,
} from "../state/models";
import { useApp } from "../state/store";
import { LogoOf } from "./Mark";

/** Rows of one service shown before "Show more", unless searching. */
const FIRST = 6;
/** Drawing hundreds of rows makes a menu slow; the rest is found by typing. */
const MOST = 120;

function Row({
  c,
  picked,
  starred,
  pick,
  star,
}: {
  c: Choice;
  picked: boolean;
  starred: boolean;
  pick: () => void;
  star: () => void;
}) {
  // Free ones need no price; paid ones show theirs; a model that can't be picked says why.
  const extra = !c.usable
    ? [c.detail]
    : c.free
      ? // "Free" is the tag; a limit like "Free up to a daily amount" stays.
        [c.maker, c.detail.replace(/^Free(, |$)/, "") || null]
      : [c.maker, c.detail];
  const detail = extra.filter(Boolean).join(", ");
  return (
    <div role="none" className="group/row relative">
      <button
        type="button"
        role="menuitem"
        data-row=""
        disabled={!c.usable}
        aria-label={`${c.name === c.label ? c.label : `${c.label} (${c.name})`}${c.free ? ", free" : ""}${detail ? `, ${detail}` : ""}${picked ? ", chosen" : ""}`}
        onClick={pick}
        className="flex min-h-8 w-full items-center gap-2 rounded-md py-1 pr-10 pl-2 text-left focus:bg-hover active:bg-press focus-visible:outline-none disabled:opacity-50"
      >
        {picked ? (
          <Check size={16} strokeWidth={1.75} className="shrink-0 text-text" />
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-medium">{c.label}</span>
            {c.free && c.usable && (
              <span className="shrink-0 rounded-sm border border-rule px-1 text-xs leading-4 text-muted">
                Free
              </span>
            )}
          </span>
          {detail && <span className="block truncate text-xs text-muted">{detail}</span>}
        </span>
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label={starred ? `Remove ${c.label} from favourites` : `Add ${c.label} to favourites`}
        aria-pressed={starred}
        onClick={star}
        className={`absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-sm text-muted answers hover:text-text ${starred ? "" : "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100"}`}
      >
        <Star size={16} strokeWidth={1.75} fill={starred ? "currentColor" : "none"} />
      </button>
    </div>
  );
}

function Action({
  icon,
  label,
  detail,
  disabled,
  busy,
  run,
}: {
  icon: ReactNode;
  label: string;
  detail?: string;
  disabled?: boolean;
  /** It is under way: its sign turns. */
  busy?: boolean;
  run: () => unknown;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-row=""
      disabled={disabled}
      aria-busy={busy || undefined}
      onClick={() => void run()}
      className="flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-left focus:bg-hover active:bg-press focus-visible:outline-none disabled:opacity-50"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {detail && <span className="block truncate text-xs text-muted">{detail}</span>}
      </span>
    </button>
  );
}

/** The model menu: search, Free Auto, favourites, then every service in its own group. */
function ModelMenu({
  x,
  y,
  value,
  onPick,
  close,
}: {
  x: number;
  y: number;
  value: string | null;
  onPick: (name: string) => void;
  close: () => void;
}) {
  const models = useModels();
  const checking = useApp((s) => s.checkingOllama);
  const favourites = useApp((s) => s.settings.favourites);
  const ref = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string[]>([]);
  const all = useMemo(() => choices(models), [models]);
  const width = 400;

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((c) => {
    const text =
      `${c.label} ${c.name} ${c.maker ?? ""} ${c.place} ${c.free ? "free" : ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const starred = found.filter((c) => favourites.includes(c.id));
  const places = [...new Set(found.map((c) => c.place))];
  const auto = autoPlaces(models);

  const at = useFloating(ref, x, y, width);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input")?.focus();
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    addEventListener("pointerdown", outside, true);
    addEventListener("blur", close);
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("blur", close);
      before?.focus();
    };
  }, [close]);

  const pick = (id: string) => {
    close();
    onPick(id);
  };
  const star = (id: string) =>
    changeSettings({
      favourites: favourites.includes(id)
        ? favourites.filter((f) => f !== id)
        : [...favourites, id].slice(-50),
    });

  const onKeyDown = (e: KeyboardEvent) => {
    const rows = [...(ref.current?.querySelectorAll<HTMLElement>("[data-row]:enabled") ?? [])];
    const index = rows.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => rows[(i + rows.length) % rows.length]?.focus();
    const typing = e.target instanceof HTMLInputElement;
    if (typing && e.key === "Enter") rows[0]?.click();
    else if (e.key === "ArrowDown") go(index + 1);
    else if (e.key === "ArrowUp") go(index < 0 ? -1 : index - 1);
    else if (e.key === "Escape" || e.key === "Tab") close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const small = { size: 16, strokeWidth: 1.75, className: "shrink-0 text-muted" };
  const heading = (text: string, service?: string) => (
    <p
      role="presentation"
      className="flex items-center gap-2 px-2 pt-2 pb-1 text-xs font-medium text-muted"
    >
      {service && <LogoOf id={service} size={16} />}
      {text}
    </p>
  );
  let drawn = 0;
  const rows = (list: Choice[]) =>
    list.map((c) => {
      drawn++;
      if (drawn > MOST) return null;
      return (
        <Row
          key={c.id}
          c={c}
          picked={c.id === value}
          starred={favourites.includes(c.id)}
          pick={() => pick(c.id)}
          star={() => star(c.id)}
        />
      );
    });

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Models"
      onKeyDown={onKeyDown}
      className="float-in fixed z-50 flex max-h-[72vh] flex-col overflow-hidden rounded-lg border border-rule bg-raised shadow-float"
      style={{ ...at, width }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-rule px-3">
        <Search size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
        <input
          type="text"
          aria-label="Search models"
          placeholder="Search models"
          spellCheck={false}
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-10 min-w-0 flex-1 bg-transparent select-text placeholder:text-muted focus-visible:outline-none"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {!words.length && (
          <Action
            icon={
              value === AUTO ? (
                <Check size={16} strokeWidth={1.75} className="shrink-0 text-text" />
              ) : (
                <Shuffle {...small} />
              )
            }
            label="Free Auto"
            detail={
              auto.length
                ? `Picks a free model for each task: ${auto.map((p) => p.name).join(", ")}`
                : "Needs a service with free models, or Ollama"
            }
            disabled={auto.length === 0}
            run={() => pick(AUTO)}
          />
        )}
        {starred.length > 0 && (
          <>
            {heading("Favourites")}
            {rows(starred)}
          </>
        )}
        {places.map((place) => {
          const here = found.filter((c) => c.place === place);
          const more = !words.length && !open.includes(place) && here.length > FIRST + 1;
          return (
            <div key={place} role="none">
              {heading(place, splitModel(here[0]?.id ?? "").service ?? "ollama")}
              {rows(more ? here.slice(0, FIRST) : here)}
              {more && (
                <button
                  type="button"
                  data-row=""
                  onClick={() => setOpen([...open, place])}
                  className="flex h-8 w-full items-center rounded-md pl-8 text-left text-sm text-muted answers hover:text-text focus:bg-hover focus-visible:outline-none"
                >
                  Show {here.length - FIRST} more
                </button>
              )}
            </div>
          );
        })}
        {words.length > 0 && !found.length && (
          <p role="status" className="px-2 py-2 text-muted">
            No model matches.
          </p>
        )}
      </div>
      <div className="shrink-0 border-t border-rule p-1">
        {models.ollama?.state !== "running" && (
          <Action
            icon={<Download {...small} />}
            label="Get Ollama"
            detail="Free app that runs models on your PC"
            run={() => {
              close();
              return getOllama();
            }}
          />
        )}
        <Action
          icon={
            <RefreshCw
              {...small}
              className={`shrink-0 text-muted ${checking ? "animate-spin" : ""}`}
            />
          }
          label="Check for models again"
          busy={checking}
          disabled={checking}
          run={() => {
            void checkOllama();
            void loadServices();
          }}
        />
        <Action
          icon={<Cloud {...small} />}
          label="Online services"
          run={() => {
            close();
            openServices();
          }}
        />
        <Action
          icon={<Settings2 {...small} />}
          label="Model settings"
          run={() => {
            close();
            openModels();
          }}
        />
      </div>
    </div>
  );
}

export function ModelPicker({
  value,
  onPick,
  disabled,
}: {
  value: string | null;
  onPick: (name: string) => void;
  disabled?: boolean;
}) {
  const models = useModels();
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const any = useMemo(() => choices(models).length > 0, [models]);

  const known =
    value !== null && (value.includes("::") || value === AUTO ? models.services : models.ollama);
  const missing = value !== null && value !== AUTO && !!known && !findModel(models, value);
  const away = value !== null && leavesPc(value, models.services);
  const place = value === null ? "" : placeOf(value, models.services);
  const label =
    value === null
      ? any
        ? "Choose a model"
        : "No model found"
      : shortName(value, models.services);
  const free = value !== null && isFreeAway(value, models.services);
  const Icon = value === AUTO ? Shuffle : away ? Cloud : Cpu;
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        disabled={disabled}
        aria-expanded={!!at}
        aria-label={`Model: ${label}${away && value !== AUTO ? `, at ${place}` : ""}`}
        data-tip={
          missing
            ? `This model is no longer at ${place}`
            : value === AUTO
              ? `Picks a free model. ${away ? `What the agent reads may go to ${place}` : "Nothing leaves this PC"}`
              : away
                ? `Runs at ${place}. What the agent reads is sent there`
                : "Model for this task"
        }
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.bottom + 4 });
        }}
        className="flex h-8 min-w-0 items-center gap-2 rounded-md px-2 text-muted answers hover:text-text aria-expanded:bg-hover"
      >
        <Icon size={16} strokeWidth={1.75} className="shrink-0" />
        <span className={`truncate font-medium text-text ${missing ? "line-through" : ""}`}>
          {label}
        </span>
        {away && value !== AUTO && (
          <span className="shrink-0 rounded-sm bg-fill px-1.5 text-xs leading-5 @max-2xl:hidden">
            {place}
            {free && <span className="text-added"> Free</span>}
          </span>
        )}
        <ChevronDown size={16} strokeWidth={1.75} className="shrink-0" />
      </button>
      {at && <ModelMenu {...at} value={value} onPick={onPick} close={close} />}
    </>
  );
}
