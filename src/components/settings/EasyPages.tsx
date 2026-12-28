import { Check } from "lucide-react";
import { type ReactNode, useContext, useEffect, useId, useState } from "react";
import code from "../../assets/welcome/code.webp";
import play from "../../assets/welcome/play.webp";
import { api, type Things, toAppError } from "../../lib/api";
import { keepBadge, readBadge } from "../../lib/friend";
import { usedUp } from "../../lib/thinking";
import { count, fileSize } from "../../lib/time";
import { ask, changeSettings, chooseFace, clearScores, notify } from "../../state/actions";
import { commandsNow } from "../../state/commands";
import { type Settings, VOLUMES, ZOOMS } from "../../state/settings";
import { set, useApp } from "../../state/store";
import { leftText, MeterBar, renewsText } from "../Meter";
import { MOOD_NAMES } from "../play/Moods";
import { ServicesPage } from "../ServicesPage";
import { field, Group, matchesQuery, Query, Row, Select, Toggle } from "../settingsUi";
import { Button, Keys, Switch } from "../ui";
import { GamePicture, StreetPicture } from "./EasyPictures";
import { Accent, askReset, type Clearing, ThemePicker, useSpace } from "./shared";

/** The settings without "I can code". Only what really does something stands here. */

const fail = (e: unknown) => notify(toAppError(e).message, "error");

/** Two columns where there is room. While searching, everything stands in one. */
function Columns({ left, right }: { left: ReactNode; right: ReactNode }) {
  const query = useContext(Query);
  if (query)
    return (
      <>
        {left}
        {right}
      </>
    );
  return (
    <div className="@container">
      <div className="grid grid-cols-2 items-start gap-x-6 @max-[820px]:grid-cols-1">
        <div className="@container min-w-0">{left}</div>
        <div className="@container min-w-0">{right}</div>
      </div>
    </div>
  );
}

/** A few choices next to each other, all of them in sight. */
function Choice<K extends keyof Settings>({
  name,
  label,
  hint,
  options,
  keywords = "",
}: {
  name: K;
  label: string;
  hint?: string;
  options: [Settings[K] & (string | number), string][];
  keywords?: string;
}) {
  const id = useId();
  const value = useApp((s) => s.settings[name]);
  return (
    <Row
      stacked
      label={label}
      hint={hint}
      keywords={`${keywords} ${options.map((o) => o[1]).join(" ")}`}
    >
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <label key={v} className="active:scale-[0.97]">
            <input
              type="radio"
              name={id}
              className="peer sr-only"
              checked={value === v}
              onChange={() => changeSettings({ [name]: v })}
            />
            <span className="flex h-8 items-center rounded-md bg-fill px-3 peer-not-checked:hover:bg-fill-hover peer-checked:bg-switch peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-track">
              {text}
            </span>
          </label>
        ))}
      </div>
    </Row>
  );
}

// ---------- You ----------

const FACES = [
  {
    coder: false,
    name: "Beginner",
    about: "Play, change things and ask for your own. No code in sight.",
    picture: play,
  },
  {
    coder: true,
    name: "Coder",
    about: "Folders, a terminal, Git and every change to look through.",
    picture: code,
  },
];

