import { ArrowUpRight, RefreshCw, Search, X } from "lucide-react";
import { useCallback, useContext, useEffect, useState } from "react";
import { type Account, api, type KnownService, type Service, toAppError } from "../lib/api";
import { agoText, count } from "../lib/time";
import { ask, loadServices, notify } from "../state/actions";
import { set, useApp } from "../state/store";
import { Mark } from "./Mark";
import { Group, matchesQuery, Query, Row } from "./settingsUi";
import { Button, IconButton, linkStyle, Switch } from "./ui";

const fail = (e: unknown) => notify(toAppError(e).message, "error");

/** A switch whose value the app's core keeps, because it is a rule and not a taste. */
function Rule({
  label,
  on,
  disabled,
  change,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  change: (on: boolean) => Promise<unknown>;
}) {
  // Moves at once, and back again if the core says no.
  const [wanted, setWanted] = useState<boolean | null>(null);
  const shown = wanted ?? on;
  return (
    <Switch
      aria-label={label}
      checked={shown}
      disabled={disabled}
      onChange={async (e) => {
        setWanted(e.target.checked);
        await change(e.target.checked).catch(fail);
        await loadServices();
        setWanted(null);
      }}
    />
  );
}

/** What OpenRouter says about today. Nothing here is guessed. */
function Today({ service }: { service: Service }) {
  const [account, setAccount] = useState<Account | string | null>(null);
  const look = useCallback(() => {
    api
      .serviceAccount(service.id)
      .then(setAccount, (e) => setAccount(`Not known: ${toAppError(e).message}`));
  }, [service.id]);
  useEffect(look, [look]);
  const text =
    account === null
      ? "Asking"
      : typeof account === "string"
        ? account
        : account.used !== null && account.limit !== null
          ? `${account.used} of ${account.limit} used today, as reported by ${service.name}`
          : `${service.name} did not say how many were used`;
  return (
    <Row label="Requests to free models" hint={text} keywords="limit quota usage">
      <Button onClick={look}>Look again</Button>
    </Row>
  );
}

