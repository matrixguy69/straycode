import {
  ArrowUp,
  Check,
  ChevronDown,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  LoaderCircle,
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
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { type AgentMode, api, type ModelRecord, type Run, type Task, toAppError } from "../lib/api";
import { current } from "../lib/conversation";
import { doubt } from "../lib/doubt";
import { PICTURES, useDropping } from "../lib/dropping";
import { nextIdeas } from "../lib/nextIdeas";
import { baseName } from "../lib/paths";
import { isThanks } from "../lib/pets";
import { pointText } from "../lib/point";
import { shownName } from "../lib/things";
import {
  changeDraft,
  checkOllama,
  chooseWay,
  draftModel,
  focusComposer,
  notify,
  openChats,
  openFile,
  openRecent,
  openServices,
  pickModel,
  pickProject,
  startProject,
} from "../state/actions";
import { isActive, sendDraft, stopRun } from "../state/agent";
import { AUTO, findModel, useModels } from "../state/models";
import { emptyDraft, hasFolder, MOST_RUNS, projectBusy, set, useApp } from "../state/store";
import { ContextMeter } from "./ContextMeter";
import { Environment } from "./Environment";
import { FileIcon } from "./FileIcon";
import { Menu, type MenuItem } from "./Menu";
import { ModelPicker } from "./ModelPicker";
import { PictureRow, readPicture } from "./Pictures";
import { useSuggest } from "./Suggest";
import { IconButton, Keys, linkStyle } from "./ui";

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
  const called = shownName(projects, project);
  const icon = { size: 16, strokeWidth: 1.75, className: "shrink-0 text-muted" };
  const check = <Check size={16} strokeWidth={1.75} className="shrink-0" />;
  const Icon = chats ? MessageCircle : Folder;
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        aria-label={`Where: ${chats ? "no folder" : called}`}
        data-tip={at ? undefined : chats ? "It can't see or change any files" : project?.path}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.top - 8 });
        }}
        className="flex h-8 max-w-44 min-w-0 items-center gap-2 rounded-md px-2 text-muted answers hover:text-text"
      >
        <Icon size={16} strokeWidth={1.75} className="shrink-0" />
        <span className="truncate">{chats ? "No folder" : called}</span>
        <ChevronDown size={16} strokeWidth={1.75} className="shrink-0" />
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
              label: p.given || p.name,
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
        className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-muted answers hover:text-text"
      >
        <ShieldCheck size={16} strokeWidth={1.75} />
        <span className="@max-[520px]:sr-only">{modes.find((m) => m.id === mode)?.label}</span>
        <ChevronDown size={16} strokeWidth={1.75} />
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
                <Check size={16} strokeWidth={1.75} className="shrink-0" />
              ) : (
                <span className="w-4 shrink-0" />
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
        className="aria-expanded:bg-hover aria-expanded:text-text"
      >
        <Plus
          size={16}
          strokeWidth={1.75}
          className={`transition-transform ${at ? "rotate-45" : ""}`}
        />
      </IconButton>
      {at && <Menu label="Add" {...at} up width={290} close={close} items={items} />}
    </>
  );
}