function Faces() {
  const query = useContext(Query);
  const coder = useApp((s) => s.settings.coder);
  if (!matchesQuery(query, "How you use it Beginner Coder I can code programmer developer expert"))
    return null;
  return (
    <section data-setting="" className="@container mb-8">
      <h3 className="mb-2 font-semibold">How you use it</h3>
      <ul className="grid grid-cols-2 gap-4 @max-[420px]:grid-cols-1">
        {FACES.map((f) => (
          <li key={f.name}>
            <button
              type="button"
              aria-pressed={coder === f.coder}
              onClick={() => coder !== f.coder && chooseFace(f.coder)}
              className="tile group flex size-full flex-col overflow-hidden rounded-lg border-2 border-rule bg-box text-left hover:border-edge focus-visible:outline-offset-2 aria-pressed:border-switch"
            >
              <img
                src={f.picture}
                alt=""
                draggable={false}
                className="block aspect-[16/9] w-full border-b border-rule object-cover object-top"
              />
              <span className="block px-4 pt-3 pb-4">
                <span className="flex items-center gap-2 font-pixel text-pixel leading-none">
                  {f.name}
                  {coder === f.coder && <Check size={16} strokeWidth={1.75} aria-hidden="true" />}
                </span>
                <span className="mt-2 block text-pretty text-muted">{f.about}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-muted">
        Nothing gets lost. The same switch is at the top of the window.
      </p>
    </section>
  );
}

function Name() {
  const id = useId();
  const name = useApp((s) => s.settings.playerName);
  return (
    <Row
      label="What games call you"
      hint="Every game you open learns it, and can pass it on over the internet. Take a nickname, or leave it empty."
      htmlFor={id}
      keywords="name nickname player who"
    >
      <input
        id={id}
        value={name}
        maxLength={40}
        autoComplete="off"
        spellCheck={false}
        placeholder="Nothing"
        onChange={(e) => changeSettings({ playerName: e.target.value })}
        className={`${field} h-8 max-w-48`}
      />
    </Row>
  );
}

export const EasyYou = () => (
  <>
    <Faces />
    <Group title="Your name">
      <Name />
    </Group>
    <Group title="Starting">
      <Choice
        name="startup"
        label="When the app opens"
        keywords="start begin"
        options={[
          ["start", "Show the street"],
          ["last", "Open what I had open last"],
        ]}
      />
    </Group>
  </>
);

// ---------- Look ----------

function StreetRows() {
  const scene = useApp((s) => s.settings.scene);
  // Another background was chosen as a coder: then there is no street to change.
  if (scene !== "street")
    return (
      <Row
        label="The street is off"
        hint="Another background was chosen in Coder mode."
        keywords="street background scene weather day night"
      >
        <Button onClick={() => changeSettings({ scene: "street" })}>Bring it back</Button>
      </Row>
    );
  return (
    <>
      <Choice
        name="streetTime"
        label="Time of day"
        hint="By the clock: day from 7 in the morning to 7 in the evening."
        keywords="street light dark sky"
        options={[
          ["theme", "Like the theme"],
          ["day", "Day"],
          ["night", "Night"],
          ["clock", "By the clock"],
        ]}
      />
      <Choice
        name="streetWeather"
        label="Weather"
        keywords="street"
        options={[
          ["clear", "Clear"],
          ["rain", "Rain"],
          ["snow", "Snow"],
        ]}
      />
    </>
  );
}

function PetRows() {
  const pet = useApp((s) => s.settings.pet);
  return (
    <>
      <Choice
        name="pet"
        label="Who sits on the message box"
        hint="It works when the AI works, and waits when you have to answer. You can click it."
        keywords="pet companion mascot"
        options={[
          ["cat", "Cat"],
          ["bunny", "Bunny"],
          ["slime", "Slime"],
          ["robot", "Robot"],
          ["none", "Nobody"],
        ]}
      />
      {pet === "cat" && (
        <Choice
          name="petCoat"
          label="Its coat"
          keywords="pet cat fur colour"
          options={[
            ["ginger", "Ginger"],
            ["grey", "Grey"],
            ["cream", "Cream"],
            ["smoke", "Smoke"],
          ]}
        />
      )}
      {pet !== "none" && (
        <Toggle
          name="petTalks"
          label="Let it talk"
          hint="Off: it only shows how things stand."
          keywords="pet speech bubble quiet"
        />
      )}
    </>
  );
}

export function EasyLook() {
  const scene = useApp((s) => s.settings.scene);
  return (
    <Columns
      left={
        <>
          <Group title="Colours">
            <ThemePicker />
            <Accent />
          </Group>
          <Group title="Size and movement">
            <Select
              name="zoom"
              label="Size of everything"
              hint="Also with Ctrl and plus, minus or 0."
              keywords="zoom scale bigger smaller"
              options={ZOOMS.map((z) => [z, `${z} %`])}
            />
            <Select
              name="chatSize"
              label="Text size in talks"
              keywords="font letters bigger smaller"
              options={[
                [13, "Small"],
                [14, "Normal"],
                [15, "A bit larger"],
                [16, "Large"],
                [18, "Very large"],
              ]}
            />
            <Select
              name="chatWidth"
              label="Width of talks"
              options={[
                ["normal", "Normal"],
                ["wide", "Wide"],
              ]}
            />
            <Select
              name="motion"
              label="Movement"
              hint="Games follow it too, unless you choose something else under Games."
              keywords="animation reduce motion less dizzy"
              options={[
                ["system", "Like Windows"],
                ["less", "As little as possible"],
              ]}
            />
          </Group>
        </>
      }
      right={
        <>
          {scene === "street" && <StreetPicture />}
          <Group title="The street">
            <StreetRows />
          </Group>
          <Group title="Your pet">
            <PetRows />
          </Group>
        </>
      }
    />
  );
}

// ---------- Games ----------

const SCORES = {
  title: "Clear all best scores?",
  body: "In every game, and the last scores too. The games themselves stay as they are. You can't get the scores back.",
  actions: [{ id: "clear", label: "Clear them", kind: "danger" as const }],
};

function Scores() {
  const [busy, setBusy] = useState(false);
  const clear = async () => {
    if (!(await ask(SCORES))) return;
    setBusy(true);
    const games = await clearScores();
    setBusy(false);
    if (games !== null)
      notify(games ? `Cleared in ${count(games, "game")}` : "There were no scores to clear");
  };
  return (
    <Group title="Scores">
      <Row
        label="Best scores"
        hint="Start from zero in every game."
        keywords="record highscore reset delete clear"
      >
        <Button busy={busy} onClick={clear}>
          Clear all
        </Button>
      </Row>
    </Group>
  );
}

function SoundRows() {
  const sound = useApp((s) => s.settings.gameSound);
  return (
    <>
      <Choice
        name="gameSound"
        label="Sound in games"
        hint="For all games that have a switch for it."
        keywords="audio music mute quiet noise"
        options={[
          ["game", "As each game has it"],
          ["on", "On"],
          ["off", "Off"],
        ]}
      />
      {sound !== "off" && (
        <Choice
          name="gameVolume"
          label="How loud"
          hint="In the games that come with the app, and those made from them."
          keywords="volume sound quiet"
          options={VOLUMES.map((v) => [v, `${v} %`])}
        />
      )}
    </>
  );
}

export const EasyGames = () => (
  <Columns
    left={
      <>
        <Group title="While you play">
          <Toggle
            name="panelAway"
            label="Only the game"
            hint="The panel beside it goes away while you play. Click next to the game and it is back. It stays while the cat works or asks you something."
            keywords="hide panel full focus play side"
          />
          <Toggle
            name="gameFull"
            label="Start in full screen"
            hint="When you open a game. Esc brings you back."
            keywords="fullscreen large big whole"
          />
          <Choice
            name="gameKeys"
            label="Move with"
            hint="In the games that come with the app, and those made from them."
            keywords="keys keyboard controls arrows wasd"
            options={[
              ["both", "Both"],
              ["arrows", "Arrow keys"],
              ["wasd", "W A S D"],
            ]}
          />
          <Choice
            name="gameCalm"
            label="Shaking and flashing"
            hint="Like the app: as you chose for Movement under Look. If Windows asks for less movement, games stay calm either way."
            keywords="calm dizzy motion movement effects epilepsy shake flash"
            options={[
              ["app", "Like the app"],
              ["less", "Less"],
              ["all", "All of it"],
            ]}
          />
        </Group>
        <Group title="How a game starts">
          <Choice
            name="gameMood"
            label="Mood"
            hint="For games from the app when you open them fresh. What you changed in a game is never touched."
            keywords="difficulty hard easy level"
            options={[
              ["chill", MOOD_NAMES.chill],
              ["normal", MOOD_NAMES.normal],
              ["insane", MOOD_NAMES.insane],
            ]}
          />
        </Group>
      </>
    }
    right={
      <>
        <GamePicture />
        <Group title="Sound">
          <SoundRows />
        </Group>
        <Scores />
      </>
    }
  />
);

// ---------- AI ----------

/** What is left of the free amounts, as far as anybody knows. */
function Left() {
  const services = useApp((s) => s.services);
  const today = useApp((s) => s.today);
  if (services?.local_only) return null;
  const away = services?.connected.filter((s) => !s.local) ?? [];
  return (
    <Group title="Left for today">
      {away.map((s) => {
        const one = today.find((t) => t.service === s.id);
        const meter = one?.meter ?? null;
        const gone = usedUp(s.id, today);
        const text = gone ? "Used up for now" : meter && leftText(meter);
        const renews = meter && renewsText(meter);
        return (
          <Row
            key={s.id}
            stacked={!!text}
            label={s.name}
            hint={
              text
                ? [text, renews].filter(Boolean).join(". ")
                : `${s.name} doesn't say how much is left. Asked today: ${count(one?.requests ?? 0, "time")}.`
            }
            keywords="limit left today free quota usage"
          >
            {text && meter && <MeterBar meter={meter} />}
          </Row>
        );
      })}
    </Group>
  );
}

function Leaves() {
  const services = useApp((s) => s.services);
  const away = services?.local_only
    ? ""
    : services?.connected
        .filter((c) => !c.local)
        .map((c) => c.name)
        .join(" or ");
  return (
    <Group title="What leaves this PC">
      <Row
        label={away ? `What the cat needs goes to ${away}` : "Nothing you write or make"}
        hint={
          away
            ? "That is what you write and what is in your game or page. What it thinks about on this PC stays here. This app has no account and no tracking."
            : services?.local_only
              ? "Only thinking on this PC is allowed. This app has no account and no tracking."
              : "It stays that way until you choose an online way for the cat to think. This app has no account and no tracking."
        }
        keywords="privacy private data online sent telemetry tracking"
      />
    </Group>
  );
}

export const EasyAi = () => (
  <Columns
    left={<ServicesPage />}
    right={
      <>
        <Left />
        <Leaves />
      </>
    }
  />
);

// ---------- My stuff ----------

const VERSIONS: Clearing = {
  title: (days) =>
    days ? `Delete versions older than ${days} days?` : "Delete all older versions?",
  body: "Everything you made stays as it is now. You can't go back to those versions any more.",
  yes: "Delete versions",
};

function Badge() {
  const id = useId();
  const [on, setOn] = useState(readBadge);
  return (
    <Row
      label="Say it was made with Straycode"
      hint="A small line at the bottom of what you save for a friend."
      htmlFor={id}
      keywords="badge share send friend file made with"
    >
      <Switch
        id={id}
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked);
          keepBadge(e.target.checked);
        }}
      />
    </Row>
  );
}

