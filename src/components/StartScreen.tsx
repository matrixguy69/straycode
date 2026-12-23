import { FlaskConical, Folder, FolderOpen, type LucideIcon, Sparkles, X } from "lucide-react";
import { shortPath } from "../lib/paths";
import {
  forgetProject,
  getOllama,
  openRecent,
  openSample,
  openServices,
  pickProject,
} from "../state/actions";
import { autoPlaces } from "../state/models";
import { set, useApp } from "../state/store";
import { PerchedPet } from "./Pet";
import { Scene } from "./Scene";
import { Button, IconButton, Keys, linkStyle } from "./ui";

/** Shown until there is any model to use: the free way in comes first. */
function StartFree() {
  const ollama = useApp((s) => s.ollama);
  const services = useApp((s) => s.services);
  const hasModel = autoPlaces({ ollama, services }).length > 0 || !!services?.connected.length;
  if (!services || hasModel) return null;
  const link = linkStyle;
  return (
    <section
      aria-label="Start free"
      className="mt-8 grid gap-3 rounded-lg border border-edge bg-box p-4"
    >
      <div className="flex items-start gap-3">
        <Sparkles size={18} className="mt-0.5 shrink-0 text-text" aria-hidden />
        <div className="grid gap-1">
          <h2 className="font-semibold">Free models, no account needed</h2>
          <p className="text-pretty text-muted">
            Start right away with Kilo Gateway's free models: no key, no card. Or sign in to
            OpenRouter for more of them. Both are for people aged 18 or older and limit free use.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-[30px]">
        <Button kind="primary" onClick={() => set({ connecting: "kilo" })}>
          Start free
        </Button>
        <button type="button" className={link} onClick={() => set({ connecting: "openrouter" })}>
          Sign in with OpenRouter
        </button>
        <button type="button" className={link} onClick={openServices}>
          All services
        </button>
        <button type="button" className={link} onClick={getOllama}>
          Models on this PC
        </button>
      </div>
    </section>
  );
}

/** One of the two ways in. */
function Way({ icon: Icon, title, text, keys, onClick, disabled }: WayProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="group flex min-w-52 flex-1 flex-col gap-1 rounded-lg border border-edge/60 bg-box p-4 text-left transition-[border-color,transform] enabled:hover:border-edge active:scale-[0.99] disabled:opacity-50"
    >
      <span className="mb-2 flex items-center justify-between">
        <Icon size={20} strokeWidth={1.5} />
        {keys && <Keys keys={keys} />}
      </span>
      <span className="font-semibold">{title}</span>
      <span className="text-pretty text-muted">{text}</span>
    </button>
  );
}
interface WayProps {
  icon: LucideIcon;
  title: string;
  text: string;
  keys?: string;
  disabled: boolean;
  onClick: () => void;
}

/** Before a project is open. */
export function StartScreen() {
  const projects = useApp((s) => s.projects);
  const opening = useApp((s) => s.opening);
  return (
    <main className="@container relative isolate flex min-w-0 flex-1 overflow-y-auto bg-stage">
      <Scene />
      <div className="m-auto w-full max-w-[600px] px-6 py-10">
        <div className="pr-32 pb-6">
          <h1 className="text-2xl font-semibold">Straycode</h1>
          <p className="mt-1 text-lg text-balance text-muted">
            Tell it what to build or fix. It does the work in your project, and asks first.
          </p>
        </div>
        <PerchedPet roam={0.4} />
        <div className="flex flex-wrap gap-3">
          <Way
            icon={FolderOpen}
            title="Open a folder"
            text="Work on a project you already have"
            keys="Mod+O"
            disabled={opening}
            onClick={pickProject}
          />
          <Way
            icon={FlaskConical}
            title="Try the sample project"
            text="A small app to play with"
            disabled={opening}
            onClick={openSample}
          />
        </div>
        <StartFree />
        {projects.length > 0 && (
          <section aria-label="Recent projects" className="mt-9">
            <h2 className="mb-1 text-sm text-muted">Recent</h2>
            <ul className="-mx-2.5">
              {projects.slice(0, 6).map((p) => (
                <li key={p.id} className="group relative">
                  <button
                    type="button"
                    disabled={!p.available || opening}
                    onClick={() => openRecent(p.id)}
                    className="flex h-10 w-full items-center gap-3 rounded-md px-2.5 pr-10 text-left transition-colors enabled:hover:bg-hover disabled:opacity-50"
                  >
                    <Folder size={15} strokeWidth={1.75} className="shrink-0 text-muted" />
                    <span className="max-w-[45%] shrink-0 truncate font-medium">{p.name}</span>
                    <span className="min-w-0 flex-1 truncate text-right text-sm text-muted">
                      {p.available ? shortPath(p.path, 40) : "Folder not found"}
                    </span>
                  </button>
                  <IconButton
                    label={`Remove ${p.name} from this list`}
                    onClick={() => forgetProject(p.id, p.name)}
                    className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <X size={14} />
                  </IconButton>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
