import { useShallow } from "zustand/react/shallow";
import type {
  LocalModel,
  OllamaStatus,
  Run,
  Service,
  ServiceModel,
  Services,
  Step,
} from "../lib/api";
import { fileSize } from "../lib/time";
import { useApp } from "./store";

/** Everything known about models: those in Ollama and those of connected services. */
export interface Models {
  ollama: OllamaStatus | null;
  services: Services | null;
}

export const useModels = (): Models =>
  useApp(useShallow((s) => ({ ollama: s.ollama, services: s.services })));

/** A model is written down as "service::model". A plain name is a model in Ollama. */
export function splitModel(model: string): { service: string | null; name: string } {
  const at = model.indexOf("::");
  return at < 0
    ? { service: null, name: model }
    : { service: model.slice(0, at), name: model.slice(at + 2) };
}

/** Written down on a task when Free Auto picks its model. */
export const AUTO = "auto";

/** The model's own name, without where it runs. */
export const modelName = (model: string) => (model === AUTO ? "Free Auto" : splitModel(model).name);

/** Every use there is free (a daily amount or a free plan), by the same rule as the core. */
const freePlan = (services: Services | null, id: string) => {
  const k = services?.known.find((k) => k.id === id);
  return !!k?.daily_dollars || k?.access === "free";
};

/** Where Free Auto may look, by the same rules as the core. Never where a price is unknown. */
export function autoPlaces({ ollama, services }: Models): { name: string; local: boolean }[] {
  const here =
    ollama?.state === "running" && ollama.models.some((m) => !m.remote && m.tools === true);
  const others = (services?.connected ?? []).filter((s) => {
    const may = s.local || (!services?.local_only && (s.mixed || freePlan(services, s.id)));
    return may && s.models.some((m) => m.tools !== false && (!s.mixed || m.free === true));
  });
  return [
    ...others.map((s) => ({ name: s.name, local: s.local })),
    ...(here ? [{ name: "Ollama", local: true }] : []),
  ];
}

export const serviceOf = (model: string, services: Services | null): Service | undefined => {
  const { service } = splitModel(model);
  return service === null ? undefined : services?.connected.find((s) => s.id === service);
};

/**
 * A short name for the model button: the service's own title without the maker
 * and "(free)", or the name without its maker folder and ":free".
 * "meta-llama/llama-3.3-70b-instruct:free" becomes "Llama 3.3 70B Instruct".
 */
export function shortName(model: string, services: Services | null): string {
  if (model === AUTO) return "Free Auto";
  const { service, name } = splitModel(model);
  if (service === null) return name;
  const title = serviceOf(model, services)?.models.find((m) => m.name === name)?.title;
  // Some services repeat the id as the title; that is no name for people.
  const clean = (title && title !== name ? title : "")
    .replace(/^[^:]{1,40}:\s+/, "")
    .replace(/\s*\(free\)\s*$/i, "")
    .trim();
  if (clean) return clean;
  return (name.split("/").at(-1) ?? name).replace(/:free$/, "");
}

/** Free at a service elsewhere, as the service itself says. Models on this PC are always free. */
export function isFreeAway(model: string, services: Services | null): boolean {
  const { service, name } = splitModel(model);
  if (service === null || model === AUTO) return false;
  const s = serviceOf(model, services);
  if (!s || s.local) return false;
  const m = s.models.find((m) => m.name === name);
  return m?.free === true || (m?.free == null && freePlan(services, s.id));
}

/** Where a model runs, for people. */
export function placeOf(model: string, services: Services | null): string {
  if (model === AUTO) {
    const away = autoPlaces({ ollama: null, services }).filter((p) => !p.local);
    return away.length ? away.map((p) => p.name).join(" or ") : "a model on this PC";
  }
  if (splitModel(model).service === null) return "Ollama";
  return serviceOf(model, services)?.name ?? "a removed service";
}

/** Whether using it sends text away from this PC. Unknown services count as away. */
export const leavesPc = (model: string, services: Services | null) =>
  model === AUTO
    ? autoPlaces({ ollama: null, services }).some((p) => !p.local)
    : splitModel(model).service !== null && !serviceOf(model, services)?.local;

/**
 * The models that really answered in a task: "auto" says nothing about where
 * its words have been.
 */
export const answeredBy = (h: { runs: Run[]; steps: Step[] } | undefined): string[] =>
  [
    ...(h?.runs ?? []).map((r) => r.model),
    ...(h?.steps ?? []).flatMap(({ body }) => (body.kind === "chosen" ? [body.model] : [])),
  ].filter((m) => !!m && m !== AUTO);

/** Why a service's model cannot be picked, or null. */
export function obstacle(m: ServiceModel, service: Service, localOnly: boolean): string | null {
  if (localOnly && !service.local) return "Only models on this PC are allowed";
  if (m.tools === false) return "Can't use tools";
  if (service.mixed && m.free !== true && !service.paid) return "Costs money";
  return null;
}

export interface Found {
  name: string;
  /** It can be given a task right now, as far as the app knows. */
  usable: boolean;
}

export function findModel({ ollama, services }: Models, model: string | null): Found | undefined {
  if (model === null) return;
  if (model === AUTO) {
    return { name: "Free Auto", usable: autoPlaces({ ollama, services }).length > 0 };
  }
  const { service: id, name } = splitModel(model);
  if (id === null) {
    const m = ollama?.state === "running" ? ollama.models.find((m) => m.name === name) : undefined;
    return m && { name, usable: !m.remote && m.tools !== false };
  }
  const service = serviceOf(model, services);
  const m = service?.models.find((m) => m.name === name);
  return (
    service && m && { name, usable: obstacle(m, service, services?.local_only ?? true) === null }
  );
}

