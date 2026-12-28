import { ChevronDown, TriangleAlert } from "lucide-react";
import { useCallback, useContext, useEffect, useId, useState } from "react";
import { api, type Connector, type ConnectorTool, toAppError } from "../lib/api";
import { CATALOG, GROUPS, isHere, isOnline, type Preset } from "../lib/connectorCatalog";
import { ask, notify } from "../state/actions";
import { useApp } from "../state/store";
import { Mark } from "./Mark";
import { SecretField } from "./SecretField";
import { field, Group, matchesQuery, Query, Row, SearchField } from "./settingsUi";
import { Button, Switch } from "./ui";

const fail = (e: unknown) => notify(toAppError(e).message, "error");

/** What a connector offers, once it was tried. */
function Tried({ result }: { result: ConnectorTool[] | string }) {
  if (typeof result === "string") return <p className="mt-2 text-sm text-danger">{result}</p>;
  if (!result.length)
    return <p className="mt-2 text-sm text-muted">It started, but offers no tools.</p>;
  return (
    <ul aria-label="Its tools" className="mt-2 grid gap-1 text-sm">
      {result.map((t) => (
        <li key={t.name} className="flex gap-2">
          <span className="shrink-0 font-mono">{t.name}</span>
          <span className="min-w-0 truncate text-muted" data-tip={t.description}>
            {t.description}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "mcp.notion.com" out of its address. */
const host = (address: string) => (URL.canParse(address) ? new URL(address).host : address);

/** What a click on Add or Sign in waits for, with a way out. */
function Waiting({ name }: { name: string }) {
  return (
    <div role="status" className="fade-in flex items-center gap-3 rounded-md bg-wing px-3 py-2">
      <p className="min-w-0 flex-1 text-sm text-pretty text-muted">
        If {name} opens in your browser, sign in there and allow Straycode. Then come back here.
      </p>
      <Button onClick={() => api.cancelSignIn()}>Cancel</Button>
    </div>
  );
}

function One({ c, reload }: { c: Connector; reload: () => void }) {
  const project = useApp((s) => s.project?.id);
  const [tried, setTried] = useState<ConnectorTool[] | string | null>(null);
  const [trying, setTrying] = useState(false);
  const [on, setOn] = useState<boolean | null>(null);
  const [signing, setSigning] = useState(false);
  const known = CATALOG.find((p) => p.name === c.name);
  // A key was typed in: there is no page to sign in at again.
  const keyed = !!known?.key;
  const signIn = async () => {
    setSigning(true);
    setTried(null);
    try {
      await api.signInConnector(c.id);
      notify(`Signed in to ${c.name}.`);
      reload();
    } catch (e) {
      if (toAppError(e).code !== "stopped") fail(e);
    }
    setSigning(false);
  };
  const tryOut = async () => {
    if (project === undefined) return;
    setTrying(true);
    setTried(await api.tryConnector(project, c.id).catch((e: unknown) => toAppError(e).message));
    setTrying(false);
  };
  const remove = async () => {
    const sure = await ask({
      title: `Remove ${c.name}?`,
      body: !c.online
        ? "It stops, and its tools are no longer offered. The program itself stays on your PC."
        : c.signed_in
          ? `Its tools are no longer offered, and the sign-in saved on this PC is deleted. To take back the access as well, look for connected apps in your account at ${c.name}.`
          : "Its tools are no longer offered.",
      actions: [{ id: "remove", label: "Remove", kind: "danger" }],
    });
    if (sure?.action === "remove") await api.removeConnector(c.id).then(reload, fail);
  };
  return (
    <li className="border-b border-rule py-3 last:border-0">
      <div className="flex items-center gap-3">
        <Mark id={known?.id ?? "mcp"} name={c.name} />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{c.name}</p>
          <p className="truncate font-mono text-sm text-muted" data-tip={c.command}>
            {c.online ? host(c.command) : c.command}
          </p>
          {c.signed_in && (
            <p className="text-sm text-muted">{keyed ? "Has its key" : "Signed in"}</p>
          )}
          {c.key_name && <p className="text-sm text-muted">Has its key ({c.key_name})</p>}
        </div>
        <Button
          kind="quiet"
          busy={trying}
          disabled={project === undefined || !c.enabled}
          onClick={tryOut}
        >
          Try it
        </Button>
        {c.address && !keyed && !signing && (c.signed_in || typeof tried === "string") && (
          <Button kind="quiet" onClick={signIn}>
            Sign in{c.signed_in ? " again" : ""}
          </Button>
        )}
        <Button kind="quiet" onClick={remove}>
          Remove
        </Button>
        <Switch
          aria-label={`Use ${c.name}`}
          checked={on ?? c.enabled}
          onChange={async (e) => {
            // Moves at once, and back again if saving fails.
            setOn(e.target.checked);
            await api.enableConnector(c.id, e.target.checked).catch(fail);
            reload();
            setOn(null);
          }}
        />
      </div>
      {signing && (
        <div className="mt-2">
          <Waiting name={c.name} />
        </div>
      )}
      {tried !== null && <Tried result={tried} />}
    </li>
  );
}

const Tag = ({ children }: { children: string }) => (
  <span className="rounded-sm bg-fill px-1.5 py-px text-xs text-muted">{children}</span>
);

/** A connector from the list. Opened, it shows the exact command before it can be added. */
function Ready({
  p,
  open,
  flip,
  added,
}: {
  p: Preset;
  open: boolean;
  flip: () => void;
  added: () => void;
}) {
  const id = useId();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      if (isOnline(p.command)) await api.connectOnline(p.name, p.command, p.key ? key : null);
      else
        await api.saveConnector(null, p.name, p.command, p.key?.name ?? null, p.key ? key : null);
      notify(`${p.name} is added. Try it, or just ask the agent to use it.`);
      added();
    } catch (e) {
      if (toAppError(e).code !== "stopped") fail(e);
      setBusy(false);
    }
  };
  return (
    <li data-setting="" className={`min-w-0 ${open ? "col-span-full" : "later"}`}>
      <div
        className={`rounded-lg border bg-box ${open ? "border-edge" : "tile border-rule hover:border-edge"}`}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-more`}
          onClick={flip}
          className="flex w-full min-w-0 items-start gap-3 rounded-lg p-3 text-left"
        >
          <Mark id={p.id} name={p.name} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="flex items-center gap-2">
              <span className="min-w-0 truncate font-medium" data-tip={p.name}>
                {p.name}
              </span>
              <ChevronDown
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
                className={`ml-auto shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
              />
            </span>
            <span
              className={`text-sm text-pretty text-muted ${open ? "" : "line-clamp-2"}`}
              data-tip={open ? undefined : p.does}
            >
              {p.does}
            </span>
            <span className="mt-2 flex flex-wrap gap-1">
              <Tag>{p.needs ?? (p.signIn ? "Sign in" : p.key ? "Online" : "Works at once")}</Tag>
              {p.key && <Tag>Needs a key</Tag>}
              {!p.online && <Tag>Stays on this PC</Tag>}
              {p.community && <Tag>By volunteers</Tag>}
            </span>
          </span>
        </button>
        {open && (
          <div id={`${id}-more`} className="fade-in grid gap-3 border-t border-rule p-3">
            {p.setup && (
              <div>
                <p className="font-medium">First, once</p>
                <ol
                  aria-label={`What to do before adding ${p.name}`}
                  className="mt-1 grid list-decimal gap-1 pl-5 text-sm text-pretty marker:text-muted"
                >
                  {p.setup.map((step) => (
                    <li key={step} className="pl-1">
                      {step}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {p.careful && (
              <p className="flex gap-2 rounded-md bg-wing px-3 py-2 text-sm text-pretty">
                <TriangleAlert
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-muted"
                />
                <span>{p.careful}</span>
              </p>
            )}
            <div>
              <p className="text-sm text-muted">
                {isHere(p.command)
                  ? `The agent talks to ${p.name} on this PC, here:`
                  : p.needs
                    ? "This program will run on your PC:"
                    : "What the agent asks it goes to:"}
              </p>
              <p className="selectable mt-1 rounded-md bg-wing px-3 py-2 font-mono text-sm break-all">
                {p.command}
              </p>
            </div>
            <p className="text-sm text-pretty text-muted">
              {p.needs
                ? `${p.needs} has to be installed. ${p.online ? "It reaches the internet." : "It stays on this PC."}`
                : p.signIn
                  ? `Nothing to install. You sign in at ${p.name} in your browser, with your own account.`
                  : `Nothing to install${p.key ? "" : ", and no account"}.`}
              {p.community && ` Made by volunteers, not by ${p.name} itself.`} The agent asks before
              every use.
            </p>
            {p.key && (
              <label className="grid gap-1 text-sm">
                <span className="text-pretty text-muted">
                  {p.key.note}: <span className="selectable break-all">{p.key.page}</span>.
                  Encrypted on this PC, given only to {p.needs ? "this program" : p.name}.
                </span>
                <SecretField
                  aria-label={`Key for ${p.name}`}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                />
              </label>
            )}
            {busy && p.signIn && <Waiting name={p.name} />}
            <div className="flex justify-end">
              <Button kind="primary" busy={busy} disabled={!!p.key && !key.trim()} onClick={add}>
                {p.signIn ? "Sign in and add" : "Add"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

const CHIPS = [
  { id: "all", label: "All" },
  { id: "ready", label: "Nothing to install" },
  ...GROUPS,
] as const;

/** Everything that can be added from the list, with its own search. */
function Shop({ all, added }: { all: Connector[]; added: () => void }) {
  const outer = useContext(Query);
  const [typed, setTyped] = useState("");
  const [group, setGroup] = useState<(typeof CHIPS)[number]["id"]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const left = CATALOG.filter(
    (p) => !all.some((c) => c.name === p.name || c.command === p.command),
  );
  const fits = (p: Preset, words: string) =>
    matchesQuery(
      words,
      p.name,
      p.does,
      GROUPS.find((g) => g.id === p.group)?.label,
      p.needs ?? "online nothing to install",
      p.signIn ? "sign in" : "",
      "connector mcp add",
      p.key ? "key" : "",
    );
  const found = left.filter(
    (p) =>
      fits(p, outer) &&
      fits(p, typed) &&
      (group === "all" || (group === "ready" ? !p.needs : p.group === group)),
  );
  if (outer && !found.length) return null;
  return (
    <section className="@container mb-8">
      <div className="sticky -top-8 z-10 -mx-1 mb-3 grid gap-3 bg-stage px-1 pt-3 pb-2">
        <h3 className="font-semibold">Ready to add</h3>
        <SearchField
          label="Search connectors"
          placeholder={`Search ${left.length} connectors`}
          value={typed}
          onChange={setTyped}
        />
        <div role="group" aria-label="Kind of connector" className="slides flex flex-wrap gap-1">
          {CHIPS.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={group === g.id}
              onClick={() => setGroup(g.id)}
              className="h-8 rounded-md px-3 text-sm text-muted answers hover:text-text active:scale-[0.97] aria-pressed:bg-raised aria-pressed:text-text"
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>
      <ul
        aria-label="Connectors ready to add"
        className="grid grid-cols-2 items-start gap-3 @max-lg:grid-cols-1"
      >
        {found.map((p) => (
          <Ready
            key={p.id}
            p={p}
            open={open === p.id}
            flip={() => setOpen(open === p.id ? null : p.id)}
            added={added}
          />
        ))}
      </ul>
      {!found.length && (
        <p role="status" className="py-6 text-center text-muted">
          Nothing found. If you know its command, add it below.
        </p>
      )}
    </section>
  );
}

/** Settings page: programs that offer the agent more tools. */
export function ConnectorsPage() {
  const id = useId();
  const [all, setAll] = useState<Connector[] | null>(null);
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const reload = useCallback(() => {
    api.connectors().then(setAll, fail);
  }, []);
  useEffect(reload, [reload]);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const online = isOnline(command);
  const add = async () => {
    setBusy(true);
    try {
      if (online) await api.connectOnline(name, command, token || null);
      else await api.saveConnector(null, name, command);
      setName("");
      setCommand("");
      setToken("");
      reload();
    } catch (e) {
      if (toAppError(e).code !== "stopped") fail(e);
    }
    setBusy(false);
  };
  return (
    <>
      <Group title="Your connectors">
        <Row
          label="More tools for the agent"
          hint="A connector (MCP) is a service on the internet or a program on this PC. A program runs with your rights, and a service sees what the agent asks it, so only add what you trust. The agent asks before every use of its tools, unless you always allow one."
          keywords="mcp connectors tools plugins"
        />
        {all && all.length > 0 && (
          <ul aria-label="Your connectors">
            {all.map((c) => (
              <One key={c.id} c={c} reload={reload} />
            ))}
          </ul>
        )}
      </Group>
      {all && <Shop all={all} added={reload} />}
      <Group title="Add your own">
        <Row
          stacked
          htmlFor={id}
          label="Name, and address or command"
          hint="Either an https address, or the command that starts a program, as its instructions say. Many programs need Node.js, for example: npx -y @modelcontextprotocol/server-everything. Settings that are no secret can stand in front: DISABLE_TELEMETRY=true npx … A program starts in the open project's folder."
          keywords="add mcp connector server command address url remote online"
        >
          <form
            aria-label="New connector"
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <input
              id={id}
              aria-label="Name"
              value={name}
              maxLength={40}
              placeholder="Name, such as Database"
              onChange={(e) => setName(e.target.value)}
              className={`${field} h-8`}
            />
            <input
              aria-label="Command"
              value={command}
              maxLength={2000}
              placeholder="https://… or the command that starts it"
              onChange={(e) => setCommand(e.target.value)}
              className={`${field} h-8 font-mono text-sm`}
            />
            {online && (
              <SecretField
                aria-label="Token"
                value={token}
                placeholder="Token, only if it gave you one"
                onChange={(e) => setToken(e.target.value)}
              />
            )}
            {busy && online && !token && <Waiting name={name} />}
            <div className="flex justify-end">
              <Button type="submit" busy={busy} disabled={!name.trim() || !command.trim()}>
                Add connector
              </Button>
            </div>
          </form>
        </Row>
      </Group>
    </>
  );
}