function Connected({ service }: { service: Service }) {
  const [busy, setBusy] = useState(false);
  const localOnly = useApp((s) => s.services?.local_only ?? false);
  const free = service.models.filter((m) => m.free === true).length;
  const models = service.mixed
    ? `${count(free, "free model")} that can work as an agent, ${service.models.length - free} paid`
    : count(service.models.length, "model");
  const remove = async () => {
    const answer = await ask({
      title: `Disconnect ${service.name}?`,
      body: "Its key is deleted from this PC. Tasks that used it stay, and can go on with another model. The key itself stays valid until you delete it at the service.",
      actions: [{ id: "remove", label: "Disconnect", kind: "danger" }],
    });
    if (!answer) return;
    await api.removeService(service.id).catch(fail);
    await loadServices();
  };
  return (
    <section
      data-setting=""
      aria-label={service.name}
      className="fade-in mb-2.5 rounded-lg border border-rule bg-box px-4 [&_[data-setting]]:border-t [&_[data-setting]]:border-b-0"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <Mark id={service.id} name={service.name} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="min-w-0 truncate font-semibold">{service.name}</h3>
            <span className="flex shrink-0 items-center gap-1.5 text-sm text-muted">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-added" />
              {service.local ? "Connected, on this PC" : "Connected"}
            </span>
          </div>
          <p className="truncate text-sm text-muted" data-tip={service.address}>
            {models}, {agoText(service.fetched)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            label={`Update the list of models of ${service.name}`}
            disabled={busy || (localOnly && !service.local)}
            onClick={async () => {
              setBusy(true);
              await api.refreshService(service.id).catch(fail);
              await loadServices();
              setBusy(false);
            }}
          >
            <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
          </IconButton>
          <Button kind="quiet" onClick={() => set({ connecting: service.id })}>
            Change
          </Button>
          <Button kind="quiet" onClick={remove}>
            Disconnect
          </Button>
        </div>
      </div>
      {service.router && !localOnly && <Today service={service} />}
      {service.mixed && (
        <>
          <Row
            label="Allow models that cost money"
            hint={
              service.router
                ? "Off: they can't be picked, and every request tells OpenRouter to charge nothing. On: they use the credit of your account there."
                : "Off: only models whose price is zero can be picked. On: the others use the credit of your account there."
            }
            keywords="paid price billing"
          >
            <Rule
              label="Allow models that cost money"
              on={service.paid}
              change={(on) => api.serviceRules(service.id, on, service.training)}
            />
          </Row>
          {service.router && (
            <Row
              label="Allow companies that may learn from your text"
              hint="OpenRouter passes your text on to the company that runs the model. Off: only to those that don't use it for training, so fewer free models answer."
              keywords="privacy training data"
            >
              <Rule
                label="Allow companies that may learn from your text"
                on={service.training}
                change={(on) => api.serviceRules(service.id, service.paid, on)}
              />
            </Row>
          )}
        </>
      )}
    </section>
  );
}

const GROUPS = [
  { id: "all", label: "All" },
  { id: "free", label: "Free" },
  { id: "maker", label: "Model makers" },
  { id: "many", label: "Many in one" },
  { id: "open", label: "Open models" },
  { id: "europe", label: "Europe" },
  { id: "private", label: "Private" },
] as const;
type GroupId = (typeof GROUPS)[number]["id"];

/** What to show first about a free service. Each is a fact from its own pages. */
const FREE_FACTS: Record<string, string[]> = {
  kilo: ["No account", "No card"],
  openrouter: ["One-click sign-in", "No card"],
  requesty: ["200 requests a day", "No card"],
  cloudflare: ["Renewed every day"],
};

const Tag = ({ children }: { children: string }) => (
  <span className="rounded-sm bg-fill px-1.5 py-px text-xs text-muted">{children}</span>
);

/** A service ready to connect. The whole tile is the button. */
function Tile({ service: k, disabled }: { service: KnownService; disabled: boolean }) {
  const free = k.access !== "paid";
  return (
    <button
      type="button"
      data-setting=""
      aria-label={`Connect ${k.name}`}
      disabled={disabled}
      onClick={() => set({ connecting: k.id })}
      className={`tile group flex min-w-0 items-start gap-3 rounded-lg border border-rule bg-box text-left enabled:hover:border-edge disabled:opacity-50 ${free ? "p-4" : "p-3"}`}
    >
      <Mark id={k.id} name={k.name} large={free} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate font-medium">{k.name}</span>
          <ArrowUpRight
            size={14}
            aria-hidden="true"
            className="ml-auto shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        </span>
        <span className={`text-sm text-pretty text-muted ${free ? "" : "line-clamp-2"}`}>
          {k.summary}
        </span>
        <span className="mt-1.5 flex flex-wrap gap-1 empty:hidden">
          {(FREE_FACTS[k.id] ?? []).map((f) => (
            <Tag key={f}>{f}</Tag>
          ))}
          {free && k.minimum_age && <Tag>{`${k.minimum_age} or older`}</Tag>}
        </span>
      </span>
    </button>
  );
}

/** Everything that can be connected, with its own search. */
function Shop({
  open,
  connected,
  disabled,
}: {
  open: KnownService[];
  connected: Service[];
  disabled: boolean;
}) {
  const all = useContext(Query);
  const [typed, setTyped] = useState("");
  const [group, setGroup] = useState<GroupId>("all");
  const fits = (k: KnownService, words: string) =>
    matchesQuery(
      words,
      k.name,
      k.summary ?? "",
      k.country ?? "",
      GROUPS.find((g) => g.id === k.group)?.label,
      `service provider api key ${k.access === "paid" ? "paid" : "free"}`,
    );
  const found = open.filter(
    (k) =>
      fits(k, all) &&
      fits(k, typed) &&
      (group === "all" || (group === "free" ? k.access !== "paid" : k.group === group)),
  );
  const free = found.filter((k) => k.access !== "paid");
  const paid = found.filter((k) => k.access === "paid");
  const already = typed ? connected.find((c) => matchesQuery(typed, c.name)) : undefined;
  if (all && !found.length) return null;
  return (
    <section className="mb-9">
      <div className="sticky -top-9 z-10 -mx-1 mb-4 grid gap-2.5 bg-stage px-1 pt-3 pb-2">
        <label className="flex h-9 items-center gap-2.5 rounded-md border border-rule bg-box px-3 transition-colors focus-within:border-edge hover:border-edge">
          <Search size={15} className="shrink-0 text-muted" aria-hidden="true" />
          <input
            aria-label="Search services"
            value={typed}
            spellCheck={false}
            placeholder={`Search ${open.length} services`}
            onChange={(e) => setTyped(e.target.value)}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
          />
          {typed && (
            <IconButton label="Clear" className="-mr-1.5 size-6" onClick={() => setTyped("")}>
              <X size={13} />
            </IconButton>
          )}
        </label>
        <div role="group" aria-label="Kind of service" className="slides flex flex-wrap gap-1">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={group === g.id}
              onClick={() => setGroup(g.id)}
              className="h-7 rounded-md px-2.5 text-sm text-muted transition-[color,background-color,transform] hover:bg-hover hover:text-text active:scale-[0.97] aria-pressed:bg-fill aria-pressed:text-text"
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>
      {free.length > 0 && (
        <>
          <h3 className="mb-2 font-semibold">Free to use</h3>
          <div className="mb-7 grid grid-cols-2 gap-2.5 @max-lg:grid-cols-1">
            {free.map((k) => (
              <Tile key={k.id} service={k} disabled={disabled} />
            ))}
          </div>
        </>
      )}
      {paid.length > 0 && (
        <>
          <h3 className="font-semibold">Paid, with your own account</h3>
          <p className="mb-2.5 text-muted">
            They charge you, not this app. Free Auto never uses them.
          </p>
          <div className="grid grid-cols-2 gap-2.5 @max-lg:grid-cols-1">
            {paid.map((k) => (
              <Tile key={k.id} service={k} disabled={disabled} />
            ))}
          </div>
        </>
      )}
      {!found.length && (
        <p role="status" className="py-6 text-center text-muted">
          {already ? `${already.name} is connected already.` : "Nothing found."}{" "}
          <button
            type="button"
            className={linkStyle}
            onClick={() => set({ connecting: "own" })}
            disabled={disabled}
          >
            {already ? "Add another by its address" : "Add it by its address"}
          </button>
        </p>
      )}
    </section>
  );
}

export function ServicesPage() {
  const services = useApp((s) => s.services);
  if (!services) return <span className="shuttle block" />;
  const { connected, known, local_only } = services;
  const open = known.filter((k) => k.status === "later" && !connected.some((c) => c.id === k.id));
  const away = connected.some((c) => !c.local);
  return (
    <div className="@container">
      <p className="mb-5 text-pretty text-muted">
        Connect your own account at a service to use its models. What the agent reads then leaves
        your PC, unless you use models on this PC.
      </p>
      {connected.length > 0 && (
        <div className="mb-8">
          <h3 className="mb-2 font-semibold">Connected</h3>
          {away && local_only && (
            <p role="status" className="mb-2 text-sm text-muted">
              Only models on this PC are allowed now, so the others are resting.
            </p>
          )}
          {connected.map((s) => (
            <Connected key={s.id} service={s} />
          ))}
        </div>
      )}
      {local_only && (
        <p role="status" className="mb-3 rounded-lg border border-rule px-4 py-3 text-muted">
          Online services are off, because only models on this PC are allowed. You can change that
          at the bottom of this page.
        </p>
      )}
      <Shop open={open} connected={connected} disabled={local_only} />
      <Group title="Your own way">
        <Row
          label="Another service, or a program on this PC"
          hint="Anything that speaks the OpenAI format: LM Studio, llama.cpp or vLLM on this PC, or any address on the internet."
          keywords="provider api key openai compatible custom lm studio llama.cpp vllm local opencode"
        >
          <Button aria-label="Connect another service" onClick={() => set({ connecting: "own" })}>
            Connect
          </Button>
        </Row>
        <Row
          label="Only models on this PC"
          hint="Nothing is sent to other services, even if one is connected."
          keywords="local only offline privacy"
        >
          <Rule label="Only models on this PC" on={local_only} change={api.setLocalOnly} />
        </Row>
      </Group>
      <details className="mb-9">
        <summary className="text-muted transition-colors hover:text-text">
          Not possible for now, and why
        </summary>
        <div className="mt-2">
          {known
            .filter((k) => k.status === "hold" || k.status === "info")
            .map((k) => (
              <Row key={k.id} label={k.name} hint={k.data_notice} keywords="provider terms">
                <Button
                  kind="quiet"
                  onClick={() => api.openServicePage(k.id, true).catch(fail)}
                  aria-label={`Terms of ${k.name}`}
                >
                  Terms
                </Button>
              </Row>
            ))}
        </div>
      </details>
    </div>
  );
}
