import {
  ArrowUp,
  Check,
  ChevronDown,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  MessageCircle,
  MousePointer2,
  Plug,
  Plus,
  ShieldCheck,
  Square,
  SquareSlash,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { type AgentMode, api, type ModelRecord, type Run, type Task, toAppError } from "../lib/api";
import { doubt } from "../lib/doubt";
import { baseName } from "../lib/paths";
import { isThanks } from "../lib/pets";
import { pointText } from "../lib/point";
import {
  changeDraft,
  checkOllama,
  chooseWay,
  draftModel,
  dropDraft,
  focusComposer,
  notify,
  openChats,
  openFile,
  openRecent,
  openServices,
  pickModel,
  pickProject,
  saveDraft,
  startProject,
} from "../state/actions";
import { isActive, sayToRun, startRun, stopRun } from "../state/agent";
import { AUTO, findModel, useModels } from "../state/models";
import { emptyDraft, hasFolder, MOST_RUNS, projectBusy, set, useApp } from "../state/store";
import { ContextMeter } from "./ContextMeter";
import { Environment } from "./Environment";
import { FileIcon } from "./FileIcon";
import { Menu, type MenuItem } from "./Menu";
import { ModelPicker } from "./ModelPicker";
import { PictureRow, readPicture } from "./Pictures";
import { useSuggest } from "./Suggest";
import { IconButton, linkStyle } from "./ui";

export const modes: { id: AgentMode; label: string; detail: string }[] = [
  {
    id: "edits",
    label: "Edit automatically",
    detail: "Changes files without asking. Commands ask",
  },
  {
    id: "auto",
    label: "Auto",
    detail: "Also runs commands. Installs and internet ask",
  },
  { id: "ask", label: "Ask before edits", detail: "You see each change before it is made" },
  {
    id: "plan",
    label: "Plan first",
    detail: "Proposes a plan and changes nothing",
  },
];

/** Where something new belongs: a folder, or none at all. */
function PlacePicker() {
  const project = useApp((s) => s.project);
  const projects = useApp((s) => s.projects);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const chats = !!project?.chats;
  const icon = { size: 15, strokeWidth: 1.75, className: "shrink-0 text-muted" };
  const check = <Check size={15} className="shrink-0" />;
  const Icon = chats ? MessageCircle : Folder;
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        aria-label={`Where: ${chats ? "no folder" : project?.name}`}
        data-tip={at ? undefined : chats ? "It can't see or change any files" : project?.path}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.top - 8 });
        }}
        className="flex h-7 max-w-44 min-w-0 items-center gap-1.5 rounded-md px-2 text-muted transition-colors hover:bg-hover hover:text-text"
      >
        <Icon size={14} strokeWidth={1.75} className="shrink-0" />
        <span className="truncate">{chats ? "No folder" : project?.name}</span>
        <ChevronDown size={12} className="shrink-0" />
      </button>
      {at && (
        <Menu
          label="Where"
          {...at}
          up
          width={300}
          close={close}
          items={[
            {
              id: "none",
              label: "No folder",
              detail: "Just talk. It reaches no files",
              icon: chats ? check : <MessageCircle {...icon} />,
              run: () => !chats && openChats(true),
            },
            ...projects.slice(0, 7).map((p) => ({
              id: String(p.id),
              label: p.name,
              disabled: !p.available,
              icon: p.id === project?.id ? check : <Folder {...icon} />,
              run: () => p.id !== project?.id && openRecent(p.id, true),
            })),
            {
              id: "new",
              label: "New project",
              separated: true,
              icon: <FolderPlus {...icon} />,
              run: startProject,
            },
            {
              id: "open",
              label: "Open a folder",
              keys: "Mod+O",
              icon: <FolderOpen {...icon} />,
              run: pickProject,
            },
          ]}
        />
      )}
    </>
  );
}

function ModePicker() {
  const mode = useApp((s) => s.settings.agentMode);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.top - 8 });
        }}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-muted transition-colors enabled:hover:bg-hover enabled:hover:text-text"
      >
        <ShieldCheck size={14} strokeWidth={1.75} />
        <span className="@max-[520px]:sr-only">{modes.find((m) => m.id === mode)?.label}</span>
        <ChevronDown size={12} />
      </button>
      {at && (
        <Menu
          label="What the agent may do"
          {...at}
          up
          width={330}
          close={close}
          items={modes.map((m) => ({
            id: m.id,
            label: m.label,
            detail: m.detail,
            icon:
              m.id === mode ? (
                <Check size={15} className="shrink-0" />
              ) : (
                <span className="w-[15px] shrink-0" />
              ),
            run: () => chooseWay(m.id),
          }))}
        />
      )}
    </>
  );
}