/** Where everything the person made is, and how much it is. */
function Folder() {
  const [things, setThings] = useState<Things | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.things().then(setThings, () => setFailed(true));
  }, []);
  const size =
    things &&
    (things.files
      ? `${things.whole ? "" : "More than "}${fileSize(things.bytes)} in ${count(things.files, "file")}`
      : "Nothing in it yet");
  return (
    <Row
      label="Their folder"
      hint={
        things ? (
          <>
            <span className="selectable block break-all">{things.path}</span>
            {size}
          </>
        ) : failed ? (
          "How much is in it could not be found out."
        ) : (
          "Counting"
        )
      }
      keywords="folder where saved files location documents size disk space room"
    >
      <Button onClick={() => api.openThings().catch(fail)}>Open their folder</Button>
    </Row>
  );
}

export function EasyStuff() {
  const { space, clear } = useSpace();
  return (
    <Columns
      left={
        <>
          <Group title="What you made">
            <Row
              label="Games and pages"
              hint="Everything you made here."
              keywords="my things library"
            >
              <Button onClick={() => set({ view: "library" })}>See them</Button>
            </Row>
            <Folder />
            <Badge />
          </Group>
          <Group title="What the app remembers">
            <Row
              label="Talks and settings"
              hint="They are only on this PC. We have no copy."
              keywords="folder location private"
            >
              <Button onClick={() => api.openDataFolder().catch(fail)}>Open the folder</Button>
            </Row>
            <Row
              label="Room they take"
              hint={
                space
                  ? `${count(space.tasks, "talk")} with the cat, and older versions of what you made (${fileSize(space.copies)})`
                  : "Counting"
              }
              keywords="storage size disk space used"
            >
              <span className="text-muted">{space && fileSize(space.total)}</span>
            </Row>
          </Group>
        </>
      }
      right={
        <Group title="Cleaning up">
          <Row
            stacked
            label="Older versions"
            hint="With them you can go back to how something was before."
            keywords="delete clear undo"
          >
            <div className="flex flex-wrap gap-2">
              <Button disabled={!space?.count} onClick={() => clear(30, VERSIONS)}>
                Delete older than 30 days
              </Button>
              <Button disabled={!space?.count} onClick={() => clear(0, VERSIONS)}>
                Delete all
              </Button>
            </div>
          </Row>
          <Row label="Settings" hint="Back to how they were at first." keywords="reset default">
            <Button
              onClick={() =>
                askReset(
                  "Everything on these pages goes back to how it was at first. What you made and wrote stays.",
                )
              }
            >
              Reset all
            </Button>
          </Row>
        </Group>
      }
    />
  );
}