function Attached({ files }: { files: string[] }) {
  return (
    <ul aria-label="Attached files" className="flex flex-wrap gap-2 px-3 pt-3">
      {files.map((path) => (
        <li key={path} className="flex h-8 max-w-60 items-center rounded-md border border-rule">
          <button
            type="button"
            data-tip={path}
            onClick={() => openFile(path)}
            className="flex h-full min-w-0 items-center gap-2 rounded-md px-2 answers"
          >
            <FileIcon name={path} size={16} />
            <span className="truncate">{baseName(path)}</span>
          </button>
          <button
            type="button"
            aria-label={`Remove ${baseName(path)}`}
            onClick={() => changeDraft("new", { files: files.filter((f) => f !== path) })}
            className="mr-1 grid size-6 shrink-0 place-items-center rounded-sm text-muted answers hover:text-text"
          >
            <X size={16} strokeWidth={1.75} />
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
        <button
          type="button"
          className={link}
          aria-busy={checking || undefined}
          disabled={checking}
          onClick={() => checkOllama()}
        >
          Check again
        </button>
        {checking && (
          <LoaderCircle
            size={16}
            strokeWidth={1.75}
            className="animate-spin self-center"
            aria-hidden="true"
          />
        )}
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
    <p role="status" className="fade-in px-1 pt-2 text-muted">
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

/** Lies over the message box while files are dragged over it. */
function DropSheet({ over }: { over: boolean | null }) {
  // On its way out it keeps its words.
  const [last, setLast] = useState(true);
  if (over !== null && over !== last) setLast(over);
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute -inset-px z-10 grid place-items-center rounded-lg border-2 border-dashed bg-box p-2 text-center font-medium transition-opacity ${last ? "border-track text-text" : "border-edge text-muted"} ${over === null ? "opacity-0 duration-80" : "duration-120"}`}
    >
      <span className="flex items-center gap-2">
        {last && <ImagePlus size={16} strokeWidth={1.75} className="shrink-0 text-track" />}
        {last ? "Drop pictures to add" : "Only pictures can be dropped here"}
      </span>
    </div>
  );
}

const DOUBLE_CLICK = 400;
/** The two signs of the one button lie on each other, and one of them shows. */
const sign = (shown: boolean) =>
  `col-start-1 row-start-1 transition-[opacity,scale] duration-120 ${shown ? "" : "scale-80 opacity-0"}`;

interface PromptBoxProps {
  task?: Task;
  run?: Run;
  below?: ReactNode;
  /** Only the text, a picture and one button. Always so without "I can code". */
  slim?: boolean;
  /** The slim box stays one row, however narrow it is. */
  line?: boolean;
  /** The words on the button of the slim box. */
  word?: string;
  /** What stands in the empty slim box. */
  placeholder?: string;
}

/** Where everything is said to the agent: a new task, or the next message. */
export function PromptBox({
  task,
  run,
  below,
  slim: wanted = false,
  line = false,
  word = "Make it",
  placeholder,
}: PromptBoxProps) {
  const coder = useApp((s) => s.settings.coder);
  const slim = wanted || !coder;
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
  const sending = useRef(false);
  // The second half of a double click on Send must not stop what it started.
  const [justSent, setJustSent] = useState(
    () => !!run && isActive(run) && Date.now() - run.started < DOUBLE_CLICK,
  );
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
  // Without "I can code" nobody chooses a model: sending asks for a way in, if there is none.
  const ready = text.trim().length > 0 && (active || ((usable || !coder) && !busy));
  const stops = active && !ready;
  useEffect(() => {
    if (!stops || !justSent) return;
    const timer = setTimeout(() => setJustSent(false), DOUBLE_CLICK);
    return () => clearTimeout(timer);
  }, [stops, justSent]);
  // The first idea for what could come next waits in the empty box; Tab takes it.
  const steps = useApp((s) => (task ? s.histories[task.id]?.steps : undefined));
  const next = useMemo(() => (steps ? nextIdeas(run, current(steps))[0] : undefined), [run, steps]);
  // In one row there is no room for it, and it stands above the box.
  const idea = line ? undefined : next;
  const tabHint = useId();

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
  const suggest = useSuggest({ text, at: slim ? null : at, task, run, insert });

  const send = async () => {
    // Pressed twice, it is still sent once.
    if (!ready || sending.current) return;
    sending.current = true;
    setJustSent(true);
    try {
      await deliver();
    } finally {
      sending.current = false;
    }
  };
  const deliver = async () => {
    back.current = -1;
    // The pet is glad about kind words. Nothing is sent anywhere for that.
    if (isThanks(text)) set({ petCheer: Date.now() });
    await sendDraft(key);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || suggest.onKeyDown(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Tab" && idea && !text && !e.shiftKey && !e.altKey && !mod) {
      e.preventDefault();
      write(idea);
      return;
    }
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
  const stop = async () => {
    setStopping(true);
    if (!(await stopRun(run?.task ?? 0))) setStopping(false);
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
  const onStop = (e: MouseEvent) => {
    if (!stops) return;
    // While this runs the button may turn into Send, which must not send.
    e.preventDefault();
    void stop();
  };
  const dropping = useDropping((files) => void addPictures(files));

  const chooser = (
    <input
      ref={picker}
      type="file"
      accept={PICTURES.join()}
      multiple
      hidden
      onChange={(e) => {
        void addPictures([...(e.target.files ?? [])]);
        e.target.value = "";
      }}
    />
  );
  const area = (
    <div
      className={
        slim
          ? `relative min-w-0 flex-1 ${line ? "" : "@max-[440px]:order-first @max-[440px]:basis-full"}`
          : "relative"
      }
    >
      <textarea
        ref={box}
        data-composer=""
        aria-describedby={idea && !text ? tabHint : undefined}
        aria-label={
          slim
            ? task
              ? "What should change?"
              : "What do you want to make?"
            : task
              ? "Message the agent"
              : "Describe the task"
        }
        rows={slim || task ? 1 : 3}
        maxLength={50_000}
        value={text}
        placeholder={
          active
            ? line
              ? "Add something"
              : "Add something while it works"
            : idea
              ? idea
              : slim
                ? (placeholder ?? (task ? "Say what should change" : "Say what you want to make"))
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
        className={`peer field-sizing-content block w-full resize-none bg-transparent text-md select-text placeholder:text-muted focus-visible:outline-none ${idea && !text ? "pr-16" : line ? "pr-1" : slim ? "pr-2" : "pr-4"} ${
          slim
            ? // Four lines, then it scrolls.
              `max-h-24 py-1.5 ${line ? "pl-1" : "pl-2 @max-[440px]:pt-3 @max-[440px]:pl-4"}`
            : `max-h-[40vh] pt-3 pb-2 pl-4 ${task ? "" : "min-h-[72px]"}`
        }`}
      />
      {idea && !text && (
        <>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute ${slim ? "top-1.5 @max-[440px]:top-3" : "top-3"} right-4 opacity-0 transition-opacity duration-120 peer-focus:opacity-100`}
          >
            <Keys keys="Tab" />
          </span>
          <span id={tabHint} className="sr-only">
            Tab puts this idea in the box: {idea}
          </span>
        </>
      )}
    </div>
  );

  return (
    // Its menus open over the cat, which walks along its upper edge.
    <div className="@container relative w-full has-[[role=menu]]:z-30">
      <form
        aria-label={task ? "Message" : "New task"}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        {...dropping.props}
        className="composer relative rounded-lg border border-rule bg-box transition-colors duration-120 focus-within:border-edge"
      >
        <DropSheet over={dropping.over} />
        {suggest.list}
        {!task && draft.files.length > 0 && <Attached files={draft.files} />}
        {points.length > 0 && (
          <ul aria-label="Pointed at" className="flex flex-wrap gap-2 px-3 pt-3">
            {points.map((p) => (
              <li
                key={p.way}
                className="fade-in flex h-8 max-w-72 items-center rounded-md bg-track/15 text-sm"
              >
                <span
                  data-tip={pointText(p)}
                  className="flex min-w-0 items-center gap-2 px-2 text-track"
                >
                  <MousePointer2 size={16} strokeWidth={1.75} className="shrink-0" />
                  <span className="truncate">
                    {p.kind.charAt(0).toUpperCase() + p.kind.slice(1)}
                    {p.text && ` "${p.text}"`}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label="Remove what was pointed at"
                  onClick={() => changeDraft(key, { points: points.filter((x) => x !== p) })}
                  className="mr-1 grid size-6 shrink-0 place-items-center rounded-sm text-muted answers hover:text-text"
                >
                  <X size={16} strokeWidth={1.75} />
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
        {slim ? (
          <div className={`flex items-end gap-1 p-2 ${line ? "" : "flex-wrap @max-[440px]:p-0"}`}>
            <IconButton
              label="Add a picture"
              className={line ? "" : "@max-[440px]:mb-2 @max-[440px]:ml-2"}
              onClick={() => picker.current?.click()}
            >
              <Plus size={16} strokeWidth={1.75} />
            </IconButton>
            {chooser}
            {area}
            {!line && <span className="hidden flex-1 @max-[440px]:block" />}
            <button
              type={stops ? "button" : "submit"}
              data-tip={
                busy && text.trim() ? `The cat is busy with ${MOST_RUNS} things already` : undefined
              }
              data-keys={stops ? "Esc" : undefined}
              aria-busy={stopping || undefined}
              disabled={stops ? stopping || justSent : !ready}
              onClick={onStop}
              className={`grid h-8 shrink-0 place-items-center rounded-md px-3 font-medium whitespace-nowrap focus-visible:outline-offset-2 ${line ? "" : "@max-[440px]:mr-2 @max-[440px]:mb-2"} ${
                ready
                  ? "lamp"
                  : stops
                    ? `bg-fill text-text hover:bg-fill-hover active:scale-[0.97] ${stopping ? "opacity-40" : ""}`
                    : "bg-fill text-muted"
              }`}
            >
              {/* Both lie on each other, so the width stays. */}
              <span aria-hidden={stops} className={sign(!stops)}>
                {active ? "Say it" : word}
              </span>
              <span aria-hidden={!stops} className={`flex items-center gap-2 ${sign(stops)}`}>
                <Square size={16} strokeWidth={1.75} fill="currentColor" /> Stop
              </span>
            </button>
          </div>
        ) : (
          <>
            {area}
            <div className="flex h-12 items-center gap-0.5 px-2">
              <AddMenu
                items={[
                  {
                    id: "file",
                    disabled: !folder,
                    label: "File from this project",
                    icon: <FileText size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
                    keys: "@",
                    run: () => set({ palette: { attach: key } }),
                  },
                  {
                    id: "picture",
                    label: "Picture",
                    detail: "You can also paste or drop it",
                    icon: (
                      <ImagePlus size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
                    ),
                    run: () => picker.current?.click(),
                  },
                  {
                    id: "command",
                    label: "Command",
                    detail: "Your own and the app's",
                    icon: (
                      <SquareSlash size={16} strokeWidth={1.75} className="shrink-0 text-muted" />
                    ),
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
                    icon: <Plug size={16} strokeWidth={1.75} className="shrink-0 text-muted" />,
                    separated: true,
                    run: () => set({ view: "settings", settingsPage: "connectors" }),
                  },
                ]}
              />
              {chooser}
              {!task && <PlacePicker />}
              {folder && <ModePicker />}
              <span className="min-w-0 flex-1" />
              {task && run && <ContextMeter task={task} run={run} />}
              <ModelPicker
                value={model}
                onPick={(name) => pickModel(task ? String(task.id) : "new", name)}
              />
              <button
                type={stops ? "button" : "submit"}
                aria-label={stops ? "Stop" : "Send"}
                data-tip={
                  stops
                    ? "Stop"
                    : busy
                      ? `${MOST_RUNS} tasks are running already`
                      : usable || !text.trim()
                        ? "Send"
                        : "Choose a model first"
                }
                data-keys={stops ? "Esc" : sendKey === "enter" ? "Enter" : "Mod+Enter"}
                aria-busy={stopping || undefined}
                disabled={stops ? stopping || justSent : !ready}
                onClick={onStop}
                className={`ml-1.5 grid size-8 shrink-0 place-items-center rounded-md focus-visible:outline-offset-2 ${
                  ready
                    ? "lamp"
                    : stops
                      ? `bg-fill text-text hover:bg-fill-hover active:scale-95 ${stopping ? "opacity-40" : ""}`
                      : "bg-fill text-muted"
                }`}
              >
                <ArrowUp size={20} strokeWidth={1.75} className={sign(!stops)} />
                <Square size={16} strokeWidth={1.75} fill="currentColor" className={sign(stops)} />
              </button>
            </div>
          </>
        )}
      </form>
      {!slim && (
        <>
          <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 pt-1">
            {folder && <Environment />}
            <NoModel model={model} usable={usable} />
          </div>
          {copied && !!text.trim() && (
            <p role="status" className="fade-in px-1 pt-2 text-muted">
              Another task is working in this project, so this one gets its own copy. You decide
              later what comes into the project.
            </p>
          )}
          {!active && usable && <Doubt model={model} text={text} />}
        </>
      )}
      {below}
    </div>
  );
}
