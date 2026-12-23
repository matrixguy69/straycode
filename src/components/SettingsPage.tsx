import {
  ArrowLeft,
  BookOpen,
  ChartColumn,
  Cloud,
  Cpu,
  Database,
  Info,
  Keyboard,
  Lightbulb,
  type LucideIcon,
  Palette,
  Plug,
  Settings as SettingsIcon,
  ShieldCheck,
  Type,
} from "lucide-react";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  api,
  type LoadedModel,
  type Memory,
  type Moment,
  type ProjectInstructions,
  type Prompt,
  type Space,
  toAppError,
} from "../lib/api";
import { count, fileSize } from "../lib/time";
import { fromVsCode } from "../lib/vscodeTheme";
import {
  ask,
  changeSettings,
  checkOllama,
  getOllama,
  notify,
  resetSettings,
} from "../state/actions";
import { commands } from "../state/commands";
import {
  AUTO,
  choices,
  modelFacts,
  modelName,
  placeOf,
  sortModels,
  useModels,
} from "../state/models";
import { CONTEXTS, FONT_SIZES, type Settings, ZOOMS } from "../state/settings";
import { get, hasFolder, set, useApp } from "../state/store";
import { ConnectorsPage } from "./ConnectorsPage";
import { Licences } from "./Licences";
import { Mark } from "./Mark";
import { ServicesPage } from "./ServicesPage";
import { SkillsPage } from "./SkillsPage";
import {
  field,
  Group,
  matchesQuery,
  Query,
  Row,
  SearchField,
  Select,
  selectStyle,
  Toggle,
  useWords,
} from "./settingsUi";
import { Usage } from "./UsagePage";
import { Button, Checkbox, Keys } from "./ui";

const fail = (e: unknown) => notify(toAppError(e).message, "error");

/** Text that is saved when it has been left alone for a moment. */
function Writing({
  id,
  value,
  save,
  placeholder,
  rows = 4,
  mono,
  max = 4000,
}: {
  id: string;
  value: string;
  save: (text: string) => unknown;
  placeholder: string;
  rows?: number;
  mono?: boolean;
  max?: number;
}) {
  const [text, setText] = useState(value);
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => save(text), 400);
    return () => clearTimeout(timer);
  }, [text, value, save]);
  return (
    <textarea
      id={id}
      rows={rows}
      value={text}
      maxLength={max}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && save(text)}
      className={`${field} field-sizing-content max-h-72 py-2 resize-none ${mono ? "font-mono text-sm" : ""}`}
    />
  );
}

// ---------- General ----------

function General() {
  const say = useWords();
  return (
    <>
      <Group title="You">
        <Toggle
          name="coder"
          label="I can code"
          hint="Shows files, the terminal, Git, models and numbers. Nothing is lost by switching."
          keywords="coder programmer developer expert advanced sidebar street"
        />
      </Group>
      <Group title="Starting and writing">
        <Select
          name="startup"
          label="When the app opens"
          options={[
            ["start", say("Show the start screen", "Show the street")],
            ["last", say("Open the last project", "Open what I had open last")],
          ]}
        />
        <Select
          name="sendKey"
          label="Send a message with"
          hint="The other one starts a new line."
          options={[
            ["enter", "Enter"],
            ["mod", "Ctrl + Enter"],
          ]}
        />
      </Group>
      <Group title={say("While the agent works", "While the cat works")}>
        <Toggle
          name="alertWaiting"
          label="Tell me when it needs my OK"
          hint="The app's button in the taskbar lights up. It never comes to the front by itself."
          keywords="notification alert"
        />
        <Toggle
          name="alertDone"
          label="Tell me when it is finished"
          hint="Also when it stopped because of a problem."
          keywords="notification alert"
        />
        <Toggle name="sound" label="Play a short sound too" keywords="notification audio" />
        <Toggle
          name="keepAwake"
          label="Keep the PC awake"
          hint={say(
            "Windows does not go to sleep during a run. The screen can still turn off.",
            "Windows does not go to sleep while the cat works. The screen can still turn off.",
          )}
          keywords="sleep power"
        />
      </Group>
    </>
  );
}

// ---------- Appearance ----------

const themes: { id: Settings["theme"]; label: string; preview: string[] }[] = [
  { id: "system", label: "Match Windows", preview: ["dark", "light"] },
  { id: "dark", label: "Dark", preview: ["dark"] },
  { id: "light", label: "Light", preview: ["light"] },
  { id: "grey", label: "Grey", preview: ["grey"] },
  { id: "midnight", label: "Midnight", preview: ["midnight"] },
  { id: "ember", label: "Ember", preview: ["ember"] },
  { id: "forest", label: "Forest", preview: ["forest"] },
  { id: "plum", label: "Plum", preview: ["plum"] },
  { id: "contrast", label: "High contrast", preview: ["contrast"] },
  { id: "paper", label: "Paper", preview: ["paper"] },
  { id: "mint", label: "Mint", preview: ["mint"] },
  { id: "sky", label: "Sky", preview: ["sky"] },
];

/** A tiny drawing of the app in the theme's real colours. */
const Preview = ({ theme }: { theme: string }) => (
  <span data-theme={theme} className="flex h-full flex-1 bg-wing">
    <span className="grid w-1/3 content-start gap-2 p-2">
      {[0, 1, 2].map((n) => (
        <span key={n} className="h-1 rounded-full bg-edge" />
      ))}
    </span>
    <span className="flex flex-1 flex-col gap-2 bg-stage p-2">
      <span className="h-3 w-2/3 self-end rounded-sm bg-raised" />
      <span className="h-1 w-4/5 rounded-full bg-text" />
      <span className="h-1 w-1/3 rounded-full bg-track" />
      <span className="h-1 w-3/5 rounded-full bg-muted" />
      <span className="mt-auto h-4 rounded-sm bg-raised" />
    </span>
  </span>
);

/** Takes the colours of a VS Code theme over. */
function ImportTheme() {
  const own = useApp((s) => s.settings.myTheme);
  const theme = useApp((s) => s.settings.theme);
  const pick = useRef<HTMLInputElement>(null);
  const take = async (file: File) => {
    try {
      const myTheme = fromVsCode(await file.text(), file.name);
      changeSettings({ myTheme, theme: "mine" });
      notify(`Now using ${myTheme.name}`);
    } catch (e) {
      notify(e instanceof Error ? e.message : "This file can't be read.", "error");
    }
  };
  return (
    <Row
      label="Theme from VS Code"
      hint="Choose a theme's .json file. In VS Code, the command Developer: Generate Color Theme From Current Settings makes one: save it first. Only its colours are used, and made easier to read where needed."
      keywords="import vscode color theme json own custom"
    >
      <input
        ref={pick}
        type="file"
        accept=".json,.jsonc"
        aria-label="Theme file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void take(file);
          e.target.value = "";
        }}
      />
      <span className="flex gap-2">
        {own && (
          <Button
            kind="quiet"
            onClick={() =>
              changeSettings({ myTheme: null, theme: theme === "mine" ? "dark" : theme })
            }
          >
            Remove
          </Button>
        )}
        <Button onClick={() => pick.current?.click()}>
          {own ? "Choose another" : "Choose file"}
        </Button>
      </span>
    </Row>
  );
}