// ---------- Keys ----------

const KeyRow = ({ title, keys }: { title: string; keys: string }) => (
  <Row label={title} keywords={`shortcut key ${keys}`}>
    <Keys keys={keys} />
  </Row>
);

export function EasyKeys() {
  const send = useApp((s) => s.settings.sendKey);
  return (
    <Columns
      left={
        <Group title="Everywhere">
          {commandsNow().map((c) => c.keys && <KeyRow key={c.id} title={c.title} keys={c.keys} />)}
        </Group>
      }
      right={
        <>
          <Group title="Writing">
            <Choice
              name="sendKey"
              label="Send with"
              keywords="message enter"
              options={[
                ["enter", "Enter"],
                ["mod", "Ctrl + Enter"],
              ]}
            />
            <KeyRow title="Start a new line" keys={send === "enter" ? "Shift+Enter" : "Enter"} />
            <KeyRow title="Bring back what you wrote before" keys="ArrowUp" />
          </Group>
          <Group title="Playing and waiting">
            <KeyRow title="Leave full screen" keys="Esc" />
            <KeyRow title="Stop the cat" keys="Esc" />
          </Group>
        </>
      }
    />
  );
}

// ---------- Notices ----------

export const EasyNotices = () => (
  <Columns
    left={
      <Group title="Tell me">
        <Toggle
          name="alertWaiting"
          label="When it needs me"
          hint="The app's button in the taskbar lights up. It never jumps in front of what you do."
          keywords="notification alert question ok"
        />
        <Toggle
          name="alertDone"
          label="When it is done"
          hint="Also when something went wrong."
          keywords="notification alert finished ready"
        />
        <Toggle
          name="sound"
          label="With a short sound"
          hint="Only when you're in another window."
          keywords="notification audio beep"
        />
      </Group>
    }
    right={
      <Group title="While the cat works">
        <Toggle
          name="keepAwake"
          label="Keep the PC awake"
          hint="Windows doesn't go to sleep. The screen can still turn off."
          keywords="sleep power"
        />
      </Group>
    }
  />
);
