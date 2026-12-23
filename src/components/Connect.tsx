import { X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { api, toAppError } from "../lib/api";
import { count } from "../lib/time";
import { loadServices, notify } from "../state/actions";
import { set, useApp } from "../state/store";
import { useModal } from "./Overlays";
import { Button, IconButton, linkStyle } from "./ui";

const box =
  "w-full rounded-md border border-rule bg-wing px-3 select-text placeholder:text-muted focus-visible:border-track";

/** Programs that run models on this PC and speak the OpenAI format, at their usual address. */
const ON_THIS_PC = [
  { name: "LM Studio", address: "http://localhost:1234/v1" },
  { name: "llama.cpp", address: "http://localhost:8080/v1" },
  { name: "vLLM", address: "http://localhost:8000/v1" },
];

/** Whether an address is on this PC. Only for what the window shows; the core decides. */
const near = (address: string) =>
  /^\s*https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|\s*$)/i.test(address);

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1">
      {label}
      {children}
      {hint && <p className="text-sm text-pretty text-muted">{hint}</p>}
    </div>
  );
}

/** Sets up a service: what it means first, then the key, then a real test. */
export function Connect({ id }: { id: string }) {
  const ref = useModal();
  const services = useApp((s) => s.services);
  const before = services?.connected.find((s) => s.id === id);
  /** A service the app knows. Otherwise the user enters everything. */
  const facts = services?.known.find((k) => k.id === id);
  const needsAccount = !!facts?.base_url.includes("{account}");
  const [name, setName] = useState(before?.name ?? "");
  const [address, setAddress] = useState(before?.address ?? "");
  const [account, setAccount] = useState(
    () => /\/accounts\/([0-9a-f]{32})\//.exec(before?.address ?? "")?.[1] ?? "",
  );
  const [key, setKey] = useState("");
  const [models, setModels] = useState("");
  const [headers, setHeaders] = useState("");
  const [context, setContext] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [training, setTraining] = useState(before?.training ?? false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const ids = useId();
  const close = () => set({ connecting: null });
  const local = !facts && near(address);
  const keeps = !!before && (facts ? before.address.includes(account) : address === before.address);
  const title = before
    ? `Change ${before.name}`
    : facts
      ? `Connect ${facts.name}`
      : "Connect another service";
  const can =
    !busy &&
    (local || agreed) &&
    (facts
      ? (!!key.trim() || keeps || facts.key_optional) && (!needsAccount || !!account.trim())
      : !!name.trim() && !!address.trim());

  const connect = async () => {
    if (!can) return;
    setBusy(true);
    setProblem("");
    try {
      const done = await api.connectService({
        id: facts?.id ?? before?.id ?? null,
        name,
        address: facts ? "" : address,
        account,
        key: key.trim() || !keeps ? key : null,
        headers,
        models,
        context: Number.parseInt(context, 10) || null,
        agreed,
        paid: before?.paid ?? false,
        training,
      });
      await loadServices();
      notify(`${done.name} is connected, with ${count(done.models.length, "model")}`);
      close();
    } catch (e) {
      setProblem(toAppError(e).message);
      setBusy(false);
    }
  };
  /** OpenRouter has its own sign-in for apps: no key to copy. */
  const canSignIn = facts?.id === "openrouter" && !before;
  const [waiting, setWaiting] = useState(false);
  const signIn = async () => {
    setWaiting(true);
    setProblem("");
    try {
      const done = await api.signInOpenRouter(agreed, training);
      await loadServices();
      notify(`${done.name} is connected, with ${count(done.models.length, "model")}`);
      close();
    } catch (e) {
      const error = toAppError(e);
      if (error.code !== "stopped") setProblem(error.message);
      setWaiting(false);
    }
  };
  const link = linkStyle;
  const page = (terms: boolean) => () =>
    api.openServicePage(id, terms).catch((e) => setProblem(toAppError(e).message));

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${ids}-title`}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="float-in m-auto max-h-[88vh] w-[560px] max-w-[92vw] overflow-hidden rounded-lg border border-rule bg-stage p-0 text-text shadow-float outline-none"
    >
      <form
        className="flex max-h-[88vh] flex-col"
        onInput={() => setProblem("")}
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <header className="flex min-h-13 shrink-0 items-center gap-3 border-b border-rule pr-3 pl-5">
          <h2 id={`${ids}-title`} className="min-w-0 flex-1 truncate text-md font-semibold">
            {title}
          </h2>
          <IconButton label="Close" onClick={close}>
            <X size={15} />
          </IconButton>
        </header>
        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5">
          {facts && (
            <dl className="grid gap-2.5 [&_dt]:font-medium [&_dd]:text-pretty [&_dd]:text-muted">
              <div>
                <dt>What it is</dt>
                <dd>{facts.summary}</dd>
              </div>
              <div>
                <dt>What it costs</dt>
                <dd>{facts.cost}</dd>
              </div>
              <div>
                <dt>Who may use it</dt>
                <dd>
                  {facts.minimum_age
                    ? `Only people aged ${facts.minimum_age} or older. That is ${facts.name}'s own rule, and this app can't change it.`
                    : facts.terms_unread
                      ? "We could not read its terms ourselves. Read them before you connect. If you are not an adult, ask a parent or guardian first."
                      : "We found no age limit in its terms. If you are not an adult, ask a parent or guardian first."}
                </dd>
              </div>
              <div>
                <dt>What happens to your text</dt>
                <dd>
                  Your messages, the files the agent reads and the output of commands leave this PC
                  and go to {facts.name}
                  {facts.country ? ` (${facts.country})` : ""}. {facts.data_notice}
                </dd>
              </div>
            </dl>
          )}
          {!facts && !before && (
            <div className="grid gap-1.5">
              <span>On this PC</span>
              <div className="flex flex-wrap gap-2">
                {ON_THIS_PC.map((p) => (
                  <Button
                    key={p.name}
                    onClick={() => {
                      setName(p.name);
                      setAddress(p.address);
                      setProblem("");
                    }}
                  >
                    {p.name}
                  </Button>
                ))}
              </div>
              <p className="text-sm text-pretty text-muted">
                Start the program first, with a model loaded. Nothing leaves your PC.
              </p>
            </div>
          )}
          {!facts && (
            <>
              <Field label="Name">
                <input
                  data-first=""
                  aria-label="Name"
                  value={name}
                  maxLength={40}
                  placeholder="LM Studio"
                  onChange={(e) => setName(e.target.value)}
                  className={`${box} h-9`}
                />
              </Field>
              <Field
                label="Address"
                hint="Where its API is, usually ending in /v1. Outside this PC it must start with https://"
              >
                <input
                  aria-label="Address"
                  value={address}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="http://localhost:1234/v1"
                  onChange={(e) => setAddress(e.target.value)}
                  className={`${box} h-9 font-mono text-sm`}
                />
              </Field>
            </>
          )}
          {needsAccount && (
            <Field
              label="Account ID"
              hint="32 letters and digits. It stands beside the key on the same page."
            >
              <input
                aria-label="Account ID"
                value={account}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setAccount(e.target.value)}
                className={`${box} h-9 font-mono text-sm`}
              />
            </Field>
          )}
          {canSignIn && (
            <div className="grid gap-2 rounded-md border border-rule p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button kind="primary" disabled={!agreed || waiting || busy} onClick={signIn}>
                  {waiting ? "Waiting for your browser…" : "Sign in with OpenRouter"}
                </Button>
                {waiting && <Button onClick={() => api.cancelSignIn()}>Cancel</Button>}
              </div>
              <p className="text-sm text-pretty text-muted">
                {agreed
                  ? "Opens OpenRouter in your browser. Sign in, or make a free account, and allow this app. Then come back here. No key to copy."
                  : "Tick the box below first. Then this opens OpenRouter in your browser: sign in or make a free account, and you're done."}
              </p>
            </div>
          )}
          <Field
            label={
              local
                ? "Key, if it needs one"
                : canSignIn
                  ? "Or paste a key"
                  : facts?.key_optional
                    ? "Key, only for paid models or an account of your own"
                    : "Your key"
            }
            hint={
              <>
                {keeps && "Leave it empty to keep the saved one. "}
                {facts && (
                  <>
                    <button type="button" className={link} onClick={page(false)}>
                      Get a key at {facts.name}
                    </button>
                    {". "}
                  </>
                )}
                Windows encrypts it for your account on this PC. It is never shown again.
              </>
            }
          >
            <input
              aria-label="Key"
              value={key}
              spellCheck={false}
              // Not a password field: the web view would offer to remember it.
              autoComplete="off"
              onChange={(e) => setKey(e.target.value)}
              className={`${box} h-9 font-mono text-sm [-webkit-text-security:disc]`}
            />
          </Field>
          {!facts && (
            <details>
              <summary className="text-muted hover:text-text">More, if it is needed</summary>
              <div className="mt-3 grid gap-4">
                <Field
                  label="Models"
                  hint="Only if the service has no list of its own. One name per line."
                >
                  <textarea
                    aria-label="Models"
                    rows={2}
                    spellCheck={false}
                    value={models}
                    onChange={(e) => setModels(e.target.value)}
                    className={`${box} py-2 font-mono text-sm`}
                  />
                </Field>
                <Field
                  label="Tokens a model can read at once"
                  hint="Only used when the service does not say."
                >
                  <input
                    aria-label="Tokens a model can read at once"
                    inputMode="numeric"
                    placeholder="32768"
                    value={context}
                    onChange={(e) => setContext(e.target.value.replace(/\D/g, ""))}
                    className={`${box} h-9`}
                  />
                </Field>
                <Field
                  label="Extra headers"
                  hint="One per line, as Name: value. They are encrypted like the key."
                >
                  <textarea
                    aria-label="Extra headers"
                    rows={2}
                    spellCheck={false}
                    autoComplete="off"
                    value={headers}
                    onChange={(e) => setHeaders(e.target.value)}
                    className={`${box} py-2 font-mono text-sm`}
                  />
                </Field>
              </div>
            </details>
          )}
          {!local && (
            <div className="grid gap-2 rounded-md border border-rule p-3">
              {!facts && (
                <p className="text-pretty text-muted">
                  Your messages, the files the agent reads and the output of commands go to this
                  service. It may cost money, and many services have an age limit. The app does not
                  know its rules, so read them first.
                </p>
              )}
              <label className="flex gap-2.5">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-0.5 shrink-0 accent-text"
                />
                <span>
                  {facts
                    ? `${facts.minimum_age ? `I am ${facts.minimum_age} or older and` : "I"} accept ${facts.name}'s terms${facts.access === "paid" ? `, and I know it charges my account for every request` : facts.free_trains ? ", and I know that the companies behind its free models may learn from my text" : ""}`
                    : "I have read its terms, and they allow me to use it"}
                </span>
              </label>
              {facts && (
                <button
                  type="button"
                  className={`${link} ml-[23px] justify-self-start text-sm`}
                  onClick={page(true)}
                >
                  Read the terms
                </button>
              )}
              {facts?.id === "openrouter" && (
                <label className="mt-1 flex gap-2.5 border-t border-rule pt-3">
                  <input
                    type="checkbox"
                    checked={training}
                    onChange={(e) => setTraining(e.target.checked)}
                    className="mt-0.5 shrink-0 accent-text"
                  />
                  <span>
                    Allow companies that may learn from my text
                    <span className="block text-sm text-pretty text-muted">
                      Most free models need this: the companies that run them may keep or learn from
                      what the agent sends. Off: only those that don't, so few free models answer.
                      You can change it later in Settings.
                    </span>
                  </span>
                </label>
              )}
            </div>
          )}
        </div>
        <footer className="grid shrink-0 gap-3 border-t border-rule p-5">
          {problem && (
            <p role="alert" className="selectable break-words text-danger">
              {problem}
            </p>
          )}
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-sm text-muted">
              Tests the connection and reads the list of models. Nothing of your project is sent.
            </p>
            <Button kind="primary" type="submit" disabled={!can}>
              {busy ? "Testing…" : before ? "Test and save" : "Connect"}
            </Button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