function Appearance() {
  const theme = useApp((s) => s.settings.theme);
  const own = useApp((s) => s.settings.myTheme);
  const coder = useApp((s) => s.settings.coder);
  const say = useWords();
  return (
    <>
      <Group title="Look">
        <Row
          label="Theme"
          keywords="dark light colour color mode midnight ember forest plum contrast paper mint sky"
          stacked
        >
          <div
            role="radiogroup"
            aria-label="Theme"
            className="grid max-w-[620px] grid-cols-4 gap-3 @max-lg:grid-cols-3"
          >
            {[
              ...themes,
              ...(own ? [{ id: "mine" as const, label: own.name, preview: ["mine"] }] : []),
            ].map((t) => (
              <label key={t.id} className="group">
                <input
                  type="radio"
                  name="theme"
                  className="peer sr-only"
                  checked={theme === t.id}
                  onChange={() => changeSettings({ theme: t.id })}
                />
                <span className="flex h-20 overflow-hidden rounded-lg border border-rule outline-2 outline-transparent group-hover:border-edge peer-checked:outline-text peer-focus-visible:outline-offset-2 peer-focus-visible:outline-text">
                  {t.preview.map((p) => (
                    <Preview key={p} theme={p} />
                  ))}
                </span>
                <span className="mt-2 block text-muted peer-checked:text-text">{t.label}</span>
              </label>
            ))}
          </div>
        </Row>
        {coder && <ImportTheme />}
        <Accent />
        <Select
          name="pet"
          label="Pet"
          hint={say(
            "It lives on the message box and shows how things stand: it types while the agent works, waits for you and pounces on bugs. Say thanks, or click it.",
            "It shows how things stand: it works, waits for you and is glad when something is done. Say thanks, or click it.",
          )}
          keywords="pet companion cat bunny slime robot fun mascot pixel"
          options={[
            ["cat", "The Straycode cat"],
            ["bunny", "Bunny"],
            ["slime", "Slime"],
            ["robot", "Robot"],
            ["none", "No pet"],
          ]}
        />
        <Toggle
          name="petTalks"
          label="Let the pet talk"
          hint="Off: it only shows how things stand."
          keywords="speech bubble quiet"
        />
        {/* The street is what lives here without "I can code". */}
        {coder && (
          <Select
            name="scene"
            label="Living background"
            hint="Something calm that moves behind everything, quieter while you read. It rests when you use another program."
            keywords="scene animated street city stars aurora rain embers fireflies wallpaper"
            options={[
              ["street", "Street at night"],
              ["stars", "Stars"],
              ["aurora", "Aurora"],
              ["rain", "Rain"],
              ["embers", "Embers"],
              ["fireflies", "Fireflies"],
              ["none", "None"],
            ]}
          />
        )}
        <Select
          name="zoom"
          label="Size of everything"
          hint="Also with Ctrl and plus, minus or 0."
          keywords="zoom scale interface"
          options={ZOOMS.map((z) => [z, `${z} %`])}
        />
        <Select
          name="motion"
          label="Movement"
          keywords="animation reduce motion"
          options={[
            ["system", "Match Windows"],
            ["less", "As little as possible"],
          ]}
        />
      </Group>
      <Group title="Conversation">
        <Select
          name="chatSize"
          label="Text size"
          options={[13, 14, 15, 16, 18].map((n) => [n, `${n} px`])}
          keywords="font chat"
        />
        <Select
          name="chatWidth"
          label="Width"
          options={[
            ["normal", "Normal"],
            ["wide", "Wide"],
          ]}
        />
        {coder && (
          <>
            <Select
              name="finished"
              label="Steps of finished work"
              hint="One line that opens with a click, or every step."
              keywords="fold steps worked"
              options={[
                ["fold", "Folded into one line"],
                ["open", "All of them"],
              ]}
            />
            <Select
              name="thinking"
              label="The model's thoughts"
              hint="Only some models show what they think."
              keywords="thinking reasoning"
              options={[
                ["fold", "Folded"],
                ["open", "Open"],
                ["hide", "Hidden"],
              ]}
            />
            <Select
              name="diffs"
              label="Changes to files"
              hint="Folded ones open with a click. Changes that need your OK are always shown."
              keywords="diff"
              options={[
                ["small", "Open small ones"],
                ["all", "Open all"],
                ["none", "Fold all"],
              ]}
            />
            <Select
              name="review"
              label="Review screen"
              hint="Narrow windows always show one below the other."
              keywords="diff changes side by side"
              options={[
                ["split", "Side by side"],
                ["unified", "One below the other"],
              ]}
            />
            <Toggle
              name="runFacts"
              label="Show how long it took"
              hint="Below each finished run. Point at it for tokens and speed."
              keywords="stats usage"
            />
          </>
        )}
      </Group>
      {coder && (
        <Group title="First screen and sidebar">
          <Toggle
            name="starters"
            label="Ideas"
            hint="The buttons under the message box on the first screen."
            keywords="suggestions starters home"
          />
          <Select
            name="taskRows"
            label="Chats in the sidebar"
            keywords="compact dense list"
            options={[
              ["two", "Name, state and changes"],
              ["one", "Only the name"],
            ]}
          />
        </Group>
      )}
    </>
  );
}

const ACCENTS: [Settings["accent"], string][] = [
  ["theme", "The theme's own"],
  ["blue", "Blue"],
  ["green", "Green"],
  ["orange", "Orange"],
  ["pink", "Pink"],
  ["purple", "Purple"],
  ["red", "Red"],
];

