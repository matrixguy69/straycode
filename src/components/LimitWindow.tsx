import { ArrowLeft, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { api, toAppError } from "../lib/api";
import { backText, openPlaces, whenBack } from "../lib/thinking";
import { loadServices, loadToday, notify, openServices } from "../state/actions";
import { goOnFree, tellWhenBack, tryAgain, willTell } from "../state/agent";
import { useModels } from "../state/models";
import { mayStart, type State, set, useApp } from "../state/store";
import { surface, useModal } from "./Overlays";
import { Button, IconButton } from "./ui";
import { age, OnThisPc, Way } from "./WayIn";

/** Free services in the order they are offered: the least trouble first. */
const FIRST = ["kilo", "openrouter"];
const rank = (id: string) => (FIRST.includes(id) ? FIRST.indexOf(id) : FIRST.length);

/** A free amount or a plan is used up: what happened, what is kept, and the ways on. */
export function LimitWindow({ limit }: { limit: NonNullable<State["limit"]> }) {
  const { task, kind } = limit;
  const ref = useModal();
  const id = useId();
  const models = useModels();
  const today = useApp((s) => s.today);
  const coder = useApp((s) => s.settings.coder);
  const idle = useApp((s) => mayStart(s, task));
  const [here, setHere] = useState(false);
  const { services } = models;
  const off = !!services?.local_only;
  const known = services?.known ?? [];
  const connected = services?.connected ?? [];
  const names = limit.services.map((s) => ({
    id: s,
    name: [...connected, ...known].find((k) => k.id === s)?.name ?? "The service",
  }));
  const plan = kind === "plan_limit";
  const [first] = names;
  const title = plan
    ? `Your limit at ${first?.name} is reached`
    : names.length > 1
      ? "Your free amounts are used up"
      : `The free amount at ${first?.name} is used up`;

  useEffect(() => {
    void loadServices();
    void loadToday();
  }, []);

  const close = () => set({ limit: null });
  /** What is ready right now and free. */
  const ready = openPlaces(models, today).filter((p) => !names.some((n) => n.name === p.name));
  const away = ready.filter((p) => !p.local);
  const local = ready.some((p) => p.local);
  // The download it waited for is there: back to the page with the button.
  useEffect(() => {
    if (local) setHere(false);
  }, [local]);
  const free = known
    .filter(
      (k) =>
        k.status === "later" &&
        (k.access === "free" || k.access === "mixed") &&
        !connected.some((c) => c.id === k.id),
    )
    .sort((a, b) => rank(a.id) - rank(b.id))[0];
  // The one that comes back first, of those that said when.
  const back = names
    .map((n) => ({ ...n, at: whenBack(n.id, today) }))
    .filter((n): n is typeof n & { at: number } => n.at !== null)
    .sort((a, b) => a.at - b.at)[0];
  const [told, setTold] = useState(() => !!back && willTell(back.id));
  const whose = away.length ? away.map((p) => p.name).join(" or ") : "this PC";

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      onCancel={(e) => {
        e.preventDefault();
        if (here) setHere(false);
        else close();
      }}
      className={`${surface} max-h-[92vh] w-[520px] max-w-[92vw] overflow-hidden`}
    >
      <div className="flex max-h-[92vh] flex-col">
        <header className="flex shrink-0 items-start gap-2 px-6 pt-5 pb-1">
          {here && (
            <IconButton label="Back" onClick={() => setHere(false)} className="-ml-2">
              <ArrowLeft size={16} strokeWidth={1.75} />
            </IconButton>
          )}
          {/* It has the keyboard first: whoever was typing must not press something by accident. */}
          <h2
            id={`${id}-t`}
            tabIndex={-1}
            data-first=""
            className="min-w-0 flex-1 pt-1 text-lg font-semibold text-balance outline-none"
          >
            {here ? "On this PC" : title}
          </h2>
          <IconButton label="Close" onClick={close} className="-mr-2">
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        <div className="min-h-0 overflow-y-auto px-6 pt-1 pb-6">
          {here ? (
            <OnThisPc />
          ) : (
            <>
              <div className="mb-4 grid gap-2 text-pretty text-muted">
                <p>
                  {plan
                    ? `It is the limit of your plan, or the one you set there for this app: ${first?.name} doesn't say which, or when it ends.`
                    : names.map((n) => backText(n.name, whenBack(n.id, today))).join(" ")}
                </p>
                <p>
                  {coder
                    ? "Nothing is lost: your messages and what the agent changed so far are kept."
                    : "Nothing is lost: what you wrote and what the cat made so far are kept."}
                </p>
              </div>
              <ul className="grid gap-2">
                {plan && first && (
                  <Way
                    name="Manage usage"
                    text={`Opens your usage at ${first.name}. The limit for this app is set there.`}
                    open={() =>
                      api
                        .openServicePage(first.id, false)
                        .catch((e) => notify(toAppError(e).message, "error"))
                    }
                  />
                )}
                {back ? (
                  <Way
                    name={told ? "You will be told" : "Wait and be told"}
                    text={
                      told
                        ? "A notice comes when it is time, as long as Straycode is open."
                        : `Straycode tells you when ${back.name} should be back, as long as it is open.`
                    }
                    disabled={told}
                    open={() => {
                      tellWhenBack(back.id, back.name, back.at);
                      setTold(true);
                    }}
                  />
                ) : (
                  <Way
                    name="Try again"
                    text="It may be back already. If it says no once more, nothing is lost."
                    disabled={!idle}
                    open={() => {
                      close();
                      void tryAgain(task);
                    }}
                  />
                )}
                {free && !off && (
                  <Way
                    name="Another free service"
                    tag={age(free)}
                    text={`${free.name}, ${free.key_optional ? "without an account" : "with a free account there"}. Its free use has a limit too.`}
                    open={() => set({ connecting: free.id })}
                  />
                )}
                {!local && (
                  <Way
                    name="On this PC"
                    text="For any age, without a limit, and nothing leaves your PC. It needs a strong one."
                    open={() => setHere(true)}
                  />
                )}
                {!off && (
                  <Way
                    name="An account of your own"
                    text="ChatGPT, Claude, OpenCode and others. Most of them cost money there."
                    open={() => {
                      close();
                      openServices();
                    }}
                  />
                )}
              </ul>
              {ready.length > 0 && (
                <p className="mt-4 text-sm text-pretty text-muted">
                  {away.length
                    ? `${whose} is connected and free. If you go on, this conversation is sent there.`
                    : "There is something on this PC that can go on. It may be slower."}
                </p>
              )}
              <div className="sticky -bottom-6 -mx-6 mt-4 -mb-6 flex flex-wrap items-center gap-3 border-t border-rule bg-stage px-6 py-4">
                {ready.length > 0 && (
                  <Button
                    kind="primary"
                    big
                    disabled={!idle}
                    onClick={() => {
                      close();
                      void goOnFree(task);
                    }}
                  >
                    {coder ? "Go on with Free Auto" : away.length ? "Go on there" : "Go on here"}
                  </Button>
                )}
                <Button big onClick={close}>
                  Not now
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