/** Everything that can go along with a message, behind one button. */
function AddMenu({ items }: { items: MenuItem[] }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  return (
    <>
      <IconButton
        label="Add"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.top - 8 });
        }}
        className="mr-0.5 aria-expanded:bg-hover aria-expanded:text-text"
      >
        <Plus size={16} className={`transition-transform ${at ? "rotate-45" : ""}`} />
      </IconButton>
      {at && <Menu label="Add" {...at} up width={290} close={close} items={items} />}
    </>
  );
}

function Attached({ files }: { files: string[] }) {
  return (
    <ul aria-label="Attached files" className="flex flex-wrap gap-1.5 px-3 pt-3">
      {files.map((path) => (
        <li key={path} className="flex h-7 max-w-60 items-center rounded-md border border-rule">
          <button
            type="button"
            data-tip={path}
            onClick={() => openFile(path)}
            className="flex h-full min-w-0 items-center gap-1.5 rounded-md pl-2"
          >
            <FileIcon name={path} size={13} />
            <span className="truncate">{baseName(path)}</span>
          </button>
          <button
            type="button"
            aria-label={`Remove ${baseName(path)}`}
            onClick={() => changeDraft("new", { files: files.filter((f) => f !== path) })}
            className="grid h-full w-7 shrink-0 place-items-center rounded-md text-muted hover:text-text"
          >
            <X size={12} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Says what is missing before anything can be sent, with the quickest way out. */
function NoModel({ model, usable }: { model: string | null; usable: boolean }) {
  const models = useModels();
  const checking = useApp((s) => s.checkingOllama);
  const { ollama, services } = models;
  if (usable || !ollama || !services) return null;
  const auto = !!findModel(models, AUTO)?.usable;
  const local = model !== null && model !== AUTO && !model.includes("::");
  const link = linkStyle;
  if (local && ollama.state !== "running") {
    return (
      <p role="status" className="flex flex-wrap gap-x-3 px-2 text-sm text-muted">
        <span>{model} can't answer: Ollama isn't running on this PC.</span>
        <button type="button" className={link} disabled={checking} onClick={() => checkOllama()}>
          {checking ? "Checking…" : "Check again"}
        </button>
      </p>
    );
  }
  // Another model is one click away in the menu, so nothing has to be explained.
  if (auto || services.connected.length) return null;
  return (
    <p role="status" className="flex flex-wrap gap-x-3 px-2 text-sm text-muted">
      <span>It needs a model to think with.</span>
      <button type="button" className={link} onClick={() => set({ connecting: "kilo" })}>
        Start free
      </button>
      <button type="button" className={link} onClick={openServices}>
        Other ways
      </button>
    </p>
  );
}

/** One quiet line when a task may be too much for the chosen model. */
function Doubt({ model, text }: { model: string | null; text: string }) {
  const [records, setRecords] = useState<ModelRecord[]>([]);
  const running = useApp((s) => s.running);
  // biome-ignore lint/correctness/useExhaustiveDependencies: counted again after each run
  useEffect(() => {
    api.modelRecords().then(setRecords, () => {});
  }, [running]);
  const why = model && model !== AUTO && text.trim() ? doubt(model, text, records) : null;
  if (!why) return null;
  return (
    <p role="status" className="fade-in px-1 pt-2.5 text-muted">
      {why}
    </p>
  );
}

/** Messages sent earlier, the newest first. */
function useEarlier(task?: Task): string[] {
  const steps = useApp((s) => (task ? s.histories[task.id]?.steps : undefined));
  const tasks = useApp((s) => s.tasks);
  const all = task
    ? (steps ?? []).flatMap((s) => (s.body.kind === "user" ? [s.body.text] : [])).reverse()
    : tasks.map((t) => t.request);
  return [...new Set(all)];
}

/** Where everything is said to the agent: a new task, or the next message. */
export function PromptBox({ task, run, below }: { task?: Task; run?: Run; below?: ReactNode }) {
  // Half-written text is kept, also when another task is opened meanwhile.
  const key = task ? `reply-${task.id}` : "new";
  const draft = useApp((s) => s.drafts[key]) ?? emptyDraft;
  const models = useModels();
  const last = useApp((s) => s.settings.defaultModel ?? s.settings.model);
  const sendKey = useApp((s) => s.settings.sendKey);
  const running = useApp((s) => s.running);
  const project = useApp((s) => s.project?.name);
  const folder = useApp(hasFolder);
  const earlier = useEarlier(task);
  const [stopping, setStopping] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const back = useRef(-1);
  const box = useRef<HTMLTextAreaElement>(null);

  const text = draft.request;
  const model = task ? task.model : draftModel(draft, models, last);
  const active = isActive(run);
  if (!active && stopping) setStopping(false);
  const busy = !active && running.length >= MOST_RUNS;
  const planning = useApp((s) => s.settings.agentMode === "plan");
  const taken = useApp(projectBusy);
  const copied = !active && !busy && taken && !planning && !task?.copy;
  const usable = !!findModel(models, model)?.usable;
  const points = draft.points ?? [];
  const ready = text.trim().length > 0 && (active || (usable && !busy));

  const write = useCallback(
    (value: string, cursor = value.length) => {
      changeDraft(key, { request: value });
      requestAnimationFrame(() => {
        box.current?.setSelectionRange(cursor, cursor);
        setAt(cursor);
      });
    },
    [key],
  );
  const insert = useCallback(
    (from: number, to: number, value: string, file?: string) => {
      write(text.slice(0, from) + value + text.slice(to), from + value.length);
      if (file && !task && !draft.files.includes(file)) {
        changeDraft(key, { files: [...draft.files, file] });
      }
    },
    [write, text, task, draft.files, key],
  );
  const suggest = useSuggest({ text, at, task, run, insert });

  const send = async () => {
    if (!ready) return;
    back.current = -1;
    // The pet is glad about kind words. Nothing is sent anywhere for that.
    if (isThanks(text)) set({ petCheer: Date.now() });
    const pictures = draft.pictures ?? [];
    const whole = [text.trim(), ...points.map(pointText)].join(points.length ? "\n\n" : "");
    if (!task) {
      if (points.length) changeDraft("new", { request: whole, points: [] });
      const id = await saveDraft("new");
      if (id !== undefined) await startRun(id, null, undefined, pictures);
      return;
    }
    if (active && pictures.length) {
      notify(
        "Pictures can be sent once the agent has stopped working. They stay in the box.",
        "info",
      );
      return;
    }
    const ok = active
      ? await sayToRun(task.id, whole)
      : await startRun(task.id, whole, undefined, pictures);
    if (ok) dropDraft(key);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || suggest.onKeyDown(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Enter" && !e.shiftKey && (sendKey === "enter" || mod)) {
      e.preventDefault();
      void send();
      return;
    }
    // Arrows go through earlier messages, but never throw away new text.
    const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    const shown = earlier[back.current];
    if (!step || (text && text !== shown)) return;
    const next = back.current + step;
    if (next < -1 || next >= earlier.length) return;
    e.preventDefault();
    back.current = next;
    write(earlier[next] ?? "");
  };
  const look = () => setAt(box.current?.selectionStart ?? null);
  const picker = useRef<HTMLInputElement>(null);
  /** Keeps pictures pasted, dropped or picked, for models that can see. */
  const addPictures = async (files: File[]) => {
    const have = draft.pictures ?? [];
    const room = 5 - have.length;
    if (room <= 0 || files.length > room) notify("At most 5 pictures in one message.", "info");
    const added: string[] = [];
    for (const f of files.slice(0, Math.max(0, room))) {
      try {
        added.push(await api.savePicture(await readPicture(f)));
      } catch (e) {
        notify(toAppError(e).message, "error");
      }
    }
    if (added.length) changeDraft(key, { pictures: [...new Set([...have, ...added])] });
  };

  return (
    // Its menus open over the cat, which walks along its upper edge.
    <div className="@container relative w-full has-[[role=menu]]:z-30">
      <form
        aria-label={task ? "Message" : "New task"}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        onDragOver={(e) => {
          if ([...e.dataTransfer.items].some((i) => i.type.startsWith("image/")))
            e.preventDefault();
        }}
        onDrop={(e) => {
          const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
          if (!files.length) return;
          e.preventDefault();
          void addPictures(files);
        }}
        className="composer relative rounded-lg border border-edge/60 bg-box transition-colors focus-within:border-edge"
      >
        {suggest.list}
        {!task && draft.files.length > 0 && <Attached files={draft.files} />}
        {points.length > 0 && (
          <ul aria-label="Pointed at" className="flex flex-wrap gap-1.5 px-3 pt-3">
            {points.map((p) => (
              <li
                key={p.way}
                className="fade-in flex h-7 max-w-72 items-center rounded-md bg-track/15 text-sm"
              >
                <span
                  data-tip={pointText(p)}
                  className="flex min-w-0 items-center gap-1.5 pl-2.5 text-track"
                >
                  <MousePointer2 size={12} strokeWidth={2} className="shrink-0" />
                  <span className="truncate">
                    {p.kind.charAt(0).toUpperCase() + p.kind.slice(1)}
                    {p.text && ` "${p.text}"`}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label="Remove what was pointed at"
                  onClick={() => changeDraft(key, { points: points.filter((x) => x !== p) })}
                  className="grid h-full w-7 shrink-0 place-items-center text-muted hover:text-text"
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <PictureRow
          names={draft.pictures ?? []}
          remove={(n) =>
            changeDraft(key, { pictures: (draft.pictures ?? []).filter((p) => p !== n) })
          }
        />
        <textarea
          ref={box}
          data-composer=""
          aria-label={task ? "Message the agent" : "Describe the task"}
          rows={task ? 1 : 3}
          maxLength={50_000}
          value={text}
          placeholder={
            active
              ? "Add something while it works"
              : !folder
                ? task
                  ? "Answer, or ask something else"
                  : "Ask anything, or say what you want to make"
                : task
                  ? "Ask for a change or a next step. @ names a file, / shows commands"
                  : `Ask for a change, a fix or an explanation in ${project}. @ names a file`
          }
          onChange={(e) => {
            changeDraft(key, { request: e.target.value });
            setAt(e.target.selectionStart);
          }}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
            if (!files.length) return;
            e.preventDefault();
            void addPictures(files);
          }}
          onKeyUp={look}
          onClick={look}
          onBlur={() => setAt(null)}
          className={`field-sizing-content block max-h-[40vh] w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-md select-text placeholder:text-muted focus-visible:outline-none ${task ? "" : "min-h-[72px]"}`}
        />
        <div className="flex h-11 items-center gap-0.5 px-2">
          <AddMenu
            items={[
              {
                id: "file",
                disabled: !folder,
                label: "File from this project",
                icon: <FileText size={15} strokeWidth={1.75} className="shrink-0 text-muted" />,
                keys: "@",
                run: () => set({ palette: { attach: key } }),
              },
              {
                id: "picture",
                label: "Picture",
                detail: "You can also paste or drop it",
                icon: <ImagePlus size={15} strokeWidth={1.75} className="shrink-0 text-muted" />,
                run: () => picker.current?.click(),
              },
              {
                id: "command",
                label: "Command",
                detail: "Your own and the app's",
                icon: <SquareSlash size={15} strokeWidth={1.75} className="shrink-0 text-muted" />,
                keys: "/",
                // A command stands alone, so half-written text would be lost.
                disabled: !!text,
                run: () => {
                  focusComposer();
                  write("/");
                },
              },
              {
                id: "connectors",
                label: "Web search and connectors",
                detail: "Search, library docs, GitHub and more",
                icon: <Plug size={15} strokeWidth={1.75} className="shrink-0 text-muted" />,
                separated: true,
                run: () => set({ view: "settings", settingsPage: "connectors" }),
              },
            ]}
          />
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            multiple
            hidden
            onChange={(e) => {
              void addPictures([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          {!task && <PlacePicker />}
          {folder && <ModePicker />}
          <span className="min-w-0 flex-1" />
          {task && run && <ContextMeter task={task} run={run} />}
          <ModelPicker
            value={model}
            onPick={(name) => pickModel(task ? String(task.id) : "new", name)}
          />
          {active && !ready ? (
            <button
              type="button"
              aria-label="Stop"
              data-tip="Stop"
              data-keys="Esc"
              disabled={stopping}
              onClick={async () => {
                setStopping(true);
                if (!(await stopRun(run?.task ?? 0))) setStopping(false);
              }}
              className="ml-1.5 grid size-8 shrink-0 place-items-center rounded-md bg-text text-stage hover:opacity-85 focus-visible:outline-offset-2 disabled:opacity-40"
            >
              <Square size={11} fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send"
              data-tip={
                busy
                  ? `${MOST_RUNS} tasks are running already`
                  : usable || !text.trim()
                    ? "Send"
                    : "Choose a model first"
              }
              data-keys={sendKey === "enter" ? "Enter" : "Mod+Enter"}
              disabled={!ready}
              className="ml-1.5 grid size-8 shrink-0 place-items-center rounded-md bg-lamp text-on-lamp transition-[filter,transform] hover:brightness-105 focus-visible:outline-offset-2 active:scale-95 disabled:bg-raised disabled:text-muted"
            >
              <ArrowUp size={17} strokeWidth={2.25} />
            </button>
          )}
        </div>
      </form>
      <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 pt-1">
        {folder && <Environment />}
        <NoModel model={model} usable={usable} />
      </div>
      {copied && !!text.trim() && (
        <p role="status" className="fade-in px-1 pt-2.5 text-muted">
          Another task is working in this project, so this one gets its own copy. You decide later
          what comes into the project.
        </p>
      )}
      {!active && usable && <Doubt model={model} text={text} />}
      {below}
    </div>
  );
}
