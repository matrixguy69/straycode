import { X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { api, type KnownService, type Service, toAppError } from "../lib/api";
import { count } from "../lib/time";
import { loadServices, notify } from "../state/actions";
import { set, useApp } from "../state/store";
import { accountText, ManageUsage, useChatGpt } from "./ChatGpt";
import { useModal } from "./Overlays";
import { SecretField } from "./SecretField";
import { field } from "./settingsUi";
import { Button, Checkbox, IconButton, linkStyle } from "./ui";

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

/** What the user says yes to, in the same words wherever a service is connected. */
const agreement = (k: KnownService) =>
  `${k.minimum_age ? `I am ${k.minimum_age} or older and` : "I"} accept ${k.name}'s terms${k.id === "chatgpt" ? ", and I know that it uses up my own ChatGPT plan" : k.access === "paid" ? `, and I know it charges my account for every request` : k.free_trains ? ", and I know that the companies behind its free models may learn from my text" : ""}`;

/** Where the age is not simply the service's own rule, whose it is. */
const AGE_RULES: Record<string, string> = {
  chatgpt: "That is a rule of this app.",
  anthropic: "That is a rule of this app. Anthropic's terms say the API is not for consumer use.",
  opencode: "OpenCode's own pages disagree about the age, so this app takes the stricter one.",
};

/** Who may use a service. Its own rule, never softened. */
const whoMay = (k: KnownService) =>
  k.minimum_age && AGE_RULES[k.id]
    ? `Only people aged ${k.minimum_age} or older. ${AGE_RULES[k.id]}`
    : k.minimum_age
      ? `Only people aged ${k.minimum_age} or older. That is ${k.name}'s own rule, and this app can't change it.`
      : k.terms_unread
        ? "We could not read its terms ourselves. Read them before you connect. If you are not an adult, ask a parent or guardian first."
        : "We found no age limit in its terms. If you are not an adult, ask a parent or guardian first.";

/** What it costs, for people who do not code. The others read the longer words of the catalogue. */
const PLAIN_COSTS: Record<string, string> = {
  chatgpt:
    "It uses up your own ChatGPT plan, and your ChatGPT credits if you allow that there. OpenAI decides which plans work.",
  anthropic:
    "It charges your account there for everything the cat thinks about. A Claude subscription doesn't count here.",
  opencode:
    "Everything the cat thinks about is paid from the credit you bought at OpenCode, which adds a fee when you buy it. Its free models don't work here.",
};

/** Anthropic sends neither prices nor what was spent. */
export const NO_COSTS =
  "Straycode can't show what it costs, because Anthropic doesn't tell it. You see it in your account there.";

/** The service itself calls it a preview. */
export const PreviewTag = () => (
  <span
    data-tip="Its maker calls this a preview: it may change or stop"
    className="shrink-0 rounded-sm bg-fill px-1.5 text-xs font-normal text-muted"
  >
    Preview
  </span>
);

/** What a service means for somebody who does not code: who, what is sent, what it costs. */
export function PlainFacts({ service: k }: { service: KnownService }) {
  return (
    <dl className="grid gap-3 [&_dt]:font-medium [&_dd]:text-pretty [&_dd]:text-muted">
      <div>
        <dt>Who may use it</dt>
        <dd>{whoMay(k)}</dd>
      </div>
      <div>
        <dt>What is sent</dt>
        <dd>
          What you write, the pictures you add and what is in your game go to {k.name}
          {k.country ? ` (${k.country})` : ""}.{" "}
          {k.free_trains
            ? "The companies behind it may keep that and learn from it, so write nothing private."
            : k.id === "openrouter"
              ? "The company that does the thinking may have rules of its own, and may learn from it."
              : k.data_notice}
        </dd>
      </div>
      <div>
        <dt>What it costs</dt>
        <dd>
          {k.access === "paid"
            ? `${PLAIN_COSTS[k.id] ?? "It charges your account there for everything the cat thinks about."}${k.id === "anthropic" ? ` ${NO_COSTS}` : ""}`
            : `Nothing. Free use is limited${k.id === "kilo" ? `, and ${k.name} doesn't say how much` : ""}: when it is used up, you wait or choose another way.`}
        </dd>
      </div>
    </dl>
  );
}

/**
 * The yes to the terms and the age. It is never ticked before the user does it,
 * and the core refuses without it.
 */
export function Consent({
  service: k,
  agreed,
  setAgreed,
  training,
  setTraining,
  openTerms,
}: {
  service: KnownService;
  agreed: boolean;
  setAgreed: (yes: boolean) => void;
  training: boolean;
  setTraining: (yes: boolean) => void;
  openTerms: () => void;
}) {
  const id = useId();
  const coder = useApp((s) => s.settings.coder);
  return (
    <>
      <label htmlFor={`${id}-agree`} className="flex gap-2">
        <Checkbox
          id={`${id}-agree`}
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
        />
        <span>{agreement(k)}</span>
      </label>
      <button
        type="button"
        className={`${linkStyle} ml-7 justify-self-start text-sm`}
        onClick={openTerms}
      >
        Read the terms
      </button>
      {k.id === "openrouter" && (
        <label htmlFor={`${id}-training`} className="mt-1 flex gap-2 border-t border-rule pt-3">
          <Checkbox
            id={`${id}-training`}
            checked={training}
            onChange={(e) => setTraining(e.target.checked)}
          />
          <span>
            Allow companies that may learn from my text
            <span className="block text-sm text-pretty text-muted">
              {coder
                ? "Most free models need this: the companies that run them may keep or learn from what the agent sends. Off: only those that don't, so few free models answer. You can change it later in Settings."
                : "Most of the free ones need this: the companies behind them may keep what is sent and learn from it. Off: only those that don't, so the cat may often find nothing free. You can change it later in Settings."}
            </span>
          </span>
        </label>
      )}
    </>
  );
}

/** Connects a service that answers without a key. The yes is asked for before. */
export const connectWithoutKey = (id: string, agreed: boolean) =>
  api.connectService({
    id,
    name: "",
    address: "",
    account: "",
    key: "",
    headers: "",
    models: "",
    context: null,
    agreed,
    paid: false,
    training: false,
  });

/** Sets up a service: what it means first, then the key, then a real test. */
export function Connect({ id }: { id: string }) {
  const ref = useModal();
  const services = useApp((s) => s.services);
  const coder = useApp((s) => s.settings.coder);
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
  /** ChatGPT: signed in to in the browser. There is no key at all. */
  const chat = facts?.auth_type === "sign_in";
  const signedIn = useChatGpt(before);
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

  const chosen = useApp((s) => s.settings.defaultModel);
  const tellDone = (done: Service) =>
    notify(
      coder
        ? `${done.name} is connected, with ${count(done.models.length, "model")}`
        : facts?.access === "paid" && !chosen?.startsWith(`${done.id}::`)
          ? `${done.name} is connected. The cat uses it once you choose it in Settings, Services.`
          : `${done.name} is connected`,
    );

  const connect = async () => {
    if (chat) return void (agreed && !waiting && signIn());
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
      tellDone(done);
      close();
    } catch (e) {
      setProblem(toAppError(e).message);
      setBusy(false);
    }
  };
  /** OpenRouter has its own sign-in for apps: no key to copy. */
  const canSignIn = chat || (facts?.id === "openrouter" && !before);
  /** For people who do not code the sign-in is the one way, until they paste a key. */
  const onlySignIn = chat || (canSignIn && !coder && !key.trim());
  /** The box to tick stands above the button, not below it. */
  const above = chat || !coder;
  const [waiting, setWaiting] = useState(false);
  /** The core refused, because another ChatGPT account signed in than the one before. */
  const [other, setOther] = useState(false);
  const close = () => {
    // Nobody is there any more to go on with it.
    if (waiting) void api.cancelSignIn().catch(() => {});
    set({ connecting: null });
  };
  const signIn = async (another = false) => {
    setWaiting(true);
    setProblem("");
    try {
      const done = await (chat
        ? api.signInChatGpt(agreed, another)
        : api.signInOpenRouter(agreed, training));
      await loadServices();
      tellDone(done);
      close();
    } catch (e) {
      const error = toAppError(e);
      if (error.code !== "stopped") setProblem(error.message);
      if (chat && /another (ChatGPT )?account/.test(error.message)) setOther(true);
      setWaiting(false);
    }
  };
  const link = linkStyle;
  const page = (terms: boolean) => () =>
    api.openServicePage(id, terms).catch((e) => setProblem(toAppError(e).message));
  const keyField = (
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
      <SecretField aria-label="Key" value={key} onChange={(e) => setKey(e.target.value)} />
    </Field>
  );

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
        <header className="flex min-h-12 shrink-0 items-center gap-3 border-b border-rule pr-3 pl-4">
          <h2
            id={`${ids}-title`}
            className="min-w-0 flex-1 truncate text-md font-semibold"
            data-tip={title}
          >
            {title}
          </h2>
          {facts?.preview && <PreviewTag />}
          <IconButton label="Close" onClick={close}>
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4">
          {chat && before && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rule p-3">
              <p role="status" className="min-w-0 flex-1 basis-52 break-words">
                {accountText(signedIn)}
              </p>
              <ManageUsage />
            </div>
          )}
          {facts && !coder && <PlainFacts service={facts} />}
          {facts && coder && (
            <dl className="grid gap-3 [&_dt]:font-medium [&_dd]:text-pretty [&_dd]:text-muted">
              <div>
                <dt>What it is</dt>
                <dd>{facts.summary}</dd>
              </div>
              <div>
                <dt>What it costs</dt>
                <dd>
                  {facts.cost}
                  {facts.id === "anthropic" && ` ${NO_COSTS}`}
                </dd>
              </div>
              <div>
                <dt>Who may use it</dt>
                <dd>{whoMay(facts)}</dd>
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
            <div className="grid gap-2">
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
                  className={`${field} h-8`}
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
                  className={`${field} h-8 font-mono text-sm`}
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
                className={`${field} h-8 font-mono text-sm`}
              />
            </Field>
          )}
          {canSignIn && (
            <div
              className={`grid gap-2 ${above ? "order-1" : "rounded-md border border-rule p-3"}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  kind={key.trim() ? "plain" : "primary"}
                  busy={waiting}
                  disabled={!agreed || busy}
                  onClick={() => signIn()}
                >
                  {chat ? "Continue with ChatGPT" : "Sign in with OpenRouter"}
                </Button>
                {chat && !waiting && (before || other) && (
                  <Button disabled={!agreed} onClick={() => signIn(true)}>
                    Use another account
                  </Button>
                )}
                {waiting && (
                  <Button onClick={() => void api.cancelSignIn().catch(() => {})}>Cancel</Button>
                )}
              </div>
              <p role="status" className="text-sm text-pretty text-muted">
                {waiting
                  ? `${facts?.name} is open in your browser. Sign in there and allow Straycode, then come back.`
                  : chat
                    ? `${agreed ? "Opens" : "Tick the box above first. Then this opens"} ChatGPT in your browser. Sign in there and allow Straycode to use your plan. No key to copy.`
                    : agreed
                      ? "Opens OpenRouter in your browser. Sign in, or make a free account, and allow this app. Then come back here. No key to copy."
                      : `Tick the box ${above ? "above" : "below"} first. Then this opens OpenRouter in your browser: sign in or make a free account, and you're done.`}
              </p>
            </div>
          )}
          {/* Without "I can code" a key nobody needs would only frighten. */}
          {chat ? null : !coder && (facts?.key_optional || canSignIn) && !before ? (
            <details className="order-2">
              <summary className="text-muted hover:text-text">I have a key of my own</summary>
              <div className="mt-3">{keyField}</div>
            </details>
          ) : (
            keyField
          )}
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
                    className={`${field} py-2 font-mono text-sm`}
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
                    className={`${field} h-8`}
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
                    className={`${field} py-2 font-mono text-sm`}
                  />
                </Field>
              </div>
            </details>
          )}
          {!local && (
            <div className="grid gap-2 rounded-md border border-rule p-3">
              {!facts && (
                <p className="text-pretty text-muted">
                  {coder
                    ? "Your messages, the files the agent reads and the output of commands go to this service."
                    : "What you write and what is in your game go to this service."}{" "}
                  It may cost money, and many services have an age limit. The app does not know its
                  rules, so read them first.
                </p>
              )}
              {facts ? (
                <Consent
                  service={facts}
                  agreed={agreed}
                  setAgreed={setAgreed}
                  training={training}
                  setTraining={setTraining}
                  openTerms={page(true)}
                />
              ) : (
                <label htmlFor={`${ids}-agree`} className="flex gap-2">
                  <Checkbox
                    id={`${ids}-agree`}
                    checked={agreed}
                    onChange={(e) => setAgreed(e.target.checked)}
                  />
                  <span>I have read its terms, and they allow me to use it</span>
                </label>
              )}
            </div>
          )}
        </div>
        <footer
          className={`grid shrink-0 gap-3 border-t border-rule p-4 ${onlySignIn && !problem ? "hidden" : ""}`}
        >
          {problem && (
            <p role="alert" className="selectable break-words text-danger">
              {problem}
            </p>
          )}
          <div className={onlySignIn ? "hidden" : "flex items-center gap-3"}>
            <p className="min-w-0 flex-1 text-sm text-muted">
              {coder
                ? "Tests the connection and reads the list of models. Nothing of your project is sent."
                : "First it only tries whether the service answers. Nothing you made is sent for that."}
            </p>
            <Button
              kind={canSignIn && !key.trim() ? "plain" : "primary"}
              type="submit"
              busy={busy}
              disabled={!can}
            >
              {before ? "Test and save" : "Connect"}
            </Button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