/** The one colour that switches, bars and marks have. */
function Accent() {
  const accent = useApp((s) => s.settings.accent);
  return (
    <Row
      label="Colour"
      hint="For switches, charts and what is going on now."
      keywords="accent color blue green orange pink purple red"
    >
      <div role="radiogroup" aria-label="Colour" className="flex gap-2">
        {ACCENTS.map(([id, name]) => (
          <label key={id} data-tip={name}>
            <input
              type="radio"
              name="accent"
              aria-label={name}
              className="peer sr-only"
              checked={accent === id}
              onChange={() => changeSettings({ accent: id })}
            />
            <span
              data-accent={id}
              data-theme={id === "theme" ? document.documentElement.dataset.theme : undefined}
              className="grid size-6 place-items-center rounded-full bg-track text-xs font-semibold text-stage outline-2 outline-offset-2 outline-transparent transition-transform hover:scale-110 active:scale-95 peer-checked:outline-text peer-focus-visible:outline-text"
            >
              {id === "theme" && "A"}
            </span>
          </label>
        ))}
      </div>
    </Row>
  );
}

// ---------- Editor ----------

function Editor() {
  const { fontSize, wrap, tabSize } = useApp((s) => s.settings);
  return (
    <>
      <Group title="Text">
        <Select name="fontSize" label="Text size" options={FONT_SIZES.map((n) => [n, `${n} px`])} />
        <Select
          name="codeFont"
          label="Font for code"
          hint="Also in conversations. Cascadia comes with Windows 11."
          keywords="typeface monospace jetbrains cascadia consolas"
          options={[
            ["jetbrains", "JetBrains Mono"],
            ["cascadia", "Cascadia Code"],
            ["consolas", "Consolas"],
          ]}
        />
        <Select
          name="tabSize"
          label="Indent with"
          keywords="tab size spaces"
          options={[2, 4, 8].map((n) => [n, `${n} spaces`])}
        />
        <Toggle
          name="wrap"
          label="Wrap long lines"
          hint="Shows long lines in full instead of scrolling sideways. Alt + Z switches it too."
        />
        <Row label="Preview" stacked>
          <pre
            aria-hidden="true"
            className={`rounded-md border border-rule bg-wing p-3 font-mono ${wrap ? "whitespace-pre-wrap" : "overflow-hidden"}`}
            style={{ fontSize, lineHeight: 1.6 }}
          >
            {`function total(bill, tip) {\n${" ".repeat(tabSize)}return bill + bill * (tip / 100); // a long line shows how wrapping behaves\n}`}
          </pre>
        </Row>
      </Group>
      <Group title="Help while typing">
        <Toggle name="lineNumbers" label="Line numbers" />
        <Toggle name="highlightLine" label="Mark the current line" />
        <Toggle name="closeBrackets" label="Close brackets and quotes" />
      </Group>
      <Group title="Saving">
        <Select
          name="autoSave"
          label="Save files"
          hint="A file that another program changed is never overwritten without asking."
          keywords="autosave automatic"
          options={[
            ["off", "Only when I save"],
            ["delay", "A second after typing"],
            ["leave", "When I leave the window"],
          ]}
        />
      </Group>
    </>
  );
}

// ---------- Agent ----------

function ProjectWishes({ project, name }: { project: number; name: string }) {
  const id = useId();
  const [now, setNow] = useState<ProjectInstructions | null>(null);
  useEffect(() => {
    api.instructions(project).then(setNow, fail);
  }, [project]);
  const save = useCallback(
    (text: string, use_file: boolean) =>
      api
        .saveInstructions(project, text, use_file)
        .then(() => setNow((n) => n && { ...n, text, use_file }), fail),
    [project],
  );
  const useFile = now?.use_file ?? false;
  const saveText = useCallback((text: string) => save(text, useFile), [save, useFile]);
  if (!now) return null;
  return (
    <>
      <Row
        stacked
        htmlFor={id}
        label={`Instructions for ${name}`}
        hint="For example which tools it uses, or what must not change."
        keywords="project rules prompt"
      >
        <Writing
          id={id}
          value={now.text}
          save={saveText}
          placeholder="Use plain JavaScript. Don't add packages."
        />
      </Row>
      {now.file && (
        <Row
          htmlFor={`${id}-f`}
          label={`Follow ${now.file}`}
          hint="Switch this on only if you trust where the project comes from. The file then counts like your own words."
          keywords="agents claude instructions file"
        >
          <Checkbox
            id={`${id}-f`}
            checked={useFile}
            onChange={(e) => save(now.text, e.target.checked)}
          />
        </Row>
      )}
    </>
  );
}

/** A command that has to pass before the agent may say it is finished. */
const MOMENTS: { when: Moment; label: string; hint: string; example: string }[] = [
  {
    when: "start",
    label: "When a new task starts",
    hint: "For example to get the newest version or install what is missing. The agent sees what came out.",
    example: "git pull",
  },
  {
    when: "change",
    label: "After every change",
    hint: "For example a formatter. Undo takes back what it did to the changed files too.",
    example: "npm run format",
  },
  {
    when: "check",
    label: "Before it is finished",
    hint: "For example your tests. It has to pass: if it fails, the agent goes on, up to three times.",
    example: "npm test",
  },
  {
    when: "done",
    label: "When it is done",
    hint: "For example a build or a sound. Only after it changed files, and nobody waits for it to pass.",
    example: "npm run build",
  },
];

function OwnCommand({ project, moment }: { project: number; moment: (typeof MOMENTS)[number] }) {
  const { when } = moment;
  const id = useId();
  const [saved, setSaved] = useState<{ command: string; idea: string | null } | null>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    api.ownCommands(project).then((now) => {
      setSaved({ command: now[when], idea: when === "check" ? now.idea : null });
      setText(now[when]);
    }, fail);
  }, [project, when]);
  if (!saved) return null;
  const save = async (command: string) => {
    try {
      await api.saveOwnCommand(project, when, command);
      setSaved({ ...saved, command: command.trim() });
      window.dispatchEvent(new Event("allowed-commands"));
      setText(command.trim());
    } catch (e) {
      fail(e);
    }
  };
  const changed = text.trim() !== saved.command;
  return (
    <Row
      stacked
      htmlFor={id}
      label={moment.label}
      hint={moment.hint}
      keywords="hook own command run by itself check test lint format verify start done after"
    >
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save(text);
        }}
      >
        <input
          id={id}
          value={text}
          maxLength={500}
          spellCheck={false}
          placeholder={saved.idea ?? moment.example}
          onChange={(e) => setText(e.target.value)}
          className={`${field} h-8 min-w-0 flex-1 font-mono text-sm`}
        />
        {saved.idea && !text && (
          <Button kind="quiet" onClick={() => setText(saved.idea ?? "")}>
            Use {saved.idea}
          </Button>
        )}
        <Button type="submit" disabled={!changed}>
          Save
        </Button>
      </form>
    </Row>
  );
}