/** 262144 becomes "262K", 1048576 becomes "1M". */
export const contextSize = (n: number) =>
  n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : `${Math.round(n / 1000)}K`;

const money = (n: number) => `$${n >= 10 ? Math.round(n) : Number(n.toFixed(2))}`;

/** One plain sentence about a model of a service. */
export function serviceFacts(m: ServiceModel, freeNote?: string | null): string {
  const size = m.context ? `, ${contextSize(m.context)} context` : "";
  if (m.free) return `Free${size}`;
  if (m.price) return `${money(m.price[0])} read, ${money(m.price[1])} written, per million tokens`;
  if (freeNote) return `${freeNote}${size}`;
  return m.free === false ? `Price varies${size}` : `Price not stated${size}`;
}

/** Models that can do agent work first, then the smaller ones. */
export function sortModels(models: LocalModel[]): LocalModel[] {
  const rank = (m: LocalModel) => (m.remote ? 3 : m.tools === true ? 0 : m.tools === null ? 1 : 2);
  return [...models].sort((a, b) => rank(a) - rank(b) || a.size - b.size);
}

/** One plain sentence about what a model in Ollama is. */
export function modelFacts(m: LocalModel): string {
  if (m.remote) return "Runs on remote servers";
  const size = fileSize(m.size);
  if (m.too_big && m.tools !== false) return `${size}, too big for this PC's memory`;
  if (m.tools === true) return `On this PC, ${size}`;
  return m.tools === false ? `${size}, can't use tools` : `${size}, abilities unknown`;
}

export interface Choice {
  id: string;
  /** The model's own name at its service, such as "google/gemma-4:free". */
  name: string;
  /** Where it runs. */
  place: string;
  /** A name for people, such as "Gemma 4". */
  label: string;
  /** Who made it, if known, such as "Google". */
  maker: string | null;
  detail: string;
  usable: boolean;
  /** Free to use, as the service itself says. */
  free: boolean;
  /** Tokens it can read at once, if known. */
  context: number | null;
}

/** Who made a model: the start of the service's title ("Google: Gemma 4"), or its folder. */
export function makerOf(name: string, title: string | null): string | null {
  const said = title?.match(/^([^:]{1,40}):\s+/)?.[1];
  if (said) return said;
  // Cloudflare's names start with "@cf/", which is the service, not the maker.
  const parts = name.split("/").filter((p) => !p.startsWith("@"));
  const folder = parts.length > 1 ? parts[0] : "";
  return folder ? folder.charAt(0).toUpperCase() + folder.slice(1) : null;
}

/** Services that name no prices: what using them means instead. */
const PAID_NOTES: Record<string, string> = {
  chatgpt: "Using ChatGPT plan",
  anthropic: "Charged by Anthropic, which sends no prices",
};

/** Everything that could be picked, those on this PC first. */
export function choices({ ollama, services }: Models): Choice[] {
  const local = ollama?.state === "running" ? sortModels(ollama.models) : [];
  return [
    ...local.map((m) => ({
      id: m.name,
      name: m.name,
      place: "Ollama on this PC",
      label: m.name,
      maker: null,
      detail: modelFacts(m),
      usable: !m.remote && m.tools !== false,
      free: !m.remote,
      context: null,
    })),
    ...(services?.connected ?? []).flatMap((s) => {
      // Paid models would only be in the way of somebody who does not want them.
      const shown = s.models.filter((m) => !s.mixed || s.paid || m.free === true);
      const rank = (m: ServiceModel) => (m.free ? 0 : 1);
      const note = services?.known.find((k) => k.id === s.id)?.free_note;
      const paid = PAID_NOTES[s.id];
      return [...shown]
        .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
        .map((m) => {
          const why = obstacle(m, s, services?.local_only ?? true);
          const id = `${s.id}::${m.name}`;
          return {
            id,
            name: m.name,
            place: s.local ? `${s.name} on this PC` : s.name,
            label: shortName(id, services),
            maker: makerOf(m.name, m.title),
            detail: why ?? (s.local ? "On this PC" : (paid ?? serviceFacts(m, note))),
            usable: why === null,
            free: s.local || m.free === true || (m.free == null && freePlan(services, s.id)),
            context: m.context,
          };
        });
    }),
  ];
}

/** The model the user picked is busy, and Free Auto could move on to another one.
 * The core's message for that says so, word for word (`BUSY_HELP`). */
export const offersAuto = (run: Run) =>
  run.state === "failed" &&
  run.model !== AUTO &&
  !!run.note?.includes("or use Free Auto, which moves on to another free model");

/** The key or the sign-in no longer works. The core says so in these words (`explain`). */
export const needsConnecting = (run: Run) =>
  run.model.includes("::") &&
  /no longer accepts your key|doesn't accept the key|You are not signed in to/.test(run.note ?? "");

/** The run failed only because no company may learn from the text at OpenRouter.
 * The core's message for that says so, word for word (NO_ROUTE_HELP). */
export const needsTraining = (run: Run, router: Service | undefined) =>
  run.state === "failed" &&
  !!router &&
  !router.training &&
  run.model.startsWith(`${router.id}::`) &&
  !!run.note?.includes("Most free models are run by companies that may learn from your text");