/** Notes that go with every later task in a project. The user can see, change and delete each. */
function ProjectMemory({ project, name }: { project: number; name: string }) {
  const id = useId();
  const [all, setAll] = useState<Memory[] | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  useEffect(() => {
    api.memories(project).then(setAll, fail);
  }, [project]);
  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    try {
      const saved = await api.addMemory(project, text);
      setAll((a) => (a?.some((m) => m.id === saved.id) ? a : [...(a ?? []), saved]));
      setDraft("");
    } catch (e) {
      fail(e);
    }
  };
  const change = async () => {
    if (!editing) return;
    const text = editing.text.trim();
    try {
      await api.setMemory(project, editing.id, text);
      setAll(
        (a) => a?.map((m) => (m.id === editing.id ? { ...m, text, author: "user" } : m)) ?? null,
      );
      setEditing(null);
    } catch (e) {
      fail(e);
    }
  };
  const remove = (note: number) =>
    api
      .removeMemory(project, note)
      .then(() => setAll((a) => a?.filter((m) => m.id !== note) ?? null), fail);
  if (!all) return null;
  return (
    <Row
      stacked
      htmlFor={id}
      label={`Memory for ${name}`}
      hint={
        all.length
          ? "Sent with every task in this project. The agent asks before it keeps a note, unless it may edit by itself."
          : "Nothing yet. The agent can keep notes here, such as how to run the tests, and asks you first."
      }
      keywords="memory notes remember"
    >
      {all.length > 0 && (
        <ul aria-label={`Memory for ${name}`} className="mb-2 rounded-md border border-rule">
          {all.map((m) => (
            <li
              key={m.id}
              className="flex min-h-10 items-center gap-3 border-b border-rule py-1 pr-1 pl-3 last:border-0"
            >
              {editing?.id === m.id ? (
                <form
                  className="flex min-w-0 flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void change();
                  }}
                >
                  <input
                    // biome-ignore lint/a11y/noAutofocus: it appears because the user asked for it
                    autoFocus
                    aria-label="Note"
                    value={editing.text}
                    maxLength={400}
                    onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                    className={`${field} h-8`}
                  />
                  <Button kind="quiet" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                  <Button type="submit">Save</Button>
                </form>
              ) : (
                <>
                  <span className="min-w-0 flex-1 text-pretty break-words select-text">
                    {m.text}
                  </span>
                  <span className="shrink-0 text-sm text-muted">
                    {m.author === "agent" ? "Kept by the agent" : "Yours"}
                  </span>
                  <Button kind="quiet" onClick={() => setEditing({ id: m.id, text: m.text })}>
                    Edit
                  </Button>
                  <Button kind="quiet" onClick={() => remove(m.id)}>
                    Delete
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input
          id={id}
          value={draft}
          maxLength={400}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a note, such as: The tests run with npm test"
          className={`${field} h-8`}
        />
        <Button type="submit" disabled={!draft.trim()}>
          Add
        </Button>
      </form>
    </Row>
  );
}

const scopes: Record<Prompt["scope"], string> = {
  project: "This project",
  everywhere: "Every project",
  file: "From .claude/commands",
};

/** Saved messages that /name puts into the message box. */
function OwnCommands({ project, name }: { project: number; name: string }) {
  const id = useId();
  const [all, setAll] = useState<Prompt[] | null>(null);
  const empty = { prompt: null as number | null, name: "", text: "", everywhere: false };
  const [form, setForm] = useState<typeof empty | null>(null);
  const load = useCallback(() => api.prompts(project).then(setAll, fail), [project]);
  useEffect(() => {
    void load();
  }, [load]);
  const save = async () => {
    if (!form) return;
    try {
      await api.savePrompt(project, form.prompt, form.everywhere, form.name, form.text);
      setForm(null);
      await load();
    } catch (e) {
      fail(e);
    }
  };
  const remove = (prompt: number) => api.removePrompt(prompt).then(load, fail);
  if (!all) return null;
  return (
    <Row
      stacked
      label="Your commands"
      hint="Type / and the name in the message box, and the saved text fills it, ready to read and send."
      keywords="commands slash prompts saved shortcuts"
    >
      {all.length > 0 && (
        <ul aria-label="Your commands" className="mb-2 rounded-md border border-rule">
          {all.map((p) => (
            <li
              key={`${p.scope}-${p.id ?? p.name}`}
              className="flex min-h-10 items-center gap-3 border-b border-rule py-1 pr-1 pl-3 last:border-0"
            >
              <span className="shrink-0 font-medium">/{p.name}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-muted" data-tip={p.detail}>
                {p.detail}
              </span>
              <span className="shrink-0 text-sm text-muted">
                {p.scope === "project" ? name : scopes[p.scope]}
              </span>
              {p.id !== null && (
                <>
                  <Button
                    kind="quiet"
                    onClick={() =>
                      setForm({
                        prompt: p.id,
                        name: p.name,
                        text: p.text,
                        everywhere: p.scope === "everywhere",
                      })
                    }
                  >
                    Edit
                  </Button>
                  <Button kind="quiet" onClick={() => p.id !== null && remove(p.id)}>
                    Delete
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {form ? (
        <form
          aria-label={form.prompt === null ? "New command" : "Change command"}
          className="flex flex-col gap-2 rounded-md border border-rule p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex items-center gap-2">
            <span className="text-muted">/</span>
            <input
              // biome-ignore lint/a11y/noAutofocus: it appears because the user asked for it
              autoFocus
              aria-label="Name"
              value={form.name}
              maxLength={30}
              placeholder="fix-tests"
              onChange={(e) =>
                setForm({ ...form, name: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })
              }
              className={`${field} h-8`}
            />
          </div>
          <textarea
            aria-label="Text"
            value={form.text}
            maxLength={8000}
            rows={4}
            placeholder="Run the tests. If one fails, find out why and fix it."
            onChange={(e) => setForm({ ...form, text: e.target.value })}
            className={`${field} resize-y py-2`}
          />
          <label htmlFor={`${id}-all`} className="flex items-center gap-2">
            <Checkbox
              id={`${id}-all`}
              checked={form.everywhere}
              onChange={(e) => setForm({ ...form, everywhere: e.target.checked })}
            />
            For every project, not only {name}
          </label>
          <div className="flex justify-end gap-2">
            <Button kind="quiet" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!form.name || !form.text.trim()}>
              Save
            </Button>
          </div>
        </form>
      ) : (
        <Button onClick={() => setForm(empty)}>New command</Button>
      )}
    </Row>
  );
}

function AllowedCommands({ project, name }: { project: number; name: string }) {
  const [all, setAll] = useState<string[] | null>(null);
  useEffect(() => {
    const load = () => void api.allowedCommands(project).then(setAll, fail);
    load();
    // Saving a check above allows its command, so this list changes with it.
    window.addEventListener("allowed-commands", load);
    return () => window.removeEventListener("allowed-commands", load);
  }, [project]);
  const forget = (command: string) =>
    api
      .forgetCommand(project, command)
      .then(() => setAll((a) => a?.filter((c) => c !== command) ?? null), fail);
  return (
    <Row
      stacked
      label={`Commands you always allow in ${name}`}
      hint={all?.length ? undefined : "None. The agent asks before every command."}
      keywords="allowed commands permission"
    >
      {!!all?.length && (
        <ul className="rounded-md border border-rule">
          {all.map((c) => (
            <li
              key={c}
              className="flex h-10 items-center gap-4 border-b border-rule pr-1 pl-3 last:border-0"
            >
              <code className="min-w-0 flex-1 truncate font-mono text-sm" data-tip={c}>
                {c}
              </code>
              <Button kind="quiet" onClick={() => forget(c)}>
                Ask again
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Row>
  );
}

const saveClosed = (text: string) =>
  changeSettings({
    closed: text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 100),
  });
const saveWishes = (instructions: string) => changeSettings({ instructions });

function Agent() {
  const id = useId();
  // Chats without a folder have no rules, notes or commands of a project.
  const project = useApp((s) => (hasFolder(s) ? s.project : null));
  const instructions = useApp((s) => s.settings.instructions);
  const closed = useApp((s) => s.settings.closed);
  return (
    <>
      <Group title="Instructions">
        <Row
          stacked
          htmlFor={id}
          label="For every project"
          hint="Sent with every task, so keep it short."
          keywords="custom instructions prompt system"
        >
          <Writing
            id={id}
            value={instructions}
            save={saveWishes}
            placeholder="Explain things simply. Answer in my language."
          />
        </Row>
        {project && <ProjectWishes key={project.id} project={project.id} name={project.name} />}
      </Group>
      {project && (
        <Group title="Memory and commands">
          <ProjectMemory key={project.id} project={project.id} name={project.name} />
          <OwnCommands key={`c${project.id}`} project={project.id} name={project.name} />
        </Group>
      )}
      {project && (
        <Group title={`Your commands that run by themselves in ${project.name}`}>
          {MOMENTS.map((m) => (
            <OwnCommand key={`${m.when}${project.id}`} project={project.id} moment={m} />
          ))}
        </Group>
      )}
      <Group title="What it may do">
        <Select
          name="agentMode"
          label="Changing files"
          hint="Files that hold passwords, and files that can start programs by themselves, always ask. Auto needs protected commands, below."
          keywords="permission edits"
          options={[
            ["edits", "Edit automatically"],
            ["auto", "Auto: also run commands"],
            ["ask", "Ask before edits"],
            ["plan", "Plan first, change nothing"],
          ]}
        />
        <Select
          name="commands"
          label="Running commands"
          hint="Administrator rights are never used. An allowed command can do anything you can do, so read it first."
          keywords="terminal permission"
          options={[
            ["ask", "Ask me"],
            ["never", "Never"],
          ]}
        />{" "}
        <Select
          name="helpers"
          label="Helper cats"
          hint="The agent may send out a scout to find something, or a reviewer to check its work. They only look at files. Each takes up to 8 requests."
          keywords="helpers subagents scout reviewer parallel"
          options={[
            ["ask", "Ask me"],
            ["always", "Always allow"],
            ["never", "Never"],
          ]}
        />
        <Toggle
          name="protectCommands"
          label="Protected commands"
          hint="Commands can't change anything outside the project, but they can still read your files. Windows marks the project folder for this; switching off undoes it. A few tools may not work this way."
          keywords="security sandbox isolation integrity low"
        />
        {project && <AllowedCommands key={project.id} project={project.id} name={project.name} />}
        <Row
          stacked
          htmlFor={`${id}-c`}
          label="Files it may never open"
          hint="One name or pattern for each line, as in .gitignore. Commands you allow can still open them."
          keywords="private blocked ignore secret"
        >
          <Writing
            id={`${id}-c`}
            mono
            value={closed.join("\n")}
            save={saveClosed}
            placeholder={"private/\n*.sqlite"}
          />
        </Row>
      </Group>
      <Group title="Working">
        <Toggle
          name="check"
          label="Check before it finishes"
          hint="If nothing was run after the last change, it is told to run the tests or look over its work."
          keywords="tests verify"
        />
        <Select
          name="rounds"
          label="Longest run"
          hint="One round is one answer of the model. Then it stops, and you can let it continue."
          keywords="limit turns"
          options={[20, 40, 60, 100, 200].map((n) => [n, `${n} rounds`])}
        />
        <Select
          name="commandMinutes"
          label="Longest command"
          hint="A command that runs longer is ended."
          keywords="timeout limit"
          options={[
            [1, "1 minute"],
            [5, "5 minutes"],
            [15, "15 minutes"],
            [30, "30 minutes"],
            [60, "1 hour"],
          ]}
        />
      </Group>
    </>
  );
}

// ---------- Models ----------

function InMemory() {
  const ollama = useApp((s) => s.ollama);
  const [loaded, setLoaded] = useState<LoadedModel[]>([]);
  const look = useCallback(() => void api.loadedModels().then(setLoaded, () => setLoaded([])), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new answer from Ollama is a reason to look again
  useEffect(look, [look, ollama]);
  return (
    <Row
      stacked={loaded.length > 0}
      label="In memory now"
      hint={loaded.length ? undefined : "No model. One is loaded when a task needs it."}
      keywords="ram vram gpu unload"
    >
      {loaded.length > 0 && (
        <ul className="rounded-md border border-rule">
          {loaded.map((m) => {
            const share = m.size ? Math.round((m.gpu / m.size) * 100) : 0;
            return (
              <li
                key={m.name}
                className="flex min-h-10 items-center gap-4 border-b border-rule pr-1 pl-3 last:border-0"
              >
                <span className="min-w-0 flex-1 truncate" data-tip={m.name}>
                  {m.name}
                </span>
                <span className="text-muted">
                  {fileSize(m.size)}, {share} % on the graphics card
                </span>
                <Button
                  kind="quiet"
                  onClick={() => api.unloadModel(m.name).then(() => setTimeout(look, 500), fail)}
                >
                  Free memory
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Row>
  );
}

/** Planning and coding with one model, looking around with another. */
function HelperModel() {
  const id = useId();
  const models = useModels();
  const chosen = useApp((s) => s.settings.helperModel);
  const able = useMemo(
    () =>
      choices(models)
        .filter((c) => c.usable)
        .map((c) => c.id),
    [models],
  );
  const names = chosen && !able.includes(chosen) ? [chosen, ...able] : able;
  return (
    <Row
      label="Model for helper cats"
      hint="A small, fast one is enough for looking around, and leaves more of the daily limit."
      htmlFor={id}
      keywords="helpers roles scout reviewer"
    >
      <select
        id={id}
        value={chosen ?? ""}
        onChange={(e) => changeSettings({ helperModel: e.target.value || null })}
        className={selectStyle}
      >
        <option value="">The one of the task</option>
        {names.map((n) => (
          <option key={n} value={n}>
            {modelName(n)}
            {n.includes("::") && ` at ${placeOf(n, models.services)}`}
          </option>
        ))}
      </select>
    </Row>
  );
}

function DefaultModel() {
  const id = useId();
  const models = useModels();
  const chosen = useApp((s) => s.settings.defaultModel);
  const able = useMemo(() => choices(models).map((c) => c.id), [models]);
  const names = chosen && chosen !== AUTO && !able.includes(chosen) ? [chosen, ...able] : able;
  return (
    <Row label="Model for new tasks" htmlFor={id} keywords="default">
      <select
        id={id}
        value={chosen ?? ""}
        onChange={(e) => changeSettings({ defaultModel: e.target.value || null })}
        className={selectStyle}
      >
        <option value="">The one I used last</option>
        <option value={AUTO}>Free Auto</option>
        {names.map((n) => (
          <option key={n} value={n}>
            {modelName(n)}
            {n.includes("::") && ` at ${placeOf(n, models.services)}`}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** Services that are connected, or the quickest way to a first model. */
function Places() {
  const connected = useApp((s) => s.services?.connected ?? []);
  return (
    <Group title="Where your models run">
      {connected.map((c) => {
        const free = c.models.filter((m) => m.free === true).length;
        return (
          <Row
            key={c.id}
            label={c.name}
            hint={`${count(c.models.length, "model")}${free && free < c.models.length ? `, ${free} free` : ""}`}
            keywords="service provider"
            icon={<Mark id={c.id} name={c.name} />}
          >
            <Button kind="quiet" onClick={() => set({ settingsPage: "services" })}>
              Manage
            </Button>
          </Row>
        );
      })}
      <Row
        label={connected.length ? "More services" : "No service is connected yet"}
        hint={
          connected.length
            ? "Several free ones together last longer."
            : "Free models without an account, or sixty services with your own."
        }
        keywords="service provider connect free"
      >
        <div className="flex gap-2">
          {!connected.length && (
            <Button kind="primary" onClick={() => set({ connecting: "kilo" })}>
              Start free
            </Button>
          )}
          <Button onClick={() => set({ settingsPage: "services" })}>All services</Button>
        </div>
      </Row>
    </Group>
  );
}

function Models() {
  const ollama = useApp((s) => s.ollama);
  const checking = useApp((s) => s.checkingOllama);
  const models = ollama?.state === "running" ? ollama.models : [];
  const title = !ollama
    ? "Looking for Ollama"
    : ollama.state === "running"
      ? "Ollama is running"
      : ollama.state === "not_found"
        ? "Ollama isn't running on this PC"
        : "Something other than Ollama answered";
  const text =
    ollama?.state === "unexpected"
      ? ollama.detail
      : ollama?.state === "running" && !models.length
        ? "It has no models yet. Download one in Ollama, then check again."
        : "A free app that runs AI models on your own PC, without an account.";
  return (
    <>
      <Places />
      <Group title="Which model">
        <DefaultModel />
        <HelperModel />
      </Group>
      <Group title="How it works">
        <Select
          name="context"
          label="How much it can read at once"
          hint="More helps with large tasks, but needs more memory and is slower. A model's own limit still counts."
          keywords="context window tokens num_ctx"
          options={CONTEXTS.map((n) => [n, `${n / 1024}K tokens`])}
        />
        <Toggle
          name="modelSummary"
          label="Let the model sum up long tasks"
          hint="When a task gets too long, the model writes what it found out and still has to do, besides the app's own summary of what happened. Keeps more of its thinking, but takes one more request."
          keywords="compact compaction summary context long"
        />
        <Select
          name="think"
          label="Think before answering"
          hint="Can give better answers, but takes longer. Not every model can do it."
          keywords="thinking reasoning"
          options={[
            ["auto", "Let the model decide"],
            ["on", "On"],
            ["off", "Off"],
          ]}
        />
        <Select
          name="temperature"
          label="Creativity"
          hint="For code, low is better."
          keywords="temperature randomness"
          options={[
            [0, "None"],
            [0.1, "Low"],
            [0.4, "Medium"],
            [0.8, "High"],
          ]}
        />
      </Group>
      <Group title="Models on this PC, with Ollama">
        <Row label={title} hint={text} keywords="ollama status">
          <div className="flex gap-2">
            {ollama?.state === "not_found" && (
              <Button kind="quiet" onClick={getOllama}>
                Get Ollama
              </Button>
            )}
            <Button busy={checking} onClick={() => checkOllama()}>
              Check again
            </Button>
          </div>
        </Row>
        {ollama?.state === "running" && (
          <>
            <InMemory />
            <Select
              name="keepMinutes"
              label="Keep the model in memory"
              hint="The next answer then starts faster. Choose a short time if games or other apps need the memory."
              keywords="keep alive ram vram unload"
              options={[
                [0, "Free it at once"],
                [5, "5 minutes"],
                [30, "30 minutes"],
                [-1, "Until Ollama closes"],
              ]}
            />
            {sortModels(models).map((m) => (
              <Row key={m.name} label={m.name} keywords="model">
                <span className="text-muted">
                  {modelFacts(m)}
                  {m.context ? `, up to ${Math.round(m.context / 1024)}K` : ""}
                </span>
              </Row>
            ))}
          </>
        )}
      </Group>
    </>
  );
}

// ---------- Data ----------

function Data() {
  const away = useApp((s) =>
    s.services?.connected
      .filter((c) => !c.local)
      .map((c) => c.name)
      .join(" or "),
  );
  const dataDir = useApp((s) => s.dataDir);
  const coder = useApp((s) => s.settings.coder);
  const say = useWords();
  const [space, setSpace] = useState<Space | null>(null);
  useEffect(() => {
    api.space().then(setSpace, fail);
  }, []);
  const clear = async (days: number) => {
    const answer = await ask({
      title: say(
        days ? `Delete copies older than ${days} days?` : "Delete all copies for undo?",
        days ? `Delete versions older than ${days} days?` : "Delete all older versions?",
      ),
      body: say(
        "Your files stay as they are now. Those changes can't be undone any more.",
        "Everything you made stays as it is now. You can't go back to those versions any more.",
      ),
      actions: [{ id: "delete", label: say("Delete copies", "Delete versions"), kind: "danger" }],
    });
    if (!answer) return;
    try {
      await api.clearCopies(days);
      setSpace(await api.space());
    } catch (e) {
      fail(e);
    }
  };
  const reset = async () => {
    const answer = await ask({
      title: "Reset all settings?",
      body: say(
        "Everything on these pages goes back to how it was at first. Tasks, files and instructions for single projects stay.",
        "Everything on these pages goes back to how it was at first. What you made and wrote stays.",
      ),
      actions: [{ id: "reset", label: "Reset", kind: "danger" }],
    });
    if (answer) resetSettings();
  };
  return (
    <>
      <Group title="On this PC">
        <Row
          label={say("Where everything is kept", "What the app remembers")}
          hint={say(
            <span className="selectable break-all">{dataDir}</span>,
            "Your talks with the cat and these settings are only on this PC. We have no copy.",
          )}
          keywords="folder location database"
        >
          <Button onClick={() => api.openDataFolder().catch(fail)}>
            {say("Open folder", "Show it")}
          </Button>
        </Row>
        <Row
          label="Space used"
          hint={
            space
              ? say(
                  `${space.tasks} ${space.tasks === 1 ? "task" : "tasks"}, and ${space.count} ${space.count === 1 ? "copy" : "copies"} of changed files for undo (${fileSize(space.copies)})`,
                  `${count(space.tasks, "talk")} with the cat, and older versions of what you made (${fileSize(space.copies)})`,
                )
              : "Counting"
          }
          keywords="storage size disk"
        >
          <span className="text-muted">{space && fileSize(space.total)}</span>
        </Row>
      </Group>
      <Group title="Cleaning up">
        <Row
          label={say("Copies for undo", "Older versions")}
          hint={say(
            "They are kept until you delete their task.",
            "With them you can go back to how something was before.",
          )}
          keywords="snapshots clear delete"
        >
          <div className="flex gap-2">
            <Button disabled={!space?.count} onClick={() => clear(30)}>
              Older than 30 days
            </Button>
            <Button disabled={!space?.count} onClick={() => clear(0)}>
              All
            </Button>
          </div>
        </Row>
        <Row label="Settings" hint="Back to how they were at first." keywords="reset default">
          <Button onClick={reset}>Reset all</Button>
        </Row>
      </Group>
      <Group title="Privacy">
        <Row
          label={
            away
              ? say(`Tasks with ${away} leave this PC`, `What the cat needs goes to ${away}`)
              : "Nothing is sent away"
          }
          hint={
            !coder
              ? away
                ? `What you write and what is in your game are sent there, so that the cat can think. What it thinks about on this PC stays here. There is no account and no tracking by this app.`
                : "There is no account and no tracking. Nothing you write or make leaves this PC until you choose an online way for the cat to think."
              : away
                ? `What the agent reads in such a task goes to the service you chose. Tasks with a model on this PC stay here. There is no account and no tracking by this app. Commands you allow are programs of their own and can use the internet.`
                : "There is no account and no tracking. What the agent reads goes to models on this PC only. Commands you allow are programs of their own and can use the internet."
          }
          keywords="privacy telemetry"
        />
      </Group>
    </>
  );
}

// ---------- Shortcuts and about ----------

const moreKeys: [string, string][] = [
  ["Stop the agent", "Esc"],
  ["Bring back an earlier message", "ArrowUp"],
  ["Name a file in a message", "@"],
  ["Commands in a message", "/"],
];
const editorKeys: [string, string][] = [
  ["Find in this file", "Mod+F"],
  ["Undo", "Mod+Z"],
  ["Redo", "Mod+Shift+Z"],
  ["Turn the line into a comment", "Mod+/"],
  ["Rename the selected file", "F2"],
  ["Delete the selected file", "Del"],
];

const KeyRows = ({ all }: { all: [string, string][] }) =>
  all.map(([title, keys]) => (
    <Row key={title} label={title} keywords={`shortcut key ${keys}`}>
      <Keys keys={keys} />
    </Row>
  ));

const Shortcuts = () => (
  <>
    <Group title="Messages and agent">
      <KeyRows all={moreKeys} />
    </Group>
    <Group title="Everywhere">
      <KeyRows
        all={commands.flatMap((c): [string, string][] => (c.keys ? [[c.title, c.keys]] : []))}
      />
    </Group>
    <Group title="Editor">
      <KeyRows all={editorKeys} />
    </Group>
  </>
);

/** Looks for a newer version, only on a click. */
function Updates() {
  const say = useWords();
  const [can, setCan] = useState<boolean | null>(null);
  const [found, setFound] = useState<{ version: string; notes: string } | "none" | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useApp((s) => s.running.length > 0);
  useEffect(() => {
    api.canUpdate().then(setCan, () => setCan(false));
  }, []);
  if (can === null) return null;
  const look = async () => {
    setBusy(true);
    await api.lookForUpdate().then((u) => setFound(u ?? "none"), fail);
    setBusy(false);
  };
  const install = async (version: string) => {
    // Unsaved text is saved or given up first, as when the window is closed.
    if (get().tabs.some((t) => t.dirty)) {
      return notify("Save your files first: the app closes for the update.", "error");
    }
    setBusy(true);
    await api.installUpdate(version).catch(fail);
    setBusy(false);
  };
  return (
    <Row
      label="Updates"
      hint={
        !can
          ? say(
              "This early build can't look for updates. Install a newer one over it: your tasks and settings stay.",
              "This early version can't look for updates. Install a newer one over it: everything you made stays.",
            )
          : found === "none"
            ? "This is the newest version."
            : found
              ? `Version ${found.version} is ready. ${found.notes}`
              : "Asks the app's own page for a newer version, and sends nothing else. Only what its makers signed is installed."
      }
      keywords="update upgrade new version newer"
    >
      {can &&
        (found && found !== "none" ? (
          <Button
            kind="primary"
            busy={busy}
            disabled={working}
            onClick={() => install(found.version)}
          >
            Install and restart
          </Button>
        ) : (
          <Button busy={busy} onClick={look}>
            Look for updates
          </Button>
        ))}
    </Row>
  );
}

function About() {
  const version = useApp((s) => s.version);
  const say = useWords();
  return (
    <>
      <Group title="Straycode">
        <Row
          label="Version"
          hint={say(
            "Early version. Keep a backup of projects that matter.",
            "Early version. Keep a second copy of what matters to you.",
          )}
        >
          <span className="selectable text-muted">{version}</span>
        </Row>
        <Updates />
        <Row
          label="What it is"
          hint={say(
            "A coding agent that works with free models: on your own computer, or at services you connect.",
            "Make small games and pages by talking. Free, and on your own PC.",
          )}
        />
        <Row
          label="Names and logos"
          hint={`${say("Services and connectors", "Services")} are shown with their own names and logos, which belong to them. None of them made or checked this app.`}
          keywords="trademark brand"
        />
      </Group>
      <Licences />
    </>
  );
}

// ---------- The page ----------

interface Section {
  id: string;
  label: string;
  icon: LucideIcon;
  body: () => ReactNode;
  /** The heading it starts in the list. */
  part?: string;
  /** What the page is for, below its name. */
  about?: string;
  /** Tiles and charts need more room than rows do. */
  wide?: boolean;
  /** Also there without "I can code", with these words where they differ. */
  plain?: { label?: string; about?: string; icon?: LucideIcon; wide?: boolean };
}

const sections: Section[] = [
  { id: "general", label: "General", icon: SettingsIcon, body: General, plain: {} },
  {
    id: "appearance",
    label: "Appearance",
    icon: Palette,
    body: Appearance,
    about: "Themes, colour, the pet and how conversations look.",
    plain: { about: "Themes, colour, the pet and the size of everything." },
  },
  {
    id: "services",
    label: "Services",
    icon: Cloud,
    body: ServicesPage,
    part: "Models",
    wide: true,
    plain: {
      label: "The cat's thinking",
      about: "What it thinks with, and where your words go for that.",
      icon: Lightbulb,
      wide: false,
    },
  },
  {
    id: "models",
    label: "Models",
    icon: Cpu,
    body: Models,
    about: "Which model works on your tasks, and how.",
  },
  {
    id: "usage",
    label: "Usage",
    icon: ChartColumn,
    body: Usage,
    about: "What is left for today, and what your agent did so far.",
    wide: true,
  },
  {
    id: "agent",
    label: "Agent",
    icon: ShieldCheck,
    body: Agent,
    part: "Agent",
    about: "What it knows, what it may do, and when it asks.",
  },
  {
    id: "skills",
    label: "Skills",
    icon: BookOpen,
    body: SkillsPage,
    about:
      "Know-how for one kind of job. The agent reads one when it fits, or when you type / and its name.",
  },
  { id: "connectors", label: "Connectors", icon: Plug, body: ConnectorsPage, wide: true },
  { id: "editor", label: "Editor", icon: Type, body: Editor, part: "More" },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard, body: Shortcuts },
  { id: "data", label: "Data and privacy", icon: Database, body: Data, plain: {} },
  { id: "about", label: "About", icon: Info, body: About, plain: {} },
];

const plainSections: Section[] = sections.flatMap(({ plain, part: _, ...s }) =>
  plain ? [{ ...s, ...plain }] : [],
);

function Found({ section }: { section: (typeof sections)[number] }) {
  const query = useContext(Query);
  const Body = section.body;
  // The usage page is numbers, not settings; its name is enough to find it.
  if (section.id === "usage") {
    return matchesQuery(query, "usage tokens statistics") ? (
      <div data-setting="" className="mb-8">
        <Button onClick={() => set({ settingsPage: "usage" })}>Open Usage</Button>
      </div>
    ) : null;
  }
  return (
    <div className="hidden has-[[data-setting]]:block">
      <p className="mb-2 text-sm text-muted">{section.label}</p>
      <Body />
    </div>
  );
}

export function SettingsPage() {
  const id = useApp((s) => s.settingsPage);
  const [query, setQuery] = useState("");
  const coder = useApp((s) => s.settings.coder);
  const shown = coder ? sections : plainSections;
  const current =
    shown.find((s) => s.id === id) ??
    // Other screens lead to pages that only those who code have.
    (!coder && id === "models" ? shown.find((s) => s.id === "services") : undefined) ??
    shown[0]!;
  const Body = current.body;
  const searching = query.trim().length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: choosing a page ends the search
  useEffect(() => setQuery(""), [id]);
  return (
    <div className="flex h-full min-w-0 flex-1">
      <nav
        aria-label="Settings"
        className="slides flex w-56 shrink-0 flex-col gap-1 overflow-y-auto border-r border-rule bg-wing p-2"
      >
        <Button
          data-tip="Back to the app"
          data-keys="Esc"
          onClick={() => set({ view: "agent" })}
          className="justify-start"
        >
          <ArrowLeft size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          Back to app
        </Button>
        <SearchField
          type="search"
          label="Search settings"
          placeholder="Search settings"
          value={query}
          onChange={setQuery}
          className="my-1"
        />
        {shown.map((s) => (
          <Fragment key={s.id}>
            {s.part && <p className="shrink-0 px-2 pt-3 text-xs text-muted">{s.part}</p>}
            <button
              type="button"
              aria-current={!searching && s.id === current.id ? "page" : undefined}
              onClick={() => {
                setQuery("");
                set({ settingsPage: s.id });
              }}
              className={`flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-left ${
                !searching && s.id === current.id
                  ? "bg-raised"
                  : "text-muted answers hover:text-text"
              }`}
            >
              <s.icon size={16} strokeWidth={1.75} className="shrink-0" />
              {s.label}
            </button>
          </Fragment>
        ))}
      </nav>
      <section
        key={searching ? "search" : current.id}
        aria-label={searching ? "Found settings" : current.label}
        className="min-w-0 flex-1 overflow-y-auto bg-stage px-8 pt-8 pb-16 [scrollbar-gutter:stable]"
      >
        {/* Every page is as wide as the widest, so their titles stand in one place. */}
        <div className="page-in mx-auto max-w-[860px]">
          <h2 className="font-pixel text-3xl leading-none">
            {searching ? `Settings for "${query.trim()}"` : current.label}
          </h2>
          <p className="mt-0.5 mb-6 text-pretty text-muted">{!searching && current.about}</p>
          <div className={!searching && current.wide ? undefined : "max-w-[680px]"}>
            {searching ? (
              <Query value={query.trim()}>
                <div className="peer">
                  {shown.map((s) => (
                    <Found key={s.id} section={s} />
                  ))}
                </div>
                <p className="hidden text-muted peer-not-[:has([data-setting])]:block">
                  No setting matches.
                </p>
              </Query>
            ) : (
              <Body />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
